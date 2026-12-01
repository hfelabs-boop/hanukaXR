import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import {
  AudioContext as ThreeAudioContext,
  CanvasTexture,
  DoubleSide,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  SRGBColorSpace,
  Vector3,
  Vector4,
} from 'three';
import { donutStore } from './DonutTracker';
import { Confetti } from './Confetti';
import { playAreaFor } from './layout';

// =========================================================================================
// Sufganiyah game: the doughnut floats in front of the player (it can be turned around with
// the mouse or a finger); every "chew" (mouth open -> closed) takes a bite. Bites are carved
// out of the model in the fragment shader, so no geometry has to be rebuilt.
// =========================================================================================

// The player aims with the head and bites wherever the aim ring is, so bites are free-form:
// up to MAX_BITES spheres are carved out, and the doughnut is finished once most of it is gone.
const MAX_BITES = 24;
const BITE_RADIUS = 0.52; // in doughnut-local units (the doughnut's radius is 1)
const FINISHED_FRACTION = 0.85;
const HEIGHT = 0.62; // the doughnut is a sphere flattened to this height

// Points spread through the doughnut, used to measure how much of it has been eaten
const VOLUME_SAMPLES: [number, number, number][] = (() => {
  const pts: [number, number, number][] = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  while (pts.length < 500) {
    const x = rand(), y = rand(), z = rand();
    if (x * x + y * y + z * z <= 1) pts.push([x, y * HEIGHT, z]);
  }
  return pts;
})();

const insideAnyBite = (x: number, y: number, z: number, bites: Bite[]) =>
  bites.some(([bx, by, bz, r]) => (x - bx) ** 2 + (y - by) ** 2 + (z - bz) ** 2 < r * r);

const eatenFraction = (bites: Bite[]) =>
  VOLUME_SAMPLES.filter(([x, y, z]) => insideAnyBite(x, y, z, bites)).length / VOLUME_SAMPLES.length;

// Mouth-open ratio (lip gap / mouth width) thresholds: open wide, then close to bite
const MOUTH_OPEN = 0.32;
const MOUTH_CLOSED = 0.14;

// ----------------------------------- doughnut model -------------------------------------

/** Fried dough: golden top and bottom, pale band around the middle, powdered sugar on top. */
const createDoughTexture = () => {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  // Canvas top = top of the doughnut
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0.0, '#c98233');
  g.addColorStop(0.36, '#c47a2c');
  g.addColorStop(0.47, '#f3dfa8');
  g.addColorStop(0.58, '#f0d79a');
  g.addColorStop(0.68, '#c98233');
  g.addColorStop(1.0, '#a8611f');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // Powdered sugar: dense at the very top, thinning out towards the pale band
  const sugar = ctx.createLinearGradient(0, 0, 0, h * 0.45);
  sugar.addColorStop(0, 'rgba(255,255,255,0.75)');
  sugar.addColorStop(0.6, 'rgba(255,255,255,0.35)');
  sugar.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sugar;
  ctx.fillRect(0, 0, w, h * 0.45);
  for (let i = 0; i < 2600; i++) {
    const y = Math.pow(Math.random(), 1.6) * h * 0.47;
    ctx.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.5})`;
    ctx.beginPath();
    ctx.arc(Math.random() * w, y, 0.6 + Math.random() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
};

let doughTexture: CanvasTexture | null = null;
const getDoughTexture = () => (doughTexture ??= createDoughTexture());

interface BiteUniforms {
  uBites: { value: Vector4[] };
  uBiteCount: { value: number };
  uDonutInv: { value: Matrix4 };
}

/** Patches a standard material so fragments inside any bite sphere are discarded. */
const applyBiteShader = (shader: any, uniforms: BiteUniforms, showInterior: boolean) => {
  shader.uniforms.uBites = uniforms.uBites;
  shader.uniforms.uBiteCount = uniforms.uBiteCount;
  shader.uniforms.uDonutInv = uniforms.uDonutInv;

  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform mat4 uDonutInv;\nvarying vec3 vBitePos;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBitePos = (uDonutInv * modelMatrix * vec4(transformed, 1.0)).xyz;');

  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform vec4 uBites[${MAX_BITES}];\nuniform int uBiteCount;\nvarying vec3 vBitePos;`)
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      for (int i = 0; i < ${MAX_BITES}; i++) {
        if (i >= uBiteCount) break;
        if (distance(vBitePos, uBites[i].xyz) < uBites[i].w) discard;
      }`,
    );

  if (showInterior) {
    // Inside of the doughnut (seen through the bites): soft dough with jam in the middle
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      if (!gl_FrontFacing) {
        float core = 1.0 - smoothstep(0.25, 0.6, length(vBitePos * vec3(1.0, 1.7, 1.0)));
        diffuseColor.rgb = mix(vec3(0.80, 0.62, 0.30), vec3(0.45, 0.01, 0.05), core);
      }`,
    );
  }
};

/** One bite: [x, y, z, radius] in doughnut-local space */
export type Bite = [number, number, number, number];
const NO_BITES: Bite[] = [];

