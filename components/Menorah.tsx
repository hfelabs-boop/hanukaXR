import React, { useRef, memo } from 'react';
import { Cylinder, MeshDistortMaterial } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Mesh, PointLight, Vector3, AdditiveBlending, DoubleSide } from 'three';
import { CANDLE_DATA, SHAMASH_ID, slotHolderY } from './layout';
import { CandleStyle, MenorahTheme, candleStyleFor, DEFAULT_THEME } from './themes';
import { useQuality } from './quality';
import { THEME_PARTS } from './MenorahStructures';
import { RealisticCandle } from './RealisticMenorah';

// Re-exported: GameLogic uses the slot positions for collision detection
export { CANDLE_DATA };

const CLASSIC_STYLE = candleStyleFor('classic', 0);

export const Flame: React.FC<{ opacity?: number; style?: CandleStyle }> = ({ opacity = 1, style = CLASSIC_STYLE }) => {
  const meshRef = useRef<Mesh>(null);
  const worldPos = useRef(new Vector3());
  const prevWorldPos = useRef(new Vector3());
  const velocity = useRef(new Vector3());
  const tilt = useRef(new Vector3());

  useFrame((state) => {
    if (meshRef.current) {
      const t = state.clock.getElapsedTime();

      // Physics: Inertia / Drag - the flame leans away from the direction of movement
      meshRef.current.getWorldPosition(worldPos.current);
      velocity.current.subVectors(worldPos.current, prevWorldPos.current).multiplyScalar(10);
      prevWorldPos.current.copy(worldPos.current);

      const targetTiltX = Math.max(Math.min(velocity.current.z * 1.5, 0.8), -0.8);
      const targetTiltZ = Math.max(Math.min(-velocity.current.x * 1.5, 0.8), -0.8);

      tilt.current.x += (targetTiltX - tilt.current.x) * 0.1;
      tilt.current.z += (targetTiltZ - tilt.current.z) * 0.1;

      meshRef.current.rotation.x = tilt.current.x;
      meshRef.current.rotation.z = tilt.current.z;

      const noise = Math.sin(t * 10) * 0.1 + Math.cos(t * 25) * 0.1;
      meshRef.current.scale.setScalar(1 + noise);
    }
  });

  return (
    <group position={[0, 1.0, 0]}>
        <mesh ref={meshRef} position={[0, 0, 0]}>
        <sphereGeometry args={[0.12, 16, 16]} />
        <MeshDistortMaterial
            color={style.flame}
            emissive={style.flameEmissive}
            emissiveIntensity={2}
            distort={0.4}
            speed={5}
            toneMapped={false}
            transparent={opacity < 1}
            opacity={opacity}
        />
        </mesh>
        <mesh position={[0, -0.05, 0]}>
            <sphereGeometry args={[0.06, 12, 12]} />
            <meshBasicMaterial
                color={style.flameCore}
                transparent={opacity < 1}
                opacity={opacity}
            />
        </mesh>
    </group>
  );
};

interface CandleGeometryProps {
  position?: [number, number, number];
  lit?: boolean;
  opacity?: number;
  style?: CandleStyle;
}

export const CandleGeometry: React.FC<CandleGeometryProps> = ({ position = [0, 0, 0], lit = false, opacity = 1, style = CLASSIC_STYLE }) => {
  if (style.realistic) {
    return <RealisticCandle position={position} lit={lit} style={style} />;
  }
  return (
    <group position={position}>
      <Cylinder args={[0.08, 0.08, 0.8, 12]} position={[0, 0.4, 0]} castShadow>
        <meshStandardMaterial
            color={lit ? style.litWax : style.wax}
            transparent={opacity < 1}
            opacity={opacity}
        />
      </Cylinder>
      <Cylinder args={[0.015, 0.015, 0.2]} position={[0, 0.8, 0]}>
        <meshStandardMaterial
            color={style.wick}
            transparent={opacity < 1}
            opacity={opacity}
        />
      </Cylinder>
      {lit && <Flame opacity={opacity} style={style} />}
    </group>
  );
};

/**
 * Candlelight with a FIXED number of lights. Adding a light per flame would change the
 * scene's light count each time a candle is lit, which makes three.js recompile every
 * material - a visible stutter. Instead three lights are always present and their brightness
 * follows how many candles burn on each side.
 */
