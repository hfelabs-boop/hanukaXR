import React, { Suspense, useState, useEffect, useCallback } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Environment, Stars, PerspectiveCamera } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { Menorah } from './Menorah';
import { HandManager } from './HandManager';
import { FaceManager } from './FaceManager';
import { GameLogic } from './GameLogic';
import { AudioSystem } from './AudioSystem';

const ENV_MAP_URL = `${import.meta.env.BASE_URL}hdri/potsdamer_platz_1k.hdr`;

interface GameSceneProps {
  permissionGranted: boolean;
  resetKey?: number;
  debugMode?: boolean;
  targetCandleCount?: number;
  onWin?: () => void;
  lightingDuration?: number;
  shamashDuration?: number;
  onDwellUpdate?: (status: string | null) => void;
  onHandStatusChange?: (detected: boolean) => void;
  trackingMode?: 'hand' | 'face';
  faceSensitivityY?: number;
  
  // Calibration
  showHitAreas?: boolean;
  hitAreaOpacity?: number;
  hitAreaRadius?: number;
  shamashHitY?: number;
  candleHitHeight?: number;
  dwellHeight?: number;
}

export const GameScene: React.FC<GameSceneProps> = ({ 
    permissionGranted, 
    resetKey = 0, 
    debugMode = false,
    targetCandleCount = 8,
    onWin,
    lightingDuration = 1,
    shamashDuration = 3,
    onDwellUpdate,
    onHandStatusChange,
    trackingMode = 'hand',
    faceSensitivityY = 1.0,
    showHitAreas,
    hitAreaOpacity,
    hitAreaRadius,
    shamashHitY,
    candleHitHeight,
    dwellHeight
}) => {
  const [localIsWon, setLocalIsWon] = useState(false);

  // Reset internal state when key changes
  useEffect(() => {
    setLocalIsWon(false);
  }, [resetKey]);

  const handleWin = useCallback(() => {
      setLocalIsWon(true);
      onWin?.();
  }, [onWin]);

  return (
    <Canvas shadows dpr={[1, 1.5]}>
      {/* Camera Setup - Zoomed in closer (Z: 6 instead of 8) */}
      <PerspectiveCamera makeDefault position={[0, 2, 6]} fov={50} />
      <OrbitControls 
        target={[0, 1, 0]} 
        enablePan={false} 
        minPolarAngle={Math.PI / 4} 
        maxPolarAngle={Math.PI / 2}
        minDistance={4}
        maxDistance={12}
        // Auto Rotate effect when game is won
        autoRotate={localIsWon}
        autoRotateSpeed={2.0}
      />

      {/* Lighting & Environment */}
      <ambientLight intensity={0.2} />
      <pointLight position={[10, 10, 10]} intensity={1} castShadow />
      <pointLight position={[-10, 5, -10]} intensity={0.5} color="blue" />
      <Stars radius={100} depth={50} count={5000} factor={4} saturation={0} fade speed={1} />
      {/* Self-hosted copy of drei's "city" preset HDR (avoids a runtime dependency on githack) */}
      <Suspense fallback={null}>
        <Environment files={ENV_MAP_URL} />
      </Suspense>

      {/* Post Processing for Glow */}
      <EffectComposer enableNormalPass={false}>
        <Bloom 
            luminanceThreshold={1.5} 
            mipmapBlur 
            intensity={1.2} 
            radius={0.6}
        />
      </EffectComposer>

      {/* Game Content */}
      <Suspense fallback={null}>
        {/* Only show the static Menorah if we haven't started playing yet */}
        {!permissionGranted && (
          <group position={[0, -1, 0]}>
              <Menorah 
                litCandleIds={[]} 
                shamashAttached={false} 
                targetCandleCount={targetCandleCount}
              />
          </group>
        )}
        
        {/* Logic Managers */}
        {permissionGranted && (
          <>
            {trackingMode === 'hand' ? (
                <HandManager debugMode={debugMode} onHandStatusChange={onHandStatusChange} />
            ) : (
                <FaceManager debugMode={debugMode} onStatusChange={onHandStatusChange} sensitivityY={faceSensitivityY} />
            )}
            
            {/* Remount GameLogic when resetKey changes to reset game state */}
            <GameLogic 
                key={resetKey} 
                onWin={handleWin} 
                targetCandleCount={targetCandleCount}
                lightingDuration={lightingDuration}
                shamashDuration={shamashDuration}
                onDwellUpdate={onDwellUpdate}
                // Calibration
                showHitAreas={showHitAreas}
                hitAreaOpacity={hitAreaOpacity}
                hitAreaRadius={hitAreaRadius}
                shamashHitY={shamashHitY}
                candleHitHeight={candleHitHeight}
                dwellHeight={dwellHeight}
            />
            
            {/* Audio System - Plays music and shows visuals on Win */}
            <AudioSystem isWon={localIsWon} />
          </>
        )}
      </Suspense>
    </Canvas>
  );
};