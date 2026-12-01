import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import { AudioContext as ThreeAudioContext, Group, MathUtils, Mesh, Vector3 } from 'three';
import { donutStore } from './DonutTracker';
import { Confetti } from './Confetti';
import { playAreaFor } from './layout';
import { Table } from './RealisticMenorah';
import { useQuality } from './quality';
import { Bite, Crumbs, JamFlow, JamFlowSpec, MAX_BITES, PLATE_TOP, Plate, Sufganiyah } from './SufganiyahModel';

// =========================================================================================
// Sufganiyah game: a sufganiyah sits on a plate in front of the player (the view can be
// turned with the mouse or a finger). The head aims a ring at it; every "chew" (mouth open
// -> closed) takes a bite where the ring points. Bites that reach the jam core make the jam
// ooze out, run down the side and drip onto the plate.
// =========================================================================================

const BITE_RADIUS = 0.5; // doughnut-local units (its radius is 1)
const FINISHED_FRACTION = 0.85;

// Mouth-open ratio (lip gap / mouth width) thresholds: open wide, then close to bite
const MOUTH_OPEN = 0.32;
const MOUTH_CLOSED = 0.14;

// Doughnut outline [height, radius], matching the model's lathe profile
const OUTLINE: [number, number][] = [
  [-0.56, 0], [-0.55, 0.35], [-0.51, 0.62], [-0.42, 0.82], [-0.28, 0.94], [-0.12, 0.995],
  [0, 1], [0.1, 0.99], [0.24, 0.95], [0.38, 0.86], [0.52, 0.7], [0.61, 0.48], [0.655, 0.24], [0.665, 0],
];
const radiusAt = (y: number) => {
  if (y <= OUTLINE[0][0] || y >= OUTLINE[OUTLINE.length - 1][0]) return 0;
  for (let i = 1; i < OUTLINE.length; i++) {
    const [y1, r1] = OUTLINE[i];
    if (y <= y1) {
      const [y0, r0] = OUTLINE[i - 1];
      return r0 + ((y - y0) / (y1 - y0)) * (r1 - r0);
    }
  }
  return 0;
};
const insideDonut = (x: number, y: number, z: number) => Math.hypot(x, z) <= radiusAt(y);

const insideAnyBite = (x: number, y: number, z: number, bites: Bite[]) =>
  bites.some(([bx, by, bz, r]) => (x - bx) ** 2 + (y - by) ** 2 + (z - bz) ** 2 < r * r);

// Points spread through the doughnut, used to measure how much of it has been eaten
const VOLUME_SAMPLES: [number, number, number][] = (() => {
  const pts: [number, number, number][] = [];
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  while (pts.length < 500) {
    const x = rand(), y = rand() * 0.7, z = rand();
    if (insideDonut(x, y, z)) pts.push([x, y, z]);
  }
  return pts;
})();

const eatenFraction = (bites: Bite[]) =>
  VOLUME_SAMPLES.filter(([x, y, z]) => insideAnyBite(x, y, z, bites)).length / VOLUME_SAMPLES.length;

/** Does this bite reach the jam core (an ellipsoid in the middle)? */
const reachesJam = ([x, y, z, r]: Bite) => Math.hypot(x, y * 1.9, z) < 0.5 + r * 0.9;

// --------------------------------------- scene layout ------------------------------------

const DONUT_SCALE = 1.25;
const TABLE_Y = 0.45;
const PLATE_Y = TABLE_Y; // the plate stands on the table
const PLATE_SURFACE = PLATE_Y + PLATE_TOP;
const DONUT_POSITION: [number, number, number] = [0, PLATE_SURFACE + 0.56 * DONUT_SCALE, 0];
const DONUT_ROTATION: [number, number, number] = [0, 0.5, 0];
const AIM_DISTANCE = 1.6; // the aim ring floats this far in front of the doughnut, towards the viewer

/** Table, plate and lights shared by the game and the welcome-screen preview. */
const Setting: React.FC = memo(() => {
  const quality = useQuality();
  return (
    <>
      <ambientLight intensity={0.12} />
      {/* Warm key light from the upper left, soft fill from the right, cool rim from behind */}
      <directionalLight
        position={[-3, 6, 4]}
        intensity={1.25}
        color="#fff1dc"
        castShadow={quality === 'high'}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
        shadow-camera-left={-3}
        shadow-camera-right={3}
        shadow-camera-top={3}
        shadow-camera-bottom={-3}
      />
      <directionalLight position={[4, 2.5, 3]} intensity={0.45} color="#ffe6c8" />
      <directionalLight position={[0, 3, -5]} intensity={0.8} color="#cfe0ff" />
      <group position={[0, TABLE_Y, 0]}>
        <Table />
      </group>
      <group position={[0, PLATE_Y, 0]}>
        <Plate />
      </group>
    </>
  );
});

