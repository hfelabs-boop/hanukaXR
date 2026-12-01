import React, { memo, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard, ContactShadows, MeshReflectorMaterial } from '@react-three/drei';
import {
  AdditiveBlending,
  CanvasTexture,
  CatmullRomCurve3,
  InstancedMesh,
  LatheGeometry,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  RepeatWrapping,
  ShaderMaterial,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { CANDLE_DATA, CandleSlot, slotHolderY } from './layout';
import { CandleStyle } from './themes';
import { useQuality } from './quality';

// =========================================================================================
// Realistic menorah: everything is procedural (no model or texture downloads), so it loads
// instantly on any device.
//   - Body: lathe-turned polished brass, lit by the HDR environment for real reflections
//   - Candles: tapered wax that glows from within near the flame
//   - Flames: a small GLSL shader (teardrop shape, blue base, flicker, leans when moved)
//   - Table: polished stone, with real-time reflections on capable devices
// =========================================================================================

const ARM_SLOTS = CANDLE_DATA.filter((c) => !c.isShamash);

// ------------------------------------ materials -----------------------------------------

/** Subtle brushed-metal variation so highlights are not perfectly uniform. */
const createBrushedTexture = () => {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgb(128,128,128)';
  ctx.fillRect(0, 0, size, size);
  // Horizontal streaks (around the lathe axis), like fine polishing marks
  for (let i = 0; i < 900; i++) {
    const v = 96 + Math.floor(Math.random() * 80);
    ctx.fillStyle = `rgba(${v},${v},${v},0.25)`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 20 + Math.random() * 120, 1);
  }
  const tex = new CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(4, 6);
  return tex;
};

let brassMaterial: MeshStandardMaterial | null = null;
/** Shared polished-brass material (one instance for the whole menorah). */
const getBrass = () => {
  if (!brassMaterial) {
    brassMaterial = new MeshStandardMaterial({
      color: '#eab655',
      metalness: 1,
      roughness: 0.36,
      roughnessMap: createBrushedTexture(),
      envMapIntensity: 1.25,
    });
  }
  return brassMaterial;
};

/** Vertical gradient used as emissive map: wax glows near the flame and fades downwards. */
let waxGlowTexture: CanvasTexture | null = null;
const getWaxGlow = () => {
  if (!waxGlowTexture) {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 128); // canvas top = candle top
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.18, '#c8c8c8');
    g.addColorStop(0.55, '#2a2a2a');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 4, 128);
    waxGlowTexture = new CanvasTexture(canvas);
    waxGlowTexture.colorSpace = SRGBColorSpace;
  }
  return waxGlowTexture;
};

// ------------------------------------ geometry ------------------------------------------

const smoothProfile = (pts: [number, number][], samples: number) => {
  const curve = new CatmullRomCurve3(pts.map(([r, y]) => new Vector3(r, y, 0)), false, 'centripetal');
  return curve.getPoints(samples).map((p) => new Vector2(Math.max(p.x, 0), p.y));
};

// Horizontal reach of an arm and where it leaves the stem. All arms are similar
// quarter-ellipses, so together they form the traditional nested-arc silhouette.
const ARM_TOP_Y = 1.74;
const ARM_ASPECT = 0.36;
const armReach = (c: CandleSlot) => Math.hypot(c.x, c.z);
const armJoinY = (c: CandleSlot) => ARM_TOP_Y - armReach(c) * ARM_ASPECT;

const JOIN_HEIGHTS = Array.from(new Set(ARM_SLOTS.map((c) => Number(armJoinY(c).toFixed(3))))).sort((a, b) => a - b);

/** Turned foot + stem in one piece, with a bead (knop) wherever a pair of arms joins. */
const createBodyGeometry = (segments: number) => {
  const pts: [number, number][] = [
    [0, 0], [0.96, 0], [1.02, 0.03], [1.02, 0.075], [0.95, 0.1], [0.9, 0.12], [0.88, 0.17],
    [0.74, 0.22], [0.52, 0.27], [0.42, 0.33], [0.38, 0.4], [0.4, 0.45], [0.33, 0.5],
    [0.2, 0.58], [0.12, 0.68],
  ];
  for (const j of JOIN_HEIGHTS) {
    pts.push([0.085, j - 0.1], [0.14, j - 0.055], [0.165, j], [0.14, j + 0.055], [0.085, j + 0.1]);
  }
  pts.push(
    [0.075, 1.78], [0.07, 2.02], [0.08, 2.12], [0.135, 2.17], [0.155, 2.22], [0.135, 2.27],
    [0.08, 2.32], [0.065, 2.6], [0.06, 2.9],
  );
  return new LatheGeometry(smoothProfile(pts, 220), segments);
};

