import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  MeshPhysicalMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { Float32BufferAttribute, MeshBasicMaterial, WebGLRenderer } from 'three';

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
import { debugPositions, getSmoothedPinch, handPoseStore, HandPose } from './tracking';
import { playAreaFor } from './layout';

// =========================================================================================
// A natural-looking 3D hand that mirrors the player's hand, built every frame directly from
// the hand model the camera tracks (MediaPipe's 21 landmarks):
//   - each finger is ONE continuous skin surface swept along a smooth curve through the
//     tracked joints (no segments or seams), tapering to a rounded fingertip with a nail
//   - a soft palm with rounded edges, a fleshy thumb base and the start of the wrist
//   - skin shading with a little extra redness at the fingertips and knuckles
// Nothing is re-targeted onto a foreign skeleton, so it always bends exactly like the
// player's hand.
//
// First-person view: shown the way you see your own hand - the camera's view mirrored
// left-right AND flipped in depth (the two flips cancel out, so it is your actual hand).
// Size is fixed in scene units, so the hand stays in proportion to the candles.
// =========================================================================================

// Scene units per metre (a Hanukkah candle of ~10 cm is 0.8 units tall in this scene)
const HAND_SCALE = 8;
// Wrist -> middle knuckle of an adult hand is about 9 cm
const PALM_LENGTH = 0.09 * HAND_SCALE;
// Depth from a single camera is rough; it is damped so the hand does not look warped
const DEPTH_WEIGHT = 0.6;
const m = (metres: number) => metres * HAND_SCALE;

const RING = 18; // vertices around each tube
const SAMPLES_PER_SEGMENT = 6;
const CAP_RINGS = 5;

interface FingerDef {
  /** landmark indices from the base (inside the palm) to the tip */
  joints: number[];
  /** radius (metres) at each joint */
  radii: number[];
  /** where the tube starts: blended from the first joint towards this landmark (into the palm) */
  baseTowards: number;
  baseBlend: number;
}

const FINGERS: FingerDef[] = [
  // thumb: starts low in the palm so it forms the fleshy thumb base
  { joints: [1, 2, 3, 4], radii: [0.0165, 0.0128, 0.0112, 0.0098], baseTowards: 0, baseBlend: 0.45 },
  { joints: [5, 6, 7, 8], radii: [0.0108, 0.0098, 0.0089, 0.0081], baseTowards: 0, baseBlend: 0.12 },
  { joints: [9, 10, 11, 12], radii: [0.0112, 0.0101, 0.0092, 0.0083], baseTowards: 0, baseBlend: 0.12 },
  { joints: [13, 14, 15, 16], radii: [0.0104, 0.0096, 0.0088, 0.008], baseTowards: 0, baseBlend: 0.12 },
  { joints: [17, 18, 19, 20], radii: [0.0094, 0.0086, 0.0079, 0.0072], baseTowards: 0, baseBlend: 0.14 },
];

const SKIN = new Color('#e9b496');
const SKIN_WARM = new Color('#e8957f'); // fingertips / knuckles
const SKIN_PALM_EDGE = new Color('#e5a88c');

// ------------------------------------------------------------------------------------------
// Swept tube with a rounded end cap, rebuilt in place every frame (no allocations)
// ------------------------------------------------------------------------------------------

class Tube {
  readonly geometry = new BufferGeometry();
  private positions: Float32Array;
  private normals: Float32Array;
  private colors: Float32Array;
  readonly rings: number;
  // scratch
  private t = new Vector3();
  private n = new Vector3();
  private b = new Vector3();
  private p = new Vector3();
  private prevN = new Vector3();

