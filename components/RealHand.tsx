import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useLoader, useThree } from '@react-three/fiber';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Bone, Group, MathUtils, Matrix4, MeshPhysicalMaterial, Object3D, Quaternion, SkinnedMesh, Vector3 } from 'three';
import { debugPositions, getSmoothedPinch, handPoseStore } from './tracking';
import { playAreaFor } from './layout';

// =========================================================================================
// A rigged 3D hand that mirrors the player's hand.
//
// Model: the WebXR "generic-hand" (25 joints, skinned). MediaPipe gives 21 landmarks; the
// pose is re-targeted onto the model's skeleton:
//   - the palm (wrist, metacarpals, knuckle positions) moves rigidly with the measured palm
//     orientation,
//   - every finger bone is rotated to point along the measured bone direction while keeping
//     the model's own bone lengths, so the skin never stretches.
//
// First-person view: the hand is shown the way you see your own hand - raise your left hand
// with the palm to the camera and you see the BACK of a left hand, thumb on the same side as
// in a mirror. That is the camera's view mirrored left-right AND flipped in depth; the two
// flips cancel out, so the model is the player's actual hand. MediaPipe's handedness label
// assumes a mirrored image, so for our un-mirrored camera frames it is the opposite hand.
//
// Size is fixed in scene units (not taken from how big the hand looks to the camera) so the
// hand stays in proportion to the candle and the menorah.
// =========================================================================================

// Scene units per metre. A Hanukkah candle (~10 cm) is 0.8 units tall in this scene.
const HAND_SCALE = 8;

const MODEL_URLS = {
  Left: `${import.meta.env.BASE_URL}models/hand-left.glb`,
  Right: `${import.meta.env.BASE_URL}models/hand-right.glb`,
};

