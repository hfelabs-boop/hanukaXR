import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BackSide,
  CanvasTexture,
  CatmullRomCurve3,
  DoubleSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Object3D,
  RepeatWrapping,
  SRGBColorSpace,
  TubeGeometry,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { useQuality } from './quality';

// =========================================================================================
// Photo-real sufganiyah, all procedural (no downloads):
//   - lathe-turned dough with the classic look: golden-brown fried top and bottom and a pale
//     band around the middle where it floated in the oil
//   - fried-dough pores (bump map), soft "sheen" of the crust, powdered sugar shell on top
//   - glossy jam dollop on top, jam core inside
//   - bites are carved out in the fragment shader; the inside shows soft crumb with air
//     pockets and the jam core
//   - jam oozes out of bites that reach the core: it runs down the side, drips and pools
//     on the plate; crumbs fall on every bite
// =========================================================================================

/** One bite: [x, y, z, radius] in doughnut-local space */
export type Bite = [number, number, number, number];
export const MAX_BITES = 24;

/** Half-height of the doughnut (local units; its radius is 1). Used by the game logic. */
export const DONUT_HALF_HEIGHT = 0.62;

// Outline of the doughnut (radius, height), bottom centre -> top centre
const PROFILE: [number, number][] = [
  [0, -0.56], [0.35, -0.55], [0.62, -0.51], [0.82, -0.42], [0.94, -0.28], [0.995, -0.12],
  [1.0, 0.0], [0.99, 0.1], [0.95, 0.24], [0.86, 0.38], [0.7, 0.52], [0.48, 0.61], [0.24, 0.655],
  [0, 0.665],
];

const profilePoints = (samples: number) => {
  const curve = new CatmullRomCurve3(PROFILE.map(([r, y]) => new Vector3(r, y, 0)), false, 'centripetal');
  return curve.getPoints(samples).map((p) => new Vector2(Math.max(p.x, 0), p.y));
};

// --------------------------------------- textures ---------------------------------------

const rand = (() => {
  let seed = 12345;
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
})();

