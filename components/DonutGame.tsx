import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import {
  AudioContext as ThreeAudioContext,
  CanvasTexture,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  SRGBColorSpace,
  Vector3,
  Vector4,
} from 'three';
import { donutStore } from './DonutTracker';
import { Confetti } from './Confetti';

// =========================================================================================
// Sufganiyah game: the doughnut floats in front of the player (it can be turned around with
// the mouse or a finger); every "chew" (mouth open -> closed) takes a bite. Bites are carved
// out of the model in the fragment shader, so no geometry has to be rebuilt.
// =========================================================================================

export const TOTAL_BITES = 8;

// Bite spheres in doughnut-local space [x, y, z, radius], eaten from one side to the other.
// The last bite (number TOTAL_BITES) finishes whatever is left.
const BITE_SPHERES: [number, number, number, number][] = [
  [0.95, 0.1, 0.45, 0.55],
  [0.9, 0.0, -0.5, 0.58],
  [0.4, 0.15, 0.85, 0.6],
  [0.3, 0.0, -0.8, 0.62],
  [0.25, 0.1, 0.05, 0.66],
  [-0.45, 0.1, 0.7, 0.66],
  [-0.55, 0.0, -0.55, 0.7],
];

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
    .replace('#include <common>', `#include <common>\nuniform vec4 uBites[${BITE_SPHERES.length}];\nuniform int uBiteCount;\nvarying vec3 vBitePos;`)
    .replace(
      '#include <clipping_planes_fragment>',
      `#include <clipping_planes_fragment>
      for (int i = 0; i < ${BITE_SPHERES.length}; i++) {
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
      uBites: { value: BITE_SPHERES.map(([x, y, z, r]) => new Vector4(x, y, z, r)) },
      uBiteCount: { value: 0 },
      uDonutInv: { value: new Matrix4() },
    }),
    [],
  );
  const count = Math.min(bites.length, BITE_SPHERES.length);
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
      <mesh scale={[1, 0.62, 1]} castShadow>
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
  onProgress?: (bites: number) => void;
}

const DONUT_POSITION: [number, number, number] = [0, 1.25, 0];

export const DonutGame: React.FC<DonutGameProps> = ({ onWin, onProgress }) => {
  const donutRef = useRef<Group>(null);
  const meterRef = useRef<Mesh>(null);
  const [biteList, setBiteList] = useState<Bite[]>([]);
  const bites = biteList.length;
  const bitesRef = useRef(0);
  const camLocal = useMemo(() => new Vector3(), []);
  const armed = useRef(false); // mouth has been opened wide
  const lastBiteTime = useRef(0);
  const squash = useRef(0);
  const finished = bites >= TOTAL_BITES;

  // Progress is mirrored to the DOM so automated tests can follow the game state
  useEffect(() => {
    document.body.dataset.bites = String(bites);
    onProgress?.(bites);
  }, [bites, onProgress]);

  useEffect(() => {
    if (finished) onWin?.();
  }, [finished, onWin]);

  useFrame((state, delta) => {
    const { mouth } = donutStore.current;
    const donut = donutRef.current;
    const now = state.clock.getElapsedTime();

    // "Mouth meter" under the sufganiyah: opens and closes with the player's mouth
    if (meterRef.current) {
      meterRef.current.visible = mouth.present && bitesRef.current < TOTAL_BITES;
      const open = Math.min(1, mouth.open / 0.6);
      meterRef.current.scale.set(1, 0.2 + open * 1.0, 1);
    }

    if (!donut || bitesRef.current >= TOTAL_BITES) return;

    // The sufganiyah floats in the middle and bobs gently; the player can orbit around it
    // with the mouse or a finger (OrbitControls in GameScene)
    donut.position.y = DONUT_POSITION[1] + Math.sin(now * 1.3) * 0.05;

    // Little squash-and-stretch after every bite
    squash.current = Math.max(0, squash.current - delta * 4);
    const base = 1.25;
    const s = base * (1 - 0.12 * Math.sin(squash.current * Math.PI));
    donut.scale.set(base + (base - s), s, base + (base - s));

    // Bite = mouth opened wide, then closed
    if (!mouth.present) {
      armed.current = false;
    } else if (mouth.open > MOUTH_OPEN) {
      armed.current = true;
    } else if (armed.current && mouth.open < MOUTH_CLOSED && now - lastBiteTime.current > 0.3) {
      armed.current = false;
      lastBiteTime.current = now;
      // Take the bite out of the side facing the player: the bite pattern (which starts at
      // +X) is turned around the doughnut's axis towards the camera
      const [bx, by, bz, br] = BITE_SPHERES[Math.min(bitesRef.current, BITE_SPHERES.length - 1)];
      donut.worldToLocal(camLocal.copy(state.camera.position));
      const angle = Math.atan2(camLocal.z, camLocal.x);
      const bite: Bite = [bx * Math.cos(angle) - bz * Math.sin(angle), by, bx * Math.sin(angle) + bz * Math.cos(angle), br];
      bitesRef.current += 1;
      squash.current = 1;
      playCrunch();
      setBiteList((list) => [...list, bite]);
    }
  });

  return (
    <>
      <ambientLight intensity={0.15} />
      <directionalLight position={[2, 5, 6]} intensity={0.7} />

      {!finished && (
        <group ref={donutRef} position={DONUT_POSITION} rotation={[0.3, 0.5, 0]} scale={1.25}>
          <Sufganiyah bites={biteList} />
        </group>
      )}

      {/* Mouth meter */}
      <Billboard position={[0, -0.55, 0]}>
        <mesh ref={meterRef} visible={false}>
          <torusGeometry args={[0.3, 0.03, 10, 40]} />
          <meshBasicMaterial color={[2.2, 0.5, 0.6]} toneMapped={false} transparent opacity={0.85} />
        </mesh>
      </Billboard>

      {finished && <Confetti />}
    </>
  );
};
