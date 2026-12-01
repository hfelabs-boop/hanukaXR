import React, { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { MathUtils } from 'three';
import { acquireVideoElement, mediapipeAssetUrl, startCameraLoop, syncCanvasToVideo } from './tracking';
import { playAreaFor } from './layout';

// Tracking for the sufganiyah game: the hand (which holds the doughnut) AND the face (mouth
// position and how wide it is open) from the same camera. The two models take turns on
// alternate video frames, so the load is about the same as running a single model.

export interface DonutTrackingData {
  hand: { present: boolean; x: number; y: number };
  mouth: { present: boolean; x: number; y: number; open: number };
}

const emptyData = (): DonutTrackingData => ({
  hand: { present: false, x: 0, y: 0 },
  mouth: { present: false, x: 0, y: 0, open: 0 },
});

/** Written by DonutTracker, read every frame by DonutGame. */
export const donutStore = { current: emptyData() };

// Face Mesh landmark indices
const LIP_TOP = 13;
const LIP_BOTTOM = 14;
const MOUTH_LEFT = 78;
const MOUTH_RIGHT = 308;

interface DonutTrackerProps {
  debugMode: boolean;
  /** true when both the face and a hand are visible */
  onStatusChange?: (detected: boolean) => void;
}

export const DonutTracker: React.FC<DonutTrackerProps> = ({ debugMode, onStatusChange }) => {
  const size = useThree((state) => state.size);
  const sizeRef = useRef(size);
  const debugRef = useRef(debugMode);
  const statusCallbackRef = useRef(onStatusChange);
  sizeRef.current = size;
  debugRef.current = debugMode;
  statusCallbackRef.current = onStatusChange;

  useEffect(() => {
    let active = true;
    let lastDetected: boolean | null = null;
    let handLandmarks: any[] | null = null;
    let faceLandmarks: any[] | null = null;

    const reportStatus = () => {
      const detected = donutStore.current.hand.present && donutStore.current.mouth.present;
      if (detected !== lastDetected) {
        lastDetected = detected;
        statusCallbackRef.current?.(detected);
      }
    };

    if (!window.Hands || !window.FaceMesh) {
      console.error('MediaPipe failed to load (check network access to cdn.jsdelivr.net).');
      reportStatus();
      return;
    }

    const { video, release } = acquireVideoElement();

    // Same mirrored mapping for hand and mouth, so "hand at the mouth" in the camera image
    // is "doughnut at the mouth" in the 3D scene.
    const mapTo3D = (lx: number, ly: number) => {
      const vp = playAreaFor(sizeRef.current.width, sizeRef.current.height);
      return {
        x: MathUtils.clamp((0.5 - lx) * vp.width * 1.4, -5.5, 5.5),
        y: MathUtils.clamp((0.5 - ly) * vp.height * 1.4, -2.5, 4.5),
      };
    };

    const drawDebug = () => {
      const canvas = document.getElementById('output_canvas') as HTMLCanvasElement | null;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx) return;
      syncCanvasToVideo(canvas, video);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!debugRef.current) return;
      if (handLandmarks) {
        window.drawConnectors?.(ctx, handLandmarks, window.HAND_CONNECTIONS, { color: '#00FF00', lineWidth: 2 });
        window.drawLandmarks?.(ctx, handLandmarks, { color: '#FF0000', lineWidth: 1, radius: 2 });
      }
      if (faceLandmarks) {
        ctx.fillStyle = '#38bdf8';
        for (const i of [LIP_TOP, LIP_BOTTOM, MOUTH_LEFT, MOUTH_RIGHT]) {
          const p = faceLandmarks[i];
          ctx.beginPath();
          ctx.arc(p.x * canvas.width, p.y * canvas.height, 4, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
    };

    const hands = new window.Hands({ locateFile: (file: string) => mediapipeAssetUrl('hands', file) });
    hands.setOptions({ maxNumHands: 1, modelComplexity: 0, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    hands.onResults((results: any) => {
      if (!active) return;
      handLandmarks = results.multiHandLandmarks?.[0] ?? null;
      if (handLandmarks) {
        // Palm centre: average of wrist and the index / pinky knuckles
        const [a, b, c] = [handLandmarks[0], handLandmarks[5], handLandmarks[17]];
        const p = mapTo3D((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3);
        donutStore.current.hand = { present: true, ...p };
      } else {
        donutStore.current.hand = { present: false, x: 0, y: 0 };
      }
      drawDebug();
      reportStatus();
    });

    const faceMesh = new window.FaceMesh({ locateFile: (file: string) => mediapipeAssetUrl('face_mesh', file) });
    faceMesh.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    faceMesh.onResults((results: any) => {
      if (!active) return;
      faceLandmarks = results.multiFaceLandmarks?.[0] ?? null;
      if (faceLandmarks) {
        const top = faceLandmarks[LIP_TOP];
        const bottom = faceLandmarks[LIP_BOTTOM];
        const left = faceLandmarks[MOUTH_LEFT];
        const right = faceLandmarks[MOUTH_RIGHT];
        // Mouth opening relative to mouth width: independent of distance from the camera
        const width = Math.hypot(right.x - left.x, right.y - left.y);
        const gap = Math.hypot(bottom.x - top.x, bottom.y - top.y);
        const p = mapTo3D((top.x + bottom.x) / 2, (top.y + bottom.y) / 2);
        donutStore.current.mouth = { present: true, ...p, open: width > 0 ? gap / width : 0 };
      } else {
        donutStore.current.mouth = { present: false, x: 0, y: 0, open: 0 };
      }
      drawDebug();
      reportStatus();
    });

    let frame = 0;
    const stopCamera = startCameraLoop(
      video,
      async () => {
        if (!active) return;
        frame++;
        if (frame % 2 === 0) await hands.send({ image: video });
        else await faceMesh.send({ image: video });
      },
      () => reportStatus(),
    );

    return () => {
      active = false;
      stopCamera();
      for (const model of [hands, faceMesh]) {
        try {
          Promise.resolve(model.close()).catch(() => {});
        } catch {
          // ignore errors during teardown
        }
      }
      donutStore.current = emptyData();
      release();
    };
  }, []);

  return null;
};
