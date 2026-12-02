import React from 'react';
import type { ThreeElements } from '@react-three/fiber';

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export interface HandData {
  present: boolean;
  x: number; // Normalized 0-1
  y: number; // Normalized 0-1
  z: number; // Estimated depth
  isPinching: boolean;
  /** Thumb-tip to index-tip gap relative to the palm length (about 0.1 touching, 0.4+ open) */
  pinchDistance: number;
  landmarks: Vector3[]; // Array of 21 points for skeleton
}

export interface CandleState {
  id: number;
  lit: boolean;
  position: [number, number, number];
  isShamash: boolean;
}

export enum GameStep {
  LOADING,
  PERMISSION,
  PLAYING,
  WON
}

// Augment Global JSX namespace (for older setups or different lookups)
declare global {
  namespace JSX {
    interface IntrinsicElements {
      ambientLight: any;
      pointLight: any;
      group: any;
      mesh: any;
      sphereGeometry: any;
      meshBasicMaterial: any;
      meshStandardMaterial: any;
      instancedMesh: any;
      planeGeometry: any;
      positionalAudio: any;
      primitive: any;
      [key: string]: any;
    }
  }
}
/** What the player chose to do on the first screen. */
export type Activity = 'menorah' | 'donut';
