import React, { useRef, useState, useMemo, useEffect } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3, Quaternion, Group, MathUtils, PointLight } from 'three';
import { keepOnScreen, useCompactScreen } from './screen';
import { setDwellCountdown } from './dwellStore';
import { Html } from '@react-three/drei';
import { debugPositions, getSmoothedPinch, handStore } from './tracking';
import { CandleGeometry, CANDLE_DATA, Menorah } from './Menorah';
import { Confetti } from './Confetti';
import { SHAMASH_ID } from './layout';
import { MenorahTheme, DEFAULT_THEME, candleStyleFor } from './themes';

const badgePosition = keepOnScreen(56);

// The Shamash is held near its bottom: the pinch point is this far above the candle's base
// (the candle is 0.8 tall, its flame burns about 1.0 above the base).
const HELD_BASE = -0.12; // base of the held candle relative to the pinch point
const FLAME_OFFSET = HELD_BASE + 1.0; // flame tip relative to the pinch point

interface GameLogicProps {
    onWin?: () => void;
    targetCandleCount?: number;
    lightingDuration?: number; // In seconds
    shamashDuration?: number; // In seconds
    onDwellUpdate?: (status: string | null) => void;
    theme?: MenorahTheme;
    
    // Calibration
    showHitAreas?: boolean;
    hitAreaOpacity?: number;
    hitAreaRadius?: number;
    shamashHitY?: number;
    candleHitHeight?: number;
    dwellHeight?: number;
}

