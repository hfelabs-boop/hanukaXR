import { useSyncExternalStore } from 'react';

// The lighting / Shamash countdown, shared between the 3D game logic and the 2D overlay.
// On phones the countdown is shown in a corner of the screen instead of next to the target
// (where it would cover the very flame and wick the player is looking at).
// A tiny external store, so the 10-times-a-second updates re-render only the badge.

let current: string | null = null;
const listeners = new Set<() => void>();

export const setDwellCountdown = (text: string | null) => {
  if (text === current) return;
  current = text;
  listeners.forEach((l) => l());
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useDwellCountdown = () => useSyncExternalStore(subscribe, () => current, () => null);
