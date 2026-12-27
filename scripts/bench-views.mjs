/**
 * Fixed views for judging a rendering change: a frame time and a picture each.
 *
 * Every view is held at the same place and date, so two runs can be laid side
 * by side. Frame times come from requestAnimationFrame with vsync off, so a
 * view inside the budget still shows how far inside it is.
 * The gpu figure is the drawing alone, with no display tick to round it up.
 *
 * Usage: node scripts/bench-views.mjs [outDir] [view ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const URL = process.env.COSMINOVA_URL ?? 'http://127.0.0.1:5179/?home=0';
const CHROME =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FRAMES = 90;
const LOAD_MS = 7000;

// phase: degrees between the sun and the camera, seen from the body.
const VIEWS = {
  earthOrbit: { key: 'earth', radii: 2.4, phase: 50 },
  marsOrbit: { key: 'mars', radii: 1.6, phase: 60 },
  marsLow: { key: 'mars', radii: 1.012, phase: 68 },
  moonLow: { key: 'moon', radii: 1.01, phase: 70 },
  exoOrbit: { seed: 33, radii: 1.7, phase: 55 },
  exoMid: { seed: 33, radii: 1.03, phase: 65 },
  exoLow: { seed: 33, radii: 1.003, phase: 72, lookPitch: -1.0 },
  exoGround: { seed: 33, radii: 1.0004, phase: 72, lookPitch: -1.35 },
  // Stretched out of shape and half molten.
  lavaOrbit: { seed: 55433, radii: 1.9, phase: 50 },
  lavaLow: { seed: 55433, radii: 1.03, phase: 66, lookPitch: -0.95 },
  // Other worlds, from orbit and low down, to see that they differ.
  ...Object.fromEntries([5, 12, 21, 48].flatMap((seed) => [
    [`world${seed}`, { seed, radii: 1.8, phase: 50 }],
    [`world${seed}Low`, { seed, radii: 1.004, phase: 66, lookPitch: -0.95 }],
  ])),
};

const [outArg, ...wanted] = process.argv.slice(2);
const out = path.resolve(outArg ?? '/tmp/bench-views');
fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: CHROME,
  args: ['--headless=new', '--no-sandbox', '--use-gl=angle', '--mute-audio',
    '--disable-gpu-vsync', '--disable-frame-rate-limit'],
  defaultViewport: { width: 1280, height: 760 },
});
const page = await browser.newPage();
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text().slice(0, 600)); });
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.cosminova && window.cosminova.ready', { timeout: 180000 });
await page.evaluate(() => {
  window.cosminova.setRate(0);
  document.querySelector('.intro-actions .btn:last-child')?.click();
});
// The picture is the scene alone; the panels would cover half of it.
await page.addStyleTag({ content: 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important; }' });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The rocky planet of an invented system with the most room for relief. */
async function inventedPlanet(seed) {
  const star = await page.evaluate((s) => window.cosminova.visitInvented(s, 300), seed);
  await wait(1500);
  const members = await page.evaluate((k) => window.cosminova.systemMembers(k), star);
  const rocky = members.filter((m) => m.key.startsWith('exo:') && m.radiusKm < 11000);
  const key = (rocky[0] ?? members[0]).key;
  // The system has to be the loaded one before the sun can be placed.
  await page.evaluate((k) => window.cosminova.target(k, 3), key);
  await wait(3000);
  return key;
}

const invented = new Map();
for (const [name, view] of Object.entries(VIEWS)) {
  if (wanted.length && !wanted.includes(name)) continue;
  let { key } = view;
  if (view.seed !== undefined) {
    if (!invented.has(view.seed)) invented.set(view.seed, await inventedPlanet(view.seed));
    key = invented.get(view.seed);
  }
  await page.evaluate((k, v, exo) => {
    const api = window.cosminova;
    if (exo) api.lookAtExo(k, v.radii, v.phase, 14);
    else api.lookFromSun(k, v.radii, v.phase, 14);
    api.controls.lookPitch = v.lookPitch ?? 0;
    if (v.lookPitch) api.controls.autoCenter = false;
  }, key, view, view.seed !== undefined);
  await wait(LOAD_MS);
  // The app skips callbacks while the GPU is behind, so an interval only ends
  // when its own count of drawn frames moves on.
  const result = await page.evaluate((frames) => new Promise((resolve) => {
    const times = [];
    const drawn = () => window.cosminova.stats().renderedFrames;
    const begun = performance.now();
    let last = begun;
    let count = drawn();
    const tick = () => {
      const now = performance.now();
      if (drawn() !== count) {
        count = drawn();
        times.push(now - last);
        last = now;
      }
      if (times.length < frames && now - begun < 12000) { requestAnimationFrame(tick); return; }
      times.sort((a, b) => a - b);
      const s = window.cosminova.stats();
      resolve({ median: times[times.length >> 1], p95: times[Math.floor(times.length * 0.95)], patches: s.patches });
    };
    requestAnimationFrame(tick);
  }), FRAMES);
  const cost = await page.evaluate(() => window.cosminova.renderCost(12));
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log(`${name.padEnd(12)} ${key.padEnd(16)} median ${result.median.toFixed(1).padStart(6)} ms  p95 ${result.p95.toFixed(1).padStart(6)} ms  gpu ${cost.toFixed(1).padStart(5)} ms  patches ${result.patches}`);
}
console.log(problems.length ? `problems:\n${problems.slice(0, 6).join('\n')}` : 'no page errors');
await browser.close();
