import React, { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { MathUtils } from 'three';
import {
  acquireVideoElement,
  clearHandStore,
  handStore, // Face mode feeds the same store so GameLogic works unchanged
  mediapipeAssetUrl,
  startCameraLoop,
  FaceZoom,
  syncCanvasToVideo,
} from './tracking';
import { playAreaFor } from './layout';

declare global {
  interface Window {
    FaceMesh: any;
    FACEMESH_TESSELATION: any;
  }
}

interface FaceManagerProps {
  debugMode: boolean;
  onStatusChange?: (detected: boolean) => void;
  sensitivityY?: number;
}

// Head movements are much smaller than hand movements, so they are amplified.
const SENSITIVITY_X = 2.5;
const BASE_SENSITIVITY_Y = 5.0;

export const FaceManager: React.FC<FaceManagerProps> = ({ debugMode, onStatusChange, sensitivityY = 1.0 }) => {
  const size = useThree((state) => state.size);

  // Refs so slider / resize / debug changes do not restart the camera and model.
  const sizeRef = useRef(size);
  const debugRef = useRef(debugMode);
  const sensitivityRef = useRef(sensitivityY);
  const statusCallbackRef = useRef(onStatusChange);
  sizeRef.current = size;
  debugRef.current = debugMode;
  sensitivityRef.current = sensitivityY;
  statusCallbackRef.current = onStatusChange;

  useEffect(() => {
    let active = true;
    let lastDetected: boolean | null = null;
    let lastSeen = 0;

    const reportStatus = (detected: boolean) => {
      if (detected !== lastDetected) {
        lastDetected = detected;
        statusCallbackRef.current?.(detected);
      }
    };

    if (!window.FaceMesh) {
      console.error('MediaPipe FaceMesh failed to load (check network access to cdn.jsdelivr.net).');
      reportStatus(false);
      return;
    }

    const { video, release } = acquireVideoElement();
    const zoom = new FaceZoom(video);

    const onResults = (results: any) => {
      if (!active) return;

      // Landmarks of the (possibly zoomed) image, mapped back to the full camera frame
      const face = zoom.mapResult(results.multiFaceLandmarks?.[0] ?? null);
      const isDetected = !!face;
      // A face lost for a moment is kept briefly, so the held candle does not drop
      const now = performance.now();
      if (isDetected) lastSeen = now;
      else if (now - lastSeen < 220) return;
      reportStatus(isDetected);

      // --- 2D Debug Drawing ---
      const canvas = document.getElementById('output_canvas') as HTMLCanvasElement | null;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        syncCanvasToVideo(canvas, video);
        ctx.save();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (debugRef.current && face) {
          window.drawConnectors?.(ctx, face, window.FACEMESH_TESSELATION, { color: '#C0C0C070', lineWidth: 1 });
          // Highlight the nose tip (the tracked point)
          const nose = face[4];
          ctx.beginPath();
          ctx.arc(nose.x * canvas.width, nose.y * canvas.height, 5, 0, 2 * Math.PI);
          ctx.fillStyle = 'blue';
          ctx.fill();
        }
        ctx.restore();
      }

      // --- 3D Logic ---
      if (!isDetected) {
        clearHandStore();
        return;
      }

      // Landmark 4 is the nose tip
      const nose = face![4];
      const vp = playAreaFor(sizeRef.current.width, sizeRef.current.height);
      const sensitivityYTotal = BASE_SENSITIVITY_Y * sensitivityRef.current;

      // X is inverted because the camera image is mirrored
      const rawX = (0.5 - nose.x) * vp.width * SENSITIVITY_X;
      const rawY = (0.5 - nose.y) * vp.height * sensitivityYTotal;

      handStore.current = {
        present: true,
        x: MathUtils.clamp(rawX, -5, 5),
        y: MathUtils.clamp(rawY, -1.0, 5.0),
        z: 0.3, // Fixed depth plane
        isPinching: true, // Always "holding" in head mode
        pinchDistance: 0,
        landmarks: [], // No skeleton; GameLogic keeps the candle upright
      };
    };

    const faceMesh = new window.FaceMesh({
      locateFile: (file: string) => mediapipeAssetUrl('face_mesh', file),
    });
    faceMesh.setOptions({
      maxNumFaces: 1,
      refineLandmarks: false, // Optimized for performance
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    faceMesh.onResults(onResults);

    const stopCamera = startCameraLoop(
      video,
      async () => {
        if (active) await faceMesh.send({ image: zoom.nextImage() });
      },
      () => reportStatus(false),
    );

    return () => {
      active = false;
      stopCamera();
      try {
        Promise.resolve(faceMesh.close()).catch(() => {});
      } catch {
        // ignore errors during teardown
      }
      clearHandStore();
      release();
    };
  }, []);

  return null;
};
