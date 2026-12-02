import React, { useEffect, useRef } from 'react';
import { FaceZoom, acquireVideoElement, mediapipeAssetUrl, startCameraLoop, syncCanvasToVideo } from './tracking';

// Tracking for the sufganiyah game: only the face is needed - where the mouth is (to aim)
// and how wide it is open (to bite).

export interface DonutTrackingData {
  /** x / y: mouth centre in normalized camera-image coordinates; open: lip gap / mouth width */
  mouth: { present: boolean; x: number; y: number; open: number };
}

const emptyData = (): DonutTrackingData => ({ mouth: { present: false, x: 0.5, y: 0.5, open: 0 } });

/** Written by DonutTracker, read every frame by DonutGame. */
export const donutStore = { current: emptyData() };
if (typeof window !== 'undefined') (window as any).__hxrDonut = donutStore; // test hook

// Face Mesh landmark indices
const LIP_TOP = 13;
const LIP_BOTTOM = 14;
const MOUTH_LEFT = 78;
const MOUTH_RIGHT = 308;

interface DonutTrackerProps {
  debugMode: boolean;
  /** true while a face is visible */
  onStatusChange?: (detected: boolean) => void;
}

export const DonutTracker: React.FC<DonutTrackerProps> = ({ debugMode, onStatusChange }) => {
  const debugRef = useRef(debugMode);
  const statusCallbackRef = useRef(onStatusChange);
  debugRef.current = debugMode;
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

    const faceMesh = new window.FaceMesh({ locateFile: (file: string) => mediapipeAssetUrl('face_mesh', file) });
    faceMesh.setOptions({ maxNumFaces: 1, refineLandmarks: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 });
    faceMesh.onResults((results: any) => {
      if (!active) return;
      // Landmarks of the (possibly zoomed) image, mapped back to the full camera frame
      const face = zoom.mapResult(results.multiFaceLandmarks?.[0] ?? null);
      // A face lost for a moment is kept briefly, so a bite in progress is not cancelled
      const now = performance.now();
      if (face) lastSeen = now;
      else if (now - lastSeen < 220) return;

      // --- 2D Debug Drawing: the four mouth points ---
      const canvas = document.getElementById('output_canvas') as HTMLCanvasElement | null;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        syncCanvasToVideo(canvas, video);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        if (debugRef.current && face) {
          ctx.fillStyle = '#38bdf8';
          for (const i of [LIP_TOP, LIP_BOTTOM, MOUTH_LEFT, MOUTH_RIGHT]) {
            ctx.beginPath();
            ctx.arc(face[i].x * canvas.width, face[i].y * canvas.height, 4, 0, 2 * Math.PI);
            ctx.fill();
          }
        }
      }

      if (face) {
        // Mouth opening relative to mouth width: independent of distance from the camera
        const width = Math.hypot(face[MOUTH_RIGHT].x - face[MOUTH_LEFT].x, face[MOUTH_RIGHT].y - face[MOUTH_LEFT].y);
        const gap = Math.hypot(face[LIP_BOTTOM].x - face[LIP_TOP].x, face[LIP_BOTTOM].y - face[LIP_TOP].y);
        donutStore.current.mouth = {
          present: true,
          x: (face[LIP_TOP].x + face[LIP_BOTTOM].x) / 2,
          y: (face[LIP_TOP].y + face[LIP_BOTTOM].y) / 2,
          open: width > 0 ? gap / width : 0,
        };
      } else {
        donutStore.current.mouth = { present: false, x: 0.5, y: 0.5, open: 0 };
      }
      reportStatus(!!face);
    });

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
      donutStore.current = emptyData();
      release();
    };
  }, []);

  return null;
};
