import { createContext, useContext } from 'react';

/**
 * Rendering quality tier.
 *  - high: desktop-class GPUs - shadows, per-flame lights, real-time reflections.
 *  - low:  phones / tablets / weak GPUs - same scene with the expensive extras turned off.
 * The tier starts from a device guess and is lowered automatically if the frame rate drops.
 */
export type Quality = 'high' | 'low';

export const QualityContext = createContext<Quality>('high');
export const useQuality = () => useContext(QualityContext);

export const detectInitialQuality = (): Quality => {
  if (typeof window === 'undefined') return 'high';
  const nav = navigator as Navigator & { deviceMemory?: number };
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
  const fewCores = (nav.hardwareConcurrency ?? 8) <= 4;
  const lowMemory = (nav.deviceMemory ?? 8) <= 4;
  return coarse || mobileUA || fewCores || lowMemory ? 'low' : 'high';
};

export const isWebGLAvailable = (): boolean => {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
};
