import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Box, Cylinder, Edges, RoundedBox } from '@react-three/drei';
import { AdditiveBlending, AudioContext as ThreeAudioContext, CatmullRomCurve3, Group, Mesh, Quaternion, TubeGeometry, Vector3 } from 'three';
import { CANDLE_DATA, CandleSlot, HUB_Y, slotHolderY } from './layout';
import { KIDS_COLORS, MenorahTheme } from './themes';
import { RealisticHolder, RealisticStructure } from './RealisticMenorah';

// ---------------------------------------------------------------------------------------
// Every menorah style is a pair of components:
//   Structure - base, stem, arms and decorations (drawn once)
//   Holder    - drawn at each candle slot; its children are the candle (and target marker)
// Candle positions come from layout.ts and are the same for all styles.
// ---------------------------------------------------------------------------------------

export interface StructureProps {
  litCandleIds: number[];
  shamashAttached: boolean;
}

export interface HolderProps {
  slot: CandleSlot;
  /** True once this slot's candle is present and burning */
  lit?: boolean;
  children?: React.ReactNode;
}

export interface ThemeParts {
  Structure: React.FC<StructureProps>;
  Holder: React.FC<HolderProps>;
}

const ARM_SLOTS = CANDLE_DATA.filter((c) => !c.isShamash);
/** 1 = innermost pair of arms ... 4 = outermost */
const armRank = (c: CandleSlot) => Math.round(Math.abs(c.x) / 0.6);

// ----------------------------------- shared helpers -----------------------------------

/** Curved arm from the stem hub down and out to a holder (the shape of the classic style). */
const CurvedArm: React.FC<{ end: [number, number, number]; radius?: number; children: React.ReactNode }> = ({ end, radius = 0.06, children }) => {
  const [ex, ey, ez] = end;
  // Keyed on the numeric coordinates (not the array identity) so the tube is built once
  const geometry = useMemo(() => {
    const startVec = new Vector3(0, HUB_Y, 0);
    const endVec = new Vector3(ex, ey, ez);
    const midY = Math.min(startVec.y, endVec.y) - 0.5;
    const curve = new CatmullRomCurve3([
      startVec,
      new Vector3(startVec.x * 0.8, midY, startVec.z * 0.8),
      new Vector3(endVec.x * 0.5, midY, endVec.z * 0.5),
      endVec,
    ]);
    return new TubeGeometry(curve, 20, radius, 8, false);
  }, [ex, ey, ez, radius]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh geometry={geometry} castShadow>
      {children}
    </mesh>
  );
};

const armEnd = (c: CandleSlot): [number, number, number] => [c.x, slotHolderY(c) - 0.2, c.z];

const UP = new Vector3(0, 1, 0);

/** Straight bar between two points. */
const Segment: React.FC<{ from: [number, number, number]; to: [number, number, number]; thickness?: number; children: React.ReactNode }> = ({ from, to, thickness = 0.05, children }) => {
  const { position, quaternion, length } = useMemo(() => {
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const dir = b.clone().sub(a);
    const len = dir.length();
    return {
      position: a.clone().add(b).multiplyScalar(0.5),
      quaternion: new Quaternion().setFromUnitVectors(UP, dir.normalize()),
      length: len,
    };
  }, [from[0], from[1], from[2], to[0], to[1], to[2]]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <mesh position={position} quaternion={quaternion}>
      <boxGeometry args={[thickness, length, thickness]} />
      {children}
    </mesh>
  );
};

// ------------------------------------- classic --------------------------------------

