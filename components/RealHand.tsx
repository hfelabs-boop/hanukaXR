import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  MathUtils,
  MeshPhysicalMaterial,
  Object3D,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { debugPositions, getSmoothedPinch, handPoseStore } from './tracking';
import { playAreaFor } from './layout';

// =========================================================================================
// A 3D hand that mirrors the player's hand, drawn DIRECTLY from the hand model the camera
// tracks (MediaPipe's 21 landmarks): rounded, tapered fingers between the tracked joints, a
// solid palm between the wrist and the knuckles. Nothing is re-targeted onto a foreign
// skeleton, so the fingers always bend exactly like the player's.
//
// First-person view: shown the way you see your own hand - the camera's view mirrored
// left-right AND flipped in depth (the two flips cancel out, so it is your actual hand).
//
// Size is fixed in scene units (not taken from how big the hand looks to the camera) so the
// hand stays in proportion to the candle and the menorah.
// =========================================================================================

// Scene units per metre (a Hanukkah candle of ~10 cm is 0.8 units tall in this scene)
const HAND_SCALE = 8;
// Wrist -> middle knuckle of an adult hand is about 9 cm
const PALM_LENGTH = 0.09 * HAND_SCALE;
// Depth from a single camera is rough; it is damped so the hand does not look warped
const DEPTH_WEIGHT = 0.6;

// Finger bones as [from, to, radius at "from", radius at "to"] (metres, before HAND_SCALE)
const FINGER_BONES: [number, number, number, number][] = [
  // thumb
  [1, 2, 0.0115, 0.0105], [2, 3, 0.0105, 0.0098], [3, 4, 0.0098, 0.0088],
  // index
  [5, 6, 0.0098, 0.0092], [6, 7, 0.0092, 0.0085], [7, 8, 0.0085, 0.0078],
  // middle
  [9, 10, 0.0102, 0.0095], [10, 11, 0.0095, 0.0087], [11, 12, 0.0087, 0.0079],
  // ring
  [13, 14, 0.0095, 0.0089], [14, 15, 0.0089, 0.0082], [15, 16, 0.0082, 0.0075],
  // pinky
  [17, 18, 0.0085, 0.0079], [18, 19, 0.0079, 0.0072], [19, 20, 0.0072, 0.0066],
];
// Rim of the palm (rounded edges around the palm plate)
const PALM_RIM: [number, number, number, number][] = [
  [0, 1, 0.016, 0.0125], [0, 17, 0.015, 0.011], [5, 9, 0.0105, 0.0105], [9, 13, 0.0105, 0.0098],
  [13, 17, 0.0098, 0.0092], [1, 5, 0.0105, 0.0098],
];
const BONES = [...FINGER_BONES, ...PALM_RIM];
// Every bone in the tables tapers by about this much from one end to the other
const BONE_TAPER = 0.92;

// Joint spheres (rounded knuckles / fingertips): exactly as thick as the thickest bone end
// meeting there, so fingers flow smoothly through the joints without rings
const JOINTS: [number, number][] = Array.from({ length: 21 }, (_, joint) => {
  let r = 0;
  for (const [i, j, ra] of BONES) {
    if (i === joint) r = Math.max(r, ra);
    if (j === joint) r = Math.max(r, ra * BONE_TAPER);
  }
  return [joint, r] as [number, number];
});



// Palm: a soft "pillow" surface spanning the wrist and the four knuckles, built from a grid
// (front and back sheets that meet at the rim, where rounded rim bones cover the edge).
const GRID_U = 9; // across the palm (index side -> little-finger side)
const GRID_V = 8; // along the palm (wrist -> knuckles)
const PALM_HALF_THICKNESS = 0.0125; // metres, in the middle of the palm

