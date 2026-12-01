// Candle slot layout shared by every menorah style and by the game logic (hit detection).
// All styles MUST keep their candles at these positions so gameplay stays calibrated.
// Coordinates are local to the menorah group (which GameLogic places at y = -1).

export interface CandleSlot {
  id: number;
  x: number;
  y: number;
  z: number;
  isShamash?: boolean;
}

// ID 0-3: screen-left side, 4-7: screen-right side, 8: Shamash (center, elevated).
// The Shamash holder starts EMPTY - the player is holding the Shamash and places it there
// after lighting the other candles.
export const CANDLE_DATA: CandleSlot[] = [
  { id: 0, x: -2.4, y: 0.5, z: 0.4 },
  { id: 1, x: -1.8, y: 0.5, z: 0.3 },
  { id: 2, x: -1.2, y: 0.5, z: 0.2 },
  { id: 3, x: -0.6, y: 0.5, z: 0.1 },
  { id: 4, x: 0.6, y: 0.5, z: 0.1 },
  { id: 5, x: 1.2, y: 0.5, z: 0.2 },
  { id: 6, x: 1.8, y: 0.5, z: 0.3 },
  { id: 7, x: 2.4, y: 0.5, z: 0.4 },
  { id: 8, x: 0, y: 2.8, z: 0, isShamash: true },
];

export const SHAMASH_ID = 8;

/** Height of the candle base (top of the holder) for a slot. */
export const slotHolderY = (c: CandleSlot) => c.y + (c.isShamash ? 0.5 : 1.8);

/** Height at which the arms of the simple styles leave the central stem. */
export const HUB_Y = 1.8;

// ---- Camera framing ----------------------------------------------------------------------

export const CAMERA_FOV = 50;
export const CAMERA_HEIGHT = 2;
const DEFAULT_CAMERA_DISTANCE = Math.hypot(CAMERA_HEIGHT, 6); // original framing: camera at (0, 2, 6)
const REQUIRED_VISIBLE_WIDTH = 6.6; // menorah (4.8 wide) plus margins

const visibleHeightAt = (distance: number) => 2 * Math.tan((CAMERA_FOV / 2) * (Math.PI / 180)) * distance;

/** Distance from the camera to the scene origin so the whole menorah fits the screen width. */
export const cameraDistanceFor = (aspect: number) => {
  const needed = REQUIRED_VISIBLE_WIDTH / (visibleHeightAt(1) * Math.max(aspect, 0.1));
  return Math.min(Math.max(DEFAULT_CAMERA_DISTANCE, needed), 16);
};

/** Camera position for a screen aspect ratio (moves back on tall / portrait screens). */
export const cameraPositionFor = (aspect: number): [number, number, number] => {
  const d = cameraDistanceFor(aspect);
  return [0, CAMERA_HEIGHT, Math.sqrt(d * d - CAMERA_HEIGHT * CAMERA_HEIGHT)];
};

/**
 * Size (in world units) of the area visible at the menorah from the home camera position.
 * The trackers map the camera image onto this area, so the candle follows the hand across
 * the whole screen regardless of screen shape or how the user has orbited the view.
 */
export const playAreaFor = (width: number, height: number) => {
  const aspect = height > 0 ? width / height : 1;
  const h = visibleHeightAt(cameraDistanceFor(aspect));
  return { width: h * aspect, height: h };
};