const ClassicStructure: React.FC<StructureProps> = () => (
  <group>
    {/* Base */}
    <Box args={[3, 0.2, 1.2]} position={[0, 0.1, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#888" metalness={0.6} roughness={0.3} />
    </Box>
    <Box args={[0.8, 0.4, 0.8]} position={[0, 0.4, 0]} castShadow>
      <meshStandardMaterial color="#888" metalness={0.6} roughness={0.3} />
    </Box>

    {/* Main Central Stem */}
    <Cylinder args={[0.12, 0.18, 3]} position={[0, 1.5, 0]} castShadow>
      <meshStandardMaterial color="#C0C0C0" metalness={0.9} roughness={0.2} />
    </Cylinder>
    <mesh position={[0, HUB_Y, 0]}>
      <sphereGeometry args={[0.25, 16, 16]} />
      <meshStandardMaterial color="#C0C0C0" metalness={0.9} roughness={0.1} />
    </mesh>

    {ARM_SLOTS.map((c) => (
      <CurvedArm key={c.id} end={armEnd(c)}>
        <meshStandardMaterial color="#C0C0C0" metalness={0.9} roughness={0.2} />
      </CurvedArm>
    ))}
  </group>
);

const ClassicHolder: React.FC<HolderProps> = ({ children }) => (
  <>
    <Cylinder args={[0.12, 0.08, 0.35]} position={[0, -0.2, 0]} castShadow>
      <meshStandardMaterial color="#E0E0E0" metalness={0.9} />
    </Cylinder>
    {children}
  </>
);

// --------------------------------------- tech ---------------------------------------
// A circuit board: PCB base, CPU, and right-angled glowing copper traces instead of arms.

const TECH_GLOW = '#00e5ff';

const TraceMaterial = () => (
  <meshStandardMaterial color="#003844" emissive={TECH_GLOW} emissiveIntensity={1.8} toneMapped={false} />
);

const TechStructure: React.FC<StructureProps> = () => (
  <group>
    {/* PCB */}
    <Box args={[3.6, 0.12, 1.5]} position={[0, 0.06, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#0a3b2a" metalness={0.3} roughness={0.55} />
    </Box>
    {/* Gold contact rows along the board edges */}
    {[-0.66, 0.66].map((z) => (
      <Box key={z} args={[3.3, 0.02, 0.06]} position={[0, 0.125, z]}>
        <meshStandardMaterial color="#d4af37" metalness={1} roughness={0.3} />
      </Box>
    ))}
    {[-1.5, -1.1, 1.1, 1.5].map((x) => (
      <Box key={x} args={[0.22, 0.06, 0.34]} position={[x, 0.15, 0.25]}>
        <meshStandardMaterial color="#15151a" metalness={0.5} roughness={0.4} />
      </Box>
    ))}

    {/* CPU */}
    <Box args={[0.95, 0.3, 0.95]} position={[0, 0.27, 0]} castShadow>
      <meshStandardMaterial color="#15151a" metalness={0.6} roughness={0.35} />
    </Box>
    <Box args={[1.1, 0.04, 1.1]} position={[0, 0.14, 0]}>
      <meshStandardMaterial color="#d4af37" metalness={1} roughness={0.3} />
    </Box>
    <Box args={[0.55, 0.012, 0.55]} position={[0, 0.425, 0]}>
      <meshStandardMaterial color="#002a33" emissive={TECH_GLOW} emissiveIntensity={0.6} toneMapped={false} />
    </Box>

    {/* Stem: dark tower with a light strip */}
    <Box args={[0.22, 2.6, 0.22]} position={[0, 1.7, 0]} castShadow>
      <meshStandardMaterial color="#1a1d24" metalness={0.8} roughness={0.3} />
    </Box>
    <Box args={[0.05, 2.5, 0.012]} position={[0, 1.7, 0.116]}>
      <TraceMaterial />
    </Box>

    {/* Traces: out along a bus line, then straight up to the socket */}
    {ARM_SLOTS.map((c) => {
      const busY = 1.95 - 0.24 * (armRank(c) - 1);
      const top = slotHolderY(c) - 0.18;
      return (
        <group key={c.id}>
          <Segment from={[0, busY, 0]} to={[c.x, busY, c.z]}><TraceMaterial /></Segment>
          <Segment from={[c.x, busY, c.z]} to={[c.x, top, c.z]}><TraceMaterial /></Segment>
          {/* Solder joint at the corner */}
          <mesh position={[c.x, busY, c.z]}>
            <sphereGeometry args={[0.06, 12, 12]} />
            <meshStandardMaterial color="#d4af37" metalness={1} roughness={0.25} />
          </mesh>
        </group>
      );
    })}
  </group>
);

const TechHolder: React.FC<HolderProps> = ({ children }) => (
  <>
    <Box args={[0.3, 0.18, 0.3]} position={[0, -0.09, 0]} castShadow>
      <meshStandardMaterial color="#15151a" metalness={0.6} roughness={0.35} />
    </Box>
    <mesh position={[0, 0.005, 0]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.125, 0.014, 8, 24]} />
      <TraceMaterial />
    </mesh>
    {children}
  </>
);

// -------------------------------------- drones --------------------------------------
// No arms at all: nine quadcopters hover in menorah formation above a landing pad.

const ROTOR_OFFSETS: [number, number][] = [[0.16, 0.16], [-0.16, 0.16], [0.16, -0.16], [-0.16, -0.16]];
const MAST_TOP: [number, number, number] = [0, 1.25, 0];

const LinkMaterial = () => (
  <meshBasicMaterial color="#4dd0e1" transparent opacity={0.28} depthWrite={false} />
);

const DronesStructure: React.FC<StructureProps> = () => {
  const beaconRef = useRef<Mesh>(null);
  useFrame((state) => {
    // Blinking beacon on top of the control mast
    if (beaconRef.current) beaconRef.current.visible = state.clock.getElapsedTime() % 1.2 < 0.6;
  });

  return (
    <group>
      {/* Landing pad */}
      <Cylinder args={[1.4, 1.45, 0.12, 48]} position={[0, 0.06, 0]} receiveShadow>
        <meshStandardMaterial color="#2b2f36" metalness={0.4} roughness={0.6} />
      </Cylinder>
      <mesh position={[0, 0.125, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.2, 0.03, 8, 64]} />
        <meshStandardMaterial color="#5c4a00" emissive="#ffd600" emissiveIntensity={1.6} toneMapped={false} />
      </mesh>
      {/* "H" marking */}
      {[-0.28, 0.28].map((x) => (
        <Box key={x} args={[0.12, 0.012, 0.75]} position={[x, 0.125, 0.45]}>
          <meshStandardMaterial color="#f5f5f5" roughness={0.8} />
        </Box>
      ))}
      <Box args={[0.56, 0.012, 0.12]} position={[0, 0.125, 0.45]}>
        <meshStandardMaterial color="#f5f5f5" roughness={0.8} />
      </Box>

      {/* Control mast with a blinking beacon; faint data links to every drone in the formation */}
      <Cylinder args={[0.025, 0.045, MAST_TOP[1] - 0.1, 10]} position={[0, (MAST_TOP[1] + 0.1) / 2, 0]} castShadow>
        <meshStandardMaterial color="#90a4ae" metalness={0.8} roughness={0.3} />
      </Cylinder>
      <mesh ref={beaconRef} position={MAST_TOP}>
        <sphereGeometry args={[0.05, 12, 12]} />
        <meshBasicMaterial color={[3, 0.4, 0.3]} toneMapped={false} />
      </mesh>
      {CANDLE_DATA.map((c) => (
        <Segment key={c.id} from={MAST_TOP} to={[c.x, slotHolderY(c) - 0.2, c.z]} thickness={0.01}>
          <LinkMaterial />
        </Segment>
      ))}
    </group>
  );
};

const DroneHolder: React.FC<HolderProps> = ({ slot, children }) => {
  const groupRef = useRef<Group>(null);
  const rotorRefs = useRef<(Group | null)[]>([]);
  const scale = slot.isShamash ? 1.3 : 1.1;

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime();
    if (groupRef.current) {
      // Gentle hover (small enough to stay well inside the candle hit area)
      groupRef.current.position.y = Math.sin(t * 1.7 + slot.id * 1.3) * 0.03;
    }
    for (const rotor of rotorRefs.current) {
      if (rotor) rotor.rotation.y += delta * 35;
    }
  });

  return (
    <group ref={groupRef}>
      {/* Pitched slightly towards the viewer so the rotors are visible from the front */}
      <group position={[0, -0.1, 0]} rotation={[0.32, 0, 0]} scale={scale}>
        {/* Body + camera pod */}
        <RoundedBox args={[0.2, 0.1, 0.24]} radius={0.035} castShadow>
          <meshStandardMaterial color="#eceff1" metalness={0.3} roughness={0.35} />
        </RoundedBox>
        <mesh position={[0, -0.06, 0.09]}>
          <sphereGeometry args={[0.035, 12, 12]} />
          <meshStandardMaterial color="#111" metalness={0.8} roughness={0.2} />
        </mesh>
        {/* Frame arms */}
        {[Math.PI / 4, -Math.PI / 4].map((r) => (
          <Box key={r} args={[0.48, 0.022, 0.035]} rotation={[0, r, 0]}>
            <meshStandardMaterial color="#37474f" metalness={0.6} roughness={0.4} />
          </Box>
        ))}
        {/* Landing legs */}
        {[-0.08, 0.08].map((x) => (
          <Box key={x} args={[0.015, 0.09, 0.2]} position={[x, -0.09, 0]}>
            <meshStandardMaterial color="#37474f" metalness={0.6} roughness={0.4} />
          </Box>
        ))}
        {/* Motors, propeller guards and rotors */}
        {ROTOR_OFFSETS.map(([x, z], i) => (
          <group key={i} position={[x, 0.03, z]}>
            <Cylinder args={[0.025, 0.025, 0.05, 8]}>
              <meshStandardMaterial color="#111" metalness={0.7} roughness={0.3} />
            </Cylinder>
            <mesh position={[0, 0.035, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.105, 0.008, 6, 24]} />
              <meshStandardMaterial color="#ff7043" roughness={0.5} />
            </mesh>
            <group ref={(el) => { rotorRefs.current[i] = el; }} position={[0, 0.035, 0]}>
              <Box args={[0.19, 0.004, 0.022]}>
                <meshStandardMaterial color="#cfd8dc" />
              </Box>
            </group>
            <Cylinder args={[0.098, 0.098, 0.002, 20]} position={[0, 0.035, 0]}>
              <meshBasicMaterial color="#cfd8dc" transparent opacity={0.22} depthWrite={false} />
            </Cylinder>
          </group>
        ))}
        {/* Navigation lights: green front, red rear */}
        <mesh position={[0, 0, 0.125]}>
          <sphereGeometry args={[0.02, 8, 8]} />
          <meshBasicMaterial color={[0.3, 3, 0.5]} toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, -0.125]}>
          <sphereGeometry args={[0.02, 8, 8]} />
          <meshBasicMaterial color={[3, 0.3, 0.3]} toneMapped={false} />
        </mesh>
      </group>
      {children}
    </group>
  );
};