  constructor(readonly samples: number, readonly capped: boolean, closed = false) {
    this.rings = samples + (capped ? CAP_RINGS : 0);
    const verts = this.rings * RING + (capped ? 1 : 0);
    this.positions = new Float32Array(verts * 3);
    this.normals = new Float32Array(verts * 3);
    this.colors = new Float32Array(verts * 3);
    this.geometry.setAttribute('position', new BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('normal', new BufferAttribute(this.normals, 3));
    this.geometry.setAttribute('color', new BufferAttribute(this.colors, 3));
    const index: number[] = [];
    const ringCount = closed ? this.rings : this.rings - 1;
    for (let r = 0; r < ringCount; r++) {
      const r2 = (r + 1) % this.rings;
      for (let k = 0; k < RING; k++) {
        const k2 = (k + 1) % RING;
        const a = r * RING + k;
        const b = r * RING + k2;
        const c = r2 * RING + k;
        const d = r2 * RING + k2;
        index.push(a, b, c, b, d, c); // counter-clockwise seen from outside
      }
    }
    if (capped) {
      const tip = this.rings * RING;
      const last = (this.rings - 1) * RING;
      for (let k = 0; k < RING; k++) index.push(last + k, last + ((k + 1) % RING), tip);
    }
    this.geometry.setIndex(index);
  }

  /**
   * Rebuilds the surface along `centers` (one per sample) with `radii`; `color(i)` gives the
   * skin tint per sample. Uses parallel-transport frames so the tube never twists.
   */
  /**
   * `flatten`: optional axis along which the cross-section is squashed (`flattenAmount` < 1),
   * e.g. the palm normal for the flat back of the hand; the other direction widens a little.
   */
  update(
    centers: Vector3[],
    radii: number[],
    color: (i: number, out: Color) => void,
    closed = false,
    flatten: Vector3 | null = null,
    flattenAmount = 1,
  ) {
    const { t, n, b, p, prevN } = this;
    const pos = this.positions;
    const nor = this.normals;
    const col = this.colors;
    const tint = tmpColor;
    const count = this.samples;
    let v = 0;
    const writeRing = (c: Vector3, r: number, normalScale: number, offsetAlongT: number) => {
      for (let k = 0; k < RING; k++) {
        const a = (k / RING) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        p.copy(n).multiplyScalar(ca).addScaledVector(b, sa); // unit radial direction
        let nx = p.x * normalScale + t.x * offsetAlongT;
        let ny = p.y * normalScale + t.y * offsetAlongT;
        let nz = p.z * normalScale + t.z * offsetAlongT;
        if (flatten) {
          // elliptical cross-section: squash along `flatten`, widen across it
          const along = p.dot(flatten);
          p.addScaledVector(flatten, along * (flattenAmount - 1)).multiplyScalar(1 + (1 - flattenAmount) * 0.35);
          // normal of an ellipse: the squashed axis gets a larger share
          const nAlong = nx * flatten.x + ny * flatten.y + nz * flatten.z;
          const boost = nAlong * (1 / flattenAmount - 1);
          nx += flatten.x * boost;
          ny += flatten.y * boost;
          nz += flatten.z * boost;
          const len = Math.hypot(nx, ny, nz) || 1;
          nx /= len;
          ny /= len;
          nz /= len;
        }
        pos[v * 3] = c.x + p.x * r;
        pos[v * 3 + 1] = c.y + p.y * r;
        pos[v * 3 + 2] = c.z + p.z * r;
        nor[v * 3] = nx;
        nor[v * 3 + 1] = ny;
        nor[v * 3 + 2] = nz;
        col[v * 3] = tint.r;
        col[v * 3 + 1] = tint.g;
        col[v * 3 + 2] = tint.b;
        v++;
      }
    };

    for (let i = 0; i < count; i++) {
      // tangent (closed loops wrap around)
      const prev = centers[closed ? (i - 1 + count) % count : Math.max(0, i - 1)];
      const next = centers[closed ? (i + 1) % count : Math.min(count - 1, i + 1)];
      t.subVectors(next, prev);
      if (t.lengthSq() < 1e-12) t.set(0, 1, 0);
      t.normalize();
      if (i === 0) {
        // any vector perpendicular to the tangent
        n.set(Math.abs(t.y) < 0.9 ? 0 : 1, Math.abs(t.y) < 0.9 ? 1 : 0, 0);
      } else {
        n.copy(prevN);
      }
      n.addScaledVector(t, -n.dot(t)).normalize();
      b.crossVectors(t, n);
      prevN.copy(n);
      color(i, tint);
      writeRing(centers[i], radii[i], 1, 0);
    }

    if (this.capped) {
      // rounded tip: rings shrinking on a quarter circle, then the very tip
      const last = centers[count - 1];
      const r = radii[count - 1];
      color(count - 1, tint);
      for (let j = 1; j <= CAP_RINGS; j++) {
        const theta = (j / (CAP_RINGS + 1)) * (Math.PI / 2);
        p.copy(last).addScaledVector(t, Math.sin(theta) * r);
        const c = tmpCenter.copy(p);
        writeRing(c, Math.cos(theta) * r, Math.cos(theta), Math.sin(theta));
      }
      pos[v * 3] = last.x + t.x * r;
      pos[v * 3 + 1] = last.y + t.y * r;
      pos[v * 3 + 2] = last.z + t.z * r;
      nor[v * 3] = t.x;
      nor[v * 3 + 1] = t.y;
      nor[v * 3 + 2] = t.z;
      col[v * 3] = tint.r;
      col[v * 3 + 1] = tint.g;
      col[v * 3 + 2] = tint.b;
    }

    (this.geometry.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('normal') as BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('color') as BufferAttribute).needsUpdate = true;
    this.geometry.computeBoundingSphere();
  }

  /** Direction of the tube at its end (valid after update) */
  get endTangent() {
    return this.t;
  }

  dispose() {
    this.geometry.dispose();
  }
}

const tmpColor = new Color();
const tmpCenter = new Vector3();

/** Catmull-Rom through `pts`, `perSegment` samples per segment, into `out` / `outR`. */
const sampleSpline = (pts: Vector3[], radii: number[], perSegment: number, out: Vector3[], outR: number[]) => {
  let o = 0;
  const n = pts.length;
  for (let s = 0; s < n - 1; s++) {
    const p0 = pts[Math.max(0, s - 1)];
    const p1 = pts[s];
    const p2 = pts[s + 1];
    const p3 = pts[Math.min(n - 1, s + 2)];
    for (let j = 0; j < perSegment; j++) {
      const t = j / perSegment;
      const t2 = t * t;
      const t3 = t2 * t;
      const f0 = -0.5 * t3 + t2 - 0.5 * t;
      const f1 = 1.5 * t3 - 2.5 * t2 + 1;
      const f2 = -1.5 * t3 + 2 * t2 + 0.5 * t;
      const f3 = 0.5 * t3 - 0.5 * t2;
      out[o].set(
        p0.x * f0 + p1.x * f1 + p2.x * f2 + p3.x * f3,
        p0.y * f0 + p1.y * f1 + p2.y * f2 + p3.y * f3,
        p0.z * f0 + p1.z * f1 + p2.z * f2 + p3.z * f3,
      );
      outR[o] = MathUtils.lerp(radii[s], radii[s + 1], t);
      o++;
    }
  }
  out[o].copy(pts[n - 1]);
  outR[o] = radii[n - 1];
};

// Finger tubes: base point + 4 joints = 4 segments
const FINGER_SAMPLES = 4 * SAMPLES_PER_SEGMENT + 1;

// Palm: four overlapping rounded forms from the wrist to each knuckle (the metacarpals).
// They merge into a solid, rounded back of the hand with the soft ridges of a real one.
const METACARPALS: { knuckle: number; wristSpread: number; radii: [number, number] }[] = [
  { knuckle: 5, wristSpread: -0.5, radii: [0.0158, 0.0138] },
  { knuckle: 9, wristSpread: -0.17, radii: [0.0165, 0.0142] },
  { knuckle: 13, wristSpread: 0.17, radii: [0.0158, 0.0136] },
  { knuckle: 17, wristSpread: 0.5, radii: [0.015, 0.0122] },
];
const PALM_SAMPLES = 3 * SAMPLES_PER_SEGMENT + 1;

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
  const nailsRef = useRef<InstancedMesh>(null);

