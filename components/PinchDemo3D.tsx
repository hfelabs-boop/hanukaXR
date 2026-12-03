import React, { Suspense, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment } from '@react-three/drei';
import { Group, MathUtils, MeshStandardMaterial, Vector3 } from 'three';
import { RealHand } from './RealHand';
import { CandleGeometry } from './Menorah';
import { candleStyleFor, DEFAULT_THEME } from './themes';
import { SHAMASH_ID } from './layout';
import type { HandPose } from './tracking';

// The pinch tutorial's demonstration: the same 3D hand as in the game, picking up the Shamash
// with a fine pinch (thumb and index fingertips on either side of the candle), lifting it,
// holding it and putting it down again. While the player holds the pinch it stays closed.

const ENV_MAP_URL = `${import.meta.env.BASE_URL}hdri/potsdamer_platz_1k.hdr`;

// A right hand in centimetres, wrist at the origin: x to the little-finger side, y along the
// hand to the fingers, z out of the back of the hand. A fine pinch (like an "OK" sign): the
// index finger arcs forward and down to meet the thumb in front of the palm, their pads on
// either side of the upright candle; the other three fingers stay up, relaxed.
type P = [number, number, number];
const MIDDLE_RING_LITTLE: P[] = [
  [-0.6, 9.0, 0], [-0.6, 12.8, -0.9], [-0.6, 15.0, -1.6], [-0.6, 16.7, -2.1],
  [1.3, 8.6, 0], [1.6, 12.0, -1.0], [1.8, 14.0, -1.8], [1.9, 15.6, -2.4],
  [2.9, 7.7, 0], [3.6, 10.4, -0.9], [4.0, 12.0, -1.6], [4.3, 13.3, -2.1],
];
// prettier-ignore
const OPEN: P[] = [
  [0, 0, 0],
  [-1.9, 1.6, -0.9], [-3.8, 3.3, -1.6], [-5.6, 5.0, -2.2], [-7.0, 6.4, -2.6], // thumb, spread
  [-2.5, 8.6, -0.2], [-2.5, 12.3, -1.4], [-2.6, 14.2, -2.6], [-2.7, 15.7, -3.6], // index, open
  ...MIDDLE_RING_LITTLE,
];
// Index: knuckle bent 45°, middle joint 75°, end joint 20°; thumb opposed to it. The
// fingertips are 2.6 cm apart, the candle (2 cm thick) between the pads.
// prettier-ignore
const PINCH: P[] = [
  [0, 0, 0],
  [-1.9, 1.6, -1.0], [-3.8, 3.6, -2.4], [-5.0, 6.0, -4.0], [-5.5, 8.7, -5.7],
  [-2.5, 8.6, -0.2], [-2.45, 11.4, -3.0], [-2.45, 10.3, -5.0], [-2.9, 8.9, -6.0],
  ...MIDDLE_RING_LITTLE,
];

const CYCLE = 3.2; // seconds per demonstration
/** 0 = open, 1 = pinched, for the time in the cycle */
const closedAt = (t: number) => {
  const u = (t % CYCLE) / CYCLE;
  if (u < 0.15) return 0;
  if (u < 0.38) return MathUtils.smootherstep(u, 0.15, 0.38);
  if (u < 0.82) return 1;
  if (u < 0.95) return 1 - MathUtils.smootherstep(u, 0.82, 0.95);
  return 0;
};
/** Lift of the candle once it is held */
const liftAt = (t: number) => {
  const u = (t % CYCLE) / CYCLE;
  if (u < 0.4 || u > 0.84) return 0;
  return Math.sin(((u - 0.4) / 0.44) * Math.PI);
};

// The fingers hold the candle just above its base
const CANDLE_BELOW_PINCH = 0.14;

const UNIT = 0.01; // cm -> normalised image units (RealHand rescales to real size anyway)

const DemoScene: React.FC<{ closed: boolean }> = ({ closed }) => {
  const lifted = useRef<Group>(null);
  const brass = useMemo(() => new MeshStandardMaterial({ color: '#a8823a', metalness: 1, roughness: 0.35 }), []);
  const style = useMemo(() => candleStyleFor(DEFAULT_THEME, SHAMASH_ID), []);
  const state = useRef({ amount: 0, lift: 0 });
  const landmarks = useMemo(() => Array.from({ length: 21 }, () => new Vector3()), []);
  const pose = useMemo<HandPose>(() => ({ present: true, landmarks, label: 'Left', aspect: 1 }), [landmarks]);

  const poseAt = useMemo(
    () => (time: number) => {
      const amount = closed ? 1 : closedAt(time);
      state.current.amount = amount;
      state.current.lift = closed ? 0.35 : liftAt(time);
      for (let i = 0; i < 21; i++) {
        const a = OPEN[i];
        const b = PINCH[i];
        // image space: x to the right mirrored, y down, depth scaled (inverse of RealHand)
        landmarks[i].set(
          0.5 - MathUtils.lerp(a[0], b[0], amount) * UNIT,
          0.5 - MathUtils.lerp(a[1], b[1], amount) * UNIT,
          (MathUtils.lerp(a[2], b[2], amount) * UNIT) / 0.6,
        );
      }
      return pose;
    },
    [closed, landmarks, pose],
  );

  // The hand lifts the candle once its fingers are closed
  useFrame(() => {
    if (lifted.current) lifted.current.position.y = state.current.lift * 0.22;
  });

  return (
    <>
      {/* dispose={null}: the candle shares materials and textures with the game's scene, which
          must not be freed when this demo closes (the game would have to recompile them) */}
      <group ref={lifted} dispose={null}>
        <RealHand anchor="pinch" pose={poseAt} at={[0, 0, 0]} />
        <CandleGeometry position={[0, -CANDLE_BELOW_PINCH, 0]} lit style={style} />
        {/* warm light of the flame on the fingers */}
        <pointLight position={[0, 0.85, 0.05]} color="#ffb347" intensity={1.2} distance={2.5} decay={2} />
      </group>
      {/* the dish the Shamash is picked up from */}
      <mesh position={[0, -CANDLE_BELOW_PINCH - 0.015, 0]} material={brass}>
        <cylinderGeometry args={[0.2, 0.15, 0.03, 32]} />
      </mesh>
    </>
  );
};

export const PinchDemo3D: React.FC<{ closed: boolean; className?: string }> = ({ closed, className }) => (
  <div className={className} data-pinch-demo>
    <Canvas
      dpr={[1, 2]}
      gl={{ alpha: true, antialias: true, powerPreference: 'low-power' }}
      camera={{ position: [-2.45, 1.1, 2.15], fov: 32 }}
      onCreated={({ camera }) => camera.lookAt(0.2, 0.28, 0.1)}
    >
      <ambientLight intensity={0.35} />
      <directionalLight position={[2, 3, 3]} intensity={1.6} />
      <directionalLight position={[-3, 1, -2]} intensity={0.6} color="#9ec5ff" />
      <Suspense fallback={null}>
        <Environment files={ENV_MAP_URL} />
        <DemoScene closed={closed} />
      </Suspense>
    </Canvas>
  </div>
);