/** Slowly turning sufganiyah shown before the game starts. */
export const DonutPreview: React.FC = () => {
  const ref = useRef<Group>(null);
  useFrame((_s, delta) => {
    if (ref.current) ref.current.rotation.y += delta * 0.35;
  });
  return (
    <>
      <Setting />
      <group ref={ref} position={DONUT_POSITION} rotation={DONUT_ROTATION} scale={DONUT_SCALE}>
        <Sufganiyah />
      </group>
    </>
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

export const DonutGame: React.FC<DonutGameProps> = ({ onWin, onProgress }) => {
  const size = useThree((state) => state.size);
  const donutRef = useRef<Group>(null);
  const aimRef = useRef<Group>(null);
  const ringRef = useRef<Mesh>(null);
  const [biteList, setBiteList] = useState<Bite[]>([]);
  const [jamFlows, setJamFlows] = useState<JamFlowSpec[]>([]);
  const [crumbBursts, setCrumbBursts] = useState<{ id: number; origin: Vector3 }[]>([]);
  const biteListRef = useRef<Bite[]>([]);
  const armed = useRef(false); // mouth has been opened wide
  const lastBiteTime = useRef(0);
  const wobble = useRef(0);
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
    document.body.dataset.jamFlows = String(jamFlows.length);
    onProgress?.(percent);
  }, [biteList, percent, jamFlows, onProgress]);

  useEffect(() => {
    if (finished) onWin?.();
  }, [finished, onWin]);

  /**
   * Jam oozing out of a bite, in world space: from where the cut meets the jam core, down
   * over the cut face, out over the bite's lower lip, and down the outside of the doughnut.
   */
  const makeJamFlow = (bite: Bite, donut: Group, id: number): JamFlowSpec => {
    const [bx, by, bz, r] = bite;
    const c = new Vector3(bx, by, bz);
    // Horizontal direction in which the bite opens to the outside
    const out = new Vector3(bx, 0, bz);
    if (out.lengthSq() < 0.0025) out.set(0, 0, 1);
    out.normalize();
    const side = new Vector3(-out.z, 0, out.x);
    const wiggle = (Math.random() - 0.5) * 0.1;

    const local: Vector3[] = [];
    // 1. Over the cut face: on the bite sphere, from the point facing the core, swinging
    //    down and outwards until it leaves the doughnut (the lower lip)
    const toCore = c.clone().multiplyScalar(-1);
    if (toCore.lengthSq() < 1e-4) toCore.set(0, 0, -1);
    toCore.normalize();
    const downOut = out.clone().multiplyScalar(0.6).add(new Vector3(0, -1, 0)).normalize();
    let lipY = by - r * 0.6;
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const w = toCore.clone().lerp(downOut, t).normalize();
      const q = c.clone().addScaledVector(w, r * 0.97);
      const inside = Math.hypot(q.x, q.z) <= radiusAt(q.y);
      if (!inside) {
        if (i > 0) lipY = local[local.length - 1].y;
        break;
      }
      local.push(q);
      lipY = q.y;
    }
    // 2. Down the outside, from the lip to just below the widest point
    const endY = Math.min(-0.24, lipY - 0.12);
    const steps = 7;
    for (let i = 1; i <= steps; i++) {
      const y = lipY + (endY - lipY) * (i / steps);
      const rr = radiusAt(y) * 1.012 + 0.035;
      const w = Math.sin(i * 0.9) * wiggle * (i / steps);
      local.push(out.clone().multiplyScalar(rr).addScaledVector(side, w).setY(y));
    }
    // 3. The bead at the end hangs just off the bulge, so the drop falls clear of the doughnut
    const outR = radiusAt(endY) + 0.1;
    local.push(out.clone().multiplyScalar(outR).setY(endY - 0.07));

    const path = local.map((q) => donut.localToWorld(q.clone()));
    return { id, path, plateY: PLATE_SURFACE, delay: 0.15 };
  };

  useFrame((state, delta) => {
    const { mouth } = donutStore.current;
    const donut = donutRef.current;
    const aim = aimRef.current;
    const now = state.clock.getElapsedTime();
    if (!donut || !aim || doneRef.current) {
      if (aim) aim.visible = false;
      return;
    }

    // A little wobble on the plate after every bite
    wobble.current = Math.max(0, wobble.current - delta * 3);
    donut.rotation.z = Math.sin(now * 28) * 0.025 * wobble.current;
    donut.rotation.x = Math.cos(now * 23) * 0.02 * wobble.current;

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
    // Offsets along the camera's right / up axes: the ring moves the same way on screen
    // however the player has turned the view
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
      donut.worldToLocal(v.origin.copy(camera.position));
      donut.worldToLocal(v.dir.copy(v.aim)).sub(v.origin).normalize();
      const bites = biteListRef.current;
      for (let t = 0; t < 16; t += 0.04) {
        v.p.copy(v.origin).addScaledVector(v.dir, t);
        if (insideDonut(v.p.x, v.p.y, v.p.z) && !insideAnyBite(v.p.x, v.p.y, v.p.z, bites)) {
          // Centre the bite a little deeper than the surface point, like real teeth
          v.p.addScaledVector(v.dir, BITE_RADIUS * 0.35);
          const bite: Bite = [v.p.x, v.p.y, v.p.z, BITE_RADIUS];
          const id = bites.length;
          biteListRef.current = [...bites, bite];
          wobble.current = 1;
          playCrunch();
          setBiteList(biteListRef.current);
          setCrumbBursts((list) => [...list.slice(-12), { id, origin: donut.localToWorld(v.p.clone()) }]);
          if (reachesJam(bite)) {
            const flow = makeJamFlow(bite, donut, id);
            setJamFlows((list) => [...list.slice(-7), flow]);
          }
          break;
        }
      }
    }
  });

  return (
    <>
      <Setting />

      {!finished && (
        <group ref={donutRef} position={DONUT_POSITION} rotation={DONUT_ROTATION} scale={DONUT_SCALE}>
          <Sufganiyah bites={biteList} />
        </group>
      )}

      {/* Jam running out of bites, and crumbs on the plate */}
      {jamFlows.map((flow) => (
        <JamFlow key={flow.id} spec={flow} />
      ))}
      <Crumbs bursts={crumbBursts} plateY={PLATE_SURFACE} />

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