/** Cup + drip pan. Local origin = where the candle stands. */
const createCupGeometry = (segments: number) => {
  const pts: [number, number][] = [
    [0, -0.44], [0.05, -0.44], [0.065, -0.4], [0.052, -0.35], [0.075, -0.29], [0.115, -0.21],
    [0.128, -0.11], [0.118, -0.04], [0.2, -0.02], [0.215, 0], [0.2, 0.014], [0.1, 0.012],
    [0.09, -0.015], [0, -0.015],
  ];
  return new LatheGeometry(smoothProfile(pts, 70), segments);
};

const createArmGeometry = (c: CandleSlot, tubular: number, radial: number) => {
  const R = armReach(c);
  const H = R * ARM_ASPECT;
  const dx = c.x / R;
  const dz = c.z / R;
  const pts: Vector3[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    const r = R * Math.sin(a);
    pts.push(new Vector3(dx * r, ARM_TOP_Y - H * Math.cos(a), dz * r));
  }
  // Straight neck up into the cup
  pts.push(new Vector3(c.x, slotHolderY(c) - 0.4, c.z));
  return new TubeGeometry(new CatmullRomCurve3(pts, false, 'centripetal'), tubular, 0.047, radial, false);
};

// ------------------------------------- flame --------------------------------------------

const FLAME_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uSeed;
  uniform float uOpacity;
  uniform float uLean;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
               mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    // Flicker: the whole flame breathes a little in height
    float flicker = 0.9 + 0.1 * noise(vec2(uTime * 5.0, uSeed * 13.0));
    float y = vUv.y / flicker;

    // Sway: slow side-to-side drift plus a faster ripple travelling up the flame; the tip
    // moves the most, the base stays on the wick
    float sway = (noise(vec2(uSeed * 7.0, uTime * 1.8)) - 0.5) * 0.5
               + (noise(vec2(vUv.y * 3.5 - uTime * 3.2, uSeed * 3.0)) - 0.5) * 0.3
               + uLean;
    float x = (vUv.x - 0.5) * 2.0 - sway * y * y;

    // Teardrop silhouette: half-width as a function of height
    float w = 1.5 * pow(max(y, 0.0), 0.45) * pow(max(1.0 - y, 0.0), 0.9);
    float d = abs(x) / max(w, 0.0001);

    float body = (1.0 - smoothstep(0.3, 1.0, d)) * step(y, 1.0);
    float core = (1.0 - smoothstep(0.0, 0.75, d)) * smoothstep(0.02, 0.3, y);

    // Colours (HDR: values above 1 feed the bloom pass)
    vec3 orange = vec3(1.9, 0.55, 0.08);
    vec3 yellow = vec3(2.6, 1.9, 0.75);
    vec3 white  = vec3(3.2, 3.0, 2.4);
    vec3 blue   = vec3(0.25, 0.5, 1.9);

    vec3 col = mix(orange, yellow, smoothstep(0.0, 0.6, core));
    col = mix(col, white, smoothstep(0.55, 1.0, core) * (1.0 - smoothstep(0.25, 0.75, y)));
    // Blue, more transparent zone around the wick at the base
    float base = 1.0 - smoothstep(0.04, 0.24, y);
    col = mix(col, blue, base * 0.85);
    // Cooler, redder tip
    col = mix(col, orange * 0.8, smoothstep(0.6, 1.0, y) * 0.6);

    float alpha = body * mix(0.45, 1.0, smoothstep(0.03, 0.3, y));

    // Soft halo around the flame
    float halo = exp(-d * d * 0.55) * (1.0 - smoothstep(0.0, 1.1, y)) * 0.1;
    col += vec3(1.6, 0.8, 0.3) * halo;
    alpha = max(alpha, halo);

    gl_FragColor = vec4(col, alpha * uOpacity);
  }