const createPalmGeometry = () => {
  const geometry = new BufferGeometry();
  const perSheet = GRID_U * GRID_V;
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(perSheet * 2 * 3), 3));
  const index: number[] = [];
  for (let sheet = 0; sheet < 2; sheet++) {
    const o = sheet * perSheet;
    for (let v = 0; v < GRID_V - 1; v++) {
      for (let u = 0; u < GRID_U - 1; u++) {
        const i0 = o + v * GRID_U + u;
        const i1 = i0 + 1;
        const i2 = i0 + GRID_U;
        const i3 = i2 + 1;
        if (sheet === 0) index.push(i0, i2, i1, i1, i2, i3);
        else index.push(i0, i1, i2, i1, i3, i2);
      }
    }
  }
  geometry.setIndex(index);
  return geometry;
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
  const groupRef = useRef<Group>(null);
  const bonesRef = useRef<InstancedMesh>(null);
  const jointsRef = useRef<InstancedMesh>(null);

  const skin = useMemo(
    () =>
      new MeshPhysicalMaterial({
        color: '#e3ab8a',
        roughness: 0.55,
        metalness: 0,
        sheen: 0.7,
        sheenColor: '#ff9a82',
        sheenRoughness: 0.5,
        clearcoat: 0.08,
        clearcoatRoughness: 0.6,
        envMapIntensity: 0.55,
        emissive: '#4a1f12', // fakes light scattering under the skin
        emissiveIntensity: 0.35,
      }),
    [],
  );
  const geometries = useMemo(
    () => ({
      // tapers towards the far joint; scaled per bone so each end meets its joint sphere
      bone: new CylinderGeometry(BONE_TAPER, 1, 1, 20, 1, true),
      joint: new SphereGeometry(1, 18, 14),
      palm: createPalmGeometry(),
    }),
    [],
  );
  // The palm plate is seen from both sides (palm or back of the hand towards the viewer)
  const palmSkin = useMemo(() => {
    const m = skin.clone();
    m.side = DoubleSide;
    return m;
  }, [skin]);
  useEffect(
    () => () => {
      skin.dispose();
      palmSkin.dispose();
      geometries.bone.dispose();
      geometries.joint.dispose();
      geometries.palm.dispose();
    },
    [skin, palmSkin, geometries],
  );

  // Scratch objects (no allocations in the render loop)
  const tmp = useMemo(
    () => ({
      raw: Array.from({ length: 21 }, () => new Vector3()),
      pts: Array.from({ length: 21 }, () => new Vector3()),
      hasSmoothed: false,
      anchorImg: new Vector3(),
      mid: new Vector3(),
      dir: new Vector3(),
      normal: new Vector3(),
      centre: new Vector3(),
      a: new Vector3(),
      b: new Vector3(),
      q: new Quaternion(),
      dummy: new Object3D(),
    }),
    [],
  );
  const UP = useMemo(() => new Vector3(0, 1, 0), []);

  useFrame((state, delta) => {
    const group = groupRef.current;
    const bones = bonesRef.current;
    const joints = jointsRef.current;
    if (!group || !bones || !joints) return;
    const pose = handPoseStore.current;
    // Pinch anchor: the exact smoothed point the held Shamash uses (shared per frame)
    const pinchPoint = anchor === 'pinch' ? getSmoothedPinch(state.clock.elapsedTime, delta) : null;
    if (hidden || !pose.present || pose.landmarks.length < 21 || (anchor === 'pinch' && !pinchPoint)) {
      group.visible = false;
      tmp.hasSmoothed = false;
      debugPositions.handPinch = null;
      return;
    }

    // --- Landmarks -> scene space, relative to the anchor point ---
    const lm = pose.landmarks;
    const area = playAreaFor(size.width, size.height);
    const a = tmp.anchorImg;
    if (anchor === 'pinch') a.set((lm[4].x + lm[8].x) / 2, (lm[4].y + lm[8].y) / 2, (lm[4].z + lm[8].z) / 2);
    else a.set((lm[0].x + lm[5].x + lm[17].x) / 3, (lm[0].y + lm[5].y + lm[17].y) / 3, (lm[0].z + lm[5].z + lm[17].z) / 3);
    const anchorX = pinchPoint ? pinchPoint.x : MathUtils.clamp((0.5 - a.x) * area.width * 1.4, -clampX, clampX);
    const anchorY = pinchPoint ? pinchPoint.y : MathUtils.clamp((0.5 - a.y) * area.height * 1.4, clampY[0], clampY[1]);

    // Image -> metric-free hand shape (mirrored on X, depth flipped = first person)
    for (let i = 0; i < 21; i++) {
      tmp.raw[i].set(-(lm[i].x - a.x) * pose.aspect, -(lm[i].y - a.y), (lm[i].z - a.z) * pose.aspect * DEPTH_WEIGHT);
    }
    // Fixed real-world size: scale so the palm has an adult length in scene units
    const palm = tmp.raw[0].distanceTo(tmp.raw[9]);
    if (palm < 1e-5) {
      group.visible = false;
      return;
    }
    const s = PALM_LENGTH / palm;
    const k = 1 - Math.pow(0.5, Math.min(delta, 0.25) * 60); // smoothing against jitter
    for (let i = 0; i < 21; i++) {
      tmp.raw[i].multiplyScalar(s);
      if (tmp.hasSmoothed) tmp.pts[i].lerp(tmp.raw[i], k);
      else tmp.pts[i].copy(tmp.raw[i]);
    }
    tmp.hasSmoothed = true;
    const P = tmp.pts;

    // --- Bones: tapered cylinders between joints ---
    const d = tmp.dummy;
    BONES.forEach(([i, j, ra, rb], n) => {
      tmp.dir.subVectors(P[j], P[i]);
      const len = tmp.dir.length();
      d.position.addVectors(P[i], P[j]).multiplyScalar(0.5);
      if (len > 1e-6) d.quaternion.setFromUnitVectors(UP, tmp.dir.multiplyScalar(1 / len));
      const r = ra * HAND_SCALE;
      d.scale.set(r, len, r);
      d.updateMatrix();
      bones.setMatrixAt(n, d.matrix);
    });
    bones.instanceMatrix.needsUpdate = true;

    // --- Joints: spheres (knuckles, fingertips) ---
    d.quaternion.identity();
    JOINTS.forEach(([i, r], n) => {
      d.position.copy(P[i]);
      d.scale.setScalar(r * HAND_SCALE);
      d.updateMatrix();
      joints.setMatrixAt(n, d.matrix);
    });
    joints.instanceMatrix.needsUpdate = true;

    // --- Palm plate ---
    const posAttr = geometries.palm.getAttribute('position') as BufferAttribute;
    tmp.a.subVectors(P[5], P[0]);
    tmp.b.subVectors(P[17], P[0]);
    tmp.normal.crossVectors(tmp.a, tmp.b).normalize();
    // Wrist edge: narrower than the knuckles, centred on the wrist
    tmp.b.subVectors(P[17], P[5]).multiplyScalar(0.3);
    const knuckles = [P[5], P[9], P[13], P[17]];
    const perSheet = GRID_U * GRID_V;
    for (let v = 0; v < GRID_V; v++) {
      const tv = v / (GRID_V - 1);
      for (let u = 0; u < GRID_U; u++) {
        const tu = u / (GRID_U - 1);
        // top edge: through the four knuckles
        const seg = Math.min(2, Math.floor(tu * 3));
        const f = tu * 3 - seg;
        tmp.a.copy(knuckles[seg]).lerp(knuckles[seg + 1], f);
        // bottom edge: across the wrist
        tmp.mid.copy(P[0]).addScaledVector(tmp.b, (tu - 0.5) * 2);
        tmp.centre.copy(tmp.mid).lerp(tmp.a, tv);
        // pillow: thickest in the middle, meeting at the rim
        const puff = Math.sqrt(Math.max(0, Math.sin(Math.PI * tu) * Math.sin(Math.PI * Math.min(1, tv * 1.15 + 0.05))));
        const h = PALM_HALF_THICKNESS * HAND_SCALE * (0.25 + 0.75 * puff);
        const i = v * GRID_U + u;
        posAttr.setXYZ(i, tmp.centre.x + tmp.normal.x * h, tmp.centre.y + tmp.normal.y * h, tmp.centre.z + tmp.normal.z * h);
        posAttr.setXYZ(perSheet + i, tmp.centre.x - tmp.normal.x * h, tmp.centre.y - tmp.normal.y * h, tmp.centre.z - tmp.normal.z * h);
      }
    }
    posAttr.needsUpdate = true;
    geometries.palm.computeVertexNormals();
    geometries.palm.computeBoundingSphere();

    // --- Place the hand so its pinch point (or palm) sits exactly on the tracked point ---
    if (anchor === 'pinch') tmp.mid.addVectors(P[4], P[8]).multiplyScalar(0.5);
    else tmp.mid.copy(P[0]).add(P[5]).add(P[17]).divideScalar(3);
    group.position.set(anchorX - tmp.mid.x, anchorY - tmp.mid.y, z - tmp.mid.z);
    group.visible = true;
    debugPositions.handPinch = [group.position.x + tmp.mid.x, group.position.y + tmp.mid.y];
  });

  return (
    <group ref={groupRef} visible={false} dispose={null}>
      <instancedMesh ref={bonesRef} args={[geometries.bone, skin, BONES.length]} frustumCulled={false} castShadow />
      <instancedMesh ref={jointsRef} args={[geometries.joint, skin, JOINTS.length]} frustumCulled={false} castShadow />
      <mesh geometry={geometries.palm} material={palmSkin} frustumCulled={false} castShadow />
    </group>
  );
};
