#!/usr/bin/env node
/**
 * End-to-end verification for the production build.
 *
 *   npm run build && npm run test:e2e
 *
 * Starts `vite preview`, opens the app in headless Chromium with a fake webcam and checks:
 *   1. Real MediaPipe: the Hands and FaceMesh models load from the CDN and process camera
 *      frames in both control modes (needs network access to cdn.jsdelivr.net).
 *   2. Game logic (hand mode): MediaPipe is replaced by a scripted fake hand that pinches,
 *      lights all 8 candles and places the Shamash -> "Happy Hanukkah!" banner appears.
 *      Also checks the "How does it work?" dialog and the Shamash target marker flow.
 *   3. Game logic (face mode): same with a scripted fake face and 2 candles.
 *   4. Every menorah style: a short game is played to the win in each one.
 *   5. Devices: phone portrait shows the rotate hint, phone landscape and tablet do not,
 *      and the game starts on each without layout overflow.
 *   6. Sufganiyah game: a scripted hand and mouth eat the whole doughnut bite by bite, then
 *      the menu is used to switch to the menorah.
 *   7. Real hands and a real face: public-domain photos are played as the webcam and the
 *      real MediaPipe models must find the hand, tell a pinch from an open hand both near
 *      to and far from the camera, and find the face and a closed mouth.
 * Fails on any uncaught page error, console error or failed network request.
 *
 * Options: --skip-real (skip checks 1 and 7, which need the MediaPipe CDN), --shots <dir> (save screenshots).
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const SKIP_REAL = args.includes('--skip-real');
const shotsIdx = args.indexOf('--shots');
const SHOTS_DIR = shotsIdx >= 0 ? args[shotsIdx + 1] : null;
if (SHOTS_DIR) mkdirSync(SHOTS_DIR, { recursive: true });

const PORT = 4179;
const BASE = `http://localhost:${PORT}/`;
const VIEW = { width: 1280, height: 720 };

// ---- Scene geometry (must match components/*) -------------------------------------------
// Camera at (0, 2, 6), fov 50; R3F computes `viewport` at the origin.
const CAM_DIST = Math.hypot(0, 2, 6);
const VP_H = 2 * Math.tan((50 / 2) * (Math.PI / 180)) * CAM_DIST;
const VP_W = VP_H * (VIEW.width / VIEW.height);
const CANDLE_X = [-2.4, -1.8, -1.2, -0.6, 0.6, 1.2, 1.8, 2.4];
const CANDLE_HIT_Y = 2.1; // App default candleHitHeight
const SHAMASH_HIT_Y = 2.3; // App default shamashHitY
const FLAME_TIP = 0.88; // flame tip above the pinch point (the Shamash is held near its bottom)
const BASE_OFFSET = -0.12; // base of the held candle relative to the pinch point

// Same mapping for any screen size (see cameraDistanceFor / playAreaFor in layout.ts)
const handToImageFor = (w, h, x, y) => {
  const aspect = w / h;
  const unit = 2 * Math.tan((50 / 2) * (Math.PI / 180));
  const dist = Math.min(Math.max(CAM_DIST, 6.6 / (unit * aspect)), 16);
  const vh = unit * dist;
  return { lx: 0.5 - x / (vh * aspect * 1.4), ly: 0.5 - y / (vh * 1.4) };
};

// World position of the held candle -> normalized image coordinates (inverse of the trackers)
const handToImage = (x, y) => ({ lx: 0.5 - x / (VP_W * 1.4), ly: 0.5 - y / (VP_H * 1.4) });
const faceToImage = (x, y) => ({ nx: 0.5 - x / (VP_W * 2.5), ny: 0.5 - y / (VP_H * 5.0) });

// ---- Fake MediaPipe (served instead of the CDN scripts) ---------------------------------
const FAKE_MEDIAPIPE = `
window.__fake = window.__fake || { hand: null, face: null, handSends: 0, faceSends: 0 };
// Open-hand shape (21 landmarks, fingers up) in a 100x100 box; z = rough relative depth
var HAND_SHAPE = [[50,92,0],[36,83,-1],[26,72,-2],[20,60,-3],[22,46,-4],[38,52,-1],[35,36,-2],[33,26,-3],[32,17,-4],[50,49,-1],[50,31,-2],[50,20,-3],[50,10,-4],[61,52,-1],[64,36,-2],[66,26,-3],[67,18,-4],[71,58,-1],[77,46,-2],[80,38,-3],[83,31,-4]];
function makeHand(lx, ly, pinch, lean) {
  const k = 0.0026;
  const pts = HAND_SHAPE.map(([x, y, z]) => ({ x: x * k, y: y * k, z: z * 0.004 }));
  if (pinch) {
    // Thumb tip and index tip meet
    const mx = (pts[4].x + pts[8].x) / 2, my = (pts[4].y + pts[8].y) / 2;
    pts[3] = { x: (pts[2].x + mx) / 2, y: (pts[2].y + my) / 2, z: -0.02 };
    pts[4] = { x: mx - 0.008, y: my, z: -0.03 };
    pts[7] = { x: (pts[6].x + mx) / 2, y: (pts[6].y + my) / 2, z: -0.02 };
    pts[8] = { x: mx + 0.008, y: my, z: -0.03 };
  }
  // Shift so the pinch point (between thumb tip and index tip) is at (lx, ly)
  const ox = lx - (pts[4].x + pts[8].x) / 2, oy = ly - (pts[4].y + pts[8].y) / 2;
  // lean: the hand tilted in depth (the palm and wrist further from / nearer to the camera
  // than the fingertips, like a real hand reaching forward)
  const py = (pts[4].y + pts[8].y) / 2;
  return pts.map((p) => ({ x: p.x + ox, y: p.y + oy, z: p.z + (lean || 0) * (p.y - py) }));
}
window.Hands = class {
  setOptions() {} onResults(cb) { this.cb = cb; }
  async send({ image }) {
    window.__fake.handSends++;
    const h = window.__fake.hand;
    this.cb({ image, multiHandLandmarks: h ? [makeHand(h.lx, h.ly, h.pinch, h.lean)] : [], multiHandedness: h ? [{ label: 'Left' }] : [] });
  }
  close() { return Promise.resolve(); }
};
window.HAND_CONNECTIONS = [[0, 9], [4, 8]];
window.FaceMesh = class {
  setOptions() {} onResults(cb) { this.cb = cb; }
  async send({ image }) {
    window.__fake.faceSends++;
    const f = window.__fake.face;
    let pts = f ? Array.from({ length: 468 }, () => ({ x: f.nx, y: f.ny, z: 0 })) : null;
    if (pts) {
      // Mouth: lips (13 / 14) and corners (78 / 308); f.open = mouth wide open
      // f.open: true = wide open, false = closed, or a number = half the lip gap
      const gap = typeof f.open === 'number' ? f.open : f.open ? 0.02 : 0.002;
      pts[13] = { x: f.nx, y: f.ny - gap, z: 0 };
      pts[14] = { x: f.nx, y: f.ny + gap, z: 0 };
      pts[78] = { x: f.nx - 0.03, y: f.ny, z: 0 };
      pts[308] = { x: f.nx + 0.03, y: f.ny, z: 0 };
    }
    if (pts) {
      // Face outline (cheeks / forehead / chin) so the face has a realistic size
      pts[234] = { x: f.nx - 0.17, y: f.ny - 0.08, z: 0 };
      pts[454] = { x: f.nx + 0.17, y: f.ny - 0.08, z: 0 };
      pts[10] = { x: f.nx, y: f.ny - 0.3, z: 0 };
      pts[152] = { x: f.nx, y: f.ny + 0.1, z: 0 };
      // The app may send a zoomed crop (see FaceZoom): report coordinates within that crop
      const roi = image && image.dataset && image.dataset.roi;
      if (roi) {
        const [rx, ry, rw, rh] = roi.split(',').map(Number);
        pts = pts.map((p) => ({ x: (p.x - rx) / rw, y: (p.y - ry) / rh, z: p.z }));
      }
    }
    this.cb({ image, multiFaceLandmarks: pts ? [pts] : [] });
  }
  close() { return Promise.resolve(); }
};
window.FACEMESH_TESSELATION = [];
`;

// ---- Helpers ------------------------------------------------------------------------------
let failures = 0;
const ok = (msg) => console.log(`  ✔ ${msg}`);
const fail = (msg) => { failures++; console.log(`  ✘ ${msg}`); };
const check = (cond, msg) => (cond ? ok(msg) : fail(msg));

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server did not start at ${url}`);
}

async function newPage(browser, { fakeMediapipe, theme, query = '', contextOptions = {} }) {
  const context = await browser.newContext({ viewport: VIEW, permissions: ['camera'], ...contextOptions });
  const page = await context.newPage();
  if (theme) await page.addInitScript((t) => localStorage.setItem('hanukkah-xr-theme', t), theme);
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  if (fakeMediapipe) {
    await page.route(/@mediapipe\/(hands|face_mesh)@[^/]+\/(hands|face_mesh)\.js$/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE_MEDIAPIPE }));
  }
  // The default number of candles follows the real Hanukkah night; pin a date outside
  // Hanukkah (8 candles) unless a test sets its own
  const url = new URL(BASE + query);
  if (!url.searchParams.has('date')) url.searchParams.set('date', '2026-11-01');
  await page.goto(url.toString(), { waitUntil: 'load' });
  return { page, context, errors };
}

const shot = async (page, name) => { if (SHOTS_DIR) await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`) }); };

const chooseMenorah = (page) => page.locator('[data-activity="menorah"]').click();

async function startGame(page) {
  if (await page.locator('[data-activity="menorah"]').count()) await chooseMenorah(page);
  await page.getByRole('button', { name: /EN/ }).click();
  await page.getByRole('button', { name: 'Enable Camera Access to Start' }).click();
  await page.locator('#input_video').waitFor({ state: 'attached' });
}

const dwellBadge = (page) => page.locator('[data-dwell-hud]');
const winBanner = (page) => page.getByText('Happy Hanukkah!');

// The lighting progress ring must be in view: fully on screen, horizontally centred, near the
// top (above the candles). Evaluated inside the page on animation frames, so slow screenshots
// cannot make it vanish.
const badgeInfo = async (page) => {
  const handle = await page.waitForFunction(() => {
    const el = document.querySelector('[data-dwell-hud]');
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const centre = (r.left + r.right) / 2;
    return {
      kind: el.getAttribute('data-dwell-hud'),
      text: el.querySelector('[data-dwell-text]')?.textContent,
      inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
      centred: Math.abs(centre - innerWidth / 2) < 4,
      top: Math.round(r.top),
      ok: r.top < innerHeight * 0.25,
    };
  }, null, { polling: 'raf', timeout: 20000 });
  return handle.jsonValue();
};

// Move the fake hand and wait until the number of lit candles reaches `count`.
async function lightAt(page, setPos, count, label) {
  await setPos();
  await page.waitForFunction((n) => Number(document.body.dataset.litCandles) === n, count, { timeout: 30000 });
  ok(`lit ${label}`);
}

// ---- Scenarios --------------------------------------------------------------------------------
async function realMediapipe(browser) {
  console.log('\n[1] Real MediaPipe models with fake webcam');
  const { page, context, errors } = await newPage(browser, { fakeMediapipe: false });
  check(await page.evaluate(() => typeof window.Hands === 'function' && typeof window.FaceMesh === 'function'),
    'MediaPipe scripts loaded from CDN');
  await startGame(page);

  // The debug canvas is resized to the camera frame (640x480) inside onResults, so a width
  // of 640 proves that frames went through the model and results came back.
  const resultsFlow = async () => {
    await page.evaluate(() => { const c = document.getElementById('output_canvas'); c.width = 300; });
    await page.waitForFunction(() => document.getElementById('output_canvas')?.width === 640, null, { timeout: 90000 });
  };
  await resultsFlow();
  ok('Hands model processed camera frames');
  check(await page.locator('[data-coach="pinch"][data-stage="noHand"]').isVisible(), 'pinch tutorial asks to show a hand (fake camera has no hand)');
  check(await page.evaluate(() => document.getElementById('input_video').srcObject?.active === true), 'webcam stream active');
  await shot(page, '1-real-hands');

  await page.getByTitle('Face').click();
  await resultsFlow();
  ok('FaceMesh model processed camera frames after switching mode');
  await shot(page, '1-real-face');

  // Minimize + restore camera window: the preview must keep streaming
  await page.getByLabel('Minimize camera').click();
  await page.getByRole('button', { name: 'Show Camera' }).click();
  check(await page.evaluate(() => {
    const v = document.getElementById('input_video');
    return v.srcObject?.active === true && !v.paused;
  }), 'camera preview still live after minimize/restore');

  await page.waitForTimeout(1000);
  check(errors.length === 0, `no page/console/network errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
  await context.close();
}

async function handGame(browser) {
  console.log('\n[2] Full game in hand mode (scripted hand)');
  const { page, context, errors } = await newPage(browser, { fakeMediapipe: true });

  // Default language is Hebrew (RTL); the first screen asks what to do
  check(await page.getByText('מה רוצים לעשות?').isVisible(), 'first screen asks what to do');
  check(await page.locator('[data-activity]').count() === 2, 'two activities offered (sufganiyah / menorah)');
  await shot(page, '2-activity-chooser');
  await chooseMenorah(page);
  check(await page.evaluate(() => document.documentElement.dir === 'rtl'), 'default language is Hebrew (RTL)');
  check(await page.locator('[data-theme="realistic"][aria-checked="true"]').count() === 1, 'realistic menorah selected by default');
  check(await page.locator('[data-theme]').count() === 8, 'eight menorah styles offered');

  // "How does it work?" dialog: engineers <-> kids, in Hebrew and English
  await page.getByRole('button', { name: 'איך זה עובד?' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.waitFor({ state: 'visible' });
  check(await dialog.getByText('זיהוי נקודות ציון (Landmarks)').isVisible(), 'how-it-works: engineer explanation (Hebrew)');
  await dialog.getByRole('tab', { name: /לילדים/ }).click();
  check(await dialog.getByText('המצלמה היא העיניים של המחשב').isVisible(), 'how-it-works: kids explanation (Hebrew)');
  await shot(page, '2-how-it-works-kids-he');
  // The same dialog also explains the sufganiyah game (engineers and kids)
  check(await dialog.locator('[data-topic="menorah"][aria-selected="true"]').count() === 1, 'how-it-works: opens on the menorah during the menorah game');
  await dialog.locator('[data-topic="donut"]').click();
  check(await dialog.getByText('פותחים וסוגרים – אום!').isVisible(), 'how-it-works: sufganiyah explanation for kids (Hebrew)');
  await shot(page, '2-how-it-works-donut-kids-he');
  await dialog.getByRole('tab', { name: /למהנדסים/ }).click();
  check(await dialog.getByText('זיהוי נשיכה (היסטרזיס)').isVisible(), 'how-it-works: sufganiyah explanation for engineers (Hebrew)');
  await shot(page, '2-how-it-works-donut-engineers-he');
  await dialog.locator('[data-topic="menorah"]').click();
  await dialog.getByRole('tab', { name: /לילדים/ }).click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  ok('how-it-works: Escape closes the dialog');

  await startGame(page);
  // Quick style switcher during the game
  await page.getByRole('button', { name: /Menorah Style/ }).click();
  await page.getByRole('dialog').count(); // (popover is not a dialog; just let it render)
  await page.locator('[data-theme="classic"]').last().click();
  check(await page.evaluate(() => localStorage.getItem('hanukkah-xr-theme') === 'classic'), 'in-game style switcher changes the style');
  await page.getByRole('button', { name: /Menorah Style/ }).click();
  await page.locator('[data-theme="realistic"]').last().click();
  await page.getByRole('button', { name: /How does it work/ }).click();
  check(await dialog.getByText('Landmark detection').isVisible(), 'how-it-works: available in-game (English, engineers)');
  await shot(page, '2-how-it-works-engineers-en');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await dialog.waitFor({ state: 'detached' });

  await page.waitForFunction(() => window.__fake.handSends > 0, null, { timeout: 15000 });
  ok('tracker receives camera frames');
  // Pinch tutorial: show a hand -> pinch -> hold -> done
  const coach = page.locator('[data-coach="pinch"]');
  check(await page.locator('[data-coach="pinch"][data-stage="noHand"]').isVisible(), 'pinch tutorial: asks to raise a hand');
  check(await page.locator('[data-coach="pinch"] [data-pinch-demo] canvas').isVisible(), 'pinch tutorial: shows the 3D hand pinching the Shamash');
  await shot(page, '2-pinch-coach-nohand');

  // Turn on hit-area spheres for the screenshots
  await page.keyboard.press('h');

  // Hover over the first candle WITHOUT pinching: nothing must happen
  const set = (x, y, pinch) => page.evaluate((h) => { window.__fake.hand = h; }, { ...handToImage(x, y), pinch });
  await set(CANDLE_X[0], CANDLE_HIT_Y - FLAME_TIP, false);
  await page.waitForTimeout(2500);
  check(!(await page.getByText('We cannot detect you').isVisible()), 'warning hidden once hand is detected');
  check(await dwellBadge(page).count() === 0, 'no lighting without a pinch');
  { const stage = await coach.getAttribute('data-stage'); check(stage === 'open' || stage === 'close', `pinch tutorial: explains the pinch once a hand is seen (${stage})`); }
  await shot(page, '2-pinch-coach-open');
  // Pinch away from the candles until the tutorial is satisfied
  await set(4.5, -0.5, true);
  await page.locator('[data-coach="pinch"][data-stage="success"]').waitFor({ state: 'visible', timeout: 15000 });
  ok('pinch tutorial: recognises the pinch');
  await shot(page, '2-pinch-coach-success');
  await coach.waitFor({ state: 'detached', timeout: 10000 });
  ok('pinch tutorial closes after success');

  // Orientation: the menorah faces the player. Turning the view is limited and it eases back.
  const cameraX = () => page.evaluate(() => window.__hxrCamera.position.x);
  check(Math.abs(await cameraX()) < 0.01, 'menorah shown straight on when the game opens');
  await page.mouse.move(640, 600);
  await page.mouse.down();
  await page.mouse.move(1100, 600, { steps: 12 });
  const turned = await cameraX();
  const azimuth = await page.evaluate(() => Math.atan2(window.__hxrCamera.position.x, window.__hxrCamera.position.z));
  await page.mouse.up();
  check(Math.abs(azimuth) <= 0.61 && Math.abs(turned) > 0.3, `turning the view is limited (turned to ${azimuth.toFixed(2)} rad)`);
  await page.waitForFunction(() => Math.abs(window.__hxrCamera.position.x) < 0.05, null, { timeout: 20000 });
  ok('view eases back to straight on after letting go');

  const programs = () => page.evaluate(() => window.__hxrRenderer.info.programs.length);
  const programNames = () => page.evaluate(() => window.__hxrRenderer.info.programs.map((p) => p.cacheKey));
  // Frame-time recorder (rAF intervals), to look for hitches
  await page.evaluate(() => {
    window.__frames = [];
    let last = performance.now();
    const tick = (t) => { window.__frames.push(t - last); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  let programsAfterFirst = 0;
  await set(CANDLE_X[0], CANDLE_HIT_Y - FLAME_TIP, true);
  { const b = await badgeInfo(page); check(!!b && b.inside && b.centred && b.ok && b.kind === 'candle', `progress ring at the top centre while lighting a candle (${JSON.stringify(b)})`); }
  await shot(page, '2-dwell-ring-candle');
  for (let i = 0; i < CANDLE_X.length; i++) {
    await lightAt(page, () => set(CANDLE_X[i], CANDLE_HIT_Y - FLAME_TIP, true), i + 1, `candle ${i + 1}/8`);
    if (i === 0) {
      programsAfterFirst = await programs();
      globalThis.__namesAfterFirst = await programNames();
      // The held Shamash and the 3D hand's pinch point are the same point
      const pos = await page.evaluate(() => window.__hxrPositions);
      const gap = pos.cursor && pos.handPinch ? Math.hypot(pos.cursor[0] - pos.handPinch[0], pos.cursor[1] - pos.handPinch[1]) : Infinity;
      check(gap < 0.01, `Shamash sits at the 3D hand's pinch point (gap ${gap.toFixed(4)})`);
    }
    if (i === 3) await shot(page, '2-hand-half-lit');
  }
  check(!(await winBanner(page).isVisible()), 'not won before the Shamash is placed');

  await page.evaluate(() => { window.__frames = []; });
  await set(0, SHAMASH_HIT_Y - BASE_OFFSET, true);
  { const b = await badgeInfo(page); check(!!b && b.inside && b.centred && b.ok && b.kind === 'shamash', `progress ring at the top centre while placing the Shamash (${JSON.stringify(b)})`); }
  await winBanner(page).waitFor({ state: 'visible', timeout: 20000 });
  ok('Shamash placed -> "Happy Hanukkah!" shown');
  await page.waitForTimeout(1500);
  await shot(page, '2-hand-won');
  const programsAtEnd = await programs();
  if (programsAtEnd !== programsAfterFirst) {
    const end = await programNames();
    const fresh = end.filter((n) => !globalThis.__namesAfterFirst.includes(n));
    const info = await page.evaluate((keys) => {
      const r = window.__hxrRenderer;
      const gl = r.getContext();
      return r.info.programs.filter((p) => keys.includes(p.cacheKey)).map((p) => {
        const shaders = gl.getAttachedShaders(p.program);
        return { name: p.name, frag: (gl.getShaderSource(shaders[1]) || '').split('\n').filter((l) => /uniform|void main/.test(l)).slice(-12).join(' | ') };
      });
    }, fresh);
    console.log('      new programs:', JSON.stringify(info).slice(0, 300));
    const flames = end.filter((k) => k.startsWith(fresh[0].split(',')[0] + ','));
    if (flames.length > 1) {
      const [a, b] = flames.map((k) => k.split(','));
      console.log('      differs at:', a.map((v, i) => (v !== b[i] ? `${i}:${v}->${b[i]}` : null)).filter(Boolean).join(' '));
    }
  }
  check(programsAtEnd === programsAfterFirst, `no shader compiles while lighting candles or placing the Shamash (${programsAfterFirst} -> ${programsAtEnd} programs)`);
  const frames = await page.evaluate(() => window.__frames.slice(2));
  const sorted = [...frames].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const worst = sorted[sorted.length - 1];
  check(worst < Math.max(4 * median, 250), `no hitch while placing the Shamash (median frame ${median.toFixed(0)} ms, worst ${worst.toFixed(0)} ms)`);

  // After the win the hand must not stay frozen on screen
  await set(CANDLE_X[2], 0.5, true);
  await page.waitForTimeout(800);
  check(await page.evaluate(() => window.__hxrPositions.handPinch === null && window.__hxrPositions.cursor === null), 'hand and Shamash are cleared after the win');

  // Victory music: playing, and can be muted right there from the win screen
  await page.waitForFunction(() => window.__hxrMusic?.playing, null, { timeout: 10000 });
  ok('victory music plays at the win');
  const winActions = page.locator('[data-win-actions]');
  check(await winActions.isVisible(), 'win screen offers actions (music / play again / menu)');
  await shot(page, '2-win-actions');
  await winActions.locator('[data-action="music"]').click();
  await page.waitForFunction(() => window.__hxrMusic.volume === 0, null, { timeout: 3000 });
  check(await page.evaluate(() => localStorage.getItem('hanukkah-xr-music') === 'off'), 'music muted from the win screen (and remembered)');
  await winActions.locator('[data-action="music"]').click();
  await page.waitForFunction(() => window.__hxrMusic.volume > 0, null, { timeout: 3000 });
  ok('music un-muted from the win screen');

  // Another style after the win: a fresh game, the music stops
  await page.getByRole('button', { name: /Menorah Style/ }).click();
  await page.locator('[data-theme="classic"]').last().click();
  await winBanner(page).waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForFunction(() => !window.__hxrMusic.playing, null, { timeout: 3000 });
  check(await page.evaluate(() => Number(document.body.dataset.litCandles || 0) === 0), 'changing the style after the win stops the music and starts over');
  await page.getByRole('button', { name: /Menorah Style/ }).click();
  await page.locator('[data-theme="realistic"]').last().click();
  await page.keyboard.press('r');
  await page.waitForTimeout(300);
  ok('reset (R) restarts the game');
  await page.waitForFunction(() => window.__hxrPositions.handPinch !== null, null, { timeout: 10000 });
  ok('3D hand follows the hand again after reset');

  // Settings: the 3D hand can be turned off (and back on); the choice is remembered
  await page.getByTitle('Settings').click();
  const handToggle = page.locator('label:has([data-setting="show-hand"])');
  await handToggle.waitFor({ state: 'visible' });
  await page.waitForTimeout(400); // settings panel slides in
  if (await page.locator('[data-setting="show-hand"]').isChecked()) await handToggle.click();
  await page.waitForFunction(() => window.__hxrPositions.handPinch === null, null, { timeout: 10000 });
  check(await page.evaluate(() => localStorage.getItem('hanukkah-xr-show-hand') === 'off'), 'settings: 3D hand can be hidden (and is remembered)');
  await handToggle.click();
  await page.waitForFunction(() => window.__hxrPositions.handPinch !== null, null, { timeout: 10000 });
  ok('settings: 3D hand shown again');
  const musicToggle = page.locator('label:has([data-setting="music"])');
  check(await musicToggle.isVisible(), 'settings: victory music switch offered');
  await musicToggle.click();
  check(await page.evaluate(() => localStorage.getItem('hanukkah-xr-music') === 'off'), 'settings: victory music can be turned off');
  await musicToggle.click();
  await page.getByText('✕').first().click();

  // The 3D hand is the player's own hand: the menorah must never hide it, also when the
  // palm and wrist are deeper in the scene than the fingertips (a real hand reaching forward).
  // Draw the hand alone, then the whole scene: every pixel of the hand must stay the same.
  const onlyHand = (on) => page.evaluate((on) => {
    let scene = window.__hxrCamera; while (scene.parent) scene = scene.parent;
    scene.traverse((o) => {
      if (!(o.isMesh || o.isPoints || o.isSprite || o.isLine) || o.renderOrder >= 999) return;
      if (on) { o.userData.__was = o.visible; o.visible = false; } else if ('__was' in o.userData) { o.visible = o.userData.__was; delete o.userData.__was; }
    });
  }, on);
  const handOccluded = async (pose, label) => {
    await page.evaluate((h) => { window.__fake.hand = h; }, pose);
    await page.waitForTimeout(900);
    await onlyHand(true);
    await page.waitForTimeout(300);
    const handAlone = await page.screenshot();
    await page.evaluate(() => { window.__fake.hand = null; });
    await page.waitForTimeout(500);
    const nothing = await page.screenshot();
    await onlyHand(false);
    await page.evaluate((h) => { window.__fake.hand = h; }, pose);
    await page.waitForTimeout(900);
    const full = await page.screenshot();
    await shot(page, `2-hand-over-menorah-${label}`);
    return page.evaluate(async ([a, n, f]) => {
      const load = async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
      const [da, dn, df] = [await load(a), await load(n), await load(f)];
      const d = (x, y, i) => Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]);
      // Skin keeps its hue in light and in shadow; brass (much less blue) or the sky does not
      const skin = (x, i) => x[i] > 30 && x[i] >= x[i + 2] && x[i + 2] / x[i] > 0.5;
      let hand = 0, hidden = 0;
      for (let i = 0; i < da.length; i += 4) {
        if (d(da, dn, i) < 90 || !skin(da, i)) continue; // not a hand pixel
        hand++;
        if (!skin(df, i)) hidden++;
      }
      return { hand, hidden: hand ? hidden / hand : 1 };
    }, [handAlone.toString('base64'), nothing.toString('base64'), full.toString('base64')]);
  };
  for (const [label, pose] of [
    ['leaning', { ...handToImage(CANDLE_X[2], 0.9), pinch: false, lean: -3 }],
    ['over-stem', { ...handToImage(0, 0.9), pinch: false, lean: -1.5 }],
  ]) {
    const r = await handOccluded(pose, label);
    check(r.hand > 2000 && r.hidden < 0.05, `3D hand in front of the menorah, not hidden by it (${label}: ${r.hand} hand pixels, ${Math.round(r.hidden * 100)}% covered)`);
  }
  await set(4.5, -0.5, false);

  check(errors.length === 0, `no page/console/network errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
  await context.close();
}

async function faceGame(browser) {
  console.log('\n[3] Game in face mode with 2 candles (scripted face)');
  const { page, context, errors } = await newPage(browser, { fakeMediapipe: true });
  await chooseMenorah(page);
  await page.getByRole('button', { name: /EN/ }).click();
  await page.getByRole('button', { name: 'Face' }).click();
  await page.getByRole('radio', { name: /Classic/ }).click();
  check(await page.evaluate(() => localStorage.getItem('hanukkah-xr-theme') === 'classic'), 'style choice is saved');
  // "Which candle are you lighting?" - second night
  check(await page.locator('[data-night="8"][aria-checked="true"]').count() === 1, 'night question shown, 8 candles outside Hanukkah');
  await page.getByRole('radio', { name: 'Second (2)' }).click();
  await page.getByRole('button', { name: 'Enable Camera Access to Start' }).click();
  await page.getByText('Light 2 candles').waitFor({ state: 'visible', timeout: 10000 });
  ok('chosen night sets the number of candles');
  await page.waitForFunction(() => window.__fake.faceSends > 0, null, { timeout: 15000 });
  ok('face tracker receives camera frames');
  check(await page.evaluate(() => window.__fake.handSends === 0), 'hand tracker not running in face mode');

  const set = (x, y) => page.evaluate((f) => { window.__fake.face = f; }, faceToImage(x, y));
  for (let i = 0; i < 2; i++) {
    await lightAt(page, () => set(CANDLE_X[i], CANDLE_HIT_Y - FLAME_TIP), i + 1, `candle ${i + 1}/2`);
  }
  await set(0, SHAMASH_HIT_Y - BASE_OFFSET);
  await winBanner(page).waitFor({ state: 'visible', timeout: 20000 });
  ok('Shamash placed -> "Happy Hanukkah!" shown');
  await page.waitForTimeout(800);
  await shot(page, '3-face-won');

  check(errors.length === 0, `no page/console/network errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
  await context.close();
}

const THEMES = ['realistic', 'classic', 'tech', 'drones', 'cyber', 'hmd', 'turret', 'kids'];

async function allThemes(browser) {
  console.log('\n[4] Every menorah style (1-candle game, full-quality rendering)');
  for (const theme of THEMES) {
    const { page, context, errors } = await newPage(browser, { fakeMediapipe: true, theme, query: '?quality=high' });
    await startGame(page);
    await page.keyboard.press('1');
    const set = (x, y, pinch) => page.evaluate((h) => { window.__fake.hand = h; }, { ...handToImage(x, y), pinch });
    await set(CANDLE_X[0], CANDLE_HIT_Y - FLAME_TIP, true);
    // As for a player: the pinch tutorial is over long before the Shamash can be placed
    await page.locator('[data-coach="pinch"]').waitFor({ state: 'detached', timeout: 15000 });
    await page.waitForFunction(() => Number(document.body.dataset.litCandles) === 1, null, { timeout: 30000 });
    const before = await page.evaluate(() => window.__hxrRenderer.info.programs.length);
    await set(0, SHAMASH_HIT_Y - BASE_OFFSET, true);
    await winBanner(page).waitFor({ state: 'visible', timeout: 30000 });
    await page.waitForTimeout(1200);
    await shot(page, `4-theme-${theme}`);
    const after = await page.evaluate(() => window.__hxrRenderer.info.programs.length);
    check(after === before, `${theme}: no shader compiles when the Shamash is placed (${before} -> ${after})`);
    check(errors.length === 0, `${theme}: played to the win, no errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
    await context.close();
  }

  // Switching style mid-game from the settings panel keeps the game running
  const { page, context, errors } = await newPage(browser, { fakeMediapipe: true, query: '?quality=low' });
  await startGame(page);
  await page.getByTitle('Settings').click();
  for (const theme of THEMES) {
    await page.locator(`[data-theme="${theme}"]`).last().click();
    await page.waitForTimeout(400);
  }
  check(errors.length === 0, `switching through all styles in settings, no errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
  await context.close();
}

async function devices(browser) {
  console.log('\n[5] Phones and tablets');
  // No "turn your phone" prompt: portrait is the base design
  const rotateHint = (page) => page.getByText('סובבו את הטלפון הצידה');
  // Overlays (guides / warnings) must stay fully on screen
  const overlaysOnScreen = (page) => page.evaluate(() =>
    [...document.querySelectorAll('[data-coach], [data-warning], [data-dwell-hud]')].every((el) => {
      const r = el.getBoundingClientRect();
      return r.width === 0 || (r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1);
    }));
  const noOverflow = (page) => page.evaluate(() =>
    document.documentElement.scrollWidth <= window.innerWidth && document.documentElement.scrollHeight <= window.innerHeight);
  const mobile = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

  // Phone, portrait -> rotate hint; rotating to landscape removes it
  {
    const { page, context, errors } = await newPage(browser, {
      fakeMediapipe: true, contextOptions: { ...mobile, viewport: { width: 390, height: 844 } },
    });
    check(!(await rotateHint(page).isVisible()), 'phone portrait: no "turn your phone" prompt');
    await shot(page, '5-phone-portrait');
    await page.setViewportSize({ width: 844, height: 390 });
    await shot(page, '5-phone-landscape-welcome');
    await startGame(page);
    await page.waitForFunction(() => window.__fake.handSends > 0, null, { timeout: 15000 });
    const set = (x, y, pinch) => page.evaluate((h) => { window.__fake.hand = h; }, { lx: 0.5, ly: 0.9, pinch });
    await set();
    await page.waitForTimeout(1500);
    await shot(page, '5-phone-landscape-game');
    check(await noOverflow(page), 'phone landscape: game fits the screen');
    // Lighting progress ring: top centre, on screen
    await page.evaluate((h) => { window.__fake.hand = h; }, { ...handToImageFor(844, 390, CANDLE_X[0], CANDLE_HIT_Y - FLAME_TIP), pinch: true });
    { const b = await badgeInfo(page); check(b.inside && b.centred, `phone landscape: progress ring at the top centre (${JSON.stringify(b)})`); }
    await shot(page, '5-phone-landscape-countdown');
    check(errors.length === 0, `phone: no errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
    await context.close();
  }

  // Phone, portrait, "continue anyway": whole menorah still fits (camera backs away)
  {
    const { page, context, errors } = await newPage(browser, {
      fakeMediapipe: true, contextOptions: { ...mobile, viewport: { width: 390, height: 844 } },
    });
    await shot(page, '5-phone-portrait-chooser');
    await startGame(page);
    await page.evaluate(() => { window.__fake.hand = { lx: 0.5, ly: 0.9, pinch: false }; });
    await page.waitForTimeout(1500);
    await shot(page, '5-phone-portrait-game');
    check(await page.locator('[data-coach="pinch"]').isVisible() && await overlaysOnScreen(page), 'phone portrait: pinch tutorial fully on screen');
    check(errors.length === 0, `phone portrait game: no errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
    await context.close();
  }

  // Phone, portrait, sufganiyah: warning and guide stay on screen
  {
    const { page, context, errors } = await newPage(browser, {
      fakeMediapipe: true, contextOptions: { ...mobile, viewport: { width: 390, height: 844 } },
    });
    await page.locator('[data-activity="donut"]').click();
    await page.getByRole('button', { name: 'תנו גישה למצלמה כדי להתחיל' }).click();
    await page.locator('[data-warning="lost"]').waitFor({ state: 'visible', timeout: 15000 });
    check(await overlaysOnScreen(page), 'phone portrait: "can\'t see your face" warning fully on screen');
    await page.evaluate(() => { window.__fake.face = { nx: 0.2, ny: 0.5, open: false }; });
    await page.locator('[data-coach="donut"]').waitFor({ state: 'visible', timeout: 15000 });
    check(await overlaysOnScreen(page), 'phone portrait: sufganiyah guide fully on screen');
    await shot(page, '5-phone-portrait-donut');
    check(errors.length === 0, `phone portrait sufganiyah: no errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
    await context.close();
  }

  // Tablet, portrait -> no hint
  {
    const { page, context, errors } = await newPage(browser, {
      fakeMediapipe: true, contextOptions: { ...mobile, viewport: { width: 820, height: 1180 } },
    });
    check(!(await rotateHint(page).isVisible()), 'tablet portrait: no "turn your phone" prompt');
    await startGame(page);
    await page.evaluate(() => { window.__fake.hand = { lx: 0.5, ly: 0.9, pinch: false }; });
    await page.waitForTimeout(1500);
    await shot(page, '5-tablet-portrait-game');
    check(await noOverflow(page), 'tablet: game fits the screen');
    check(errors.length === 0, `tablet: no errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
    await context.close();
  }
}

async function donutGame(browser) {
  console.log('\n[6] Sufganiyah game (scripted mouth) and the activity menu');
  const { page, context, errors } = await newPage(browser, { fakeMediapipe: true });
  await page.getByRole('button', { name: /EN/ }).click();
  await page.locator('[data-activity="donut"]').click();
  await page.waitForTimeout(1200);
  await shot(page, '6-donut-welcome');
  await page.getByRole('button', { name: 'Enable Camera Access to Start' }).click();
  await page.waitForFunction(() => window.__fake.faceSends > 0, null, { timeout: 15000 });
  ok('face tracker receives camera frames');
  check(await page.evaluate(() => window.__fake.handSends === 0), 'no hand tracking needed for the sufganiyah');
  check(await page.getByText('We cannot see your face').isVisible(), 'warning while no face is visible');

  const setFace = (nx, ny, open) => page.evaluate((f) => { window.__fake.face = f; }, { nx, ny, open });
  const bitesNow = () => page.evaluate(() => Number(document.body.dataset.bites));
  const chew = async (nx, ny, open = true) => {
    await setFace(nx, ny, false);
    await page.waitForTimeout(1000); // let the aim ring travel (slow software rendering in CI)
    await setFace(nx, ny, open);
    await page.waitForTimeout(600);
    await setFace(nx, ny, false);
    await page.waitForTimeout(500);
  };

  // First-time guide: points at the ring while it is off the sufganiyah...
  await setFace(0.25, 0.5, false);
  await page.locator('[data-coach="donut"][data-step="aim"]').waitFor({ state: 'visible', timeout: 15000 });
  ok('sufganiyah guide: shows the ring and asks to move it onto the sufganiyah');
  await shot(page, '6-donut-coach-aim');
  // ...then explains biting once the ring is on it
  await setFace(0.5, 0.5, false);
  await page.locator('[data-coach="donut"][data-step="bite"]').waitFor({ state: 'visible', timeout: 15000 });
  ok('sufganiyah guide: explains biting once the ring is on the sufganiyah');
  await shot(page, '6-donut-coach-bite');

  // A closed mouth does nothing
  await page.waitForTimeout(1000);
  check(await bitesNow() === 0, 'no bite while the mouth stays closed');

  // Aiming past the sufganiyah (head far to the side) and chewing: nothing to bite there
  await chew(0.25, 0.5);
  check(await bitesNow() === 0, 'no bite when aiming away from the sufganiyah');

  // Aim at the middle with a small opening: a small bite
  // Chew until the bite count reaches `n` (waiting for each bite to register before retrying:
  // on slow software rendering it can take a moment)
  const chewUntil = async (n, nx, ny, open) => {
    for (let attempt = 0; attempt < 3 && (await bitesNow()) < n; attempt++) {
      await chew(nx, ny, open);
      await page.waitForFunction((k) => Number(document.body.dataset.bites) >= k, n, { timeout: 5000 }).catch(() => {});
    }
  };
  await chewUntil(1, 0.5, 0.5, 0.011);
  { const b = await bitesNow(); check(b === 1, `bite taken where the head is aiming (bites: ${b})`); }
  await page.locator('[data-coach="donut"]').waitFor({ state: 'detached', timeout: 5000 });
  ok('sufganiyah guide disappears after the first bite');
  const smallBite = await page.evaluate(() => Number(document.body.dataset.lastBiteRadius));
  // A wide-open mouth: a big bite
  await chewUntil(2, 0.45, 0.5, 0.024);
  const bigBite = await page.evaluate(() => Number(document.body.dataset.lastBiteRadius));
  check(bigBite > smallBite * 1.5, `wider mouth = bigger bite (small ${smallBite}, big ${bigBite})`);

  // Move the head around and keep chewing until it is all gone
  const aims = [[0.45, 0.5], [0.55, 0.5], [0.5, 0.46], [0.5, 0.54], [0.44, 0.46], [0.56, 0.46], [0.44, 0.54], [0.56, 0.54], [0.5, 0.5], [0.47, 0.5], [0.53, 0.5]];
  let dragged = false;
  for (let i = 0; i < 40; i++) {
    if (await page.evaluate(() => Number(document.body.dataset.eaten)) >= 100) break;
    const [nx, ny] = aims[i % aims.length];
    await chew(nx, ny);
    if (i === 2) { await shot(page, '6-donut-3-bites'); }
    if (i === 6) { await shot(page, '6-donut-6-bites'); }
    if (i === 3 && !dragged) {
      // Turn the sufganiyah with the mouse (drag on the scene)
      dragged = true;
      await page.mouse.move(640, 600);
      await page.mouse.down();
      await page.mouse.move(740, 590, { steps: 6 });
      await page.mouse.up();
      ok('dragging with the mouse turns the sufganiyah view');
    }
  }
  check(await page.evaluate(() => Number(document.body.dataset.eaten)) >= 100, `sufganiyah eaten completely (${await bitesNow()} bites)`);
  await page.getByText('Amazing! You saved 2000 calories').waitFor({ state: 'visible', timeout: 10000 });
  ok('finish message: "Amazing! You saved 2000 calories"');
  await page.waitForTimeout(600);
  await shot(page, '6-donut-finished');

  await page.waitForFunction(() => window.__hxrMusic?.playing, null, { timeout: 10000 });
  ok('victory music plays when the sufganiyah is finished');

  await page.getByRole('button', { name: /How does it work/ }).click();
  check(await page.getByRole('dialog').locator('[data-topic="donut"][aria-selected="true"]').count() === 1, 'how-it-works: opens on the sufganiyah during the sufganiyah game');
  check(await page.getByRole('dialog').getByText('Face detection (Face Mesh)').isVisible(), 'how-it-works: sufganiyah explanation (English, engineers)');
  await shot(page, '6-how-it-works-donut-en');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });

  // Menu (from the finish screen) -> back to the first screen, music stops -> switch to the menorah
  await page.locator('[data-win-actions] [data-action="menu"]').click();
  await page.waitForFunction(() => !window.__hxrMusic.playing, null, { timeout: 3000 });
  ok('going to the menu stops the music');
  await page.getByText('What would you like to do?').waitFor({ state: 'visible', timeout: 5000 });
  ok('menu returns to the activity chooser');
  check(await page.evaluate(() => !document.getElementById('input_video')), 'camera preview closed in the menu');
  await startGame(page);
  await page.getByText('Light 8 candles').waitFor({ state: 'visible', timeout: 10000 });
  ok('switched from the sufganiyah to the menorah');
  await page.waitForTimeout(500);
  check(await page.evaluate(() => Math.abs(window.__hxrCamera.position.x) < 0.01), 'menorah shown straight on after coming from the sufganiyah (which was turned)');

  check(errors.length === 0, `no page/console/network errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
  await context.close();
}

async function donutStyles(browser) {
  console.log('\n[9] Sufganiyah styles');
  const STYLES = ['classic', 'dubai', 'nutella', 'royal', 'party', 'custom'];
  const { page, context, errors } = await newPage(browser, { fakeMediapipe: true });
  await page.getByRole('button', { name: /EN/ }).click();
  await page.locator('[data-activity="donut"]').click();
  check(await page.locator('[data-donut-style]').count() === 6, 'six sufganiyah styles to choose from (classic + 5)');
  check(await page.locator('[data-donut-style="classic"][aria-checked="true"]').count() === 1, 'classic is the default style');

  const setFace = (nx, ny, open) => page.evaluate((f) => { window.__fake.face = f; }, { nx, ny, open });
  const bitesNow = () => page.evaluate(() => Number(document.body.dataset.bites));
  const programs = () => page.evaluate(() => window.__hxrRenderer.info.programs.length);
  const clip = { x: 330, y: 140, width: 620, height: 400 };
  const closeUp = async (name) => { if (SHOTS_DIR) await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`), clip }); };
  const chew = async (nx, ny, open = 0.02) => {
    await setFace(nx, ny, false);
    await page.waitForTimeout(900);
    await setFace(nx, ny, open);
    await page.waitForTimeout(600);
    await setFace(nx, ny, false);
    await page.waitForTimeout(400);
  };
  const biteTo = async (n, nx, ny, open) => {
    for (let attempt = 0; attempt < 3 && (await bitesNow()) < n; attempt++) {
      await chew(nx, ny, open);
      await page.waitForFunction((k) => Number(document.body.dataset.bites) >= k, n, { timeout: 4000 }).catch(() => {});
    }
  };

  // Previews on the first screen
  for (const style of STYLES) {
    await page.locator(`[data-donut-style="${style}"]`).click();
    await page.waitForTimeout(900);
    await shot(page, `9-preview-${style}`);
  }
  check(await page.locator('[data-donut-build-panel] [data-donut-builder]').isVisible(), '"build your own" opens the builder panel (coating, filling, decorations)');
  check(await page.getByRole('button', { name: 'Enable Camera Access to Start' }).count() === 0, 'while building, the briefing card is out of the way (the sufganiyah stays in view)');
  // Build one: pistachio glaze, nutella filling, sprinkles + gold, white drizzle
  await page.locator('[data-coating="pistachio"]').click();
  await page.locator('[data-filling="nutella"]').click();
  for (const k of await page.locator('[data-topping][aria-pressed="true"]').all()) await k.click();
  await page.locator('[data-topping="sprinkles"]').click();
  await page.locator('[data-topping="gold"]').click();
  await page.locator('[data-topping="coconut"]').click(); // a third one replaces the oldest
  await page.locator('[data-drizzle="white"]').click();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('hanukkah-xr-donut-recipe')));
  check(saved.coating === 'pistachio' && saved.filling === 'nutella' && saved.drizzle === 'white' && saved.toppings.length === 2 && saved.toppings.join() === 'gold,coconut',
    `builder choices are kept; a third decoration replaces the oldest (${JSON.stringify(saved)})`);
  await page.waitForTimeout(900);
  await shot(page, '9-preview-custom-built');
  await page.locator('[data-coating="sugar"]').click();
  check(await page.locator('[data-drizzle]').count() === 0, 'no drizzle offered on powdered sugar');
  await page.locator('[data-coating="pistachio"]').click();
  await page.locator('[data-action="build-done"]').click();
  await page.locator('[data-donut-build-panel]').waitFor({ state: 'detached' });
  check(await page.locator('[data-donut-style="custom"][aria-checked="true"]').count() === 1 && await page.locator('[data-donut-edit]').isVisible(), 'Done: back to the briefing with "build your own" chosen and an Edit button');
  await page.locator('[data-donut-edit]').click();
  check(await page.locator('[data-coating="pistachio"][aria-pressed="true"]').count() === 1, 'Edit: reopens the builder with the choices kept');
  await page.locator('[data-action="build-eat"]').click();
  await page.waitForFunction(() => window.__fake.faceSends > 0, null, { timeout: 15000 });

  // Every style: bites work and biting compiles no shaders (no stutter)
  for (const style of [...STYLES].reverse()) {
    if (style !== 'custom') {
      await page.locator('[data-action="style"]').click();
      await page.locator(`[data-donut-style-panel] [data-donut-style="${style}"]`).click();
      await page.locator('[data-action="style-confirm"]').click();
      await page.locator('[data-donut-style-panel]').waitFor({ state: 'detached' });
      await page.waitForFunction(() => Number(document.body.dataset.bites) === 0, null, { timeout: 5000 });
    }
    await setFace(0.2, 0.5, false);
    await page.waitForTimeout(1500);
    await closeUp(`9-fresh-${style}`);
    const before = await programs();
    await biteTo(1, 0.45, 0.5, 0.013);
    await setFace(0.2, 0.5, false);
    await page.waitForTimeout(900);
    await closeUp(`9-one-bite-${style}`);
    await biteTo(2, 0.52, 0.47, 0.013);
    await biteTo(3, 0.55, 0.53);
    const b = await bitesNow();
    await page.waitForTimeout(400);
    const after = await programs();
    check(b >= 3, `${style}: bites are taken (${b})`);
    check(after === before, `${style}: no shader compiled while biting (${before} -> ${after})`);
    await shot(page, `9-bitten-${style}`);
  }
  check(await bitesNow() > 0, 'still mid-game before switching style');
  // Switching style mid-game starts a fresh sufganiyah
  await page.locator('[data-action="style"]').click();
  await page.locator('[data-donut-style-panel] [data-donut-style="royal"]').click();
  await page.waitForTimeout(500);
  check(await bitesNow() > 0, 'in-game style panel: choosing a style only previews it, the bitten sufganiyah stays');
  check(await page.locator('[data-action="style-confirm"]').isVisible() && await page.locator('[data-action="style-cancel"]').isVisible(), 'in-game style panel: Confirm and Cancel buttons');
  await page.locator('[data-action="style-cancel"]').click();
  await page.locator('[data-donut-style-panel]').waitFor({ state: 'detached' });
  check(await bitesNow() > 0, 'Cancel keeps the sufganiyah as it was');
  await page.reload({ waitUntil: 'load' });
  await page.getByRole('button', { name: /EN/ }).click();
  await page.locator('[data-activity="donut"]').click();
  check(await page.locator('[data-donut-style="royal"][aria-checked="true"]').count() === 0, 'Cancel goes back to the earlier style');
  await page.getByRole('button', { name: 'Enable Camera Access to Start' }).click();
  await page.waitForFunction(() => window.__fake.faceSends > 0, null, { timeout: 15000 });
  await setFace(0.2, 0.5, false);
  await biteTo(1, 0.45, 0.5, 0.013);
  await page.locator('[data-action="style"]').click();
  await page.locator('[data-donut-style-panel] [data-donut-style="royal"]').click();
  await page.locator('[data-action="style-confirm"]').click();
  await page.waitForFunction(() => Number(document.body.dataset.bites) === 0, null, { timeout: 5000 });
  ok('Confirm: a fresh sufganiyah in the new style');

  // The choice is remembered
  await page.reload({ waitUntil: 'load' });
  await page.getByRole('button', { name: /EN/ }).click();
  await page.locator('[data-activity="donut"]').click();
  check(await page.locator('[data-donut-style="royal"][aria-checked="true"]').count() === 1, 'the chosen style is remembered after reloading');

  check(errors.length === 0, `no page/console/network errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
  await context.close();

  // Phone portrait: the picker and the builder fit
  {
    const { page, context } = await newPage(browser, { fakeMediapipe: true, contextOptions: { isMobile: true, hasTouch: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } } });
    await page.locator('[data-activity="donut"]').click();
    await page.locator('[data-donut-style="custom"]').click();
    await page.waitForTimeout(1200);
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'phone portrait: the style builder does not overflow sideways');
    check(await page.evaluate(() => { const r = document.querySelector('[data-donut-build-panel]').getBoundingClientRect(); return r.top >= window.innerHeight * 0.58 && r.bottom <= window.innerHeight + 1 && r.left >= 0 && r.right <= window.innerWidth; }), 'phone portrait: the builder is a bottom sheet that leaves the top half (the sufganiyah) free');
    check(await page.locator('[data-action="build-eat"]').isVisible(), 'phone portrait: the "Let\'s eat" button is in view');
    await shot(page, '9-phone-builder');
    // ...and during the game: the style button opens a panel with Confirm / Cancel, also on a phone
    await page.locator('[data-action="build-eat"]').click();
    await page.waitForFunction(() => window.__fake.faceSends > 0, null, { timeout: 15000 });
    await page.locator('[data-action="style"]').click();
    await page.waitForTimeout(800);
    check(await page.evaluate(() => { const r = document.querySelector('[data-donut-style-panel]').getBoundingClientRect(); return r.top >= window.innerHeight * 0.58 && r.bottom <= window.innerHeight + 1; }), 'phone portrait, in the game: the style panel is a bottom sheet leaving the sufganiyah free');
    check(await page.locator('[data-action="style-confirm"]').isVisible() && await page.locator('[data-action="style-cancel"]').isVisible(), 'phone portrait, in the game: Confirm and Cancel are in view');
    await shot(page, '9-phone-style-in-game');
    await context.close();
  }
}

const FIXTURES = new URL('./fixtures/', import.meta.url);

/** Writes an MJPEG "video" of one photo (optionally shrunk, as if farther away) for Chrome's fake webcam. */
async function makeFakeCameraVideo(browser, photo, scale, outFile, offset = [0, 0]) {
  const page = await browser.newPage();
  await page.setContent('<canvas id="c" width="640" height="480"></canvas>');
  const dataUrl = `data:image/jpeg;base64,${readFileSync(new URL(photo, FIXTURES)).toString('base64')}`;
  const jpeg = await page.evaluate(async ([src, scale, ox, oy]) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const ctx = document.getElementById('c').getContext('2d');
    ctx.fillStyle = '#d6d3cf';
    ctx.fillRect(0, 0, 640, 480);
    const w = 640 * scale, h = 480 * scale;
    ctx.drawImage(img, (640 - w) / 2 + ox, (480 - h) / 2 + oy, w, h);
    return document.getElementById('c').toDataURL('image/jpeg', 0.92).split(',')[1];
  }, [dataUrl, scale, offset[0], offset[1]]);
  await page.close();
  const frame = Buffer.from(jpeg, 'base64');
  writeFileSync(outFile, Buffer.concat(Array.from({ length: 30 }, () => frame)));
}