export const Sufganiyah: React.FC<{ bites?: Bite[] }> = ({ bites = NO_BITES }) => {
  const groupRef = useRef<Group>(null);
  const uniforms = useMemo<BiteUniforms>(
    () => ({
      uBites: { value: Array.from({ length: MAX_BITES }, () => new Vector4()) },
      uBiteCount: { value: 0 },
      uDonutInv: { value: new Matrix4() },
    }),
    [],
  );
  const count = Math.min(bites.length, MAX_BITES);
  for (let i = 0; i < count; i++) uniforms.uBites.value[i].set(...bites[i]);
  uniforms.uBiteCount.value = count;

  useFrame(() => {
    if (!groupRef.current) return;
    groupRef.current.updateWorldMatrix(true, false);
    uniforms.uDonutInv.value.copy(groupRef.current.matrixWorld).invert();
  });

  return (
    <group ref={groupRef}>
      {/* Dough */}
      <mesh scale={[1, HEIGHT, 1]} castShadow>
        <sphereGeometry args={[1, 56, 36]} />
        <meshStandardMaterial
          map={getDoughTexture()}
          roughness={0.85}
          metalness={0}
          envMapIntensity={0.35}
          side={DoubleSide}
          onBeforeCompile={(shader) => applyBiteShader(shader, uniforms, true)}
          customProgramCacheKey={() => 'sufganiyah-dough'}
        />
      </mesh>
      {/* Jam filling: hidden inside until a bite exposes it */}
      <mesh scale={[1, 0.5, 1]}>
        <sphereGeometry args={[0.5, 28, 18]} />
        <meshStandardMaterial
          color="#8f0d24"
          roughness={0.2}
          metalness={0.05}
          side={DoubleSide}
          onBeforeCompile={(shader) => applyBiteShader(shader, uniforms, false)}
          customProgramCacheKey={() => 'sufganiyah-jam'}
        />
      </mesh>
      {/* Jam on top */}
      <mesh position={[0, 0.6, 0]} scale={[1, 0.5, 1]}>
        <sphereGeometry args={[0.23, 24, 16]} />
        <meshStandardMaterial
          color="#b3122e"
          roughness={0.12}
          metalness={0.1}
          envMapIntensity={1.4}
          onBeforeCompile={(shader) => applyBiteShader(shader, uniforms, false)}
          customProgramCacheKey={() => 'sufganiyah-jam'}
        />
      </mesh>
    </group>
  );
};

/** Slowly turning doughnut shown before the game starts. */
export const DonutPreview: React.FC = () => {
  const ref = useRef<Group>(null);
  useFrame((_s, delta) => {
    if (ref.current) ref.current.rotation.y += delta * 0.6;
  });
  return (
    <group ref={ref} position={[0, 1.1, 0]} rotation={[0.35, 0, 0]} scale={1.5}>
      <Sufganiyah />
    </group>
  );
};

// -------------------------------------- game --------------------------------------------

const playCrunch = () => {
  try {
    const ctx = ThreeAudioContext.getContext() as unknown as globalThis.AudioContext;
    if (ctx.state !== 'running') return;
    const length = Math.floor(ctx.sampleRate * 0.18);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp((-i / length) * 5) * (i % 90 < 45 ? 1 : 0.4);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1800;
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
  } catch {
    // no audio
  }
};

interface DonutGameProps {
  onWin?: () => void;
  /** Called with the percentage of the sufganiyah eaten so far (0-100) */
  onProgress?: (percent: number) => void;
}

const DONUT_POSITION: [number, number, number] = [0, 1.25, 0];
const DONUT_SCALE = 1.25;
const AIM_DISTANCE = 1.5; // the aim ring floats this far in front of the doughnut, towards the viewer

