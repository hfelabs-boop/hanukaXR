import React, { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { MathUtils } from 'three';
import { Vector3 } from '../types';
import {
  acquireVideoElement,
  clearHandStore,
  handStore,
  mediapipeAssetUrl,
  setHandPose,
  startCameraLoop,
  syncCanvasToVideo,
} from './tracking';
import { playAreaFor } from './layout';

// Re-exported for backwards compatibility (GameLogic / FaceManager import it from here).
export { handStore };

// Global types for the CDN-loaded MediaPipe scripts
declare global {
  interface Window {
    Hands: any;
    drawConnectors: any;
    drawLandmarks: any;
    HAND_CONNECTIONS: any;
  }
}

// Pinch = thumb tip close to index tip, measured RELATIVE TO THE SIZE OF THE HAND in the image
// (fingertip gap / palm length), so it works the same near to and far from the camera.
// Measured on real photos: fingertips touching ~0.14, relaxed open hand ~0.37+.
// Hysteresis (start below START, release above RELEASE) prevents flicker at the threshold.
export const PINCH_START = 0.24;
export const PINCH_RELEASE = 0.31;

// A hand that drops out for a moment (motion blur, a single missed frame) is kept for this
// long, so the held candle does not vanish and restart the lighting countdown.
const LOST_GRACE_MS = 220;

interface HandManagerProps {
  debugMode: boolean;
  onHandStatusChange?: (detected: boolean) => void;
}

export const HandManager: React.FC<HandManagerProps> = ({ debugMode, onHandStatusChange }) => {
  const size = useThree((state) => state.size);

  // Values read inside the tracking callback are kept in refs so that changing them
  // (window resize, debug toggle) does not tear down and restart the camera + model.
  const sizeRef = useRef(size);
  const debugRef = useRef(debugMode);
  const statusCallbackRef = useRef(onHandStatusChange);
  sizeRef.current = size;
  debugRef.current = debugMode;
  statusCallbackRef.current = onHandStatusChange;

  useEffect(() => {
    let active = true;
    let lastDetected: boolean | null = null;
    let pinching = false;
    let lastSeen = 0;

    const reportStatus = (detected: boolean) => {
      if (detected !== lastDetected) {
        lastDetected = detected;
        statusCallbackRef.current?.(detected);
      }
    };

    if (!window.Hands) {
      console.error('MediaPipe Hands failed to load (check network access to cdn.jsdelivr.net).');
      reportStatus(false);
      return;
    }

    const { video, release } = acquireVideoElement();

    const onResults = (results: any) => {
      if (!active) return;

      const isDetected = !!(results.multiHandLandmarks && results.multiHandLandmarks.length > 0);
      const now = performance.now();
      if (isDetected) lastSeen = now;
      // Briefly lost: keep the last known hand (and pose) instead of dropping it
      if (!isDetected && now - lastSeen < LOST_GRACE_MS) return;
      reportStatus(isDetected);
      setHandPose(results, video);

      // --- 2D Debug Drawing ---
      const canvas = document.getElementById('output_canvas') as HTMLCanvasElement | null;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        syncCanvasToVideo(canvas, video);
        ctx.save();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (debugRef.current && results.multiHandLandmarks) {
          for (const landmarks of results.multiHandLandmarks) {
            window.drawConnectors?.(ctx, landmarks, window.HAND_CONNECTIONS, { color: '#00FF00', lineWidth: 2 });
            window.drawLandmarks?.(ctx, landmarks, { color: '#FF0000', lineWidth: 1, radius: 2 });
          }
        }
        ctx.restore();
      }

      // --- 3D Logic ---
      if (!isDetected) {
        pinching = false;
        clearHandStore();
        return;
      }

      const landmarks = results.multiHandLandmarks[0]; // Take first hand
      // Key points for Pinch: 8 (Index Tip), 4 (Thumb Tip)
      const indexTip = landmarks[8];
      const thumbTip = landmarks[4];

      // Aspect-corrected image distances (x is normalized by width, y by height)
      const aspect = video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3;
      const gap = Math.hypot((indexTip.x - thumbTip.x) * aspect, indexTip.y - thumbTip.y);
      const wrist = landmarks[0];
      const middleKnuckle = landmarks[9];
      const palm = Math.hypot((middleKnuckle.x - wrist.x) * aspect, middleKnuckle.y - wrist.y);
      const pinchDist = palm > 1e-4 ? gap / palm : 1;
      pinching = pinching ? pinchDist < PINCH_RELEASE : pinchDist < PINCH_START;

      // Fixed Z Plane - Easier for 2D interaction
      const fixedZ = 0.3;
      const vp = playAreaFor(sizeRef.current.width, sizeRef.current.height);

      // Map normalized image XY to the 3D viewport (mirrored on X)
      const mapTo3D = (lx: number, ly: number): Vector3 => ({
        x: MathUtils.clamp((0.5 - lx) * vp.width * 1.4, -5, 5),
        y: MathUtils.clamp((0.5 - ly) * vp.height * 1.4, -1.0, 4.0),
        z: fixedZ,
      });

      const pinchCenter = mapTo3D((indexTip.x + thumbTip.x) / 2, (indexTip.y + thumbTip.y) / 2);

      handStore.current = {
        present: true,
        x: pinchCenter.x,
        y: pinchCenter.y,
        z: pinchCenter.z,
        isPinching: pinching,
        pinchDistance: pinchDist,
        landmarks: landmarks.map((l: any) => mapTo3D(l.x, l.y)),
      };
    };

    const hands = new window.Hands({
      locateFile: (file: string) => mediapipeAssetUrl('hands', file),
    });
    hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 0, // Lite model for performance
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    hands.onResults(onResults);

    const stopCamera = startCameraLoop(
      video,
      async () => {
        if (active) await hands.send({ image: video });
      },
      () => reportStatus(false),
    );

    return () => {
      active = false;
      stopCamera();
      try {
        Promise.resolve(hands.close()).catch(() => {});
      } catch {
        // ignore errors during teardown
      }
      clearHandStore();
      release();
    };
  }, []);

  return null;
};