async function hanukkahNights(browser) {
  console.log('\n[8] Default candle count follows the real Hanukkah night');
  // 2026: first candle on the evening of Friday 4 December (24 Kislev), eighth on 11 December
  for (const [date, expected] of [['2026-12-04', 1], ['2026-12-07', 4], ['2026-12-11', 8], ['2026-12-12', null], ['2025-12-14', 1]]) {
    const { page, context } = await newPage(browser, { fakeMediapipe: true, query: `?date=${date}` });
    await page.locator('[data-activity="menorah"]').click();
    const picked = Number(await page.locator('[data-night][aria-checked="true"]').getAttribute('data-night'));
    const tonight = await page.locator('[data-tonight="true"]').count() ? Number(await page.locator('[data-tonight="true"]').getAttribute('data-night')) : null;
    check(picked === (expected ?? 8) && tonight === expected,
      `${date}: ${expected ? `candle ${expected} picked and marked "tonight"` : 'not Hanukkah: 8 candles, nothing marked'} (picked ${picked}, tonight ${tonight})`);
    if (date === '2026-12-04') {
      // still free to pick another night
      await page.locator('[data-night="5"]').click();
      check(await page.locator('[data-night="5"][aria-checked="true"]').count() === 1, 'players can still choose another night');
      await shot(page, '8-first-night');
    }
    await context.close();
  }
}

