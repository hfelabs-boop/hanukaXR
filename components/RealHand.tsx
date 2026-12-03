import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  Quaternion,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
} from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { debugPositions, getSmoothedPinch, handPoseStore, handStore, HandPose } from './tracking';
import { playAreaFor } from './layout';

// =========================================================================================
// A realistic 3D hand that mirrors the player's hand: a sculpted, rigged hand model (the
// Babylon.js hand mesh, CC BY 4.0, public/models/hand-*.glb) posed every frame from the hand
// model the camera tracks (MediaPipe's 21 landmarks).
//
// Posing (no twisted fingers):
//   - the palm is rigid; its position, direction and size come from the wrist and knuckles
//   - every finger bone only SWINGS from where the bone before it points to the measured
//     direction of that finger segment - it never rolls around its own axis
//   - the model's own bone lengths are kept, so the hand never stretches; a small correction
//     then brings the thumb and index fingertips exactly as far apart as the player's are,
//     so a pinch is a pinch (and they rest on the sides of the held Shamash)
//
// First-person view: shown the way you see your own hand - the camera's view mirrored
// left-right AND flipped in depth (the two flips cancel out, so it is your actual hand).
// Size is fixed in scene units, so the hand stays in proportion to the candles.
// =========================================================================================

const MODEL_URL = {
  Left: `${import.meta.env.BASE_URL}models/hand-left.glb`,
  Right: `${import.meta.env.BASE_URL}models/hand-right.glb`,
};
useGLTF.preload(MODEL_URL.Left);
useGLTF.preload(MODEL_URL.Right);

// Scene units per metre (a Hanukkah candle of ~10 cm is 0.8 units tall in this scene)
const HAND_SCALE = 8;
// Wrist -> middle knuckle of an adult hand is about 9 cm
const PALM_LENGTH = 0.09 * HAND_SCALE;
// Depth from a single camera is rough; it is damped so the hand does not look warped
const DEPTH_WEIGHT = 0.6;
// Thickness of the held Shamash: while pinching, the fingertips rest on its sides
const HELD_GAP = 0.19;
// Fingertip distance (scene units) below which the fingertip correction is fully applied
const PINCH_NEAR = 0.45;
const PINCH_FAR = 1.0;

/**
 * The hand is the player's own hand, so it is always in front of the menorah: it is drawn
 * last (after the flames), right after the depth buffer is cleared, so nothing in the scene
 * can hide it while its fingers still hide each other correctly.
 */
const HAND_RENDER_ORDER = 1000;
const depthClearGeometry = new BufferGeometry();
depthClearGeometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
const depthClearMaterial = new MeshBasicMaterial({ colorWrite: false, depthTest: false, depthWrite: false, transparent: true });
// WebGL ignores a depth clear while depth writes are off, which depends on what was drawn just
// before (e.g. a flame): switch them on first.
const clearDepth = (renderer: WebGLRenderer) => {
  renderer.state.buffers.depth.setMask(true);
  renderer.clearDepth();
};

// Finger chains: the bones that move, from the palm outwards, ending with the fingertip, and
// the tracked landmark at each of them.
const CHAINS: { bones: string[]; landmarks: number[] }[] = [
  { bones: ['thumb_metacarpal', 'thumb_proxPhalanx', 'thumb_distPhalanx', 'thumb_tip'], landmarks: [1, 2, 3, 4] },
  { bones: ['index_proxPhalanx', 'index_intPhalanx', 'index_distPhalanx', 'index_tip'], landmarks: [5, 6, 7, 8] },
  { bones: ['middle_proxPhalanx', 'middle_intPhalanx', 'middle_distPhalanx', 'middle_tip'], landmarks: [9, 10, 11, 12] },
  { bones: ['ring_proxPhalanx', 'ring_intPhalanx', 'ring_distPhalanx', 'ring_tip'], landmarks: [13, 14, 15, 16] },
  { bones: ['little_proxPhalanx', 'little_intPhalanx', 'little_distPhalanx', 'little_tip'], landmarks: [17, 18, 19, 20] },
];
const THUMB = 0;
const INDEX = 1;

type Side = 'Left' | 'Right';

