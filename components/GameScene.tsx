import React, { Suspense, useState, useEffect, useCallback } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls, Environment, Stars, PerspectiveCamera, PerformanceMonitor } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import { Menorah } from './Menorah';
import { HandManager } from './HandManager';
import { FaceManager } from './FaceManager';
import { GameLogic } from './GameLogic';
import { AudioSystem } from './AudioSystem';
import { CAMERA_FOV, cameraPositionFor } from './layout';
import { MenorahTheme, DEFAULT_THEME } from './themes';
import { Quality, QualityContext, detectInitialQuality } from './quality';
import { DonutTracker } from './DonutTracker';
import { DonutGame, DonutPreview } from './DonutGame';
import { Activity } from '../types';
import { RealHand } from './RealHand';

const ENV_MAP_URL = `${import.meta.env.BASE_URL}hdri/potsdamer_platz_1k.hdr`;

/** Camera that backs away on tall (portrait) screens so the whole menorah stays in view. */
/** Test hook: exposes the renderer so automated tests can check for shader recompiles. */
const DebugHook: React.FC = () => {
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    (window as any).__hxrRenderer = gl;
  }, [gl]);
  return null;
};

const ResponsiveCamera: React.FC = () => {
  const size = useThree((state) => state.size);
  const position = cameraPositionFor(size.width / Math.max(size.height, 1));
  return <PerspectiveCamera makeDefault position={position} fov={CAMERA_FOV} />;
};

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
  theme?: MenorahTheme;
  /** null = nothing chosen yet (the menorah is shown as a backdrop) */
  activity?: Activity | null;
  lang?: 'he' | 'en';
  /** Show the 3D hand mirroring the player's hand */
  showHand?: boolean;
  onBiteProgress?: (bites: number) => void;
  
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
    theme = DEFAULT_THEME,
    activity = 'menorah',
    lang = 'he',
    showHand = true,
    onBiteProgress,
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

  // Rendering quality: device guess first, then lowered automatically if the frame rate
  // cannot keep up. `?quality=high|low` in the URL pins it (useful for testing).
  const [forcedQuality] = useState<Quality | null>(() => {
    const q = new URLSearchParams(window.location.search).get('quality');
    return q === 'high' || q === 'low' ? q : null;
  });
  const [quality, setQuality] = useState<Quality>(() => forcedQuality ?? detectInitialQuality());
  const [dprCap, setDprCap] = useState(quality === 'high' ? 1.75 : 1.25);
  const isHigh = quality === 'high';

  const handleDecline = () => {
    // First step down: drop the expensive effects. If still struggling: render at 1x.
    if (quality === 'low') {
      setDprCap(1);
    } else {
      setQuality('low');
      setDprCap(1.25);
    }
  };

  return (
    <Canvas shadows={isHigh} dpr={[1, dprCap]} gl={{ powerPreference: 'high-performance' }}>
      <QualityContext.Provider value={quality}>
      {!forcedQuality && <PerformanceMonitor onDecline={handleDecline} />}

      <ResponsiveCamera />
      <DebugHook />
      <OrbitControls 
        target={[0, 1, 0]} 
        enablePan={false} 
        minPolarAngle={Math.PI / 4} 
        maxPolarAngle={Math.PI / 2}
        minDistance={4}
        maxDistance={18}
        // Auto Rotate effect when game is won
        autoRotate={localIsWon}
        autoRotateSpeed={2.0}
      />

      {/* Lighting & Environment */}
      <ambientLight intensity={0.2} />
      <pointLight position={[10, 10, 10]} intensity={1} castShadow={isHigh} shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005} />
      <pointLight position={[-10, 5, -10]} intensity={0.5} color="blue" />
      <Stars radius={100} depth={50} count={isHigh ? 5000 : 2000} factor={4} saturation={0} fade speed={1} />
      {/* Self-hosted copy of drei's "city" preset HDR (avoids a runtime dependency on githack) */}
      <Suspense fallback={null}>
        <Environment files={ENV_MAP_URL} />
      </Suspense>

      {/* Post Processing for Glow (MSAA is skipped on weak devices) */}
      <EffectComposer enableNormalPass={false} multisampling={isHigh ? 4 : 0}>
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
        {!permissionGranted && activity === 'donut' && <DonutPreview />}
        {!permissionGranted && activity !== 'donut' && (
          <group position={[0, -1, 0]}>
              <Menorah 
                litCandleIds={[]} 
                shamashAttached={false} 
                targetCandleCount={targetCandleCount}
                theme={theme}
              />
          </group>
        )}
        
        {/* Logic Managers */}
        {permissionGranted && activity === 'donut' && (
          <>
            <DonutTracker debugMode={debugMode} onStatusChange={onHandStatusChange} />

            <DonutGame key={resetKey} lang={lang} onWin={handleWin} onProgress={onBiteProgress} />
            <AudioSystem isWon={localIsWon} />
          </>
        )}
        {permissionGranted && activity !== 'donut' && (
          <>
            {trackingMode === 'hand' ? (
                <>
                  <HandManager debugMode={debugMode} onHandStatusChange={onHandStatusChange} />
                  <Suspense fallback={null}>
                    <RealHand anchor="pinch" hidden={localIsWon || !showHand} />
                  </Suspense>
                </>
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
                theme={theme}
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
      </QualityContext.Provider>
    </Canvas>
  );
};