  const skin = useMemo(
    () =>
      new MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.5,
        metalness: 0,
        sheen: 0.6,
        sheenColor: '#ffb4a0',
        sheenRoughness: 0.45,
        clearcoat: 0.06,
        clearcoatRoughness: 0.5,
        envMapIntensity: 0.6,
        emissive: '#3a160c', // fakes light scattering under the skin
        emissiveIntensity: 0.3,
        transparent: true, // see HAND_RENDER_ORDER (opacity stays 1)
      }),
    [],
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
        transparent: true,
      }),
    [],
  );
  const parts = useMemo(
    () => ({
      fingers: FINGERS.map(() => new Tube(FINGER_SAMPLES, true)),
      palm: METACARPALS.map(() => new Tube(PALM_SAMPLES, true)),
      wrist: new Tube(SAMPLES_PER_SEGMENT + 1, true),
      nail: new SphereGeometry(1, 16, 10),
    }),
    [],
  );
  useEffect(
    () => () => {
      skin.dispose();
      nailMaterial.dispose();
      parts.fingers.forEach((f) => f.dispose());
      parts.palm.forEach((t) => t.dispose());
      parts.wrist.dispose();
      parts.nail.dispose();
    },
    [skin, nailMaterial, parts],
  );

  // Scratch objects (no allocations in the render loop)
  const tmp = useMemo(
    () => ({
      raw: Array.from({ length: 21 }, () => new Vector3()),
      pts: Array.from({ length: 21 }, () => new Vector3()),
      hasSmoothed: false,
      anchorImg: new Vector3(),
      mid: new Vector3(),
      normal: new Vector3(),
      dorsal: new Vector3(),
      a: new Vector3(),
      b: new Vector3(),
      c: new Vector3(),
      ctrl: Array.from({ length: 6 }, () => new Vector3()),
      ctrlR: [0, 0, 0, 0, 0, 0],
      samples: Array.from({ length: FINGER_SAMPLES + 1 }, () => new Vector3()),
      sampleR: new Array(FINGER_SAMPLES + 1).fill(0),
      mat: new Matrix4(),
      x: new Vector3(),
      y: new Vector3(),
      zAxis: new Vector3(),
    }),
    [],
  );

  useFrame((state, delta) => {
    const group = groupRef.current;
    const nails = nailsRef.current;
    if (!group || !nails) return;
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

    // Palm normal, and the back-of-hand ("dorsal") direction for the nails. In this
    // (mirrored, first-person) space the cross product points to the palm side of a right hand
    // and to the back of a left hand.
    tmp.a.subVectors(P[5], P[0]);
    tmp.b.subVectors(P[17], P[0]);
    tmp.normal.crossVectors(tmp.a, tmp.b).normalize();
    const playerHand = pose.label === 'Left' ? 'Right' : 'Left'; // see the first-person note
    tmp.dorsal.copy(tmp.normal).multiplyScalar(playerHand === 'Right' ? -1 : 1);

    // --- Fingers ---
    const S = tmp.samples;
    const SR = tmp.sampleR;
    FINGERS.forEach((f, fi) => {
      const ctrl = tmp.ctrl;
      ctrl[0].copy(P[f.joints[0]]).lerp(P[f.baseTowards], f.baseBlend);
      // fingers start thin inside the hand and swell to full thickness at the knuckle, so they
      // grow out of the back of the hand without an edge (the thumb forms the fleshy base)
      tmp.ctrlR[0] = f.radii[0] * (fi === 0 ? 1.02 : 0.45);
      for (let j = 0; j < 4; j++) {
        ctrl[j + 1].copy(P[f.joints[j]]);
        tmp.ctrlR[j + 1] = f.radii[j];
      }
      // end the tube one radius before the tracked fingertip, so the rounded cap ends on it
      const tipR = f.radii[3];
      tmp.c.subVectors(ctrl[4], ctrl[3]);
      const segLen = tmp.c.length();
      if (segLen > 1e-6) ctrl[4].addScaledVector(tmp.c, -Math.min(m(tipR), segLen * 0.5) / segLen);
      // spline through base + joints
      const pts5 = [ctrl[0], ctrl[1], ctrl[2], ctrl[3], ctrl[4]];
      const r5 = [m(tmp.ctrlR[0]), m(tmp.ctrlR[1]), m(tmp.ctrlR[2]), m(tmp.ctrlR[3]), m(tmp.ctrlR[4])];
      sampleSpline(pts5, r5, SAMPLES_PER_SEGMENT, S, SR);
      parts.fingers[fi].update(S, SR, (i, out) => {
        const along = i / (FINGER_SAMPLES - 1);
        // warmer at the fingertip and over the finger joints
        const atJoint = i > SAMPLES_PER_SEGMENT && i % SAMPLES_PER_SEGMENT === 0 ? 0.3 : 0;
        out.copy(SKIN).lerp(SKIN_WARM, Math.min(1, Math.max(0, (along - 0.78) * 4) + atJoint));
      });

      // --- Nail on the back of the fingertip ---
      const t = parts.fingers[fi].endTangent; // direction of the fingertip
      const tipCentre = S[FINGER_SAMPLES - 1];
      const r = SR[FINGER_SAMPLES - 1];
      tmp.zAxis.copy(tmp.dorsal).addScaledVector(t, -tmp.dorsal.dot(t)).normalize(); // nail normal
      tmp.y.copy(t);
      tmp.x.crossVectors(tmp.y, tmp.zAxis);
      tmp.mat.makeBasis(tmp.x, tmp.y, tmp.zAxis);
      tmp.mat.scale(tmp.b.set(r * 0.72, r * (fi === 0 ? 1.15 : 1.05), r * 0.22));
      tmp.a.copy(tipCentre).addScaledVector(tmp.zAxis, r * 0.84).addScaledVector(t, -r * 0.15);
      tmp.mat.setPosition(tmp.a);
      nails.setMatrixAt(fi, tmp.mat);
    });
    nails.instanceMatrix.needsUpdate = true;

    // --- Back of the hand / palm: rounded forms from the wrist to each knuckle ---
    tmp.b.subVectors(P[17], P[5]).multiplyScalar(0.35); // half the wrist width
    tmp.c.subVectors(P[0], P[9]).normalize(); // towards the arm
    METACARPALS.forEach((mc, i) => {
      // start a little inside the wrist so the hand and wrist join without a seam
      tmp.a.copy(P[0]).addScaledVector(tmp.b, mc.wristSpread * 1.6).addScaledVector(tmp.c, m(0.016));
      const knuckle = P[mc.knuckle];
      // ...and continue a short way into the finger, thinning to the finger's own thickness,
      // so the end disappears inside the finger instead of leaving an edge at the knuckle
      const fingerR = FINGERS[i + 1].radii[0];
      tmp.y.subVectors(P[mc.knuckle + 1], knuckle).multiplyScalar(0.3).add(knuckle);
      const split = 0.78; // share of the samples on the palm part
      for (let j = 0; j < PALM_SAMPLES; j++) {
        const t = j / (PALM_SAMPLES - 1);
        if (t <= split) {
          const u = t / split;
          S[j].copy(tmp.a).lerp(knuckle, u);
          // slightly fuller in the middle, thinner where it disappears into the wrist
          const intoWrist = MathUtils.smoothstep(u, 0, 0.22);
          SR[j] = m(MathUtils.lerp(mc.radii[0], mc.radii[1], u) * (1 + 0.08 * Math.sin(Math.PI * u)) * (0.6 + 0.4 * intoWrist));
        } else {
          const u = (t - split) / (1 - split);
          S[j].copy(knuckle).lerp(tmp.y, u);
          SR[j] = m(MathUtils.lerp(mc.radii[1], fingerR * 0.9, u));
        }
      }
      parts.palm[i].update(S, SR, (_j, out) => out.copy(SKIN_PALM_EDGE).lerp(SKIN, 0.6), false, tmp.normal, 0.5);
    });

    // --- Start of the wrist (from just inside the hand) ---
    for (let i = 0; i <= SAMPLES_PER_SEGMENT; i++) {
      const t = i / SAMPLES_PER_SEGMENT;
      S[i].copy(P[0]).addScaledVector(tmp.c, -m(0.012) + t * m(0.09));
      SR[i] = m(MathUtils.lerp(0.021, 0.024, t));
    }
    parts.wrist.update(S, SR, (_i, out) => out.copy(SKIN), false, tmp.normal, 0.6);

    // --- Place the hand so its pinch point (or palm) sits exactly on the tracked point ---
    if (anchor === 'pinch') tmp.mid.addVectors(P[4], P[8]).multiplyScalar(0.5);
    else tmp.mid.copy(P[0]).add(P[5]).add(P[17]).divideScalar(3);
    group.position.set(anchorX - tmp.mid.x, anchorY - tmp.mid.y, anchorZ - tmp.mid.z);
    group.visible = true;
    if (live) debugPositions.handPinch = [group.position.x + tmp.mid.x, group.position.y + tmp.mid.y];
  });

  return (
    <group ref={groupRef} visible={false} dispose={null}>
      {/* Clears the depth buffer just before the hand is drawn (only while the hand is shown) */}
      {live && <mesh
        geometry={depthClearGeometry}
        material={depthClearMaterial}
        renderOrder={HAND_RENDER_ORDER - 1}
        frustumCulled={false}
        onBeforeRender={clearDepth as any}
      />}
      {parts.fingers.map((f, i) => (
        <mesh key={i} geometry={f.geometry} material={skin} renderOrder={HAND_RENDER_ORDER} frustumCulled={false} castShadow />
      ))}
      {parts.palm.map((t, i) => (
        <mesh key={`p${i}`} geometry={t.geometry} material={skin} renderOrder={HAND_RENDER_ORDER} frustumCulled={false} castShadow />
      ))}
      <mesh geometry={parts.wrist.geometry} material={skin} renderOrder={HAND_RENDER_ORDER} frustumCulled={false} castShadow />
      <instancedMesh ref={nailsRef} args={[parts.nail, nailMaterial, FINGERS.length]} renderOrder={HAND_RENDER_ORDER} frustumCulled={false} />
    </group>
  );
};
