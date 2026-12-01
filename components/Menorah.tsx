import React, { useRef, useMemo, useEffect, memo } from 'react';
import { Cylinder, Box, MeshDistortMaterial } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { Mesh, Vector3, CatmullRomCurve3, TubeGeometry } from 'three';

// Define positions statically so GameLogic can use them for collision detection
// ID 0-3: Right side, 4-7: Left side, 8: Shamash (Center)
export const CANDLE_DATA = [
  { id: 0, x: -2.4, y: 0.5, z: 0.4 },
  { id: 1, x: -1.8, y: 0.5, z: 0.3 },
  { id: 2, x: -1.2, y: 0.5, z: 0.2 },
  { id: 3, x: -0.6, y: 0.5, z: 0.1 },
  { id: 4, x: 0.6, y: 0.5, z: 0.1 },
  { id: 5, x: 1.2, y: 0.5, z: 0.2 },
  { id: 6, x: 1.8, y: 0.5, z: 0.3 },
  { id: 7, x: 2.4, y: 0.5, z: 0.4 },
  { id: 8, x: 0, y: 2.8, z: 0, isShamash: true } // Elevated Shamash (Y=2.8)
];

export const Flame: React.FC<{ opacity?: number }> = ({ opacity = 1 }) => {
  const meshRef = useRef<Mesh>(null);
  const worldPos = useRef(new Vector3());
  const prevWorldPos = useRef(new Vector3());
  const velocity = useRef(new Vector3());
  const tilt = useRef(new Vector3());

  useFrame((state, delta) => {
    if (meshRef.current) {
      // 1. Visual Distort Animation
      const t = state.clock.getElapsedTime();
      
      // 2. Physics: Inertia / Drag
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
            color="#ff5500" 
            emissive="#ff9900"
            emissiveIntensity={2}
            distort={0.4} 
            speed={5}
            toneMapped={false}
            transparent={opacity < 1}
            opacity={opacity}
        />
        <pointLight distance={2} intensity={3 * opacity} color="#ff6600" decay={2} />
        </mesh>
        <mesh position={[0, -0.05, 0]}>
            <sphereGeometry args={[0.06, 12, 12]} />
            <meshBasicMaterial 
                color="#ffff00" 
                transparent={opacity < 1}
                opacity={opacity}
            />
        </mesh>
    </group>
  );
};

export const CandleGeometry: React.FC<{ position?: [number, number, number], lit?: boolean, opacity?: number }> = ({ position = [0,0,0], lit = false, opacity = 1 }) => {
  return (
    <group position={position}>
      <Cylinder args={[0.08, 0.08, 0.8, 12]} position={[0, 0.4, 0]} castShadow>
        <meshStandardMaterial 
            color={lit ? "#ffeb3b" : "#fdf5e6"} 
            transparent={opacity < 1}
            opacity={opacity}
        />
      </Cylinder>
      <Cylinder args={[0.015, 0.015, 0.2]} position={[0, 0.8, 0]}>
        <meshStandardMaterial 
            color="#111" 
            transparent={opacity < 1}
            opacity={opacity}
        />
      </Cylinder>
      {lit && <Flame opacity={opacity} />}
    </group>
  );
};

const MenorahArm: React.FC<{ end: [number, number, number] }> = ({ end }) => {
    const [ex, ey, ez] = end;
    // Keyed on the numeric coordinates (not the array identity) so the tube is built once,
    // not on every re-render of the Menorah.
    const geometry = useMemo(() => {
        const startVec = new Vector3(0, 1.8, 0);
        const endVec = new Vector3(ex, ey, ez);
        const midY = Math.min(startVec.y, endVec.y) - 0.5;

        const curve = new CatmullRomCurve3([
            startVec,
            new Vector3(startVec.x * 0.8, midY, startVec.z * 0.8),
            new Vector3(endVec.x * 0.5, midY, endVec.z * 0.5),
            endVec
        ]);

        return new TubeGeometry(curve, 20, 0.06, 8, false);
    }, [ex, ey, ez]);

    useEffect(() => () => geometry.dispose(), [geometry]);

    return (
        <mesh geometry={geometry} castShadow>
            <meshStandardMaterial color="#C0C0C0" metalness={0.9} roughness={0.2} />
        </mesh>
    );
};

interface MenorahProps {
  litCandleIds?: number[];
  shamashAttached?: boolean;
  targetCandleCount?: number;
}

const EMPTY_IDS: number[] = [];

// Memoized: GameLogic re-renders several times a second while the dwell countdown runs,
// and the Menorah only needs to update when its own props change.
export const Menorah: React.FC<MenorahProps> = memo(({ 
    litCandleIds = EMPTY_IDS, 
    shamashAttached = false, 
    targetCandleCount = 8 
}) => {
  return (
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
      
      <mesh position={[0, 1.8, 0]}>
          <sphereGeometry args={[0.25, 16, 16]} />
          <meshStandardMaterial color="#C0C0C0" metalness={0.9} roughness={0.1} />
      </mesh>

      {/* Arms & Candles */}
      {CANDLE_DATA.map((c) => {
        const isLit = litCandleIds.includes(c.id);
        const showCandle = c.isShamash ? shamashAttached : true;
        
        // Show the WAX candle only if it is the Shamash OR it is within target count
        const shouldShowWax = c.isShamash || c.id < targetCandleCount;
        
        const holderY = c.y + (c.isShamash ? 0.5 : 1.8);
        const holderPos: [number, number, number] = [c.x, holderY - 0.2, c.z];

        return (
          <group key={c.id}>
              {/* Always show Arms for structure */}
              {!c.isShamash && (
                  <MenorahArm end={holderPos} />
              )}

              {/* Always show Holders */}
              <group position={[c.x, holderY, c.z]}>
                  <Cylinder args={[0.12, 0.08, 0.35]} position={[0, -0.2, 0]} castShadow>
                       <meshStandardMaterial color="#E0E0E0" metalness={0.9} />
                  </Cylinder>
                  
                  {/* Conditionally show the Wax and Flame */}
                  {showCandle && shouldShowWax && (
                    <CandleGeometry 
                      lit={c.isShamash ? true : isLit} 
                    />
                  )}
              </group>
          </group>
        );
      })}
    </group>
  );
});