// Fingernails (the model has none): a flattened dome on the back of each fingertip, attached
// to the last finger bone. Half-width of the fingertip in metres, thumb first.
const NAIL_RADIUS = [0.0088, 0.0068, 0.0072, 0.0068, 0.0058];
const nailGeometry = new SphereGeometry(1, 20, 12);
// How far above the bone the nail sits, in fingertip half-widths
const NAIL_LIFT = 0.86;

interface Chain {
  bones: Bone[];
  restPos: Vector3[]; // model space (all bones are children of the root bone)
  restQuat: Quaternion[];
  restDir: Vector3[]; // direction of each of the 3 segments at rest
  length: number[];
  // per frame
  delta: Quaternion[]; // rotation of each segment away from rest
  pos: Vector3[]; // the 4 joints
}

interface Rig {
  object: Object3D;
  root: Bone;
  chains: Chain[];
  /** rest palm frame (columns: towards the index side, along the hand, out of the palm), inverted */
  restFrameInverse: Matrix4;
  palmLength: number;
}

const frameFrom = (out: Matrix4, wrist: Vector3, middle: Vector3, index: Vector3, little: Vector3, x: Vector3, y: Vector3, z: Vector3) => {
  y.subVectors(middle, wrist).normalize();
  x.subVectors(index, little);
  x.addScaledVector(y, -x.dot(y)).normalize();
  z.crossVectors(x, y);
  return out.makeBasis(x, y, z);
};

const buildRig = (scene: Object3D, side: Side, material: MeshPhysicalMaterial, nailMaterial: MeshPhysicalMaterial, onTop: boolean): Rig => {
  const object = cloneSkinned(scene);
  const suffix = side === 'Right' ? '_R' : '_L';
  const bone = (name: string) => object.getObjectByName(name + suffix) as Bone;
  object.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.material = material;
    mesh.frustumCulled = false; // the bones move it far from its rest bounds
    mesh.castShadow = true;
    if (onTop) mesh.renderOrder = HAND_RENDER_ORDER;
  });
  const chains: Chain[] = CHAINS.map((c) => {
    const bones = c.bones.map(bone);
    const restPos = bones.map((b) => b.position.clone());
    return {
      bones,
      restPos,
      restQuat: bones.map((b) => b.quaternion.clone()),
      restDir: [0, 1, 2].map((k) => restPos[k + 1].clone().sub(restPos[k]).normalize()),
      length: [0, 1, 2].map((k) => restPos[k + 1].distanceTo(restPos[k])),
      delta: [new Quaternion(), new Quaternion(), new Quaternion()],
      pos: [new Vector3(), new Vector3(), new Vector3(), new Vector3()],
    };
  });
  // Nails: placed in model space at rest, then handed to the last finger bone
  object.updateMatrixWorld(true);
  const dir = new Vector3();
  const dorsal = new Vector3();
  const side3 = new Vector3();
  const basis = new Matrix4();
  chains.forEach((chain, i) => {
    const radius = NAIL_RADIUS[i];
    dir.copy(chain.restDir[2]);
    // back of the hand: away from where the relaxed fingers curl to (the palm side is +z)
    dorsal.set(0, 0, -1);
    if (i === THUMB) dorsal.set(side === 'Right' ? 0.75 : -0.75, -0.2, -0.6); // the thumb is turned to the side
    dorsal.addScaledVector(dir, -dorsal.dot(dir)).normalize();
    side3.crossVectors(dir, dorsal);
    const nail = new Mesh(nailGeometry, nailMaterial);
    basis.makeBasis(side3, dir, dorsal);
    nail.quaternion.setFromRotationMatrix(basis);
    nail.scale.set(radius * 0.74, radius * (i === THUMB ? 1.2 : 1.1), radius * 0.2);
    nail.position.copy(chain.restPos[2]).lerp(chain.restPos[3], 0.6).addScaledVector(dorsal, radius * NAIL_LIFT);
    if (onTop) nail.renderOrder = HAND_RENDER_ORDER;
    object.add(nail);
    chain.bones[2].attach(nail); // keeps its place, now following the bone
  });

  const wrist = bone('wrist').position;
  const middle = chains[2].restPos[0];
  const restFrameInverse = frameFrom(new Matrix4(), wrist, middle, chains[1].restPos[0], chains[4].restPos[0], new Vector3(), new Vector3(), new Vector3()).invert();
  return { object, root: bone('root'), chains, restFrameInverse, palmLength: middle.distanceTo(wrist) };
};