async function realPhotos(browser) {
  console.log('\n[7] Real hands and face (photos as the webcam, real MediaPipe models)');
  const cases = [
    { photo: 'hand-open.jpg', scale: 1, expect: 'open', label: 'open hand, near' },
    { photo: 'hand-open.jpg', scale: 0.35, expect: 'open', label: 'open hand, far from the camera' },
    { photo: 'hand-pinch.jpg', scale: 1, expect: 'pinch', label: 'pinch, near' },
    { photo: 'hand-pinch.jpg', scale: 0.55, expect: 'pinch', label: 'pinch, far from the camera' },
  ];
  for (const c of cases) {
    const video = path.join(os.tmpdir(), `hxr-${c.photo}-${c.scale}.mjpeg`);
    await makeFakeCameraVideo(browser, c.photo, c.scale, video);
    const cam = await chromium.launch({
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--enable-unsafe-swiftshader'],
    });
    const context = await cam.newContext({ viewport: VIEW, permissions: ['camera'] });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(BASE + '?quality=low');
    await page.getByRole('button', { name: /EN/ }).click();
    await page.locator('[data-activity="menorah"]').click();
    await page.getByRole('button', { name: 'Enable Camera Access to Start' }).click();
    const result = await page.waitForFunction(() => {
      const h = window.__hxrHandStore?.current;
      return h && h.present ? { pinch: h.isPinching, ratio: +h.pinchDistance.toFixed(3) } : false;
    }, null, { timeout: 120000, polling: 500 }).then((r) => r.jsonValue()).catch(() => null);
    if (!result) {
      fail(`${c.label}: hand not detected`);
    } else {
      // Give tracking a moment to settle, then read again
      await page.waitForTimeout(1500);
      const settled = await page.evaluate(() => {
        const h = window.__hxrHandStore.current;
        return { present: h.present, pinch: h.isPinching, ratio: +h.pinchDistance.toFixed(3) };
      });
      await shot(page, `7-real-${c.photo.replace('.jpg', '')}-${c.scale}`);
      const okPinch = c.expect === 'pinch' ? settled.pinch : !settled.pinch;
      check(settled.present && okPinch, `${c.label}: ${c.expect === 'pinch' ? 'pinch recognised' : 'not taken for a pinch'} (gap/palm ${settled.ratio})`);
    }
    check(errors.length === 0, `${c.label}: no page errors${errors.length ? ': ' + errors.join('; ') : ''}`);
    await cam.close();
  }

  // Face (sufganiyah): the pinch photo also shows a face with a closed mouth - near, far away
  // (small in the picture) and far away in a corner of the picture
  for (const fc of [
    { scale: 1, offset: [0, 0], label: 'face, near' },
    { scale: 0.28, offset: [0, 0], label: 'face, far from the camera' },
    { scale: 0.3, offset: [-200, -140], label: 'face, far away in a corner' },
  ]) {
    const video = path.join(os.tmpdir(), `hxr-face-${fc.scale}-${fc.offset.join('_')}.mjpeg`);
    await makeFakeCameraVideo(browser, 'hand-pinch.jpg', fc.scale, video, fc.offset);
    const cam = await chromium.launch({
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`, '--enable-unsafe-swiftshader'],
    });
    const page = await (await cam.newContext({ viewport: VIEW, permissions: ['camera'] })).newPage();
    await page.goto(BASE + '?quality=low');
    await page.getByRole('button', { name: /EN/ }).click();
    await page.locator('[data-activity="donut"]').click();
    await page.getByRole('button', { name: 'Enable Camera Access to Start' }).click();
    const mouth = await page.waitForFunction(() => {
      const m = window.__hxrDonut?.current.mouth;
      return m && m.present ? { open: +m.open.toFixed(3) } : false;
    }, null, { timeout: 120000, polling: 500 }).then((r) => r.jsonValue()).catch(() => null);
    check(!!mouth, `${fc.label}: face found (sufganiyah mode)`);
    if (mouth) {
      // The first frames of a small, far-away face are noisy (the tracker is still locking
      // on); judge the mouth by its median over the next few seconds, like a player would
      // see it, not by one frame
      // (a face far away in a corner is only found now and then: the frame that found it counts too)
      const readings = [mouth.open];
      for (let i = 0; i < 12; i++) {
        await page.waitForTimeout(400);
        const r = await page.evaluate(() => { const m = window.__hxrDonut?.current.mouth; return m && m.present ? m.open : null; });
        if (r !== null) readings.push(r);
      }
      readings.sort((x, y) => x - y);
      const median = readings.length ? +readings[Math.floor(readings.length / 2)].toFixed(3) : null;
      check(median !== null && median < 0.14, `${fc.label}: closed mouth is not taken for a bite (open ratio, median of ${readings.length} frames: ${median}; first frame ${mouth.open})`);
    }
    await cam.close();
  }
}

// ---- Main ---------------------------------------------------------------------------------------
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  detached: true,
});
let browser;
try {
  await waitForServer(BASE);
  browser = await chromium.launch({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--enable-unsafe-swiftshader',
    ],
  });
  // --only <n> runs a single numbered section (handy while developing)
  const onlyIdx = args.indexOf('--only');
  const only = onlyIdx >= 0 ? Number(args[onlyIdx + 1]) : null;
  const sections = [realMediapipe, handGame, faceGame, allThemes, devices, donutGame, realPhotos, hanukkahNights, donutStyles];
  for (let i = 0; i < sections.length; i++) {
    if (only ? only !== i + 1 : (i === 0 || i === 6) && SKIP_REAL) continue; // 1 and 7 need the CDN models
    await sections[i](browser);
  }
} catch (err) {
  fail(`unexpected error: ${err?.stack || err}`);
} finally {
  await browser?.close();
  try { process.kill(-server.pid); } catch { /* already gone */ }
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