/** Colour of the dough along the profile (canvas top = top of the doughnut). */
const createDoughColor = () => {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, '#b86a26');
  g.addColorStop(0.2, '#c0712a');
  g.addColorStop(0.38, '#c97c31');
  g.addColorStop(0.44, '#dca45b'); // fry line
  g.addColorStop(0.48, '#f1d9a4'); // pale band
  g.addColorStop(0.56, '#f4ddab');
  g.addColorStop(0.61, '#e1aa62');
  g.addColorStop(0.68, '#c97a2f');
  g.addColorStop(1.0, '#a85d1f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Uneven frying: soft darker / lighter blotches
  for (let i = 0; i < 260; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const inBand = y > h * 0.45 && y < h * 0.6;
    const r = 10 + rand() * 50;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() < 0.6;
    grd.addColorStop(0, dark ? `rgba(110,50,10,${inBand ? 0.05 : 0.16})` : `rgba(255,220,150,${inBand ? 0.12 : 0.1})`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // Fine pores
  for (let i = 0; i < 9000; i++) {
    const y = rand() * h;
    const inBand = y > h * 0.45 && y < h * 0.6;
    ctx.fillStyle = inBand ? `rgba(200,150,80,${0.15 + rand() * 0.2})` : `rgba(90,40,8,${0.12 + rand() * 0.25})`;
    ctx.beginPath();
    ctx.arc(rand() * w, y, 0.5 + rand() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
};

/** Height map for the bumpy, porous fried surface. */
const createDoughBump = () => {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 1800; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 4 + rand() * 22;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, r);
    const v = rand() < 0.5 ? 255 : 0;
    grd.addColorStop(0, `rgba(${v},${v},${v},0.18)`);
    grd.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = grd;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 14000; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.25 + rand() * 0.4})`;
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, 0.6 + rand() * 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  return tex;
};

/** Powdered sugar: dense on the dome, thinning out towards the side. */
const createSugarAlpha = () => {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  const base = ctx.createLinearGradient(0, 0, 0, h * 0.46);
  base.addColorStop(0, 'rgba(255,255,255,0.95)');
  base.addColorStop(0.45, 'rgba(255,255,255,0.8)');
  base.addColorStop(0.8, 'rgba(255,255,255,0.25)');
  base.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h * 0.46);
  for (let i = 0; i < 26000; i++) {
    const y = Math.pow(rand(), 1.35) * h * 0.5;
    const a = (1 - y / (h * 0.5)) * (0.4 + rand() * 0.6);
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath();
    ctx.arc(rand() * w, y, 0.5 + rand() * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  // Dark gaps where sugar has melted into the crust
  for (let i = 0; i < 2500; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.3 + rand() * 0.5})`;
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h * 0.42, 0.6 + rand() * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  return tex;
};

let textures: { color: CanvasTexture; bump: CanvasTexture; sugar: CanvasTexture } | null = null;
const getTextures = () => (textures ??= { color: createDoughColor(), bump: createDoughBump(), sugar: createSugarAlpha() });

// ------------------------------------- bite shader --------------------------------------

export interface BiteUniforms {
  uBites: { value: Vector4[] };
  uBiteCount: { value: number };
  uDonutInv: { value: Matrix4 };
}

const NOISE_GLSL = /* glsl */ `
  float bHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float bNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(bHash(i), bHash(i + vec3(1,0,0)), f.x), mix(bHash(i + vec3(0,1,0)), bHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(bHash(i + vec3(0,0,1)), bHash(i + vec3(1,0,1)), f.x), mix(bHash(i + vec3(0,1,1)), bHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
`;

type Interior = 'dough' | 'none';

/** Patches a material so fragments inside any bite sphere are discarded. */
const patchBites = (shader: any, uniforms: BiteUniforms, interior: Interior) => {
  shader.uniforms.uBites = uniforms.uBites;
  shader.uniforms.uBiteCount = uniforms.uBiteCount;
  shader.uniforms.uDonutInv = uniforms.uDonutInv;

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uDonutInv;\nvarying vec3 vBitePos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBitePos = (uDonutInv * modelMatrix * vec4(transformed, 1.0)).xyz;');

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform vec4 uBites[${MAX_BITES}];\nuniform int uBiteCount;\nvarying vec3 vBitePos;\n${NOISE_GLSL}`)
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      for (int i = 0; i < ${MAX_BITES}; i++) {
        if (i >= uBiteCount) break;
        if (distance(vBitePos, uBites[i].xyz) < uBites[i].w) discard;
      }`,
    );

  if (interior === 'dough') {
    // Seen through a bite we look at the inside of the shell: soft crumb with air pockets,
    // a thin golden crust line, and the jam core in the middle
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float jamCore = 0.0;
        if (!gl_FrontFacing) {
          vec3 p = vBitePos;
          float holes = bNoise(p * 26.0) * 0.6 + bNoise(p * 55.0) * 0.4;
          vec3 crumb = mix(vec3(0.98, 0.88, 0.62), vec3(0.86, 0.68, 0.38), smoothstep(0.35, 0.8, holes));
          crumb *= 0.85 + 0.15 * bNoise(p * 9.0);
          float coreDist = length(p * vec3(1.0, 1.9, 1.0));
          jamCore = 1.0 - smoothstep(0.42, 0.5, coreDist + (bNoise(p * 7.0) - 0.5) * 0.12);
          float jamStain = (1.0 - smoothstep(0.5, 0.62, coreDist)) * (1.0 - jamCore);
          vec3 jam = vec3(0.42, 0.015, 0.04);
          diffuseColor.rgb = mix(mix(crumb, vec3(0.75, 0.35, 0.3), jamStain * 0.6), jam, jamCore);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if (!gl_FrontFacing) roughnessFactor = mix(0.9, 0.12, jamCore);`,
      );
  }
};

// ------------------------------------- bite surfaces ------------------------------------

// Doughnut outline for the shader [height, radius] (same as PROFILE, reordered)
const OUTLINE_GLSL = PROFILE.map(([r, y]) => `vec2(${y.toFixed(3)}, ${r.toFixed(3)})`).join(', ');

/**
 * The cut face of one bite: the inside of the bite sphere, kept only where it lies inside
 * the doughnut and outside every other bite. Coloured as soft crumb with air pockets and
 * the jam core where the cut goes through the middle.
 */
const createBiteSurfaceMaterial = (uniforms: BiteUniforms, index: number) => {
  const m = new MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.9, side: BackSide, sheen: 0.1, sheenColor: '#fff0c8', envMapIntensity: 0.25 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uBites = uniforms.uBites;
    shader.uniforms.uBiteCount = uniforms.uBiteCount;
    shader.uniforms.uDonutInv = uniforms.uDonutInv;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uDonutInv;\nvarying vec3 vBitePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBitePos = (uDonutInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec4 uBites[${MAX_BITES}];
        uniform int uBiteCount;
        varying vec3 vBitePos;
        ${NOISE_GLSL}
        const vec2 OUTLINE[${PROFILE.length}] = vec2[](${OUTLINE_GLSL});
        float outlineRadius(float y) {
          if (y <= OUTLINE[0].x || y >= OUTLINE[${PROFILE.length - 1}].x) return 0.0;
          for (int i = 1; i < ${PROFILE.length}; i++) {
            if (y <= OUTLINE[i].x) {
              vec2 a = OUTLINE[i - 1];
              vec2 b = OUTLINE[i];
              return mix(a.y, b.y, (y - a.x) / (b.x - a.x));
            }
          }
          return 0.0;
        }`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        vec3 p = vBitePos;
        if (length(p.xz) > outlineRadius(p.y) * 0.995) discard;
        for (int i = 0; i < ${MAX_BITES}; i++) {
          if (i >= uBiteCount) break;
          if (i != ${index} && distance(p, uBites[i].xyz) < uBites[i].w) discard;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float holes = bNoise(p * 24.0) * 0.6 + bNoise(p * 58.0) * 0.4;
        vec3 crumb = mix(vec3(0.86, 0.74, 0.5), vec3(0.66, 0.5, 0.27), smoothstep(0.42, 0.82, holes));
        crumb *= 0.88 + 0.12 * bNoise(p * 8.0);
        // thin golden crust line just under the outer surface
        float edge = outlineRadius(p.y) - length(p.xz);
        crumb = mix(vec3(0.72, 0.42, 0.14), crumb, smoothstep(0.015, 0.05, edge));
        float coreDist = length(p * vec3(1.0, 1.9, 1.0)) + (bNoise(p * 7.0) - 0.5) * 0.1;
        float jamCore = 1.0 - smoothstep(0.44, 0.5, coreDist);
        float jamStain = (1.0 - smoothstep(0.5, 0.66, coreDist)) * (1.0 - jamCore);
        vec3 jam = vec3(0.55, 0.02, 0.06);
        diffuseColor.rgb = mix(mix(crumb, vec3(0.86, 0.45, 0.38), jamStain * 0.7), jam, jamCore);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.92, 0.06, jamCore);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // crumb: small bumps from the air pockets (not on the jam)
        float h0 = bNoise(p * 40.0);
        normal = normalize(normal + (vec3(bNoise(p * 40.0 + 3.1), bNoise(p * 40.0 + 7.7), bNoise(p * 40.0 + 1.3)) - 0.5) * 0.9 * (1.0 - jamCore) * (0.5 + h0));`,
      );
  };
  m.customProgramCacheKey = () => `sufganiyah-bite-${index}`;
  return m;
};

const BiteSurface: React.FC<{ bite: Bite; index: number; uniforms: BiteUniforms }> = ({ bite, index, uniforms }) => {
  const material = useMemo(() => createBiteSurfaceMaterial(uniforms, index), [uniforms, index]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh position={[bite[0], bite[1], bite[2]]} scale={bite[3]} material={material}>
      <sphereGeometry args={[1, 48, 32]} />
    </mesh>
  );
};

// --------------------------------------- model ------------------------------------------

/** The doughnut itself. `bites` are carved out of it. */
export const Sufganiyah: React.FC<{ bites?: Bite[] }> = ({ bites }) => {
  const quality = useQuality();
  const groupRef = useRef<Group>(null);
  const uniforms = useMemo<BiteUniforms>(
    () => ({
      uBites: { value: Array.from({ length: MAX_BITES }, () => new Vector4()) },
      uBiteCount: { value: 0 },
      uDonutInv: { value: new Matrix4() },
    }),
    [],
  );
  const list = bites ?? [];
  const count = Math.min(list.length, MAX_BITES);
  for (let i = 0; i < count; i++) uniforms.uBites.value[i].set(...list[i]);
  uniforms.uBiteCount.value = count;

  const detail = quality === 'high' ? 1 : 0.6;
  const geometry = useMemo(() => new LatheGeometry(profilePoints(Math.round(80 * detail)), Math.round(96 * detail)), [detail]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const { color, bump, sugar } = getTextures();

  const doughMaterial = useMemo(() => {
    const m = new MeshPhysicalMaterial({
      map: color,
      bumpMap: bump,
      bumpScale: 2.2,
      roughness: 0.72,
      metalness: 0,
      sheen: 0.7,
      sheenRoughness: 0.55,
      sheenColor: '#ffd59a',
      envMapIntensity: 0.55,
      side: DoubleSide,
    });
    m.onBeforeCompile = (shader) => patchBites(shader, uniforms, 'dough');
    m.customProgramCacheKey = () => 'sufganiyah-dough';
    return m;
  }, [color, bump, uniforms]);

  const sugarMaterial = useMemo(() => {
    const m = new MeshPhysicalMaterial({
      color: '#fbfaf6',
      alphaMap: sugar,
      transparent: true,
      depthWrite: false,
      roughness: 1,
      sheen: 1,
      sheenColor: '#ffffff',
      bumpMap: bump,
      bumpScale: 3,
    });
    m.onBeforeCompile = (shader) => patchBites(shader, uniforms, 'none');
    m.customProgramCacheKey = () => 'sufganiyah-sugar';
    return m;
  }, [sugar, bump, uniforms]);

  const jamMaterial = useMemo(() => {
    const m = new MeshPhysicalMaterial({
      color: '#9a0b22',
      roughness: 0.07,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      sheen: 0,
      envMapIntensity: 1.6,
      ior: 1.4,
      specularIntensity: 1,
    });
    m.onBeforeCompile = (shader) => patchBites(shader, uniforms, 'none');
    m.customProgramCacheKey = () => 'sufganiyah-jam';
    return m;
  }, [uniforms]);

  useEffect(() => () => {
    doughMaterial.dispose();
    sugarMaterial.dispose();
    jamMaterial.dispose();
  }, [doughMaterial, sugarMaterial, jamMaterial]);

  useFrame(() => {
    if (!groupRef.current) return;
    groupRef.current.updateWorldMatrix(true, false);
    uniforms.uDonutInv.value.copy(groupRef.current.matrixWorld).invert();
  });

  return (
    <group ref={groupRef} dispose={null}>
      <mesh geometry={geometry} material={doughMaterial} castShadow receiveShadow />
      <mesh geometry={geometry} material={sugarMaterial} scale={1.006} renderOrder={1} />
      {list.slice(0, MAX_BITES).map((bite, i) => (
        <BiteSurface key={i} bite={bite} index={i} uniforms={uniforms} />
      ))}
      {/* Jam dollop on top, where the filling was piped in */}
      <mesh material={jamMaterial} position={[0.0, 0.67, 0.02]} scale={[1.1, 0.55, 0.95]} castShadow>
        <sphereGeometry args={[0.24, 40, 24]} />
      </mesh>
      <mesh material={jamMaterial} position={[0.13, 0.655, 0.12]} scale={[1, 0.45, 0.85]}>
        <sphereGeometry args={[0.12, 24, 16]} />
      </mesh>
      <mesh material={jamMaterial} position={[-0.1, 0.66, -0.1]} scale={[1, 0.4, 1]}>
        <sphereGeometry args={[0.09, 20, 14]} />
      </mesh>
    </group>
  );
};

// --------------------------------------- plate ------------------------------------------

const PLATE_PROFILE: [number, number][] = [
  [0, 0], [1.35, 0], [1.42, 0.02], [1.48, 0.04], [1.9, 0.12], [2.08, 0.18], [2.12, 0.2], [2.1, 0.215], [2.02, 0.2],
  [1.85, 0.15], [1.45, 0.065], [1.38, 0.055], [0, 0.055],
];

export const PLATE_TOP = 0.055;

export const Plate: React.FC = () => {
  const geometry = useMemo(() => {
    const curve = new CatmullRomCurve3(PLATE_PROFILE.map(([r, y]) => new Vector3(r, y, 0)), false, 'centripetal');
    return new LatheGeometry(curve.getPoints(120).map((p) => new Vector2(Math.max(p.x, 0), p.y)), 96);
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} receiveShadow castShadow>
      <meshPhysicalMaterial color="#c4c0b8" roughness={0.35} clearcoat={0.3} clearcoatRoughness={0.2} envMapIntensity={0.3} side={DoubleSide} />
    </mesh>
  );
};

// ----------------------------------- jam & crumbs ---------------------------------------

const JAM_COLOR = '#9a0b22';

let jamFluid: MeshPhysicalMaterial | null = null;
const getJamFluid = () =>
  (jamFluid ??= new MeshPhysicalMaterial({
    color: JAM_COLOR,
    roughness: 0.06,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.7,
  }));

/**
 * One jam flow: a glossy trickle that runs down the outside of the doughnut from a bite,
 * a drop that swells at the bottom, falls, and splashes into a growing puddle on the plate.
 * Everything is in world space (`path` is the trickle's route, ending where the drop hangs).
 */
export interface JamFlowSpec {
  id: number;
  path: Vector3[];
  plateY: number;
  delay: number;
}

const GRAVITY = 9.8;

export const JamFlow: React.FC<{ spec: JamFlowSpec }> = ({ spec }) => {
  const trickleRef = useRef<Mesh>(null);
  const neckRef = useRef<Mesh>(null);
  const dropRef = useRef<Mesh>(null);
  const puddleRef = useRef<Mesh>(null);
  const t = useRef(-spec.delay);
  const dropState = useRef({ y: 0, v: 0, cycle: 0 });

  const trickle = useMemo(() => {
    const curve = new CatmullRomCurve3(spec.path);
    return new TubeGeometry(curve, 64, 0.045, 12, false);
  }, [spec]);
  useEffect(() => () => trickle.dispose(), [trickle]);

  const end = spec.path[spec.path.length - 1];
  const totalIndices = trickle.index ? trickle.index.count : 0;
  const material = getJamFluid();

  useFrame((_s, delta) => {
    const dt = Math.min(delta, 0.05);
    t.current += dt;
    const time = t.current;
    if (time < 0) {
      if (trickleRef.current) trickleRef.current.visible = false;
      return;
    }
    // 1. The trickle oozes out and runs down (~1.8 s): slow start, then gravity takes over
    const run = Math.min(1, Math.pow(Math.min(time / 1.8, 1), 1.6));
    if (trickleRef.current) {
      trickleRef.current.visible = true;
      // whole quads only (6 indices each, 12 per ring)
      const rings = Math.floor(run * 64);
      trickle.setDrawRange(0, Math.min(totalIndices, rings * 12 * 6));
    }
    if (!dropRef.current || !neckRef.current || !puddleRef.current) return;
    if (run < 1) {
      dropRef.current.visible = neckRef.current.visible = false;
      return;
    }

    // 2. A drop swells at the end of the trickle, stretches, lets go and falls; repeats a few
    //    times with less jam each time, while the puddle on the plate grows
    const d = dropState.current;
    const local = time - 1.8 - d.cycle * 2.2;
    const cycles = 3;
    if (d.cycle >= cycles) {
      dropRef.current.visible = neckRef.current.visible = false;
      return;
    }
    const size = 1 - d.cycle * 0.22;
    if (local < 1.2) {
      // swelling + stretching
      const s = local / 1.2;
      const r = (0.04 + 0.05 * s) * size;
      const stretch = 0.04 + 0.16 * s * s;
      dropRef.current.visible = neckRef.current.visible = true;
      dropRef.current.position.set(end.x, end.y - stretch - r, end.z);
      dropRef.current.scale.set(r, r * (1 + 0.5 * s), r);
      neckRef.current.position.set(end.x, end.y - stretch / 2 - r * 0.3, end.z);
      neckRef.current.scale.set(0.035 * size * (1 - 0.4 * s), stretch + r * 0.6, 0.035 * size * (1 - 0.4 * s));
      d.y = dropRef.current.position.y;
      d.v = 0;
    } else {
      // falling
      neckRef.current.visible = false;
      d.v += GRAVITY * 0.55 * dt;
      d.y -= d.v * dt;
      const r = 0.085 * size;
      dropRef.current.position.set(end.x, d.y, end.z);
      dropRef.current.scale.set(r * 0.85, r * 1.35, r * 0.85);
      if (d.y - r < spec.plateY) {
        d.cycle += 1;
        dropRef.current.visible = false;
        puddleRef.current.visible = true;
      }
    }
  });

  useFrame((_s, delta) => {
    // Puddle grows after the first drop lands, and keeps spreading slowly
    const p = puddleRef.current;
    if (!p || !p.visible) return;
    const target = 0.16 + dropState.current.cycle * 0.08;
    const r = p.scale.x + (target - p.scale.x) * Math.min(1, delta * 3);
    p.scale.set(r, r * 0.16, r * 0.85);
  });

  return (
    <group dispose={null}>
      <mesh ref={trickleRef} geometry={trickle} material={material} visible={false} castShadow />
      <mesh ref={neckRef} material={material} visible={false}>
        <cylinderGeometry args={[1, 0.6, 1, 10]} />
      </mesh>
      <mesh ref={dropRef} material={material} visible={false} castShadow>
        <sphereGeometry args={[1, 20, 16]} />
      </mesh>
      <mesh ref={puddleRef} material={material} position={[end.x, spec.plateY, end.z]} scale={[0.001, 0.001, 0.001]} visible={false}>
        <sphereGeometry args={[1, 32, 12]} />
      </mesh>
    </group>
  );
};

const CRUMBS_PER_BITE = 14;
const MAX_CRUMBS = 260;

/** Crumbs and sugar dust that fall onto the plate on every bite (world space). */
export const Crumbs: React.FC<{ bursts: { id: number; origin: Vector3 }[]; plateY: number }> = ({ bursts, plateY }) => {
  const meshRef = useRef<InstancedMesh>(null);
  const particles = useRef<{ p: Vector3; v: Vector3; s: number; rot: number; landed: boolean }[]>([]);
  const seen = useRef(new Set<number>());
  const dummy = useMemo(() => new Object3D(), []);

  useEffect(() => {
    for (const b of bursts) {
      if (seen.current.has(b.id)) continue;
      seen.current.add(b.id);
      for (let i = 0; i < CRUMBS_PER_BITE; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 0.4 + Math.random() * 1.1;
        particles.current.push({
          p: b.origin.clone(),
          v: new Vector3(Math.cos(a) * sp, 0.6 + Math.random() * 1.2, Math.sin(a) * sp),
          s: 0.012 + Math.random() * 0.03,
          rot: Math.random() * Math.PI,
          landed: false,
        });
      }
    }
    if (particles.current.length > MAX_CRUMBS) particles.current.splice(0, particles.current.length - MAX_CRUMBS);
  }, [bursts]);

  useFrame((_s, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dt = Math.min(delta, 0.05);
    const list = particles.current;
    for (let i = 0; i < MAX_CRUMBS; i++) {
      const c = list[i];
      if (!c) {
        dummy.scale.setScalar(0);
      } else {
        if (!c.landed) {
          c.v.y -= GRAVITY * dt;
          c.p.addScaledVector(c.v, dt);
          c.rot += dt * 8;
          const plateRadius = Math.hypot(c.p.x, c.p.z);
          const floor = plateRadius < 2.0 ? plateY : plateY - 0.3;
          if (c.p.y - c.s < floor) {
            c.p.y = floor + c.s * 0.6;
            c.landed = true;
          }
        }
        dummy.position.copy(c.p);
        dummy.rotation.set(c.rot, c.rot * 0.7, 0);
        dummy.scale.set(c.s, c.s * 0.7, c.s * 0.9);
      }
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, MAX_CRUMBS]} frustumCulled={false} castShadow>
      <dodecahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#e3b06a" roughness={0.9} />
    </instancedMesh>
  );
};