interface RealHandProps {
  /** Which point of the hand is pinned to the tracked position: the pinch point or the palm */
  anchor: 'pinch' | 'palm';
  /** Same clamps as the tracker driving the game object, so hand and object stay together */
  clampX?: number;
  clampY?: [number, number];
  /** Depth of the anchor point in the scene */
  z?: number;
  /** Hide the hand (e.g. once the game is over, or turned off in the settings) */
  hidden?: boolean;
  /** Pose source instead of the camera (e.g. the animated hand of the pinch tutorial) */
  pose?: (time: number) => HandPose;
  /** Fixed scene position of the anchor point (instead of following the tracked hand) */
  at?: [number, number, number];
}

export const RealHand: React.FC<RealHandProps> = ({ anchor, clampX = 5, clampY = [-1, 4], z = 0.3, hidden = false, pose: poseSource, at }) => {
  // The game's hand (tracked by the camera) vs. a hand shown on its own (tutorial)
  const live = !poseSource;
  const size = useThree((state) => state.size);
  const groupRef = useRef<Group>(null);
  const left = useGLTF(MODEL_URL.Left);
  const right = useGLTF(MODEL_URL.Right);

  const skin = useMemo(
    () =>
      new MeshPhysicalMaterial({
        color: '#e3aa8e',
        roughness: 0.52,
        metalness: 0,
        sheen: 0.6,
        sheenColor: '#ffb4a0',
        sheenRoughness: 0.45,
        clearcoat: 0.05,
        clearcoatRoughness: 0.55,
        envMapIntensity: 0.6,
        emissive: '#3a160c', // fakes light scattering under the skin
        emissiveIntensity: 0.28,
        transparent: live, // drawn in the last pass, see HAND_RENDER_ORDER (opacity stays 1)
      }),
    [live],
  );
  const nailMaterial = useMemo(
    () =>
      new MeshPhysicalMaterial({
        color: '#f0c3b5',
        roughness: 0.28,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12,
        sheen: 0.4,
        sheenColor: '#ffe2d8',
        envMapIntensity: 0.7,
        emissive: '#3a160c',
        emissiveIntensity: 0.2,
        transparent: live,
      }),
    [live],
  );
  const rigs = useMemo<Record<Side, Rig>>(
    () => ({
      Left: buildRig(left.scene, 'Left', skin, nailMaterial, live),
      Right: buildRig(right.scene, 'Right', skin, nailMaterial, live),
    }),
    [left, right, skin, nailMaterial, live],
  );
  useEffect(
    () => () => {
      skin.dispose();
      nailMaterial.dispose();
    },
    [skin, nailMaterial],
  );

  // Scratch objects (no allocations in the render loop)
  const tmp = useMemo(
    () => ({
      raw: Array.from({ length: 21 }, () => new Vector3()),
      pts: Array.from({ length: 21 }, () => new Vector3()),
      local: Array.from({ length: 21 }, () => new Vector3()),
      hasSmoothed: false,
      anchorImg: new Vector3(),
      mid: new Vector3(),
      x: new Vector3(),
      y: new Vector3(),
      z: new Vector3(),
      a: new Vector3(),
      b: new Vector3(),
      gap: new Vector3(),
      targetThumb: new Vector3(),
      targetIndex: new Vector3(),
      frame: new Matrix4(),
      palm: new Quaternion(),
      palmInverse: new Quaternion(),
      q: new Quaternion(),
    }),
    [],
  );

  useFrame((state, delta) => {
    const group = groupRef.current;
    if (!group) return;
    const pose = poseSource ? poseSource(state.clock.elapsedTime) : handPoseStore.current;
    // Pinch anchor: the exact smoothed point the held Shamash uses (shared per frame)
    const pinchPoint = live && anchor === 'pinch' ? getSmoothedPinch(state.clock.elapsedTime, delta) : null;
    if (hidden || !pose.present || pose.landmarks.length < 21 || (live && anchor === 'pinch' && !pinchPoint)) {
      group.visible = false;
      tmp.hasSmoothed = false;
      if (live) debugPositions.handPinch = null;
      return;
    }

    // --- Landmarks -> scene space, relative to the anchor point ---
    const lm = pose.landmarks;
    const area = playAreaFor(size.width, size.height);
    const an = tmp.anchorImg;
    if (anchor === 'pinch') an.set((lm[4].x + lm[8].x) / 2, (lm[4].y + lm[8].y) / 2, (lm[4].z + lm[8].z) / 2);
    else an.set((lm[0].x + lm[5].x + lm[17].x) / 3, (lm[0].y + lm[5].y + lm[17].y) / 3, (lm[0].z + lm[5].z + lm[17].z) / 3);
    const anchorX = at ? at[0] : pinchPoint ? pinchPoint.x : MathUtils.clamp((0.5 - an.x) * area.width * 1.4, -clampX, clampX);
    const anchorY = at ? at[1] : pinchPoint ? pinchPoint.y : MathUtils.clamp((0.5 - an.y) * area.height * 1.4, clampY[0], clampY[1]);
    const anchorZ = at ? at[2] : z;

    // Image -> hand shape (mirrored on X, depth flipped = first person)
    for (let i = 0; i < 21; i++) {
      tmp.raw[i].set(-(lm[i].x - an.x) * pose.aspect, -(lm[i].y - an.y), (lm[i].z - an.z) * pose.aspect * DEPTH_WEIGHT);
    }
    // Fixed real-world size: scale so the palm has an adult length in scene units
    const palmLen = tmp.raw[0].distanceTo(tmp.raw[9]);
    if (palmLen < 1e-5) {
      group.visible = false;
      return;
    }
    const s = PALM_LENGTH / palmLen;
    const k = live ? 1 - Math.pow(0.5, Math.min(delta, 0.25) * 60) : 1; // smoothing against jitter
    for (let i = 0; i < 21; i++) {
      tmp.raw[i].multiplyScalar(s);
      if (tmp.hasSmoothed) tmp.pts[i].lerp(tmp.raw[i], k);
      else tmp.pts[i].copy(tmp.raw[i]);
    }
    tmp.hasSmoothed = true;
    const P = tmp.pts;

    // --- Which hand, and its model ---
    const side: Side = pose.label === 'Left' ? 'Right' : 'Left'; // see the first-person note
    const rig = rigs[side];
    rigs.Left.object.visible = side === 'Left';
    rigs.Right.object.visible = side === 'Right';

    // --- Palm: rigid, from the wrist and the knuckles ---
    frameFrom(tmp.frame, P[0], P[9], P[5], P[17], tmp.x, tmp.y, tmp.z).multiply(rig.restFrameInverse);
    tmp.palm.setFromRotationMatrix(tmp.frame);
    tmp.palmInverse.copy(tmp.palm).invert();
    const scale = PALM_LENGTH / rig.palmLength;
    rig.root.position.copy(P[0]);
    rig.root.quaternion.copy(tmp.palm);
    rig.root.scale.setScalar(scale);
    // the tracked points in the model's own space (palm at rest)
    for (let i = 0; i < 21; i++) tmp.local[i].subVectors(P[i], P[0]).applyQuaternion(tmp.palmInverse).divideScalar(scale);
    const L = tmp.local;

    // --- Fingers: each segment swings from where the previous one points to its measured direction ---
    rig.chains.forEach((chain, ci) => {
      const marks = CHAINS[ci].landmarks;
      chain.pos[0].copy(chain.restPos[0]);
      for (let j = 0; j < 3; j++) {
        const d = chain.delta[j];
        if (j === 0) d.identity();
        else d.copy(chain.delta[j - 1]);
        tmp.a.copy(chain.restDir[j]).applyQuaternion(d); // where it would point without bending here
        tmp.b.subVectors(L[marks[j + 1]], L[marks[j]]);
        if (tmp.b.lengthSq() > 1e-12) {
          tmp.b.normalize();
          d.premultiply(tmp.q.setFromUnitVectors(tmp.a, tmp.b));
        } else {
          tmp.b.copy(tmp.a);
        }
        chain.pos[j + 1].copy(chain.pos[j]).addScaledVector(tmp.b, chain.length[j]);
      }
    });

    // --- Thumb and index fingertips: as far apart as the player's (the model's proportions
    // differ a little from any real hand). While the Shamash is held they rest on its sides.
    const thumb = rig.chains[THUMB];
    const index = rig.chains[INDEX];
    tmp.gap.subVectors(L[8], L[4]);
    let gapLen = tmp.gap.length() * scale; // scene units
    const weight = 1 - MathUtils.smoothstep(gapLen, PINCH_NEAR, PINCH_FAR);
    if (weight > 0.001) {
      if (live && handStore.current.isPinching && gapLen < HELD_GAP) {
        if (gapLen < 1e-4) tmp.gap.subVectors(index.pos[3], thumb.pos[3]);
        tmp.gap.setLength(HELD_GAP / scale);
        gapLen = HELD_GAP;
      }
      // error between the wanted and the model's fingertip offset, shared between both fingers
      tmp.a.subVectors(index.pos[3], thumb.pos[3]).sub(tmp.gap).multiplyScalar(0.5 * weight);
      tmp.targetThumb.copy(thumb.pos[3]).add(tmp.a);
      tmp.targetIndex.copy(index.pos[3]).sub(tmp.a);
      reach(thumb, tmp.targetThumb, tmp);
      reach(index, tmp.targetIndex, tmp);
    }

    // --- Write the bones ---
    rig.chains.forEach((chain) => {
      for (let j = 0; j < 4; j++) {
        const b = chain.bones[j];
        b.position.copy(chain.pos[j]);
        b.quaternion.copy(chain.delta[Math.min(j, 2)]).multiply(chain.restQuat[j]);
      }
    });

    // --- Place the hand so its pinch point (or palm) sits exactly on the tracked point ---
    if (anchor === 'pinch') tmp.mid.addVectors(thumb.pos[3], index.pos[3]).multiplyScalar(0.5);
    else tmp.mid.copy(rig.chains[1].restPos[0]).add(rig.chains[4].restPos[0]).multiplyScalar(1 / 3);
    tmp.mid.multiplyScalar(scale).applyQuaternion(tmp.palm).add(P[0]); // model -> hand space
    group.position.set(anchorX - tmp.mid.x, anchorY - tmp.mid.y, anchorZ - tmp.mid.z);
    group.visible = true;
    if (live) debugPositions.handPinch = [group.position.x + tmp.mid.x, group.position.y + tmp.mid.y];
  });

  return (
    <group ref={groupRef} visible={false} dispose={null}>
      {/* Clears the depth buffer just before the hand is drawn (only while the hand is shown) */}
      {live && (
        <mesh
          geometry={depthClearGeometry}
          material={depthClearMaterial}
          renderOrder={HAND_RENDER_ORDER - 1}
          frustumCulled={false}
          onBeforeRender={clearDepth as any}
        />
      )}
      <primitive object={rigs.Left.object} />
      <primitive object={rigs.Right.object} />
    </group>
  );
};

/**
 * Bends a finger a little more (or less) so its tip reaches `target` (cyclic coordinate
 * descent over its three joints, a few passes - the corrections are small).
 */
const reach = (chain: Chain, target: Vector3, tmp: { a: Vector3; b: Vector3; q: Quaternion }) => {
  for (let pass = 0; pass < 4; pass++) {
    for (let j = 2; j >= 0; j--) {
      tmp.a.subVectors(chain.pos[3], chain.pos[j]);
      tmp.b.subVectors(target, chain.pos[j]);
      if (tmp.a.lengthSq() < 1e-12 || tmp.b.lengthSq() < 1e-12) continue;
      tmp.q.setFromUnitVectors(tmp.a.normalize(), tmp.b.normalize());
      for (let m = j; m < 3; m++) {
        chain.delta[m].premultiply(tmp.q);
        tmp.a.copy(chain.restDir[m]).applyQuaternion(chain.delta[m]);
        chain.pos[m + 1].copy(chain.pos[m]).addScaledVector(tmp.a, chain.length[m]);
      }
    }
  }
};