export const GameLogic: React.FC<GameLogicProps> = ({ 
    onWin, 
    targetCandleCount = 8, 
    lightingDuration = 1, 
    shamashDuration = 3,
    onDwellUpdate,
    theme = DEFAULT_THEME,
    showHitAreas = false,
    hitAreaOpacity = 0.3,
    hitAreaRadius = 0.25, // Updated default
    shamashHitY = 2.3,    // Updated default to 2.3
    candleHitHeight = 2.1, 
    dwellHeight = 3.8
}) => {
  const cursorRef = useRef<Group>(null);
  const cursorLightRef = useRef<PointLight>(null);
  const compact = useCompactScreen();
  useEffect(() => () => setDwellCountdown(null), []);
  const currentOpacity = useRef(0);
  
  // Game State
  const [litCandleIds, setLitCandleIds] = useState<number[]>([]);
  const [shamashAttached, setShamashAttached] = useState(false);
  const [dwell, setDwell] = useState<{ text: string; x: number; y: number } | null>(null);
  
  // Logic Refs (to avoid state in loop)
  const currentHoverTargetId = useRef<number | null>(null);
  const hoverStartTime = useRef<number | null>(null);
  const lastDwellKey = useRef<string | null>(null); // To throttle updates
  
  const tempVec = useMemo(() => new Vector3(), []);
  const handDirection = useMemo(() => new Vector3(), []);
  const targetQuaternion = useMemo(() => new Quaternion(), []);
  const upVector = useMemo(() => new Vector3(0, 1, 0), []);

  // Constants
  const MENORAH_Y_OFFSET = -1.0;
  const LIGHT_DISTANCE_THRESHOLD = hitAreaRadius; 
  
  // Shamash Hit Volume
  // We use a box/cylinder logic: X and Y must be close, Z can be anywhere.
  const SHAMASH_TOLERANCE_XY = hitAreaRadius * 1.5; 
  const SHAMASH_TOLERANCE_Z = 10.0; // Large Z tolerance

  // Progress is mirrored to the DOM so automated tests can follow the game state
  useEffect(() => {
    document.body.dataset.litCandles = String(litCandleIds.length);
  }, [litCandleIds]);

  useEffect(() => {
    if (shamashAttached && onWin) {
        onWin();
    }
  }, [shamashAttached, onWin]);

  useFrame((state, delta) => {
    // 1. Handle Hand/Cursor Movement
    const hand = handStore.current;
    
    // The held flame's light follows the candle and fades with it
    const light = cursorLightRef.current;
    if (light && cursorRef.current) {
        light.position.copy(cursorRef.current.position).y += FLAME_OFFSET;
        light.intensity = shamashAttached || !cursorRef.current.visible ? 0 : 0.5 * currentOpacity.current;
    }

    // If the game is won (Shamash attached), hide the cursor completely
    if (shamashAttached) {
        if(cursorRef.current) cursorRef.current.visible = false;
        debugPositions.cursor = null;
        return; 
    }

    if (cursorRef.current) {
        const isGripping = hand.present && hand.isPinching;
        
        // --- OPACITY & VISIBILITY FADE LOGIC ---
        const targetOpacity = isGripping ? 1 : 0;
        const fadeSpeed = isGripping ? 10 : 3;
        // Clamped: on slow devices delta * fadeSpeed can exceed 1, which would overshoot and
        // make the candle flicker in and out (resetting the dwell timer) instead of fading
        currentOpacity.current = MathUtils.lerp(currentOpacity.current, targetOpacity, Math.min(1, delta * fadeSpeed));

        cursorRef.current.visible = currentOpacity.current > 0.01;
        
        if (cursorRef.current.visible) {
             cursorRef.current.traverse((child: any) => {
                if (child.isMesh && child.material) {
                    child.material.transparent = true;
                    child.material.opacity = currentOpacity.current;
                    // Ensure the held candle always renders on top of the Menorah
                    child.renderOrder = 999;
                    child.material.depthTest = false;
                    child.material.depthWrite = false;
                }
             });
        }

        // --- POSITION SMOOTHING ---
        // Frame-rate independent: equals the original 0.2 / 0.1 per frame at 60 fps, and
        // stays just as responsive on devices that render slower.
        const frames = Math.min(delta, 0.25) * 60;
        const rotationSmoothing = 1 - Math.pow(0.9, frames);
        // Shared with the 3D hand, so the Shamash sits exactly between thumb and index finger
        const pinchPoint = getSmoothedPinch(state.clock.elapsedTime, delta);
        if (hand.present && pinchPoint) {
            cursorRef.current.position.copy(pinchPoint);
            debugPositions.cursor = isGripping ? [pinchPoint.x, pinchPoint.y] : null;

            // --- ROTATION PHYSICS ---
            // Only perform rotation logic if we have hand landmarks (e.g. Hand Tracking Mode)
            if (hand.landmarks && hand.landmarks.length > 9) {
                const wrist = hand.landmarks[0];
                const knuckle = hand.landmarks[9];
                handDirection.set(knuckle.x - wrist.x, knuckle.y - wrist.y, knuckle.z - wrist.z).normalize();
                handDirection.y += 0.5; 
                handDirection.normalize();
                targetQuaternion.setFromUnitVectors(upVector, handDirection);
                cursorRef.current.quaternion.slerp(targetQuaternion, rotationSmoothing);
            } else {
                 // Face mode or no landmarks: Reset rotation to upright over time
                 targetQuaternion.setFromUnitVectors(upVector, upVector);
                 cursorRef.current.quaternion.slerp(targetQuaternion, rotationSmoothing);
            }
        }

        // --- GAME LOGIC INSIDE FRAME ---
        let hoveringAny = false;
        let currentStatusText: string | null = null;
        // Where the countdown badge is shown: right next to the thing being aimed at
        let badgeX = 0;
        let badgeY = 0;
        const badgeOffset = dwellHeight - 3.8; // calibration slider (0 = default)

        if (isGripping && currentOpacity.current > 0.8) {
            const cursorPosition = cursorRef.current.position;
            
            // Get precise position of the Flame tip
            const flameTipPos = tempVec.copy(upVector).multiplyScalar(FLAME_OFFSET).applyQuaternion(cursorRef.current.quaternion).add(cursorPosition);

            // A. Check collisions with regular candles (using Flame Tip)
            if (litCandleIds.length < targetCandleCount) {
                for (const candleData of CANDLE_DATA) {
                    if (candleData.id >= targetCandleCount && !candleData.isShamash) continue;
                    if (candleData.isShamash) continue; 
                    if (litCandleIds.includes(candleData.id)) continue; 

                    const worldWickY = candleHitHeight;
                    const distXY = Math.sqrt(
                        Math.pow(flameTipPos.x - candleData.x, 2) + 
                        Math.pow(flameTipPos.y - worldWickY, 2)
                    );
                    
                    if (distXY < LIGHT_DISTANCE_THRESHOLD) {
                        hoveringAny = true;
                        
                        if (currentHoverTargetId.current !== candleData.id) {
                            currentHoverTargetId.current = candleData.id;
                            hoverStartTime.current = Date.now();
                        }
                        
                        const elapsed = (Date.now() - (hoverStartTime.current || 0)) / 1000;
                        const duration = lightingDuration;
                        const remaining = Math.max(0, Math.ceil((duration - elapsed) * 10) / 10);

                        currentStatusText = remaining.toFixed(1);
                        badgeX = candleData.x;
                        badgeY = worldWickY + 0.9 + badgeOffset;

                        if (elapsed >= duration) {
                            const litId = candleData.id;
                            setLitCandleIds(prev => prev.includes(litId) ? prev : [...prev, litId]);
                            currentHoverTargetId.current = null;
                            hoverStartTime.current = null;
                            currentStatusText = null;
                        }
                        break; 
                    }
                }
            } 
            
            // B. Check Shamash Placement
            // The BASE of the held Shamash must be put where the base of the Shamash holder is
            // (the holder's opening is at world height shamashHitY).
            else {
                // Base of the held candle (just below the fingers), rotated with the hand
                const shamashBasePos = tempVec.set(0, HELD_BASE, 0).applyQuaternion(cursorRef.current.quaternion).add(cursorPosition);
                const shamashData = CANDLE_DATA.find(c => c.isShamash)!;
                
                // Calculate Euclidean distance in X/Y plane for Circular detection
                const distXY = Math.sqrt(
                    Math.pow(shamashBasePos.x - shamashData.x, 2) + 
                    Math.pow(shamashBasePos.y - shamashHitY, 2)
                );
                
                // Ignore Z (or check loosely)
                const dz = Math.abs(shamashBasePos.z - shamashData.z);

                const isHit = 
                    distXY < SHAMASH_TOLERANCE_XY && // Circular check matches Sphere visual
                    dz < SHAMASH_TOLERANCE_Z;

                if (isHit) {
                    hoveringAny = true;
                    if (currentHoverTargetId.current !== shamashData.id) {
                        currentHoverTargetId.current = shamashData.id;
                        hoverStartTime.current = Date.now();
                    }

                    const elapsed = (Date.now() - (hoverStartTime.current || 0)) / 1000;
                    const duration = shamashDuration;
                    const remaining = Math.ceil(duration - elapsed);
                    
                    currentStatusText = remaining.toString();
                    // Beside the held Shamash (above it there is no room on screen)
                    badgeX = shamashData.x + 1.3;
                    badgeY = shamashHitY + 0.6 + badgeOffset;

                    if (elapsed >= duration) {
                        setShamashAttached(true);
                        currentHoverTargetId.current = null;
                        hoverStartTime.current = null;
                        currentStatusText = null;
                    }
                }
            }
        } 

        if (!hoveringAny || !isGripping) {
            currentHoverTargetId.current = null;
            hoverStartTime.current = null;
            currentStatusText = null;
        }

        const dwellKey = currentStatusText === null ? null : `${currentStatusText}|${badgeX}|${badgeY}`;
        if (dwellKey !== lastDwellKey.current) {
            lastDwellKey.current = dwellKey;
            setDwell(currentStatusText === null ? null : { text: currentStatusText, x: badgeX, y: badgeY });
            setDwellCountdown(currentStatusText);
        }
    }
  });

  const allCandlesLit = litCandleIds.length >= targetCandleCount;
  const heldCandleStyle = useMemo(() => candleStyleFor(theme, SHAMASH_ID), [theme]);

  return (
    <>
      <group position={[0, MENORAH_Y_OFFSET, 0]}>
        <Menorah 
            litCandleIds={litCandleIds} 
            shamashAttached={shamashAttached} 
            targetCandleCount={targetCandleCount}
            theme={theme}
            highlightShamashSpot={allCandlesLit}
        />
        
        {/* --- HIT AREA VISUALIZATIONS (DEBUG) --- */}
        {showHitAreas && (
            <group>
                {/* Regular Candle Hit Areas */}
                {litCandleIds.length < targetCandleCount && CANDLE_DATA.map(c => {
                    if (c.isShamash || c.id >= targetCandleCount || litCandleIds.includes(c.id)) return null;
                    const localDebugY = candleHitHeight - MENORAH_Y_OFFSET;
                    return (
                        <mesh key={`hit-${c.id}`} position={[c.x, localDebugY, c.z]}>
                            <sphereGeometry args={[LIGHT_DISTANCE_THRESHOLD, 16, 16]} />
                            <meshBasicMaterial color="#00ff00" transparent opacity={hitAreaOpacity} wireframe={true} />
                        </mesh>
                    );
                })}
            </group>
        )}
      </group>
      
      {/* Shamash Hit Volume - Visualized in World Space for accuracy */}
      {showHitAreas && allCandlesLit && !shamashAttached && (
             <mesh position={[0, shamashHitY, 0]}> 
                <sphereGeometry args={[SHAMASH_TOLERANCE_XY, 16, 16]} />
                <meshBasicMaterial color="#0088ff" transparent opacity={Math.min(1, hitAreaOpacity + 0.2)} wireframe={true} />
             </mesh>
      )}

      {/* Floating 3D Text */}
      {/* On phones the countdown is drawn in the bottom-left corner by the overlay instead */}
      {dwell && !shamashAttached && !compact && (
         <Html position={[dwell.x, dwell.y, 0]} center zIndexRange={[100, 0]} calculatePosition={badgePosition} style={{ pointerEvents: 'none', transform: 'translate3d(0,0,0)' }}>
            <div className="flex items-center justify-center w-24 h-24 rounded-full bg-black/75 border-4 border-amber-500 shadow-[0_0_20px_rgba(255,160,0,0.8)]">
                 <span className="text-amber-400 font-bold text-5xl font-mono drop-shadow-[0_2px_2px_rgba(0,0,0,1)]">
                    {dwell.text}
                 </span>
            </div>
         </Html>
      )}

      {/* User Cursor */}
      <group ref={cursorRef} visible={false}>
           {/* The candle in the player's hand IS the Shamash */}
           <CandleGeometry position={[0, HELD_BASE, 0]} lit={true} style={heldCandleStyle} />
      </group>
      {/* Glow of the held flame. Kept OUTSIDE the cursor group and never hidden (only dimmed to
          0): removing a light changes the scene's light count, which makes three.js recompile
          every material - a visible stutter (e.g. at the moment the Shamash is placed). */}
      <pointLight ref={cursorLightRef} intensity={0} distance={2} color="#ffaa00" />

      {/* Win Effect - always mounted (and so compiled up front) to avoid a hitch at the win */}
      <Confetti active={shamashAttached} />
    </>
  );
};