`;

const FLAME_W = 0.2;
const FLAME_H = 0.46;

const RealisticFlame: React.FC = () => {
  const materialRef = useRef<ShaderMaterial>(null);
  const anchorRef = useRef<Object3D>(null);
  const worldPos = useRef(new Vector3());
  const prevWorldPos = useRef<Vector3 | null>(null);
  const lean = useRef(0);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSeed: { value: Math.random() * 100 },
      uOpacity: { value: 1 },
      uLean: { value: 0 },
    }),
    [],
  );

  useFrame((state, delta) => {
    const mat = materialRef.current;
    if (!mat || !anchorRef.current) return;
    mat.uniforms.uTime.value = state.clock.getElapsedTime();
    // GameLogic fades the held candle by setting material.opacity
    mat.uniforms.uOpacity.value = Math.min(1, Math.max(0, mat.opacity));

    // Lean away from the direction of travel when the candle is moved
    anchorRef.current.getWorldPosition(worldPos.current);
    if (prevWorldPos.current && delta > 0) {
      const vx = (worldPos.current.x - prevWorldPos.current.x) / delta;
      const target = Math.max(-0.9, Math.min(0.9, -vx * 0.35));
      lean.current += (target - lean.current) * Math.min(1, delta * 8);
      mat.uniforms.uLean.value = lean.current;
      prevWorldPos.current.copy(worldPos.current);
    } else {
      prevWorldPos.current = worldPos.current.clone();
    }
  });

  return (
    <group ref={anchorRef}>
      {/* Stays upright and turns to face the camera */}
      <Billboard lockX lockZ>
        <mesh position={[0, FLAME_H / 2 - 0.015, 0]}>
          <planeGeometry args={[FLAME_W, FLAME_H]} />
          <shaderMaterial
            ref={materialRef}
            vertexShader={FLAME_VERTEX}
            fragmentShader={FLAME_FRAGMENT}
            uniforms={uniforms}
            transparent
            depthWrite={false}
            blending={AdditiveBlending}
            toneMapped={false}
          />
        </mesh>
      </Billboard>
    </group>
  );
};

// ------------------------------------- candle -------------------------------------------

export const RealisticCandle: React.FC<{ position?: [number, number, number]; lit?: boolean; style: CandleStyle }> = ({ position = [0, 0, 0], lit = false, style }) => {
  // Materials are created per candle on purpose: GameLogic mutates the materials of the
  // candle held by the player (opacity / depth test), which must not leak to the others.
  return (
    <group position={position}>
      {/* Wax body, slightly tapered */}
      <mesh position={[0, 0.4, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.071, 0.8, 24, 1]} />
        <meshStandardMaterial
          color={style.wax}
          roughness={0.42}
          metalness={0}
          emissive="#ff8a2a"
          emissiveMap={getWaxGlow()}
          emissiveIntensity={lit ? 0.5 : 0}
        />
      </mesh>
      {/* Rounded, slightly melted top */}
      <mesh position={[0, 0.8, 0]} scale={[1, 0.28, 1]}>
        <sphereGeometry args={[0.06, 20, 12]} />
        <meshStandardMaterial color={style.wax} roughness={0.3} emissive="#ff8a2a" emissiveIntensity={lit ? 0.5 : 0} />
      </mesh>
      {/* Wax drips */}
      <mesh position={[0.058, 0.69, 0.012]} scale={[0.5, 1.9, 0.5]}>
        <sphereGeometry args={[0.022, 10, 10]} />
        <meshStandardMaterial color={style.wax} roughness={0.3} emissive="#ff8a2a" emissiveIntensity={lit ? 0.35 : 0} />
      </mesh>
      <mesh position={[-0.03, 0.6, 0.055]} scale={[0.5, 2.6, 0.5]}>
        <sphereGeometry args={[0.018, 10, 10]} />
        <meshStandardMaterial color={style.wax} roughness={0.3} emissive="#ff8a2a" emissiveIntensity={lit ? 0.15 : 0} />
      </mesh>
      {/* Wick, with a glowing ember when lit */}
      <mesh position={[0.004, 0.845, 0]} rotation={[0, 0, -0.12]}>
        <cylinderGeometry args={[0.007, 0.008, 0.075, 6]} />
        <meshStandardMaterial color={style.wick} roughness={0.9} emissive="#ff3b00" emissiveIntensity={lit ? 1.5 : 0} />
      </mesh>
      {lit && (
        <group position={[0, 0.865, 0]}>
          <RealisticFlame />
        </group>
      )}
    </group>
  );
};

// ----------------------------------- flame lighting -------------------------------------

/**
 * Candlelight on the menorah and table. Instead of one light per flame (9 lights would be
 * too heavy for phones) three warm lights are driven by how many candles are lit on each side.
 */
const CandleLights: React.FC<{ litCandleIds: number[]; shamashAttached: boolean }> = ({ litCandleIds, shamashAttached }) => {
  const left = useRef<PointLight>(null);
  const right = useRef<PointLight>(null);
  const center = useRef<PointLight>(null);

  const litLeft = litCandleIds.filter((id) => id <= 3).length;
  const litRight = litCandleIds.filter((id) => id >= 4 && id <= 7).length;

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const flicker = (phase: number) => 0.9 + 0.07 * Math.sin(t * 11 + phase) + 0.05 * Math.sin(t * 23.7 + phase * 2.3);
    if (left.current) left.current.intensity = litLeft * 2.6 * flicker(0);
    if (right.current) right.current.intensity = litRight * 2.6 * flicker(2.1);
    if (center.current) center.current.intensity = (shamashAttached ? 3.5 : 0) * flicker(4.2);
  });

  return (
    <>
      <pointLight ref={left} position={[-1.5, 3.5, 0.9]} color="#ffb060" intensity={0} distance={9} decay={2} />
      <pointLight ref={right} position={[1.5, 3.5, 0.9]} color="#ffb060" intensity={0} distance={9} decay={2} />
      <pointLight ref={center} position={[0, 4.4, 0.7]} color="#ffb060" intensity={0} distance={9} decay={2} />
    </>
  );
};

// -------------------------------------- table -------------------------------------------

const TABLE_RADIUS = 5.2;

// Memoized: drei's ContactShadows re-renders its whole shadow pass every time it re-renders,
// so the table must not re-render when candles are lit (that caused a hitch on each candle).
export const Table: React.FC = memo(() => {
  const quality = useQuality();
  return (
    <group>
      {/* Top surface */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.002, 0]} receiveShadow>
        <circleGeometry args={[TABLE_RADIUS, 72]} />
        {quality === 'high' ? (
          <MeshReflectorMaterial
            resolution={1024}
            mirror={1}
            mixBlur={1}
            mixStrength={18}
            blur={[260, 70]}
            depthScale={1.1}
            minDepthThreshold={0.35}
            maxDepthThreshold={1.4}
            color="#0b0908"
            roughness={0.85}
            metalness={0.55}
            envMapIntensity={0.25}
          />
        ) : (
          <meshStandardMaterial color="#0a0807" roughness={0.75} metalness={0.2} envMapIntensity={0.05} />
        )}
      </mesh>
      {/* Edge */}
      <mesh position={[0, -0.13, 0]}>
        <cylinderGeometry args={[TABLE_RADIUS, TABLE_RADIUS - 0.08, 0.25, 72, 1, true]} />
        <meshStandardMaterial color="#080605" roughness={0.4} metalness={0.6} envMapIntensity={0.3} />
      </mesh>
      {/* Soft grounding shadow under the menorah, rendered once */}
      <ContactShadows
        position={[0, 0.004, 0]}
        scale={5}
        far={1.2}
        blur={2.4}
        opacity={0.65}
        resolution={quality === 'high' ? 512 : 256}
        frames={1}
      />
    </group>
  );
});

// ------------------------------------ structure -----------------------------------------

const BEAD_COUNT = 56;

/** Ring of small beads around the foot rim. */
const BeadedRim: React.FC = () => {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    for (let i = 0; i < BEAD_COUNT; i++) {
      const a = (i / BEAD_COUNT) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * 1.02, 0.052, Math.sin(a) * 1.02);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, []);
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, BEAD_COUNT]} material={getBrass()} castShadow>
      <sphereGeometry args={[0.028, 10, 8]} />
    </instancedMesh>
  );
};

export const RealisticStructure: React.FC<{ litCandleIds: number[]; shamashAttached: boolean }> = ({ litCandleIds, shamashAttached }) => {
  const quality = useQuality();
  const detail = quality === 'high' ? 1 : 0.6;

  const { body, arms } = useMemo(
    () => ({
      body: createBodyGeometry(Math.round(64 * detail)),
      arms: ARM_SLOTS.map((c) => ({ id: c.id, geometry: createArmGeometry(c, Math.round(56 * detail), Math.round(14 * detail)) })),
    }),
    [detail],
  );

  useEffect(
    () => () => {
      body.dispose();
      arms.forEach((a) => a.geometry.dispose());
    },
    [body, arms],
  );

  const brass = getBrass();

  return (
    // dispose={null}: the brass material is a shared singleton and the geometries are
    // disposed manually above, so R3F must not auto-dispose them on unmount
    <group dispose={null}>
      <Table />
      <mesh geometry={body} material={brass} castShadow receiveShadow />
      <BeadedRim />
      {arms.map((a) => (
        <mesh key={a.id} geometry={a.geometry} material={brass} castShadow />
      ))}
      {/* Bead under each cup, where the arm ends */}
      {ARM_SLOTS.map((c) => (
        <mesh key={c.id} position={[c.x, slotHolderY(c) - 0.47, c.z]} scale={[1, 0.8, 1]} material={brass} castShadow>
          <sphereGeometry args={[0.078, 16, 12]} />
        </mesh>
      ))}
      <CandleLights litCandleIds={litCandleIds} shamashAttached={shamashAttached} />
    </group>
  );
};

let cupGeometry: LatheGeometry | null = null;

export const RealisticHolder: React.FC<{ slot: CandleSlot; children?: React.ReactNode }> = ({ children }) => {
  if (!cupGeometry) cupGeometry = createCupGeometry(36);
  return (
    <>
      <mesh geometry={cupGeometry} material={getBrass()} castShadow dispose={null} />
      {children}
    </>
  );
};
