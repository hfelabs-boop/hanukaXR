# Hanukkah XR – Virtual Hand-Tracking Menorah (VHTM)

An interactive browser experience: light a 3D Hanukkah menorah with your bare hand (pinch
gesture) or with head movements, tracked through the webcam. Everything runs locally in the
browser – the camera feed never leaves the device.

Built with React 19, Vite, three.js / React Three Fiber, Tailwind CSS and MediaPipe
(Hands + Face Mesh).

## Features

- **Two activities**, chosen on the first screen and switchable any time from the in-game
  menu: light the menorah, or **eat a sufganiyah** - no need to hold it: opening and closing
  your mouth takes a bite out of the side facing you, and it can be turned with the mouse or
  a finger. Eight bites finish it: "Amazing! You saved 2000 calories".

- **Eight menorah styles**, selectable on the welcome screen and in the settings panel (the
  choice is remembered): Realistic (default), Classic, Tech, Drones, Cyber, Head Systems & HMD,
  Cannon Turret (each barrel fires when lit), and Kids. All styles share the same candle positions, so gameplay is identical.
- **Realistic menorah** – fully procedural (no model downloads): lathe-turned polished brass lit
  by an HDR environment, wax that glows near the flame, GLSL shader flames, and a polished
  stone table with real-time reflections on capable devices.
- **Works on desktop, tablet and phone** – rendering quality is chosen per device and lowered
  automatically if the frame rate drops; the camera backs away on tall screens so the whole
  menorah is visible; phones held upright get a "turn your phone sideways" hint.
- **"How does it work?"** – an in-app explanation of the whole mechanism, switchable between a
  version for engineers and a version for kids (Hebrew and English).
- Hebrew (RTL) and English UI, hand or face control, adjustable timings and calibration tools.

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
scripted hand / face (light every candle, place the Shamash, win, reset), plays a short game
in every menorah style, checks the "How does it work?" dialog, and checks phone / tablet
layouts and the rotate hint. It also plays two public-domain photos (an open hand and a
pinch, see `scripts/fixtures/`) as the webcam - near and far - and checks that the real models
find the hand, tell a pinch from an open hand, and find the face. It fails on any page, console
or network error.

Append `?quality=high` or `?quality=low` to the URL to pin the rendering quality tier.

## How to play

1. Answer "which Hanukkah candle are you lighting?" (first night = 1 candle … eighth = 8).
   During Hanukkah tonight's real candle is preselected and marked (from the Hebrew calendar;
   `?date=YYYY-MM-DD` tries another day); outside Hanukkah the default is 8. Then
   then allow camera access and choose a control mode (hands or face).
2. Hands: pinch thumb and index finger to hold the Shamash. Face: the Shamash follows your nose.
3. Hold the flame on a wick for a moment to light each candle.
4. The center holder is empty on purpose: the Shamash is the candle in your hand. When all
   candles are lit a glowing ring marks its holder – bring the flame there and hold to place it.

Keyboard: `1`–`8` number of candles, `R` reset, `S` show/hide timer, `H` show/hide hit areas.

## Project layout

| Path | Purpose |
| --- | --- |
| `App.tsx` | App state (settings, timer, language, win state) |
| `components/GameScene.tsx` | three.js canvas, lights, post-processing |
| `components/GameLogic.tsx` | Held candle, hit detection, dwell timers, win condition |
| `components/Menorah.tsx` | Menorah assembly, simple candle and flame, Shamash target marker |
| `components/layout.ts` | Candle slot positions and camera framing shared by all styles |
| `components/themes.ts`, `MenorahStructures.tsx` | Menorah styles (names, colours, 3D structures) |
| `components/RealisticMenorah.tsx` | Realistic brass menorah, wax candles, shader flames, table |
| `components/quality.ts` | Device quality tiers |
| `components/DonutGame.tsx`, `DonutTracker.tsx` | Sufganiyah game: bite-able doughnut model, hand + mouth tracking |
| `components/Icons.tsx` | Line icons used across the UI |
| `components/HowItWorks.tsx`, `ThemePicker.tsx`, `RotatePrompt.tsx` | Explanation dialog, style picker, rotate hint |
| `components/HandManager.tsx`, `FaceManager.tsx`, `tracking.ts` | Webcam + MediaPipe tracking |
| `components/UIOverlay.tsx` | 2D UI: welcome screen, settings, camera preview, texts (he/en) |
| `public/` | Static assets: win music, environment map |
| `scripts/e2e.mjs` | End-to-end verification |

## Notes

- In hand mode a realistic 3D hand mirrors the player's hand. The model is the Babylon.js hand
  mesh (`public/models/hand-left.glb`, `hand-right.glb`, from the
  [Babylon.js Assets](https://github.com/BabylonJS/Assets) repository, licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)); `components/RealHand.tsx` poses its
  bones from the 21 tracked MediaPipe landmarks (rigid palm, each finger bone swings to the
  measured direction without rolling) and adds the fingernails. Seen in first person and sized
  to the candles.
- MediaPipe scripts, WASM and models are loaded from `cdn.jsdelivr.net` at pinned versions
  (see `index.html` and `components/tracking.ts`), and the Fredoka font from Google Fonts, so
  the app needs internet access at runtime.
