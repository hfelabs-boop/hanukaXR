import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  DodecahedronGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { useQuality } from './quality';
import { DRIZZLE_COLOR, DonutRecipe, FILLING_LOOK, GLAZE_COLOR, PRESET_RECIPES, TOPPING_SWATCH, Topping } from './donutStyles';

// =========================================================================================
// Photo-real sufganiyah, all procedural (no downloads):
//   - lathe-turned dough with the classic look: golden-brown fried top and bottom and a pale
//     band around the middle where it floated in the oil
//   - fried-dough pores (bump map), soft "sheen" of the crust, powdered sugar shell on top
//   - glossy dollop of the filling on top, the filling's core inside
//   - bites are carved out in the fragment shader; the inside shows soft crumb with air
//     pockets and the filling; crumbs fall on every bite
//   - styles (donutStyles.ts): the filling is only a colour in those shaders; a glaze with a
//     dripping edge and an optional drizzle is one more layer on the same geometry; the
//     decorations (sprinkles, nuts, kadayif...) are instanced, one draw call per kind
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
  /** Colour and glossiness of the filling */
  uFill: { value: Color };
  uFillRough: { value: number };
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
  shader.uniforms.uFill = uniforms.uFill;
  shader.uniforms.uFillRough = uniforms.uFillRough;

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uDonutInv;\nvarying vec3 vBitePos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBitePos = (uDonutInv * modelMatrix * vec4(transformed, 1.0)).xyz;');

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform vec4 uBites[${MAX_BITES}];\nuniform int uBiteCount;\nuniform vec3 uFill;\nuniform float uFillRough;\nvarying vec3 vBitePos;\n${NOISE_GLSL}`)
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
          vec3 jam = uFill * 0.78;
          diffuseColor.rgb = mix(mix(crumb, mix(crumb, uFill, 0.55), jamStain * 0.6), jam, jamCore);
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if (!gl_FrontFacing) roughnessFactor = mix(0.9, uFillRough + 0.05, jamCore);`,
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
    shader.uniforms.uFill = uniforms.uFill;
    shader.uniforms.uFillRough = uniforms.uFillRough;
    // which bite this is: a uniform, so that all the cut faces share one compiled shader
    shader.uniforms.uSelf = { value: index };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uDonutInv;\nvarying vec3 vBitePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBitePos = (uDonutInv * modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec4 uBites[${MAX_BITES}];
        uniform int uBiteCount;
        uniform vec3 uFill;
        uniform float uFillRough;
        uniform int uSelf;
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
          if (i != uSelf && distance(p, uBites[i].xyz) < uBites[i].w) discard;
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
        vec3 jam = uFill;
        diffuseColor.rgb = mix(mix(crumb, mix(crumb, uFill, 0.6), jamStain * 0.7), jam, jamCore);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(0.92, uFillRough, jamCore);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        // crumb: small bumps from the air pockets (not on the jam)
        float h0 = bNoise(p * 40.0);
        normal = normalize(normal + (vec3(bNoise(p * 40.0 + 3.1), bNoise(p * 40.0 + 7.7), bNoise(p * 40.0 + 1.3)) - 0.5) * 0.9 * (1.0 - jamCore) * (0.5 + h0));`,
      );
  };
  m.customProgramCacheKey = () => 'sufganiyah-bite';
  return m;
};

const WARM_UP_BITE: Bite = [0, 0.3, 0, 0.001];

const BiteSurface: React.FC<{ bite: Bite; index: number; uniforms: BiteUniforms }> = ({ bite, index, uniforms }) => {
  const material = useMemo(() => createBiteSurfaceMaterial(uniforms, index), [uniforms, index]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh position={[bite[0], bite[1], bite[2]]} scale={bite[3]} material={material}>
      <sphereGeometry args={[1, 48, 32]} />
    </mesh>
  );
};

// ------------------------------------- glaze --------------------------------------------

/** Glaze coverage: the whole dome, ending in a wavy edge with drips down the side. */
const createGlazeAlpha = () => {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fff';
  // wavy edge (whole waves, so it joins up around the sufganiyah)
  const edge = (x: number) => {
    const a = (x / w) * Math.PI * 2;
    return h * (0.415 + 0.022 * Math.sin(a * 5 + 0.6) + 0.014 * Math.sin(a * 11 + 2.1) + 0.008 * Math.sin(a * 23 + 4.0));
  };
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let x = 0; x <= w; x += 2) ctx.lineTo(x, edge(x));
  ctx.lineTo(w, 0);
  ctx.closePath();
  ctx.fill();
  // drips
  const drips = [0.06, 0.2, 0.31, 0.47, 0.58, 0.73, 0.86, 0.95];
  drips.forEach((u, i) => {
    const x = u * w;
    const len = h * (0.035 + 0.05 * ((i * 37) % 10) / 10);
    const half = 9 + ((i * 53) % 7);
    for (const dx of [-w, 0, w]) {
      ctx.beginPath();
      ctx.moveTo(x + dx - half * 1.8, edge(x) - 6);
      ctx.quadraticCurveTo(x + dx - half, edge(x) + len * 0.4, x + dx - half, edge(x) + len);
      ctx.arc(x + dx, edge(x) + len, half, Math.PI, 0, true);
      ctx.quadraticCurveTo(x + dx + half, edge(x) + len * 0.4, x + dx + half * 1.8, edge(x) - 6);
      ctx.closePath();
      ctx.fill();
    }
  });
  const tex = new CanvasTexture(c);
  tex.wrapS = RepeatWrapping;
  return tex;
};
let glazeAlpha: CanvasTexture | null = null;

// Top of the sufganiyah: for a distance from the axis, the height and the position along
// the texture (v). Used to draw straight drizzle lines and to place the decorations.
const TOP_SAMPLES = (() => {
  const n = 400;
  const pts = profilePoints(n);
  const out: { r: number; y: number; v: number }[] = [];
  for (let i = n; i >= 0; i--) {
    if (pts[i].y < 0.05) break;
    out.push({ r: pts[i].x, y: pts[i].y, v: i / n });
  }
  return out; // from the axis outwards
})();
const topAt = (radius: number) => {
  for (let i = 1; i < TOP_SAMPLES.length; i++) {
    const a = TOP_SAMPLES[i - 1];
    const b = TOP_SAMPLES[i];
    if (radius <= b.r) {
      const t = (radius - a.r) / Math.max(b.r - a.r, 1e-6);
      return { y: a.y + (b.y - a.y) * t, v: a.v + (b.v - a.v) * t, slope: (b.y - a.y) / Math.max(b.r - a.r, 1e-6) };
    }
  }
  const last = TOP_SAMPLES[TOP_SAMPLES.length - 1];
  return { y: last.y, v: last.v, slope: -4 };
};

/** Glaze colour with an optional drizzle: thin parallel lines across the top. */
const glazeMaps = new Map<string, CanvasTexture>();
const getGlazeMap = (color: string, drizzle: string | null) => {
  const key = `${color}|${drizzle}`;
  const cached = glazeMaps.get(key);
  if (cached) return cached;
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  if (drizzle) {
    ctx.fillStyle = drizzle;
    const width = 0.028; // line thickness in sufganiyah units
    for (let line = -0.84; line <= 0.84; line += 0.14) {
      const reach = Math.sqrt(0.92 * 0.92 - line * line);
      for (let t = -reach; t <= reach; t += 0.003) {
        // a slightly wavy line across the top, seen from above
        const x = line + 0.02 * Math.sin(t * 9 + line * 30);
        const z = t;
        const radius = Math.max(Math.hypot(x, z), 0.02);
        const u = (Math.atan2(x, z) / (Math.PI * 2) + 1) % 1; // as LatheGeometry maps it
        const { v } = topAt(radius);
        const dv = Math.abs(topAt(radius + 0.01).v - v) / 0.01; // texture v per unit of radius
        const ru = Math.min(((width / 2) / (Math.PI * 2 * radius)) * w, w * 0.25);
        const rv = Math.max((width / 2) * dv * h, 1.2);
        for (const du of [-1, 0, 1]) {
          ctx.beginPath();
          ctx.ellipse((u + du) * w, (1 - v) * h, ru, rv, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = RepeatWrapping;
  tex.anisotropy = 8;
  glazeMaps.set(key, tex);
  return tex;
};

// ----------------------------------- decorations ----------------------------------------

interface ToppingLook {
  geometry: () => BufferGeometry;
  count: number;
  /** size range (scale of the geometry) */
  size: [number, number];
  /** stretch along the piece's own x / y / z */
  stretch: [number, number, number];
  roughness: number;
  metalness: number;
  /** how far from the axis the pieces are scattered */
  ring: [number, number];
}
const toppingGeometry: Partial<Record<Topping, BufferGeometry>> = {};
const TOPPING_LOOK: Record<Topping, ToppingLook> = {
  sprinkles: { geometry: () => new CapsuleGeometry(0.35, 1.6, 2, 6), count: 130, size: [0.026, 0.032], stretch: [1, 1, 1], roughness: 0.35, metalness: 0, ring: [0.3, 0.84] },
  pistachio: { geometry: () => new DodecahedronGeometry(1, 0), count: 110, size: [0.018, 0.04], stretch: [1.2, 0.6, 0.9], roughness: 0.8, metalness: 0, ring: [0.28, 0.82] },
  hazelnut: { geometry: () => new IcosahedronGeometry(1, 0), count: 60, size: [0.035, 0.062], stretch: [1.1, 0.7, 1], roughness: 0.65, metalness: 0, ring: [0.3, 0.8] },
  kadayif: { geometry: () => new BoxGeometry(1, 1, 1), count: 220, size: [0.09, 0.17], stretch: [1, 0.07, 0.07], roughness: 0.55, metalness: 0, ring: [0.26, 0.8] },
  gold: { geometry: () => new SphereGeometry(1, 10, 8), count: 46, size: [0.022, 0.034], stretch: [1, 1, 1], roughness: 0.22, metalness: 1, ring: [0.3, 0.84] },
  coconut: { geometry: () => new BoxGeometry(1, 1, 1), count: 200, size: [0.035, 0.07], stretch: [1, 0.08, 0.3], roughness: 0.9, metalness: 0, ring: [0.26, 0.86] },
};

/** Decorations vanish with the bite that takes the spot they lie on. */
const patchToppingBites = (shader: any, uniforms: BiteUniforms) => {
  shader.uniforms.uBites = uniforms.uBites;
  shader.uniforms.uBiteCount = uniforms.uBiteCount;
  shader.uniforms.uDonutInv = uniforms.uDonutInv;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uDonutInv;\nvarying vec3 vPiece;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPiece = (uDonutInv * modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform vec4 uBites[${MAX_BITES}];\nuniform int uBiteCount;\nvarying vec3 vPiece;`)
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      for (int i = 0; i < ${MAX_BITES}; i++) {
        if (i >= uBiteCount) break;
        if (distance(vPiece, uBites[i].xyz) < uBites[i].w + 0.03) discard;
      }`,
    );
};

const ToppingLayer: React.FC<{ kind: Topping; seed: number; uniforms: BiteUniforms; lift: number }> = ({ kind, seed, uniforms, lift }) => {
  const ref = useRef<InstancedMesh>(null);
  const look = TOPPING_LOOK[kind];
  const geometry = (toppingGeometry[kind] ??= look.geometry());
  const material = useMemo(() => {
    const m = new MeshStandardMaterial({ roughness: look.roughness, metalness: look.metalness, envMapIntensity: look.metalness ? 1.4 : 0.6 });
    m.onBeforeCompile = (shader) => patchToppingBites(shader, uniforms);
    m.customProgramCacheKey = () => 'sufganiyah-topping';
    return m;
  }, [look, uniforms]);
  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    // the same scatter every time (so a style always looks the same)
    let state = 9301 + seed * 7919;
    const random = () => ((state = (state * 16807) % 2147483647) / 2147483647);
    const colors = TOPPING_SWATCH[kind];
    const color = new Color();
    const normal = new Vector3();
    const tangent = new Vector3();
    const side = new Vector3();
    const basis = new Matrix4();
    const dummy = new Object3D();
    for (let i = 0; i < look.count; i++) {
      const angle = random() * Math.PI * 2;
      const radius = Math.sqrt(look.ring[0] ** 2 + random() * (look.ring[1] ** 2 - look.ring[0] ** 2));
      const { y, slope } = topAt(radius);
      const sx = Math.sin(angle);
      const cz = Math.cos(angle);
      normal.set(-slope * sx, 1, -slope * cz).normalize();
      // lying on the surface, turned at random
      tangent.set(random() - 0.5, random() - 0.5, random() - 0.5);
      tangent.addScaledVector(normal, -tangent.dot(normal)).normalize();
      side.crossVectors(tangent, normal);
      basis.makeBasis(tangent, normal, side);
      dummy.quaternion.setFromRotationMatrix(basis);
      const size = look.size[0] + random() * (look.size[1] - look.size[0]);
      dummy.scale.set(size * look.stretch[0], size * look.stretch[1], size * look.stretch[2]);
      // on top of the coating; long pieces pile up a little
      const pile = kind === 'kadayif' || kind === 'coconut' ? random() * 0.03 : 0;
      dummy.position.set(radius * sx, y, radius * cz).addScaledVector(normal, lift + size * look.stretch[1] * 0.5 + pile);
      if (kind === 'kadayif') dummy.rotateZ((random() - 0.5) * 0.5);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(colors[Math.floor(random() * colors.length)]));
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [kind, seed, look, lift]);

  return <instancedMesh ref={ref} args={[geometry, material, look.count]} frustumCulled={false} />;
};

// --------------------------------------- model ------------------------------------------

/** The doughnut itself. `bites` are carved out of it. */
export const Sufganiyah: React.FC<{ bites?: Bite[]; recipe?: DonutRecipe }> = ({ bites, recipe = PRESET_RECIPES.classic }) => {
  const quality = useQuality();
  const groupRef = useRef<Group>(null);
  const uniforms = useMemo<BiteUniforms>(
    () => ({
      uBites: { value: Array.from({ length: MAX_BITES }, () => new Vector4()) },
      uBiteCount: { value: 0 },
      uDonutInv: { value: new Matrix4() },
      uFill: { value: new Color() },
      uFillRough: { value: 0.1 },
    }),
    [],
  );
  // The filling is only a colour and a glossiness: changing it never touches the shaders
  const filling = FILLING_LOOK[recipe.filling];
  uniforms.uFill.value.set(filling.color);
  uniforms.uFillRough.value = filling.roughness;
  const glazed = recipe.coating !== 'sugar';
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

  // Glaze: one more layer on the same geometry, cut off at a dripping edge
  const glazeMaterial = useMemo(() => {
    const m = new MeshPhysicalMaterial({
      alphaMap: (glazeAlpha ??= createGlazeAlpha()),
      alphaTest: 0.5,
      roughness: 0.16,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.3,
      side: DoubleSide,
    });
    m.onBeforeCompile = (shader) => patchBites(shader, uniforms, 'none');
    m.customProgramCacheKey = () => 'sufganiyah-glaze';
    return m;
  }, [uniforms]);
  if (recipe.coating !== 'sugar') {
    const map = getGlazeMap(GLAZE_COLOR[recipe.coating], recipe.drizzle === 'none' ? null : DRIZZLE_COLOR[recipe.drizzle]);
    if (glazeMaterial.map !== map) {
      // (the material always has a map once it is first shown, so this is not a recompile)
      glazeMaterial.map = map;
    }
  }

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
    glazeMaterial.dispose();
  }, [doughMaterial, sugarMaterial, jamMaterial, glazeMaterial]);
  // The dollop on top is the filling
  jamMaterial.color.set(recipe.filling === 'jam' ? '#9a0b22' : filling.color);
  jamMaterial.roughness = filling.roughness;
  jamMaterial.clearcoatRoughness = 0.05 + filling.roughness * 0.6;
  jamMaterial.envMapIntensity = filling.roughness < 0.2 ? 1.6 : 0.8;

  useFrame(() => {
    if (!groupRef.current) return;
    groupRef.current.updateWorldMatrix(true, false);
    uniforms.uDonutInv.value.copy(groupRef.current.matrixWorld).invert();
  });

  return (
    <group ref={groupRef} dispose={null}>
      <mesh geometry={geometry} material={doughMaterial} castShadow receiveShadow />
      <mesh geometry={geometry} material={sugarMaterial} scale={1.006} renderOrder={1} visible={!glazed} />
      {glazed && <mesh geometry={geometry} material={glazeMaterial} scale={1.014} castShadow />}
      {recipe.toppings.map((kind, i) => (
        <ToppingLayer key={kind} kind={kind} seed={i + 1} uniforms={uniforms} lift={glazed ? 0.012 : 0.004} />
      ))}
      {/* Before the first bite: a speck inside the dough, so the cut-face shader is compiled
          while loading and not at the first bite */}
      {(list.length ? list.slice(0, MAX_BITES) : [WARM_UP_BITE]).map((bite, i) => (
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

// ----------------------------------- crumbs ---------------------------------------

const GRAVITY = 9.8;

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