export const DonutGame: React.FC<DonutGameProps> = ({ onWin, onProgress }) => {
  const size = useThree((state) => state.size);
  const donutRef = useRef<Group>(null);
  const aimRef = useRef<Group>(null);
  const ringRef = useRef<Mesh>(null);
  const [biteList, setBiteList] = useState<Bite[]>([]);
  const biteListRef = useRef<Bite[]>([]);
  const armed = useRef(false); // mouth has been opened wide
  const lastBiteTime = useRef(0);
  const squash = useRef(0);
  const doneRef = useRef(false);
  const v = useMemo(
    () => ({
      origin: new Vector3(), dir: new Vector3(), p: new Vector3(),
      aim: new Vector3(), right: new Vector3(), up: new Vector3(), toCamera: new Vector3(), center: new Vector3(),
      ax: 0, ay: 0,
    }),
    [],
  );

  const eaten = useMemo(() => eatenFraction(biteList), [biteList]);
  const finished = eaten >= FINISHED_FRACTION || biteList.length >= MAX_BITES;
  doneRef.current = finished;
  const percent = finished ? 100 : Math.min(99, Math.round((eaten / FINISHED_FRACTION) * 100));

  // Progress is mirrored to the DOM so automated tests can follow the game state
  useEffect(() => {
    document.body.dataset.bites = String(biteList.length);
    document.body.dataset.eaten = String(percent);
    onProgress?.(percent);
  }, [biteList, percent, onProgress]);

  useEffect(() => {
    if (finished) onWin?.();
  }, [finished, onWin]);

  useFrame((state, delta) => {
    const { mouth } = donutStore.current;
    const donut = donutRef.current;
    const aim = aimRef.current;
    const now = state.clock.getElapsedTime();
    if (!donut || !aim || doneRef.current) {
      if (aim) aim.visible = false;
      return;
    }

    // The sufganiyah floats in the middle and bobs gently; the player can orbit around it
    // with the mouse or a finger (OrbitControls in GameScene)
    donut.position.y = DONUT_POSITION[1] + Math.sin(now * 1.3) * 0.05;

    // Little squash-and-stretch after every bite
    squash.current = Math.max(0, squash.current - delta * 4);
    const s = DONUT_SCALE * (1 - 0.12 * Math.sin(squash.current * Math.PI));
    donut.scale.set(2 * DONUT_SCALE - s, s, 2 * DONUT_SCALE - s);

    // --- Aim ring: follows the head (mirrored, amplified so small head movements are enough)
    aim.visible = mouth.present;
    if (!mouth.present) {
      armed.current = false;
      return;
    }
    const area = playAreaFor(size.width, size.height);
    const targetX = MathUtils.clamp((0.5 - mouth.x) * area.width * 1.3, -2.2, 2.2);
    const targetY = MathUtils.clamp((0.5 - mouth.y) * area.height * 1.8, -1.6, 1.6);
    const k = 1 - Math.pow(0.7, Math.min(delta, 0.25) * 60);
    v.ax += (targetX - v.ax) * k;
    v.ay += (targetY - v.ay) * k;
    // Offsets are applied along the camera's right / up axes, so the ring moves the same way
    // on screen however the player has turned the view
    const camera = state.camera;
    v.center.set(DONUT_POSITION[0], DONUT_POSITION[1], DONUT_POSITION[2]);
    v.right.setFromMatrixColumn(camera.matrixWorld, 0);
    v.up.setFromMatrixColumn(camera.matrixWorld, 1);
    v.toCamera.copy(camera.position).sub(v.center).normalize();
    v.aim.copy(v.center).addScaledVector(v.toCamera, AIM_DISTANCE).addScaledVector(v.right, v.ax).addScaledVector(v.up, v.ay);
    aim.position.copy(v.aim);
    if (ringRef.current) {
      const open = Math.min(1, mouth.open / 0.6);
      ringRef.current.scale.set(1, 0.3 + open * 0.9, 1); // opens and closes with the mouth
    }

    // --- Bite = mouth opened wide, then closed; taken where the ring is aiming
    if (mouth.open > MOUTH_OPEN) {
      armed.current = true;
    } else if (armed.current && mouth.open < MOUTH_CLOSED && now - lastBiteTime.current > 0.3) {
      armed.current = false;
      lastBiteTime.current = now;

      // Ray from the camera through the ring, in doughnut-local space; the bite lands on
      // the first piece of doughnut the ray meets that has not been eaten yet
      donut.updateWorldMatrix(true, false);
      donut.worldToLocal(v.origin.copy(state.camera.position));
      donut.worldToLocal(v.dir.copy(v.aim)).sub(v.origin).normalize();
      const bites = biteListRef.current;
      for (let t = 0; t < 14; t += 0.06) {
        v.p.copy(v.origin).addScaledVector(v.dir, t);
        const inside = v.p.x * v.p.x + (v.p.y / HEIGHT) ** 2 + v.p.z * v.p.z <= 1;
        if (inside && !insideAnyBite(v.p.x, v.p.y, v.p.z, bites)) {
          const bite: Bite = [v.p.x, v.p.y, v.p.z, BITE_RADIUS];
          biteListRef.current = [...bites, bite];
          squash.current = 1;
          playCrunch();
          setBiteList(biteListRef.current);
          break;
        }
      }
    }
  });

  return (
    <>
      <ambientLight intensity={0.15} />
      <directionalLight position={[2, 5, 6]} intensity={0.7} />

      {!finished && (
        <group ref={donutRef} position={DONUT_POSITION} rotation={[0.3, 0.5, 0]} scale={DONUT_SCALE}>
          <Sufganiyah bites={biteList} />
        </group>
      )}

      {/* Aim ring: where the next bite will be taken */}
      <group ref={aimRef} visible={false}>
        <Billboard>
          <mesh ref={ringRef} renderOrder={10}>
            <torusGeometry args={[0.3, 0.028, 10, 40]} />
            <meshBasicMaterial color={[2.4, 0.5, 0.7]} toneMapped={false} transparent opacity={0.9} depthTest={false} />
          </mesh>
          <mesh renderOrder={10}>
            <circleGeometry args={[0.035, 16]} />
            <meshBasicMaterial color={[2.4, 0.5, 0.7]} toneMapped={false} depthTest={false} />
          </mesh>
        </Billboard>
      </group>

      {finished && <Confetti />}
    </>
  );
};