const FixedCandleLights: React.FC<{ litCandleIds: number[]; shamashAttached: boolean; color: string }> = ({ litCandleIds, shamashAttached, color }) => {
  const left = useRef<PointLight>(null);
  const right = useRef<PointLight>(null);
  const center = useRef<PointLight>(null);
  const litLeft = litCandleIds.filter((id) => id <= 3).length;
  const litRight = litCandleIds.filter((id) => id >= 4 && id <= 7).length;

  useFrame((state) => {
    const t = state.clock.getElapsedTime();
    const flicker = (phase: number) => 0.9 + 0.07 * Math.sin(t * 11 + phase) + 0.05 * Math.sin(t * 23.7 + phase * 2.3);
    if (left.current) left.current.intensity = litLeft * 2.4 * flicker(0);
    if (right.current) right.current.intensity = litRight * 2.4 * flicker(2.1);
    if (center.current) center.current.intensity = (shamashAttached ? 3 : 0) * flicker(4.2);
  });

  return (
    <>
      <pointLight ref={left} position={[-1.5, 3.4, 0.9]} color={color} intensity={0} distance={7} decay={2} />
      <pointLight ref={right} position={[1.5, 3.4, 0.9]} color={color} intensity={0} distance={7} decay={2} />
      <pointLight ref={center} position={[0, 4.2, 0.7]} color={color} intensity={0} distance={7} decay={2} />
    </>
  );
};

/**
 * Pulsing marker on the empty Shamash holder. Shown once every candle is lit, to point the
 * player at the place where the Shamash they are holding has to be put down.
 */
const ShamashTargetMarker: React.FC<{ active: boolean }> = ({ active }) => {
  const ringRef = useRef<Mesh>(null);
  const haloRef = useRef<Mesh>(null);

  useFrame((state) => {
    const pulse = 0.5 + 0.5 * Math.sin(state.clock.getElapsedTime() * 4);
    // Always mounted (compiled up front, no hitch when it appears); hidden by zero opacity
    if (!active) {
      if (ringRef.current) (ringRef.current.material as any).opacity = 0;
      if (haloRef.current) (haloRef.current.material as any).opacity = 0;
      return;
    }
    if (ringRef.current) {
      ringRef.current.scale.setScalar(1 + pulse * 0.25);
      (ringRef.current.material as any).opacity = 0.55 + pulse * 0.45;
    }
    if (haloRef.current) {
      haloRef.current.scale.setScalar(1 + pulse * 0.6);
      (haloRef.current.material as any).opacity = 0.25 * (1 - pulse);
    }
  });

  return (
    <group position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh ref={ringRef}>
        <torusGeometry args={[0.24, 0.022, 10, 40]} />
        <meshBasicMaterial color={[3, 2.2, 0.6]} toneMapped={false} transparent depthWrite={false} />
      </mesh>
      <mesh ref={haloRef}>
        <ringGeometry args={[0.26, 0.42, 40]} />
        <meshBasicMaterial color="#ffd54f" transparent depthWrite={false} side={DoubleSide} blending={AdditiveBlending} />
      </mesh>
    </group>
  );
};

interface MenorahProps {
  litCandleIds?: number[];
  shamashAttached?: boolean;
  targetCandleCount?: number;
  theme?: MenorahTheme;
  /** Highlight the empty Shamash holder (all candles lit, Shamash not placed yet). */
  highlightShamashSpot?: boolean;
}

const EMPTY_IDS: number[] = [];

// Memoized: GameLogic re-renders several times a second while the dwell countdown runs,
// and the Menorah only needs to update when its own props change.
export const Menorah: React.FC<MenorahProps> = memo(({
    litCandleIds = EMPTY_IDS,
    shamashAttached = false,
    targetCandleCount = 8,
    theme = DEFAULT_THEME,
    highlightShamashSpot = false,
}) => {
  const { Structure, Holder } = THEME_PARTS[theme];

  return (
    <group>
      {/* Style-specific body: base, stem, arms, decorations */}
      <Structure litCandleIds={litCandleIds} shamashAttached={shamashAttached} />
      {/* Candlelight (the realistic style has its own) */}
      {theme !== 'realistic' && (
        <FixedCandleLights litCandleIds={litCandleIds} shamashAttached={shamashAttached} color={candleStyleFor(theme, 0).light} />
      )}

      {/* Holders & Candles - identical positions in every style */}
      {CANDLE_DATA.map((c) => {
        const isShamash = !!c.isShamash;
        // The Shamash only appears on the menorah once the player has placed it
        const showCandle = isShamash ? shamashAttached : c.id < targetCandleCount;
        const lit = isShamash ? true : litCandleIds.includes(c.id);

        return (
          <group key={c.id} position={[c.x, slotHolderY(c), c.z]}>
              <Holder slot={c} lit={showCandle && lit}>
                {showCandle && <CandleGeometry lit={lit} style={candleStyleFor(theme, c.id)} />}
                {isShamash && <ShamashTargetMarker active={highlightShamashSpot && !shamashAttached} />}
              </Holder>
          </group>
        );
      })}
    </group>
  );
});

export { SHAMASH_ID };