// --------------------------------------- cyber --------------------------------------
// Neon wireframe: hexagonal plinth, glowing arms, a rotating "shield" core and a grid floor.

const CYAN = '#00fff0';
const MAGENTA = '#ff2bd6';

const CyberCore: React.FC = () => {
  const ref = useRef<Group>(null);
  useFrame((_s, delta) => {
    if (ref.current) {
      ref.current.rotation.y += delta * 0.8;
      ref.current.rotation.x += delta * 0.35;
    }
  });
  return (
    <group position={[0, HUB_Y, 0]}>
      <group ref={ref}>
        <mesh>
          <icosahedronGeometry args={[0.3, 0]} />
          <meshStandardMaterial color="#1a0016" emissive={MAGENTA} emissiveIntensity={2} wireframe toneMapped={false} />
        </mesh>
      </group>
      <mesh>
        <icosahedronGeometry args={[0.14, 1]} />
        <meshStandardMaterial color="#002a28" emissive={CYAN} emissiveIntensity={1.6} toneMapped={false} />
      </mesh>
    </group>
  );
};

const CyberStructure: React.FC<StructureProps> = () => (
  <group>
    <gridHelper args={[9, 18, MAGENTA, '#1b1b3a']} position={[0, 0.001, 0]} />

    <Cylinder args={[1.4, 1.5, 0.2, 6]} position={[0, 0.1, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#07070f" metalness={0.8} roughness={0.3} />
      <Edges color={MAGENTA} lineWidth={2} />
    </Cylinder>
    <Cylinder args={[0.55, 0.7, 0.3, 6]} position={[0, 0.35, 0]} castShadow>
      <meshStandardMaterial color="#07070f" metalness={0.8} roughness={0.3} />
      <Edges color={CYAN} lineWidth={2} />
    </Cylinder>
    <Cylinder args={[0.1, 0.14, 2.5, 6]} position={[0, 1.75, 0]} castShadow>
      <meshStandardMaterial color="#0b0b18" metalness={0.8} roughness={0.3} />
      <Edges color={CYAN} lineWidth={1.5} />
    </Cylinder>

    <CyberCore />

    {ARM_SLOTS.map((c) => {
      const color = armRank(c) % 2 === 0 ? MAGENTA : CYAN;
      return (
        <CurvedArm key={c.id} end={armEnd(c)} radius={0.035}>
          <meshStandardMaterial color="#05050a" emissive={color} emissiveIntensity={1.9} toneMapped={false} />
        </CurvedArm>
      );
    })}
  </group>
);

const CyberHolder: React.FC<HolderProps> = ({ slot, children }) => (
  <>
    <Cylinder args={[0.14, 0.08, 0.32, 6]} position={[0, -0.18, 0]} castShadow>
      <meshStandardMaterial color="#07070f" metalness={0.8} roughness={0.3} />
      <Edges color={slot.isShamash ? MAGENTA : CYAN} lineWidth={1.5} />
    </Cylinder>
    {children}
  </>
);

// ---------------------------------------- hmd ---------------------------------------
// Head-mounted systems: a pilot helmet with a mirrored visor and see-through display on a
// stand; the arms and holders are drawn in HUD-symbology green.

const HUD_GREEN = '#39ff14';

const HudMaterial = () => (
  <meshStandardMaterial color="#062b00" emissive={HUD_GREEN} emissiveIntensity={1.7} toneMapped={false} />
);

const HmdReticle: React.FC = () => {
  const ref = useRef<Group>(null);
  useFrame((_s, delta) => {
    if (ref.current) ref.current.rotation.z += delta * 0.6;
  });
  return (
    <group position={[0, 1.74, 0.62]}>
      <group ref={ref}>
        <mesh>
          <torusGeometry args={[0.11, 0.008, 6, 32, Math.PI * 1.5]} />
          <HudMaterial />
        </mesh>
      </group>
      {/* Crosshair */}
      <Box args={[0.12, 0.008, 0.008]}><HudMaterial /></Box>
      <Box args={[0.008, 0.12, 0.008]}><HudMaterial /></Box>
    </group>
  );
};

const HmdStructure: React.FC<StructureProps> = () => (
  <group>
    {/* Helmet stand */}
    <Cylinder args={[0.85, 1.0, 0.16, 40]} position={[0, 0.08, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#2a2d31" metalness={0.8} roughness={0.35} />
    </Cylinder>
    <Cylinder args={[0.1, 0.16, 1.2, 16]} position={[0, 0.75, 0]} castShadow>
      <meshStandardMaterial color="#3a3d42" metalness={0.9} roughness={0.3} />
    </Cylinder>

    {/* Helmet shell */}
    <mesh position={[0, 1.78, 0]} scale={[1, 1.04, 1.12]} castShadow>
      <sphereGeometry args={[0.5, 40, 28]} />
      <meshStandardMaterial color="#aab3a0" metalness={0.15} roughness={0.45} />
    </mesh>
    {/* Earcups */}
    {[-1, 1].map((side) => (
      <mesh key={side} position={[side * 0.5, 1.7, 0.02]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.17, 0.2, 0.1, 24]} />
        <meshStandardMaterial color="#2a2d31" metalness={0.6} roughness={0.4} />
      </mesh>
    ))}
    {/* Centre ridge */}
    <mesh position={[0, 1.8, 0]} rotation={[0, Math.PI / 2, 0]} scale={[1.12, 1.04, 1]}>
      <torusGeometry args={[0.5, 0.03, 8, 40, Math.PI]} />
      <meshStandardMaterial color="#6f7a66" metalness={0.2} roughness={0.5} />
    </mesh>
    {/* Mirrored visor (front band of a slightly larger sphere) */}
    <mesh position={[0, 1.78, 0]} scale={[1, 1.04, 1.12]}>
      <sphereGeometry args={[0.512, 40, 16, Math.PI / 2 - 1.0, 2.0, 1.12, 0.72]} />
      <meshStandardMaterial color="#d9a441" metalness={1} roughness={0.08} envMapIntensity={1.5} />
    </mesh>
    {/* Visor rim */}
    <mesh position={[0, 1.99, 0.02]} rotation={[Math.PI / 2 - 0.42, 0, 0]} scale={[1, 1.12, 1]}>
      <torusGeometry args={[0.46, 0.022, 8, 40, Math.PI]} />
      <meshStandardMaterial color="#22251f" metalness={0.6} roughness={0.4} />
    </mesh>
    {/* See-through display (combiner) in front of the right eye, with its mount */}
    <mesh position={[0.2, 1.74, 0.64]} rotation={[0.12, -0.25, 0]}>
      <boxGeometry args={[0.2, 0.14, 0.008]} />
      <meshStandardMaterial color="#a8ffb0" emissive={HUD_GREEN} emissiveIntensity={0.35} transparent opacity={0.35} metalness={0.2} roughness={0.05} depthWrite={false} />
    </mesh>
    <Box args={[0.03, 0.03, 0.2]} position={[0.34, 1.86, 0.52]} rotation={[0, -0.3, 0]}>
      <meshStandardMaterial color="#22251f" metalness={0.7} roughness={0.4} />
    </Box>
    <HmdReticle />

    {/* Mast from the helmet up to the Shamash holder */}
    <Cylinder args={[0.04, 0.05, 0.75, 12]} position={[0, 2.62, 0]}>
      <meshStandardMaterial color="#3a3d42" metalness={0.9} roughness={0.3} />
    </Cylinder>

    {ARM_SLOTS.map((c) => (
      <CurvedArm key={c.id} end={armEnd(c)} radius={0.028}>
        <HudMaterial />
      </CurvedArm>
    ))}
  </group>
);

const HmdHolder: React.FC<HolderProps> = ({ children }) => (
  <>
    <Cylinder args={[0.1, 0.07, 0.3, 16]} position={[0, -0.18, 0]} castShadow>
      <meshStandardMaterial color="#2a2d31" metalness={0.8} roughness={0.35} />
    </Cylinder>
    {/* Targeting ring */}
    <mesh position={[0, -0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
      <torusGeometry args={[0.19, 0.01, 6, 32]} />
      <HudMaterial />
    </mesh>
    {children}
  </>
);

// -------------------------------------- turret --------------------------------------
// An armoured turret with a battery of upright gun barrels. The candles ARE the barrels:
// the moment one is lit it fires - muzzle flash, recoil, a shell streaking upwards and a boom.

const ARMOR = '#737d57';
const ARMOR_DARK = '#525a3d';

const ArmorMaterial: React.FC<{ dark?: boolean }> = ({ dark }) => (
  <meshStandardMaterial color={dark ? ARMOR_DARK : ARMOR} metalness={0.55} roughness={0.55} />
);

/** Short low-passed noise burst. Silently does nothing if audio is unavailable. */
const playBoom = () => {
  try {
    const ctx = ThreeAudioContext.getContext() as unknown as globalThis.AudioContext;
    if (ctx.state !== 'running') return;
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp((-i / length) * 7);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    const gain = ctx.createGain();
    gain.gain.value = 0.7;
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
  } catch {
    // no audio - the visual effect is enough
  }
};

const TurretStructure: React.FC<StructureProps> = () => (
  <group>
    {/* Hull with tracks */}
    <Box args={[5.9, 0.5, 1.7]} position={[0, 0.25, 0.1]} castShadow receiveShadow>
      <ArmorMaterial dark />
    </Box>
    {[-0.82, 1.02].map((z) => (
      <Box key={z} args={[6.1, 0.42, 0.22]} position={[0, 0.21, z]}>
        <meshStandardMaterial color="#1c1c1c" roughness={0.9} />
      </Box>
    ))}
    {/* Turret ring and armoured body */}
    <Cylinder args={[1.5, 1.7, 0.2, 32]} position={[0, 0.6, 0.1]} scale={[1.7, 1, 0.5]}>
      <ArmorMaterial dark />
    </Cylinder>
    <Box args={[5.6, 0.75, 1.25]} position={[0, 1.07, 0.15]} castShadow>
      <ArmorMaterial />
    </Box>
    {/* Sloped front plate */}
    <Box args={[5.6, 0.55, 0.06]} position={[0, 0.95, 0.9]} rotation={[-0.5, 0, 0]}>
      <ArmorMaterial dark />
    </Box>
    {/* Commander's cupola carrying the Shamash barrel */}
    <Cylinder args={[0.34, 0.42, 0.5, 20]} position={[0, 1.69, 0]} castShadow>
      <ArmorMaterial dark />
    </Cylinder>
    {/* Thin mount only: the Shamash barrel itself is in the player's hand until the end */}
    <Cylinder args={[0.05, 0.07, 1.0, 12]} position={[0, 2.44, 0]} castShadow>
      <ArmorMaterial dark />
    </Cylinder>
    {/* Lower barrels rising out of the turret roof to each muzzle */}
    {ARM_SLOTS.map((c) => (
      <group key={c.id} position={[c.x, 0, c.z]}>
        <Cylinder args={[0.16, 0.19, 0.16, 16]} position={[0, 1.52, 0]}>
          <ArmorMaterial dark />
        </Cylinder>
        <Cylinder args={[0.105, 0.125, 0.5, 16]} position={[0, 1.83, 0]} castShadow>
          <ArmorMaterial />
        </Cylinder>
      </group>
    ))}
  </group>
);

// [x drift, z drift, rise speed] per smoke puff
const SMOKE_PUFFS: [number, number, number][] = [
  [0.12, 0.05, 0.45], [-0.13, 0.02, 0.4], [0.03, -0.1, 0.55], [-0.05, 0.12, 0.3], [0.09, -0.06, 0.25],
];

const TurretHolder: React.FC<HolderProps> = ({ lit = false, children }) => {
  const barrelRef = useRef<Group>(null);
  const shellRef = useRef<Mesh>(null);
  const flashRef = useRef<Mesh>(null);
  const smokeRefs = useRef<(Mesh | null)[]>([]);
  const fireTime = useRef(-1); // seconds since firing, -1 = idle
  const wasLit = useRef(lit); // already-lit barrels (e.g. after a style switch) do not re-fire

  useEffect(() => {
    if (lit && !wasLit.current) {
      fireTime.current = 0;
      playBoom();
    }
    wasLit.current = lit;
  }, [lit]);

  useFrame((_state, delta) => {
    if (fireTime.current < 0) return;
    const t = (fireTime.current += Math.min(delta, 0.1));
    // Recoil: the barrel kicks down into its mount and slides back
    if (barrelRef.current) barrelRef.current.position.y = -0.2 * Math.exp(-t * 7);
    if (shellRef.current) {
      shellRef.current.visible = t < 1.6;
      shellRef.current.position.y = 1.0 + t * 4.5;
      (shellRef.current.material as any).opacity = Math.max(0, 1 - t / 1.6);
    }
    if (flashRef.current) {
      flashRef.current.visible = t < 0.6;
      flashRef.current.scale.setScalar(1 + t * 9);
      (flashRef.current.material as any).opacity = Math.max(0, 1 - t / 0.6);
    }
    // Small smoke puffs drifting up and apart from the muzzle
    smokeRefs.current.forEach((puff, i) => {
      if (!puff) return;
      const [dx, dz, rise] = SMOKE_PUFFS[i];
      puff.visible = t < 2.2;
      puff.position.set(dx * t, 1.05 + rise * t, dz * t);
      puff.scale.setScalar(1 + t * 1.6);
      (puff.material as any).opacity = 0.3 * Math.max(0, 1 - t / 2.2);
    });
    if (t > 2.5) {
      fireTime.current = -1;
      if (barrelRef.current) barrelRef.current.position.y = 0;
    }
  });

  return (
    <>
      {/* Recoil sleeve / mount */}
      <Cylinder args={[0.125, 0.125, 0.34, 16]} position={[0, -0.16, 0]} castShadow>
        <ArmorMaterial dark />
      </Cylinder>
      <mesh position={[0, 0.01, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.125, 0.02, 8, 20]} />
        <meshStandardMaterial color="#1c1c1c" metalness={0.7} roughness={0.4} />
      </mesh>
      {/* The upper barrel (the "candle") recoils when it fires */}
      <group ref={barrelRef}>{children}</group>
      {/* Shell streaking upwards */}
      <mesh ref={shellRef} visible={false} scale={[1, 4, 1]}>
        <sphereGeometry args={[0.06, 10, 10]} />
        <meshBasicMaterial color={[4, 2.6, 0.8]} toneMapped={false} transparent depthWrite={false} />
      </mesh>
      {/* Smoke */}
      {SMOKE_PUFFS.map((_, i) => (
        <mesh key={i} ref={(el) => { smokeRefs.current[i] = el; }} visible={false}>
          <sphereGeometry args={[0.07, 10, 10]} />
          <meshStandardMaterial color="#b0b0b0" roughness={1} transparent depthWrite={false} />
        </mesh>
      ))}
      {/* Muzzle flash */}
      <mesh ref={flashRef} position={[0, 1.0, 0]} visible={false}>
        <sphereGeometry args={[0.1, 14, 14]} />
        <meshBasicMaterial color={[4, 2.2, 0.6]} toneMapped={false} transparent depthWrite={false} blending={AdditiveBlending} />
      </mesh>
    </>
  );
};

// --------------------------------------- kids ---------------------------------------
// Chunky, colourful toy: rainbow arms, a smiling face and spinning dreidels.

const Dreidel: React.FC<{ position: [number, number, number]; color: string; phase: number }> = ({ position, color, phase }) => {
  const ref = useRef<Group>(null);
  useFrame((state) => {
    if (ref.current) {
      const t = state.clock.getElapsedTime();
      ref.current.rotation.y = t * 5 + phase;
      ref.current.rotation.z = Math.sin(t * 2 + phase) * 0.15;
    }
  });
  return (
    <group position={position}>
      <group ref={ref}>
        <mesh position={[0, 0.09, 0]} rotation={[Math.PI, Math.PI / 4, 0]}>
          <coneGeometry args={[0.155, 0.18, 4]} />
          <meshStandardMaterial color={color} roughness={0.5} />
        </mesh>
        <RoundedBox args={[0.22, 0.2, 0.22]} radius={0.03} position={[0, 0.28, 0]} castShadow>
          <meshStandardMaterial color={color} roughness={0.5} />
        </RoundedBox>
        <Cylinder args={[0.03, 0.03, 0.16, 10]} position={[0, 0.46, 0]}>
          <meshStandardMaterial color="#fff59d" roughness={0.5} />
        </Cylinder>
      </group>
    </group>
  );
};

const KidsStructure: React.FC<StructureProps> = () => (
  <group>
    <RoundedBox args={[3.3, 0.4, 1.5]} radius={0.16} smoothness={4} position={[0, 0.2, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#4fc3f7" roughness={0.55} />
    </RoundedBox>
    <RoundedBox args={[1.0, 0.36, 1.0]} radius={0.14} smoothness={4} position={[0, 0.56, 0]} castShadow>
      <meshStandardMaterial color="#ffb74d" roughness={0.55} />
    </RoundedBox>

    <Cylinder args={[0.15, 0.17, 2.4, 20]} position={[0, 1.85, 0]} castShadow>
      <meshStandardMaterial color="#ffd54f" roughness={0.55} />
    </Cylinder>

    {/* Smiling face */}
    <mesh position={[0, HUB_Y, 0]} castShadow>
      <sphereGeometry args={[0.36, 28, 28]} />
      <meshStandardMaterial color="#ef5350" roughness={0.5} />
    </mesh>
    {[-0.12, 0.12].map((x) => (
      <mesh key={x} position={[x, HUB_Y + 0.08, 0.325]}>
        <sphereGeometry args={[0.045, 12, 12]} />
        <meshStandardMaterial color="#1a1a1a" roughness={0.3} />
      </mesh>
    ))}
    <mesh position={[0, HUB_Y - 0.04, 0.33]} rotation={[0.25, 0, Math.PI]}>
      <torusGeometry args={[0.13, 0.022, 8, 20, Math.PI]} />
      <meshStandardMaterial color="#1a1a1a" roughness={0.3} />
    </mesh>

    {ARM_SLOTS.map((c) => (
      <CurvedArm key={c.id} end={armEnd(c)} radius={0.085}>
        <meshStandardMaterial color={KIDS_COLORS[(c.id + 4) % KIDS_COLORS.length]} roughness={0.55} />
      </CurvedArm>
    ))}

    <Dreidel position={[-1.2, 0.4, 0.32]} color="#7e57c2" phase={0} />
    <Dreidel position={[1.2, 0.4, 0.32]} color="#66bb6a" phase={2} />
  </group>
);

const KidsHolder: React.FC<HolderProps> = ({ slot, children }) => (
  <>
    <Cylinder args={[0.17, 0.11, 0.34, 20]} position={[0, -0.19, 0]} castShadow>
      <meshStandardMaterial color={slot.isShamash ? '#ffd54f' : KIDS_COLORS[(slot.id + 2) % KIDS_COLORS.length]} roughness={0.55} />
    </Cylinder>
    {children}
  </>
);

// ------------------------------------------------------------------------------------

export const THEME_PARTS: Record<MenorahTheme, ThemeParts> = {
  realistic: { Structure: RealisticStructure, Holder: RealisticHolder },
  classic: { Structure: ClassicStructure, Holder: ClassicHolder },
  tech: { Structure: TechStructure, Holder: TechHolder },
  drones: { Structure: DronesStructure, Holder: DroneHolder },
  cyber: { Structure: CyberStructure, Holder: CyberHolder },
  hmd: { Structure: HmdStructure, Holder: HmdHolder },
  turret: { Structure: TurretStructure, Holder: TurretHolder },
  kids: { Structure: KidsStructure, Holder: KidsHolder },
};
