# Hanukkah XR – Virtual Hand-Tracking Menorah (VHTM)

An interactive browser experience: light a 3D Hanukkah menorah with your bare hand (pinch
gesture) or with head movements, tracked through the webcam. Everything runs locally in the
browser – the camera feed never leaves the device.

Built with React 19, Vite, three.js / React Three Fiber, Tailwind CSS and MediaPipe
(Hands + Face Mesh).

## Run locally

Prerequisites: Node.js 20+

```bash
npm install
npm run dev        # http://localhost:3000
```

Camera access requires a secure context: `localhost` or HTTPS.

## Build

```bash
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build on http://localhost:4173
```

`dist/` is a fully static site and can be hosted anywhere (it must be served over HTTPS for
the camera to work).

## Verify

```bash
npm run build
npx playwright install chromium   # first time only
npm run test:e2e
```

The end-to-end script opens the production build in headless Chromium with a fake webcam and
checks that the real MediaPipe models load and process frames, then plays the whole game with a
scripted hand / face (light every candle, place the Shamash, win, reset) and fails on any page,
console or network error.

## How to play

1. Allow camera access and choose a control mode (hands or face).
2. Hands: pinch thumb and index finger to hold the Shamash. Face: the Shamash follows your nose.
3. Hold the flame on a wick for a moment to light each candle.
4. When all candles are lit, place the Shamash in its holder at the center of the menorah.

Keyboard: `1`–`8` number of candles, `R` reset, `S` show/hide timer, `H` show/hide hit areas.

## Project layout

| Path | Purpose |
| --- | --- |
| `App.tsx` | App state (settings, timer, language, win state) |
| `components/GameScene.tsx` | three.js canvas, lights, post-processing |
| `components/GameLogic.tsx` | Held candle, hit detection, dwell timers, win condition |
| `components/Menorah.tsx` | Menorah, candle and flame models |
| `components/HandManager.tsx`, `FaceManager.tsx`, `tracking.ts` | Webcam + MediaPipe tracking |
| `components/UIOverlay.tsx` | 2D UI: welcome screen, settings, camera preview, texts (he/en) |
| `public/` | Static assets: win music, environment map |
| `scripts/e2e.mjs` | End-to-end verification |

## Notes

- MediaPipe scripts, WASM and models are loaded from `cdn.jsdelivr.net` at pinned versions
  (see `index.html` and `components/tracking.ts`), and the Fredoka font from Google Fonts, so
  the app needs internet access at runtime.
