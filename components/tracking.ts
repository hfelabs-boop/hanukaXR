import { Vector3 as ThreeVector3 } from 'three';
import { HandData, Vector3 } from '../types';

// MediaPipe solutions are loaded from the CDN in index.html; the runtime asset
// (WASM / model) URLs must use exactly the same versions as those script tags.
export const MEDIAPIPE_VERSIONS = {
  hands: '0.4.1675469240',
  faceMesh: '0.4.1633559619',
} as const;

export const mediapipeAssetUrl = (pkg: 'hands' | 'face_mesh', file: string) => {
  const version = pkg === 'hands' ? MEDIAPIPE_VERSIONS.hands : MEDIAPIPE_VERSIONS.faceMesh;
  return `https://cdn.jsdelivr.net/npm/@mediapipe/${pkg}@${version}/${file}`;
};

// Global store for tracker data to avoid React Context overhead in the render loop.
// Written by HandManager / FaceManager, read by GameLogic every frame.
export const handStore = {
  current: {
    present: false,
    x: 0,
    y: 0,
    z: 0,
    isPinching: false,
    pinchDistance: 0,
    landmarks: [] as Vector3[],
  } as HandData,
};

/**
 * Raw hand pose for the 3D hand model: the 21 MediaPipe landmarks in normalized image
 * coordinates (z = relative depth), which hand it is, and the camera image aspect ratio.
 * Written by HandManager / DonutTracker, read every frame by RealHand.
 */
export interface HandPose {
  present: boolean;
  landmarks: Vector3[];
  /** MediaPipe handedness label for the un-mirrored camera image */
  label: 'Left' | 'Right';
  aspect: number;
}

export const handPoseStore = {
  current: { present: false, landmarks: [], label: 'Left', aspect: 4 / 3 } as HandPose,
};

export const setHandPose = (results: any, video: HTMLVideoElement) => {
  const landmarks = results.multiHandLandmarks?.[0];
  if (!landmarks) {
    handPoseStore.current.present = false;
    return;
  }
  handPoseStore.current = {
    present: true,
    landmarks,
    label: results.multiHandedness?.[0]?.label === 'Right' ? 'Right' : 'Left',
    aspect: video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 4 / 3,
  };
};

/**
 * The smoothed pinch point, computed once per rendered frame and shared by everything that
 * must stay glued to the player's fingers (the held Shamash and the 3D hand). Whichever
 * component asks first in a frame updates it; later callers in the same frame get the same
 * value, so the candle and the fingers can never drift apart.
 */
const pinch = { time: -1, has: false, pos: new ThreeVector3(), target: new ThreeVector3() };

export const getSmoothedPinch = (time: number, delta: number): ThreeVector3 | null => {
  const hand = handStore.current;
  if (time !== pinch.time) {
    pinch.time = time;
    if (hand.present) {
      pinch.target.set(hand.x, hand.y, hand.z);
      // Frame-rate independent smoothing (0.3 per frame at 60 fps): steady but responsive
      const k = 1 - Math.pow(0.7, Math.min(delta, 0.25) * 60);
      if (pinch.has) pinch.pos.lerp(pinch.target, k);
      else pinch.pos.copy(pinch.target);
      pinch.has = true;
    } else {
      pinch.has = false;
    }
  }
  return pinch.has ? pinch.pos : null;
};

/** Debug / test hook: positions of the held Shamash and the 3D hand's pinch point. */
export const debugPositions: { cursor: number[] | null; handPinch: number[] | null } = { cursor: null, handPinch: null };
if (typeof window !== 'undefined') {
  (window as any).__hxrPositions = debugPositions;
  // Test hooks: live tracking state (read-only use)
  (window as any).__hxrHandStore = handStore;
  (window as any).__hxrHandPose = handPoseStore;
}

export const clearHandStore = () => {
  handPoseStore.current.present = false;
  handStore.current = {
    present: false,
    x: 0,
    y: 0,
    z: 0,
    isPinching: false,
    pinchDistance: 0,
    landmarks: [],
  };
};

/** Returns the shared webcam preview <video> (rendered by UIOverlay), or a hidden fallback. */
export const acquireVideoElement = (): { video: HTMLVideoElement; release: () => void } => {
  const existing = document.getElementById('input_video') as HTMLVideoElement | null;
  if (existing) return { video: existing, release: () => {} };

  const video = document.createElement('video');
  video.style.display = 'none';
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  document.body.appendChild(video);
  return { video, release: () => video.remove() };
};

/**
 * Starts the user-facing webcam on `video` and calls `onFrame` once per new video frame
 * (awaiting it, so frames are never processed concurrently). Returns a stop function that is
 * safe to call at any time - including before getUserMedia has resolved - and always releases
 * the camera and the animation-frame loop.
 */
export const startCameraLoop = (
  video: HTMLVideoElement,
  onFrame: () => Promise<void>,
  onError?: (err: unknown) => void,
): (() => void) => {
  let stopped = false;
  let stream: MediaStream | null = null;
  let rafId = 0;
  let lastTime = -1;
  let busy = false;

  const tick = () => {
    if (stopped) return;
    if (!busy && !video.paused && video.readyState >= 2 && video.currentTime !== lastTime) {
      lastTime = video.currentTime;
      busy = true;
      onFrame()
        .catch(() => { /* a single failed frame is not fatal */ })
        .finally(() => { busy = false; });
    }
    rafId = requestAnimationFrame(tick);
  };

  navigator.mediaDevices
    .getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 } })
    .then(async (s) => {
      if (stopped) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = s;
      video.srcObject = s;
      try {
        await video.play();
      } catch {
        // autoplay of a muted inline video should always be allowed; the loop retries anyway
      }
      rafId = requestAnimationFrame(tick);
    })
    .catch((err) => {
      console.error('Failed to acquire camera feed:', err);
      onError?.(err);
    });

  return () => {
    stopped = true;
    cancelAnimationFrame(rafId);
    stream?.getTracks().forEach((t) => t.stop());
    if (video.srcObject === stream) video.srcObject = null;
  };
};

/** Resizes the debug overlay canvas to the camera frame so landmarks line up with the video. */
export const syncCanvasToVideo = (canvas: HTMLCanvasElement, video: HTMLVideoElement) => {
  const w = video.videoWidth || 640;
  const h = video.videoHeight || 480;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
};