// MediaPipe landmark indices -> model joints, per finger (first joint is fixed to the palm)
const CHAINS: { lm: number[]; joints: string[] }[] = [
  { lm: [1, 2, 3, 4], joints: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'] },
  ...(['index', 'middle', 'ring', 'pinky'] as const).map((f, i) => ({
    lm: [5 + i * 4, 6 + i * 4, 7 + i * 4, 8 + i * 4],
    joints: [`${f}-finger-phalanx-proximal`, `${f}-finger-phalanx-intermediate`, `${f}-finger-phalanx-distal`, `${f}-finger-tip`],
  })),
];
const PALM_JOINTS = ['wrist', 'index-finger-metacarpal', 'middle-finger-metacarpal', 'ring-finger-metacarpal', 'pinky-finger-metacarpal'];

/** Orientation of the palm from wrist, index knuckle, middle knuckle and pinky knuckle. */
const palmBasis = (() => {
  const f = new Vector3();
  const l = new Vector3();
  const n = new Vector3();
  const m = new Matrix4();
  return (wrist: Vector3, index: Vector3, middle: Vector3, pinky: Vector3, out: Quaternion): boolean => {
    f.subVectors(middle, wrist);
    l.subVectors(index, pinky);
    if (f.lengthSq() < 1e-10 || l.lengthSq() < 1e-10) return false;
    f.normalize();
    l.addScaledVector(f, -l.dot(f));
    if (l.lengthSq() < 1e-10) return false;
    l.normalize();
    n.crossVectors(f, l);
    out.setFromRotationMatrix(m.makeBasis(f, l, n));
    return true;
  };
})();

interface Rig {
  bones: Record<string, Bone>;
  restPos: Record<string, Vector3>;
  restQuat: Record<string, Quaternion>;
  restPalmInv: Quaternion;
}

const buildRig = (scene: Object3D, skin: MeshPhysicalMaterial): Rig | null => {
  const bones: Rig['bones'] = {};
  const restPos: Rig['restPos'] = {};
  const restQuat: Rig['restQuat'] = {};
  scene.traverse((o) => {
    if ((o as Bone).isBone || o.name === 'wrist' || o.name.includes('-finger-') || o.name.startsWith('thumb-')) {
      bones[o.name] = o as Bone;
      restPos[o.name] = o.position.clone();
      restQuat[o.name] = o.quaternion.clone();
    }
    if ((o as SkinnedMesh).isSkinnedMesh) {
      const mesh = o as SkinnedMesh;
      mesh.material = skin;
      mesh.frustumCulled = false; // bounds are not updated as the bones move
      mesh.castShadow = true;
    }
  });
  const need = [...PALM_JOINTS, ...CHAINS.flatMap((c) => c.joints)];
  if (need.some((name) => !bones[name])) return null;

  const restPalm = new Quaternion();
  palmBasis(restPos['wrist'], restPos['index-finger-phalanx-proximal'], restPos['middle-finger-phalanx-proximal'], restPos['pinky-finger-phalanx-proximal'], restPalm);
  return {
    bones,
    restPos,
    restQuat,
    restPalmInv: restPalm.invert(),
  };
};

interface RealHandProps {
  /** Which point of the hand is pinned to the tracked position: the pinch point or the palm */
  anchor: 'pinch' | 'palm';
  /** Same clamps as the tracker driving the game object, so hand and object stay together */
  clampX?: number;
  clampY?: [number, number];
  /** Depth of the anchor point in the scene */
  z?: number;
  /** Hide the hand (e.g. once the game is over) */
  hidden?: boolean;
}

export const RealHand: React.FC<RealHandProps> = ({ anchor, clampX = 5, clampY = [-1, 4], z = 0.3, hidden = false }) => {
  const size = useThree((state) => state.size);
  const [left, right] = useLoader(GLTFLoader, [MODEL_URLS.Left, MODEL_URLS.Right]);
  const groupRef = useRef<Group>(null);

  const skin = useMemo(
    () =>
      new MeshPhysicalMaterial({
        color: '#d9a585',
        roughness: 0.52,
        metalness: 0,
        sheen: 0.6,
        sheenColor: '#ff8f7a',
        sheenRoughness: 0.45,
        clearcoat: 0.12,
        clearcoatRoughness: 0.6,
        envMapIntensity: 0.6,
      }),
    [],
  );
  useEffect(() => () => skin.dispose(), [skin]);

  const rigs = useMemo(() => ({ Left: buildRig(left.scene, skin), Right: buildRig(right.scene, skin) }), [left, right, skin]);

  // Scratch objects (no allocations in the render loop)
  const tmp = useMemo(
    () => ({
      pts: Array.from({ length: 21 }, () => new Vector3()),
      smoothed: Array.from({ length: 21 }, () => new Vector3()),
      hasSmoothed: false,
      palm: new Quaternion(),
      q: new Quaternion(),
      align: new Quaternion(),
      dir: new Vector3(),
      restDir: new Vector3(),
      pos: new Vector3(),
      anchorImg: new Vector3(),
    }),
    [],
  );

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const pose = handPoseStore.current;
    // Pinch anchor: the exact smoothed point the held Shamash uses (shared per frame)
    const pinchPoint = anchor === 'pinch' ? getSmoothedPinch(state.clock.elapsedTime, delta) : null;
    if (hidden || (anchor === 'pinch' && !pinchPoint)) {
      left.scene.visible = right.scene.visible = false;
      tmp.hasSmoothed = false;
      debugPositions.handPinch = null;
      return;
    }
    const side = pose.label === 'Left' ? 'Right' : 'Left'; // the player's actual hand (see top)
    const rig = pose.present ? rigs[side] : null;
    left.scene.visible = !!rig && side === 'Left';
    right.scene.visible = !!rig && side === 'Right';
    if (!rig || pose.landmarks.length < 21) {
      tmp.hasSmoothed = false;
      debugPositions.handPinch = null;
      return;
    }

    // --- Landmarks -> scene space (mirrored, undistorted, relative to the anchor point) ---
    const lm = pose.landmarks;
    const area = playAreaFor(size.width, size.height);
    const unit = area.height * 1.4; // world units per image height (same gain as the trackers)
    const a = tmp.anchorImg;
    if (anchor === 'pinch') a.set((lm[4].x + lm[8].x) / 2, (lm[4].y + lm[8].y) / 2, (lm[4].z + lm[8].z) / 2);
    else a.set((lm[0].x + lm[5].x + lm[17].x) / 3, (lm[0].y + lm[5].y + lm[17].y) / 3, (lm[0].z + lm[5].z + lm[17].z) / 3);

    const anchorX = pinchPoint ? pinchPoint.x : MathUtils.clamp((0.5 - a.x) * area.width * 1.4, -clampX, clampX);
    const anchorY = pinchPoint ? pinchPoint.y : MathUtils.clamp((0.5 - a.y) * area.height * 1.4, clampY[0], clampY[1]);
    const k = 1 - Math.pow(0.55, Math.min(delta, 0.25) * 60); // smoothing against jitter
    for (let i = 0; i < 21; i++) {
      // Relative to the anchor point (only the hand's shape is smoothed here; its position comes
      // from the shared pinch point, so it is not smoothed twice)
      tmp.pts[i].set(
        -(lm[i].x - a.x) * pose.aspect * unit,
        -(lm[i].y - a.y) * unit,
        (lm[i].z - a.z) * pose.aspect * unit, // depth flipped: seen from the player's side
      );
      if (tmp.hasSmoothed) tmp.smoothed[i].lerp(tmp.pts[i], k);
      else tmp.smoothed[i].copy(tmp.pts[i]);
    }
    tmp.hasSmoothed = true;
    const P = tmp.smoothed;

    // --- Palm: orientation and size ---
    if (!palmBasis(P[0], P[5], P[9], P[17], tmp.q)) {
      left.scene.visible = right.scene.visible = false;
      return;
    }
    tmp.palm.copy(tmp.q).multiply(rig.restPalmInv);

    const restWrist = rig.restPos['wrist'];
    const placeRigid = (name: string) => {
      const bone = rig.bones[name];
      bone.position.copy(rig.restPos[name]).sub(restWrist).applyQuaternion(tmp.palm).add(restWrist);
      bone.quaternion.copy(tmp.palm).multiply(rig.restQuat[name]);
    };
    PALM_JOINTS.forEach(placeRigid);

    // --- Fingers: aim each bone along the measured direction, keep the model's bone lengths ---
    for (const chain of CHAINS) {
      placeRigid(chain.joints[0]);
      for (let s = 0; s < 3; s++) {
        const joint = chain.joints[s];
        const next = chain.joints[s + 1];
        const bone = rig.bones[joint];
        tmp.restDir.subVectors(rig.restPos[next], rig.restPos[joint]);
        const length = tmp.restDir.length();
        tmp.restDir.normalize().applyQuaternion(tmp.palm); // where the bone points with a flat hand
        tmp.dir.subVectors(P[chain.lm[s + 1]], P[chain.lm[s]]);
        if (tmp.dir.lengthSq() < 1e-10) tmp.dir.copy(tmp.restDir);
        else tmp.dir.normalize();

        tmp.align.setFromUnitVectors(tmp.restDir, tmp.dir);
        bone.quaternion.copy(tmp.align).multiply(tmp.palm).multiply(rig.restQuat[joint]);
        const nextBone = rig.bones[next];
        nextBone.position.copy(bone.position).addScaledVector(tmp.dir, length);
        if (s === 2) nextBone.quaternion.copy(tmp.align).multiply(tmp.palm).multiply(rig.restQuat[next]);
      }
    }

    // --- Place the whole hand so its pinch point (or palm) sits exactly on the tracked point ---
    const b = rig.bones;
    if (anchor === 'pinch') tmp.pos.addVectors(b['thumb-tip'].position, b['index-finger-tip'].position).multiplyScalar(0.5);
    else tmp.pos.copy(b['wrist'].position).add(b['index-finger-phalanx-proximal'].position).add(b['pinky-finger-phalanx-proximal'].position).divideScalar(3);
    group.scale.setScalar(HAND_SCALE);
    group.position.set(anchorX, anchorY, z).addScaledVector(tmp.pos, -HAND_SCALE);
    debugPositions.handPinch = [group.position.x + tmp.pos.x * HAND_SCALE, group.position.y + tmp.pos.y * HAND_SCALE];
  });

  return (
    <group ref={groupRef} dispose={null}>
      <primitive object={left.scene} visible={false} />
      <primitive object={right.scene} visible={false} />
    </group>
  );
};
