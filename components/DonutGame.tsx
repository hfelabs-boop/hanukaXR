import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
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
// Sufganiyah game: the doughnut follows the player's hand; bringing it to the mouth and
// "chewing" (mouth open -> closed) takes a bite. Bites are carved out of the model in the
// fragment shader, so no geometry has to be rebuilt.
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
const BITE_DISTANCE = 1.25; // how close (world units) the doughnut must be to the mouth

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

export const Sufganiyah: React.FC<{ biteCount?: number }> = ({ biteCount = 0 }) => {
  const groupRef = useRef<Group>(null);
  const uniforms = useMemo<BiteUniforms>(
    () => ({
      uBites: { value: BITE_SPHERES.map(([x, y, z, r]) => new Vector4(x, y, z, r)) },
      uBiteCount: { value: 0 },
      uDonutInv: { value: new Matrix4() },
    }),
    [],
  );
  uniforms.uBiteCount.value = Math.min(biteCount, BITE_SPHERES.length);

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

const IDLE_POSITION = new Vector3(0, 1.1, 0.3);

export const DonutGame: React.FC<DonutGameProps> = ({ onWin, onProgress }) => {
  const donutRef = useRef<Group>(null);
  const mouthRef = useRef<Mesh>(null);
  const [bites, setBites] = useState(0);
  const bitesRef = useRef(0);
  const armed = useRef(false); // mouth was opened wide next to the doughnut
  const lastBiteTime = useRef(0);
  const squash = useRef(0);
  const target = useMemo(() => new Vector3(), []);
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
    const { hand, mouth } = donutStore.current;
    const donut = donutRef.current;
    const now = state.clock.getElapsedTime();

    // Marker showing where the game "sees" the mouth: opens and closes with it
    if (mouthRef.current) {
      mouthRef.current.visible = mouth.present && bitesRef.current < TOTAL_BITES;
      mouthRef.current.position.set(mouth.x, mouth.y, 0.6);
      const open = Math.min(1, mouth.open / 0.6);
      mouthRef.current.scale.set(1, 0.25 + open * 0.9, 1);
    }

    if (!donut || bitesRef.current >= TOTAL_BITES) return;

    // The doughnut sits in the hand; without a hand it waits in the middle, turning slowly
    const frames = Math.min(delta, 0.25) * 60;
    const smoothing = 1 - Math.pow(0.75, frames);
    if (hand.present) {
      target.set(hand.x, hand.y, 0.3);
      donut.rotation.y += (0 - donut.rotation.y) * smoothing * 0.5;
    } else {
      target.copy(IDLE_POSITION);
      donut.rotation.y += delta * 0.6;
    }
    donut.position.lerp(target, smoothing);

    // Little squash-and-stretch after every bite
    squash.current = Math.max(0, squash.current - delta * 4);
    const s = 0.85 * (1 - 0.12 * Math.sin(squash.current * Math.PI));
    donut.scale.set(0.85 + (0.85 - s), s, 0.85 + (0.85 - s));

    // Bite = mouth opened wide next to the doughnut, then closed
    const near = hand.present && mouth.present && Math.hypot(donut.position.x - mouth.x, donut.position.y - mouth.y) < BITE_DISTANCE;
    if (!near) {
      armed.current = false;
    } else if (mouth.open > MOUTH_OPEN) {
      armed.current = true;
    } else if (armed.current && mouth.open < MOUTH_CLOSED && now - lastBiteTime.current > 0.3) {
      armed.current = false;
      lastBiteTime.current = now;
      bitesRef.current += 1;
      squash.current = 1;
      playCrunch();
      setBites(bitesRef.current);
    }
  });

  return (
    <>
      <ambientLight intensity={0.15} />
      <directionalLight position={[2, 5, 6]} intensity={0.7} />

      {!finished && (
        <group ref={donutRef} position={IDLE_POSITION} rotation={[0.3, 0, 0]} scale={0.85}>
          <Sufganiyah biteCount={bites} />
        </group>
      )}

      {/* Mouth marker */}
      <mesh ref={mouthRef} visible={false}>
        <torusGeometry args={[0.42, 0.035, 10, 40]} />
        <meshBasicMaterial color={[2.2, 0.5, 0.6]} toneMapped={false} transparent opacity={0.85} depthTest={false} />
      </mesh>

      {finished && <Confetti />}
    </>
  );
};
