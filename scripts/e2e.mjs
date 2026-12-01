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
 *   3. Game logic (face mode): same with a scripted fake face and 2 candles.
 * Fails on any uncaught page error or console error.
 *
 * Options: --skip-real (skip check 1, e.g. offline), --shots <dir> (save screenshots).
 */
import { spawn } from 'node:child_process';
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
const FLAME_TIP = 0.6; // flame tip offset above the held candle (upright)

// World position of the held candle -> normalized image coordinates (inverse of the trackers)
const handToImage = (x, y) => ({ lx: 0.5 - x / (VP_W * 1.4), ly: 0.5 - y / (VP_H * 1.4) });
const faceToImage = (x, y) => ({ nx: 0.5 - x / (VP_W * 2.5), ny: 0.5 - y / (VP_H * 5.0) });

// ---- Fake MediaPipe (served instead of the CDN scripts) ---------------------------------
const FAKE_MEDIAPIPE = `
window.__fake = window.__fake || { hand: null, face: null, handSends: 0, faceSends: 0 };
function makeHand(lx, ly, pinch) {
  const pts = Array.from({ length: 21 }, () => ({ x: lx, y: ly, z: 0 }));
  pts[0] = { x: lx, y: ly + 0.15, z: 0 };            // wrist below knuckle -> candle upright
  pts[9] = { x: lx, y: ly, z: 0 };                   // middle-finger knuckle
  const d = pinch ? 0.01 : 0.12;                     // half pinch distance
  pts[4] = { x: lx - d, y: ly, z: 0 };               // thumb tip
  pts[8] = { x: lx + d, y: ly, z: 0 };               // index tip
  return pts;
}
window.Hands = class {
  setOptions() {} onResults(cb) { this.cb = cb; }
  async send({ image }) {
    window.__fake.handSends++;
    const h = window.__fake.hand;
    this.cb({ image, multiHandLandmarks: h ? [makeHand(h.lx, h.ly, h.pinch)] : [] });
  }
  close() { return Promise.resolve(); }
};
window.HAND_CONNECTIONS = [[0, 9], [4, 8]];
window.FaceMesh = class {
  setOptions() {} onResults(cb) { this.cb = cb; }
  async send({ image }) {
    window.__fake.faceSends++;
    const f = window.__fake.face;
    const pts = f ? Array.from({ length: 468 }, () => ({ x: f.nx, y: f.ny, z: 0 })) : null;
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

async function newPage(browser, { fakeMediapipe }) {
  const context = await browser.newContext({ viewport: VIEW, permissions: ['camera'] });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error: ${m.text()}`); });
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
  if (fakeMediapipe) {
    await page.route(/@mediapipe\/(hands|face_mesh)@[^/]+\/(hands|face_mesh)\.js$/, (route) =>
      route.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE_MEDIAPIPE }));
  }
  await page.goto(BASE, { waitUntil: 'load' });
  return { page, context, errors };
}

const shot = async (page, name) => { if (SHOTS_DIR) await page.screenshot({ path: path.join(SHOTS_DIR, `${name}.png`) }); };

async function startGame(page) {
  await page.getByRole('button', { name: /EN/ }).click();
  await page.getByRole('button', { name: 'Enable Camera Access to Start' }).click();
  await page.locator('#input_video').waitFor({ state: 'attached' });
}

const dwellBadge = (page) => page.locator('.border-amber-500 span.font-mono');
const winBanner = (page) => page.getByText('Happy Hanukkah!');

// Move the fake hand and wait until a candle lights (its dwell countdown appears, then clears).
async function lightAt(page, setPos, label) {
  await setPos();
  await dwellBadge(page).first().waitFor({ state: 'visible', timeout: 15000 });
  await dwellBadge(page).first().waitFor({ state: 'detached', timeout: 15000 });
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
  check(await page.getByText('We cannot detect you').isVisible(), '"no hand" warning shown (fake camera has no hand)');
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
  await startGame(page);
  await page.waitForFunction(() => window.__fake.handSends > 0, null, { timeout: 15000 });
  ok('tracker receives camera frames');
  check(await page.getByText('We cannot detect you').isVisible(), '"no hand" warning shown before a hand appears');

  // Turn on hit-area spheres for the screenshots
  await page.keyboard.press('h');

  // Hover over the first candle WITHOUT pinching: nothing must happen
  const set = (x, y, pinch) => page.evaluate((h) => { window.__fake.hand = h; }, { ...handToImage(x, y), pinch });
  await set(CANDLE_X[0], CANDLE_HIT_Y - FLAME_TIP, false);
  await page.waitForTimeout(2500);
  check(!(await page.getByText('We cannot detect you').isVisible()), 'warning hidden once hand is detected');
  check(await dwellBadge(page).count() === 0, 'no lighting without a pinch');

  for (let i = 0; i < CANDLE_X.length; i++) {
    await lightAt(page, () => set(CANDLE_X[i], CANDLE_HIT_Y - FLAME_TIP, true), `candle ${i + 1}/8`);
    if (i === 3) await shot(page, '2-hand-half-lit');
  }
  check(!(await winBanner(page).isVisible()), 'not won before the Shamash is placed');

  await set(0, SHAMASH_HIT_Y - FLAME_TIP, true);
  await winBanner(page).waitFor({ state: 'visible', timeout: 20000 });
  ok('Shamash placed -> "Happy Hanukkah!" shown');
  await page.waitForTimeout(800);
  await shot(page, '2-hand-won');

  // Reset (R) clears the win
  await page.keyboard.press('r');
  await winBanner(page).waitFor({ state: 'detached', timeout: 5000 });
  ok('reset (R) restarts the game');

  check(errors.length === 0, `no page/console/network errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
  await context.close();
}

async function faceGame(browser) {
  console.log('\n[3] Game in face mode with 2 candles (scripted face)');
  const { page, context, errors } = await newPage(browser, { fakeMediapipe: true });
  await page.getByRole('button', { name: /EN/ }).click();
  await page.getByRole('button', { name: 'Face' }).click();
  await page.getByRole('button', { name: 'Enable Camera Access to Start' }).click();
  await page.keyboard.press('2'); // candle count shortcut
  await page.waitForFunction(() => window.__fake.faceSends > 0, null, { timeout: 15000 });
  ok('face tracker receives camera frames');
  check(await page.evaluate(() => window.__fake.handSends === 0), 'hand tracker not running in face mode');

  const set = (x, y) => page.evaluate((f) => { window.__fake.face = f; }, faceToImage(x, y));
  for (let i = 0; i < 2; i++) {
    await lightAt(page, () => set(CANDLE_X[i], CANDLE_HIT_Y - FLAME_TIP), `candle ${i + 1}/2`);
  }
  await set(0, SHAMASH_HIT_Y - FLAME_TIP);
  await winBanner(page).waitFor({ state: 'visible', timeout: 20000 });
  ok('Shamash placed -> "Happy Hanukkah!" shown');
  await page.waitForTimeout(800);
  await shot(page, '3-face-won');

  check(errors.length === 0, `no page/console/network errors${errors.length ? ':\n      ' + errors.join('\n      ') : ''}`);
  await context.close();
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
  if (!SKIP_REAL) await realMediapipe(browser);
  await handGame(browser);
  await faceGame(browser);
} catch (err) {
  fail(`unexpected error: ${err?.stack || err}`);
} finally {
  await browser?.close();
  try { process.kill(-server.pid); } catch { /* already gone */ }
}

console.log(failures ? `\n${failures} check(s) FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
