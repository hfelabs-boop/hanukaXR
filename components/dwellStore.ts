import { useSyncExternalStore } from 'react';

// The lighting / Shamash hold, shared between the 3D game logic and the 2D overlay, which
// shows it as a progress ring at the top centre of the screen (in view, above the candles,
// never covering them). The overlay animates the ring itself from `start` and `duration`,
// so the store changes only when a hold starts or ends.

/** What the player is holding the flame over: when it started and how long it must be held. */
export interface DwellState {
  kind: 'candle' | 'shamash';
  /** Date.now() when the hold started */
  start: number;
  /** seconds to hold */
  duration: number;
}

let current: DwellState | null = null;
const listeners = new Set<() => void>();

export const setDwellProgress = (state: DwellState | null) => {
  if (state === current) return;
  if (state && current && state.kind === current.kind && state.start === current.start && state.duration === current.duration) return;
  current = state;
  listeners.forEach((l) => l());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useDwellProgress = () => useSyncExternalStore(subscribe, () => current, () => null);

// ---- Sufganiyah first-time guide step (set by the 3D game, shown by the 2D overlay) ----

export type DonutCoachStep = 'aim' | 'bite' | null;
let coachStep: DonutCoachStep = null;
const coachListeners = new Set<() => void>();

export const setDonutCoachStep = (step: DonutCoachStep) => {
  if (step === coachStep) return;
  coachStep = step;
  coachListeners.forEach((l) => l());
};

const subscribeCoach = (listener: () => void) => {
  coachListeners.add(listener);
  return () => coachListeners.delete(listener);
};

export const useDonutCoachStep = () => useSyncExternalStore(subscribeCoach, () => coachStep, () => null);
