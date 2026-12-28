import { MeshMaker, bodyOf, clamp, fbm, join, limb, limbDistance, mix, mixRgb, noise, smooth } from './find-mesh.js';

/**
 * More of what lies about on other worlds. Each of these is a recipe and not
 * a model: the same one never comes out the same twice. Metres, y up, the
 * ground at y = 0 and a little of each below it.
 */

const scale = (c, k) => c.map((v) => v * k);
const TAU = Math.PI * 2;
const STILL = [0, 0, 0, 0];

/** Layered, grainy rock in the colour of the ground it stands on. */
export function rockPaint(rock, seed, { bands = 0.55, second = null, grain = 0.7 } = {}) {
  const other = second ?? mixRgb(rock, [0.8, 0.74, 0.66], 0.3);
  return (p) => {
    const layer = noise(seed, p[1] * bands + fbm(p[0] * 0.08, seed, p[2] * 0.08) * 1.6, 3);
    const k = 0.8 + 0.4 * fbm(p[0] * grain, p[1] * grain + seed, p[2] * grain);
    return scale(mixRgb(scale(rock, 0.72), other, layer), k);
  };
}

const carved = (field, bounds, cell, colour, glow) => new MeshMaker().carve(field, bounds, cell, { colour, glow });

/** A six-sided block, tipped with a slightly tilted face. */
function prism(m, at, r, high, sides, turn, tilt, colour, glow) {
  const ring = (y, k) => Array.from({ length: sides }, (_, s) => {
    const a = turn + (s / sides) * TAU, x = Math.cos(a) * r * k, z = Math.sin(a) * r * k;
    return [at[0] + x, y + (y > 0 ? x * tilt[0] + z * tilt[1] : 0), at[2] + z];
  });
  const low = ring(at[1], 1), top = ring(high, 0.97);
  for (let s = 0; s < sides; s++) m.facet([low[s], top[s], top[(s + 1) % sides], low[(s + 1) % sides]], colour, glow, STILL);
  m.facet(top.slice().reverse(), (p) => scale(colour(p), 1.18), glow, STILL);
}

/** Cooling cracks turned a lava flow into packed columns. */
export function basaltColumns(random, rock) {
  const m = new MeshMaker(), seed = random() * 90, r = 0.45 + random() * 0.5, sides = random() < 0.8 ? 6 : 5;
  const reach = 7 + random() * 7, high = 3 + random() * 11, ridge = random() < 0.5;
  const dark = mixRgb(rock, [0.1, 0.1, 0.11], 0.55);
  for (let i = -20; i <= 20; i++) for (let j = -20; j <= 20; j++) {
    const x = (i + (j % 2 ? 0.5 : 0)) * r * 1.76, z = j * r * 1.52, d = Math.hypot(x, z * (ridge ? 2.1 : 1)) / reach;
    if (d > 1) continue;
    const n = fbm(x * 0.16 + seed, 0, z * 0.16 + seed);
    const h = high * clamp((1 - d) * 1.5) * mix(0.25, 1.25, smooth(0.3, 0.7, n)) * (0.92 + random() * 0.16);
    if (h < 0.25) continue;
    const tone = 0.75 + random() * 0.5;
    prism(m, [x, -0.7, z], r, h, sides, 0.52, [(random() - 0.5) * 0.2, (random() - 0.5) * 0.2], (p) => scale(dark, tone * (0.7 + 0.45 * smooth(0, 3, p[1])) * (Math.sin(p[1] * 7 + tone * 40) > 0.93 ? 0.7 : 1)));
  }
  return m.build();
}

/** One boulder left standing on another, by wind or by luck. */
export function balancedRock(random, rock) {
  const seed = random() * 90, count = 2 + Math.floor(random() * 2.6), stones = [];
  let y = 0;
  for (let i = 0; i < count; i++) {
    const r = (2.7 - i * 0.35) * (0.7 + random() * 0.75), tall = 0.55 + random() * 0.5;
    stones.push({ x: (random() - 0.5) * r * 0.5, y: y + r * tall * 0.86, z: (random() - 0.5) * r * 0.5, r, tall, turn: random() * 3, wide: 0.75 + random() * 0.5 });
    y += r * tall * 1.72;
  }
  const field = (x, yy, z) => {
    let d = 1e9;
    for (const s of stones) {
      const a = x - s.x, b = z - s.z, u = a * Math.cos(s.turn) + b * Math.sin(s.turn), v = b * Math.cos(s.turn) - a * Math.sin(s.turn);
      d = join(d, (Math.hypot(u / s.wide, (yy - s.y) / s.tall, v) - s.r) * Math.min(s.tall, s.wide), 0.25);
    }
    return d + (fbm(x * 0.45 + seed, yy * 0.45, z * 0.45) - 0.5) * 1.3 + (fbm(x * 1.7, yy * 1.7 + seed, z * 1.7) - 0.5) * 0.25;
  };
  return carved(field, [[-5, -1.2, -5], [5, y + 1, 5]], 0.3, rockPaint(rock, seed)).build();
}

/** Sand-blasted near the ground, whole above: a cap on a waist. */
export function mushroomRock(random, rock) {
  const seed = random() * 90, high = 3.5 + random() * 6, waist = 0.7 + random() * 0.8, cap = high * (0.38 + random() * 0.3);
  const lean = (random() - 0.5) * 1.6;
  const field = (x, y, z) => {
    const t = y / high, off = lean * smooth(0.2, 1, t);
    const r = waist + (cap - waist) * smooth(0.42, 0.74, t) * Math.sqrt(clamp(1 - smooth(0.7, 1.02, t))) + 1.1 * smooth(0.3, -0.1, t);
    return (Math.hypot(x - off, z) - r) * 0.72 + (fbm(x * 0.4 + seed, y * 0.7, z * 0.4) - 0.5) * 1.3 + (noise(seed, y * 2.1, 0) - 0.5) * 0.45;
  };
  const top = (x, y, z) => Math.max(field(x, y, z), y - high * 1.03);
  return carved(top, [[-cap - 2, -0.9, -cap - 2], [cap + 2, high * 1.1, cap + 2]], 0.3, rockPaint(rock, seed, { bands: 1 })).build();
}

/** Blades of old snow the sun has eaten into, all leaning toward it. */
export function iceBlades(random) {
  const m = new MeshMaker(), lean = 0.12 + random() * 0.4, count = 34 + Math.floor(random() * 26), high = 1.2 + random() * 3.2;
  for (let i = 0; i < count; i++) {
    const a = random() * TAU, d = Math.sqrt(random()) * 6, x = Math.cos(a) * d, z = Math.sin(a) * d;
    const h = high * (0.35 + random() * 0.75), w = h * (0.14 + random() * 0.12), thick = w * 0.32, turn = (random() - 0.5) * 0.5;
    const at = (u, y, v) => [x + u * Math.cos(turn) - v * Math.sin(turn), y, z + u * Math.sin(turn) + v * Math.cos(turn) + lean * Math.max(y, 0)];
    const tip = at((random() - 0.5) * w, h, 0), rim = [at(-w, -0.4, 0), at(0, -0.4, thick), at(w, -0.4, 0), at(0, -0.4, -thick)];
    const mid = [at(-w * 0.72, h * 0.45, 0), at(0, h * 0.45, thick * 0.7), at(w * 0.72, h * 0.45, 0), at(0, h * 0.45, -thick * 0.7)];
    const colour = (p) => mixRgb([0.32, 0.5, 0.62], [0.86, 0.91, 0.95], smooth(0, h, p[1]));
    for (let s = 0; s < 4; s++) {
      m.facet([rim[s], mid[s], mid[(s + 1) % 4], rim[(s + 1) % 4]], colour, () => [0.01, 0.025, 0.035], STILL);
      m.facet([mid[s], tip, mid[(s + 1) % 4]], colour, () => [0.01, 0.025, 0.035], STILL);
    }
  }
  return m.build();
}

/** Steps of stone laid down by running water, each holding a pool. */
export function terraces(random, rock, tint) {
  const seed = random() * 90, high = 2.5 + random() * 3.5, steps = 5 + Math.floor(random() * 5);
  const height = (x, z) => {
    const r = Math.hypot(x, z) / 11 + (fbm(x * 0.13 + seed, 0, z * 0.13) - 0.5) * 0.75;
    const h = clamp(1 - r) * steps, k = Math.floor(h), f = h - k;
    // A rim to each step, and the pool behind it lying lower.
    return ((k + smooth(0.0, 0.13, f) - 0.24 * smooth(0.18, 0.3, f)) / steps) * high - 0.7 * smooth(8.5, 11.5, Math.hypot(x, z));
  };
  const wet = (x, z) => { const r = Math.hypot(x, z) / 11 + (fbm(x * 0.13 + seed, 0, z * 0.13) - 0.5) * 0.75, h = clamp(1 - r) * steps; return smooth(0.24, 0.36, h - Math.floor(h)) * (h > 1 ? 1 : 0); };
  const pale = mixRgb([0.82, 0.78, 0.7], rock, 0.25);
  return carved((x, y, z) => (y - height(x, z) + 0.12) * 0.55, [[-12, -0.6, -12], [12, high + 0.7, 12]], 0.24, (p, n) => {
    const pool = wet(p[0], p[2]) * smooth(0.8, 0.95, n[1]);
    return mixRgb(scale(mixRgb(pale, tint, 0.35 * noise(p[0] * 0.5, seed, p[2] * 0.5)), 0.7 + 0.4 * noise(p[0] * 2, p[1] * 6, p[2] * 2)), mixRgb([0.05, 0.28, 0.32], tint, 0.3), pool * 0.9);
  }).build();
}

/** Balls of stone grown underground and since uncovered; some have cracked. */
export function stoneSphere(random, rock) {
  const seed = random() * 90, r = 0.7 + random() * 1.7, split = random() < 0.3;
  const cells = Array.from({ length: 13 }, () => { const u = random() * 2 - 1, a = random() * TAU, q = Math.sqrt(1 - u * u); return [q * Math.cos(a), u, q * Math.sin(a)]; });
  const crack = (x, y, z) => {
    const l = Math.hypot(x, y, z) || 1;
    let a = 9, b = 9;
    for (const c of cells) { const d = Math.hypot(x / l - c[0], y / l - c[1], z / l - c[2]); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
    return smooth(0.09, 0, b - a);
  };
  const sink = r * (0.15 + random() * 0.4);
  const field = (x, y, z) => {
    const yy = y - r + sink;
    let d = Math.hypot(x, yy, z) - r + crack(x, yy, z) * r * 0.06 + (fbm(x * 2 + seed, y * 2, z * 2) - 0.5) * 0.08 * r;
    if (split) d = Math.max(d, 0.05 * r - Math.abs(x + z * 0.3 + (noise(y * 2, z * 2, seed) - 0.5) * 0.2 * r));
    return d;
  };
  const paint = rockPaint(rock, seed, { bands: 2.2, grain: 2 });
  return carved(field, [[-r * 1.15, -0.3, -r * 1.15], [r * 1.15, r * 2.1, r * 1.15]], r * 0.085, (p) => scale(paint(p), 1 - 0.5 * crack(p[0], p[1] - r + sink, p[2]))).build();
}

/** A hollow stone broken open, lined with crystal. */
export function geode(random, rock, tint) {
  const m = new MeshMaker(), seed = random() * 90, r = 1.6 + random() * 2.4, wall = r * (0.8 + random() * 0.08), open = 0.1 + random() * 0.4;
  const cy = r * 0.72;
  const field = (x, y, z) => {
    const d = Math.hypot(x, y - cy, z) + (fbm(x * 0.9 + seed, y * 0.9, z * 0.9) - 0.5) * r * 0.22;
    return Math.max(d - r, wall - d, z * 0.9 + (y - cy) * 0.45 - r * open + (noise(x * 1.4, y * 1.4, seed) - 0.5) * r * 0.3);
  };
  const paint = rockPaint(rock, seed, { grain: 1.6 });
  m.carve(field, [[-r * 1.2, -0.5, -r * 1.2], [r * 1.2, cy + r * 1.2, r * 1.2]], r * 0.065, {
    colour: (p) => { const d = Math.hypot(p[0], p[1] - cy, p[2]) / r; return d > 0.95 ? paint(p) : mixRgb(tint, [0.9, 0.88, 0.84], smooth(0.84, 0.94, d)); },
  });
  for (let i = 0; i < 210; i++) {
    const u = random() * 2 - 1, a = random() * TAU, q = Math.sqrt(1 - u * u), n = [q * Math.cos(a), u, q * Math.sin(a)];
    const p = n.map((v, c) => v * wall * 1.02 + (c === 1 ? cy : 0));
    if (p[2] * 0.9 + (p[1] - cy) * 0.45 > r * open - r * 0.1) continue;
    const h = r * (0.09 + random() ** 2 * 0.26), w = h * 0.27, s1 = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const e = unit(crossed(s1, n)), f = crossed(n, e), tip = p.map((v, c) => v - n[c] * h), tone = 0.7 + random() * 0.6;
    for (let s = 0; s < 5; s++) {
      const [b, c] = [s, s + 1].map((k) => { const g = (k / 5) * TAU; return p.map((v, i2) => v + (e[i2] * Math.cos(g) + f[i2] * Math.sin(g)) * w); });
      m.facet([b, tip, c], () => scale(mixRgb(tint, [1, 1, 1], 0.25), tone), () => scale(tint, 0.14 * tone), STILL);
    }
  }
  return m.build();
}
const crossed = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

/** A cliff worn into the shape of a breaking wave, striped top to bottom. */
export function rockWave(random, rock, tint) {
  const seed = random() * 90, high = 6 + random() * 7, long = 12 + random() * 9, curl = 0.5 + random() * 0.5;
  const field = (x, y, z) => {
    const t = clamp(y / high), bend = Math.sin(z * 0.11 + seed) * 2.2;
    const face = -2.6 + 5.2 * (1 - t) ** 2 * 0.4 + curl * high * 0.55 * smooth(0.45, 1, t) + bend;
    const back = -4.5 - (1 - t) * 5 + bend;
    const fall = high * (0.75 + 0.35 * fbm(z * 0.12 + seed, 0, 0)) * smooth(1, 0.72, Math.abs(z) / long);
    return Math.max(x - face, back - x, y - fall, Math.abs(z) - long) * 0.7 + (fbm(x * 0.2 + seed, y * 0.9, z * 0.13) - 0.5) * 1.1;
  };
  const colour = (p) => {
    const line = noise(seed, p[1] * 2.3 + p[0] * 0.25 + fbm(p[0] * 0.15, 1, p[2] * 0.1) * 2.5, 0);
    return scale(mixRgb(mixRgb(rock, tint, 0.3), mixRgb(rock, [0.84, 0.76, 0.62], 0.55), smooth(0.35, 0.65, line)), 0.85 + 0.25 * fbm(p[0], p[1] * 2, p[2]));
  };
  return carved(field, [[-12, -1, -long - 1], [high * 0.75 + 4, high * 1.2, long + 1]], 0.46, colour).build();
}

/** Rain-cut limestone: a thicket of knife edges. */
export function stoneNeedles(random, rock) {
  const seed = random() * 90, count = 15 + Math.floor(random() * 14), reach = 5 + random() * 4, high = 4 + random() * 8;
  const spikes = Array.from({ length: count }, () => {
    const a = random() * TAU, d = Math.sqrt(random()) * reach, h = high * (0.4 + random() * 0.6) * (1 - (d / reach) * 0.45);
    return limb([Math.cos(a) * d, -1, Math.sin(a) * d], [Math.cos(a) * d * 1.03, h, Math.sin(a) * d * 1.03], 0.75 + random() * 0.7, 0.03, { wide: 0.55 + random() * 0.4 });
  });
  const solid = bodyOf(spikes, 0.5);
  const flute = (x, y, z) => (noise(x * 2.6 + seed, y * 0.25, z * 2.6) - 0.5) * 0.5;
  const grey = mixRgb(rock, [0.46, 0.45, 0.43], 0.5);
  return carved((x, y, z) => solid(x, y, z) + flute(x, y, z), [[-reach - 2, -0.8, -reach - 2], [reach + 2, high + 0.5, reach + 2]], 0.27, (p) => scale(grey, 0.55 + 0.75 * smooth(0, high * 0.8, p[1]) * (0.7 + 0.6 * noise(p[0] * 2.6 + seed, p[1] * 0.25, p[2] * 2.6)))).build();
}

/** Splinters of volcanic glass, taller than you. */
export function glassShards(random, _, tint) {
  const m = new MeshMaker(), count = 5 + Math.floor(random() * 8), high = 3 + random() * 9;
  const ink = mixRgb([0.018, 0.018, 0.024], tint, 0.06 + random() * 0.1);
  for (let i = 0; i < count; i++) {
    const a = random() * TAU, d = i ? 1 + random() * 4 : 0, h = high * (i ? 0.2 + random() * 0.6 : 1), w = h * (0.1 + random() * 0.09), sides = 4 + Math.floor(random() * 2);
    const lean = [(random() - 0.5) * 0.7, (random() - 0.5) * 0.7], root = [Math.cos(a) * d, -0.6, Math.sin(a) * d], turn = random() * 6;
    const wide = Array.from({ length: sides }, () => 0.6 + random() * 0.7);
    const ring = (y, k) => wide.map((q, s) => { const g = turn + (s / sides) * TAU; return [root[0] + lean[0] * y + Math.cos(g) * w * k * q, y, root[2] + lean[1] * y + Math.sin(g) * w * k * q * 0.6]; });
    const rings = [ring(-0.6, 1.1), ring(h * (0.4 + random() * 0.2), 0.85 + random() * 0.3), ring(h * 0.84, 0.35 + random() * 0.3)];
    const tip = [root[0] + lean[0] * h, h, root[2] + lean[1] * h];
    for (let k = 0; k < 2; k++) for (let s = 0; s < sides; s++) m.facet([rings[k][s], rings[k + 1][s], rings[k + 1][(s + 1) % sides], rings[k][(s + 1) % sides]], () => scale(ink, 0.8 + random() * 0.5), undefined, STILL);
    for (let s = 0; s < sides; s++) m.facet([rings[2][s], tip, rings[2][(s + 1) % sides]], () => ink, undefined, STILL);
  }
  return m.build();
}

/** Trees that turned to stone, some still upright. */
export function stoneForest(random, rock, tint) {
  const seed = random() * 90, logs = [];
  const count = 4 + Math.floor(random() * 5);
  for (let i = 0; i < count; i++) {
    const a = random() * TAU, d = 1 + random() * 8, at = [Math.cos(a) * d, Math.sin(a) * d], r = 0.4 + random() * 0.75;
    if (random() < 0.5) {
      const h = 1.2 + random() * 6;
      logs.push(limb([at[0], -1, at[1]], [at[0] + (random() - 0.5), h, at[1] + (random() - 0.5)], r * 1.15, r * 0.8));
      for (let k = 0; k < 4; k++) { const g = random() * TAU; logs.push(limb([at[0], 0.25, at[1]], [at[0] + Math.cos(g) * r * 2.6, -0.35, at[1] + Math.sin(g) * r * 2.6], r * 0.5, r * 0.15)); }
      if (h > 4) { const g = random() * TAU; logs.push(limb([at[0], h * 0.7, at[1]], [at[0] + Math.cos(g) * 1.8, h * 0.7 + 1.1, at[1] + Math.sin(g) * 1.8], r * 0.4, r * 0.25)); }
    } else {
      const g = random() * TAU, pieces = 1 + Math.floor(random() * 3);
      for (let k = 0; k < pieces; k++) {
        const s = k * 2.7 - 2, w = 1.05;
        logs.push(limb([at[0] + Math.cos(g) * (s - w), r * 0.5, at[1] + Math.sin(g) * (s - w)], [at[0] + Math.cos(g) * (s + w), r * 0.5, at[1] + Math.sin(g) * (s + w)], r, r * 0.97));
      }
    }
  }
  const solid = bodyOf(logs, 0.12);
  const agate = [mixRgb(rock, [0.55, 0.2, 0.1], 0.5), mixRgb(tint, [0.7, 0.55, 0.3], 0.5), [0.75, 0.68, 0.56]];
  return carved((x, y, z) => solid(x, y, z) + (noise(Math.atan2(z, x) * 14, y * 0.8, seed) - 0.5) * 0.09 + (fbm(x * 1.5 + seed, y * 1.5, z * 1.5) - 0.5) * 0.22, [[-12, -0.7, -12], [12, 8, 12]], 0.24, (p) => {
    const k = fbm(p[0] * 1.3 + seed, p[1] * 0.7, p[2] * 1.3);
    return scale(mixRgb(mixRgb(agate[0], agate[1], smooth(0.35, 0.55, k)), agate[2], smooth(0.6, 0.72, k)), 0.6 + 0.5 * noise(p[0] * 5, p[1] * 2, p[2] * 5));
  }).build();
}

/** The coiled shell of something that lived in a sea long gone. */
export function giantShell(random, rock, tint) {
  const m = new MeshMaker(), turns = 3.2 + random() * 1.3, big = 1.8 + random() * 4.2, ribs = 9 + Math.floor(random() * 9), cone = random() * 1.1, up = random() < 0.5;
  const steps = Math.round(turns * 40), grow = 0.085 + random() * 0.03;
  const path = Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * turns * TAU, r = big * Math.exp((a - turns * TAU) * grow);
    const side = cone * (big - r), x = Math.cos(a) * r * 0.72, y = Math.sin(a) * r * 0.72;
    return up ? [x, y + big * 0.78, side * 0.8 - big * 0.2] : [x, side * 0.75 + r * 0.24, y];
  });
  const r0 = (t) => big * Math.exp((t - 1) * turns * TAU * grow) * 0.235 * (1 + 0.07 * Math.sin(t * turns * ribs * TAU / 1.5));
  const base = mixRgb(rock, [0.78, 0.72, 0.6], 0.6), dark = mixRgb(rock, tint, 0.4);
  m.tube(path, r0, 18, { colour: (p, t) => scale(mixRgb(base, dark, 0.5 + 0.5 * Math.sin(t * turns * ribs * TAU / 1.5 + 1.5)), 0.7 + 0.4 * fbm(p[0] * 1.3, p[1] * 1.3, p[2] * 1.3)) });
  return m.build();
}

/** A clutch of eggs as tall as a person, in a scrape of stones. */
export function eggNest(random, rock, tint) {
  const m = new MeshMaker(), seed = random() * 90, count = 4 + Math.floor(random() * 6), r = 0.45 + random() * 0.5, speck = random();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + random() * 0.5, d = i === 0 ? 0 : r * (1.7 + random() * 0.9), lean = [(random() - 0.5) * 0.9, (random() - 0.5) * 0.9], hatched = random() < 0.35;
    const at = [Math.cos(a) * d, r * 0.95, Math.sin(a) * d];
    const field = (x, y, z) => {
      const yy = y - at[1], xx = x - at[0] - lean[0] * yy, zz = z - at[2] - lean[1] * yy;
      let e = Math.hypot(xx, yy * (yy > 0 ? 0.68 : 0.84), zz) - r;
      if (hatched) e = Math.max(e, -(e + r * 0.07), yy - r * 0.35 + (noise(xx * 5 / r, zz * 5 / r, seed + i) - 0.5) * r * 0.9);
      return e;
    };
    m.carve(field, [[at[0] - r * 1.9, -0.25, at[2] - r * 1.9], [at[0] + r * 1.9, r * 2.7, at[2] + r * 1.9]], r * 0.085, { colour: (p) => mixRgb(mixRgb([0.76, 0.71, 0.6], tint, 0.25), scale(tint, 0.35), smooth(0.58, 0.66, noise(p[0] * 7 + seed, p[1] * 7, p[2] * 7)) * speck) });
  }
  const paint = rockPaint(rock, seed);
  for (let i = 0; i < 26; i++) { const a = (i / 26) * TAU, d = r * (3.6 + random() * 0.9), s = 0.18 + random() * 0.32; m.ball([Math.cos(a) * d, s * 0.35, Math.sin(a) * d], s, scale(paint([i, i, 0]), 0.9), STILL, 1.3); }
  return m.build();
}

/** Rock eaten full of holes by salt and wind. */
export function holedRock(random, rock) {
  const seed = random() * 90, r = [3 + random() * 4, 2.5 + random() * 3.5, 2 + random() * 3];
  const holes = Array.from({ length: 26 }, () => { const u = random() * 1.5 - 0.5, a = random() * TAU, q = Math.sqrt(Math.max(1 - u * u, 0)), s = 0.5 + random() ** 2 * 1.5; return [q * Math.cos(a) * r[0], u * r[1] + r[1] * 0.35, q * Math.sin(a) * r[2], s]; });
  const field = (x, y, z) => {
    let d = (Math.hypot(x / r[0], (y - r[1] * 0.35) / r[1], z / r[2]) - 1) * Math.min(...r) + (fbm(x * 0.3 + seed, y * 0.3, z * 0.3) - 0.5) * 2.4;
    for (const h of holes) d = -join(-d, Math.hypot(x - h[0], (y - h[1]) * 1.15, z - h[2]) - h[3], 0.35);
    return d;
  };
  return carved(field, [[-r[0] - 1.6, -0.9, -r[2] - 1.6], [r[0] + 1.6, r[1] * 1.5 + 1.2, r[2] + 1.6]], 0.27, rockPaint(rock, seed)).build();
}

/** Knobbly towers of mineral, built up under water that has since gone. */
export function tufaTower(random, rock, tint) {
  const seed = random() * 90, high = 2.5 + random() * 7.5, r = 0.9 + random() * 1.2, parts = [];
  for (let i = 0; i < 3 + random() * 4; i++) { const a = random() * TAU, d = random() * r * 1.4; parts.push(limb([Math.cos(a) * d, -1, Math.sin(a) * d], [Math.cos(a) * d * 1.2, high * (i ? 0.3 + random() * 0.5 : 1), Math.sin(a) * d * 1.2], r, r * 0.42)); }
  const solid = bodyOf(parts, 0.6);
  const lumps = (x, y, z) => (0.5 - Math.abs(noise(x * 1.5 + seed, y * 1.5, z * 1.5) - 0.5) * 2) * 0.8 + (fbm(x * 3, y * 3, z * 3 + seed) - 0.5) * 0.3;
  const pale = mixRgb(mixRgb(rock, [0.8, 0.76, 0.66], 0.65), tint, 0.12);
  return carved((x, y, z) => solid(x, y, z) + lumps(x, y, z), [[-r * 3.6, -0.8, -r * 3.6], [r * 3.6, high + r + 0.6, r * 3.6]], 0.22, (p) => scale(pale, 0.5 + 0.7 * smooth(0.45, -0.25, lumps(...p)))).build();
}

/** Lightning's track through sand, fused to glass and dug out by the wind. */
export function lightningGlass(random, rock, tint) {
  const m = new MeshMaker(), glass = mixRgb(mixRgb(rock, [0.6, 0.62, 0.55], 0.5), tint, 0.25);
  const grow = (p, dir, long, thick, depth) => {
    const points = [p];
    for (let i = 0; i < 4; i++) { dir = unit([dir[0] + (random() - 0.5) * 0.8, dir[1] + (random() - 0.35) * 0.4, dir[2] + (random() - 0.5) * 0.8]); const q = points[i]; points.push([q[0] + dir[0] * long * 0.25, q[1] + dir[1] * long * 0.25, q[2] + dir[2] * long * 0.25]); }
    m.tube(points, (t) => thick * (1 - t * 0.45) * (0.85 + random() * 0.3), 7, { colour: (q) => scale(glass, 0.6 + 0.8 * noise(q[0] * 6, q[1] * 6, q[2] * 6)), glow: () => scale(tint, 0.015) });
    if (depth) for (let k = 0; k < 2 + (random() < 0.4 ? 1 : 0); k++) grow(points[2 + Math.floor(random() * 3)], unit([dir[0] + (random() - 0.5) * 1.7, dir[1] * 0.7 + random() * 0.4, dir[2] + (random() - 0.5) * 1.7]), long * (0.55 + random() * 0.25), thick * 0.62, depth - 1);
  };
  const high = 1.2 + random() * 2.4;
  for (let i = 0; i < 2 + random() * 3; i++) grow([(random() - 0.5) * 1.5, -0.3, (random() - 0.5) * 1.5], unit([(random() - 0.5) * 0.9, 1, (random() - 0.5) * 0.9]), high, high * 0.075, 3);
  return m.build();
}

/** Fell from the sky, and is not cold yet. */
export function meteorite(random, _, tint) {
  const seed = random() * 90, r = 1.3 + random() * 2.6, hot = random() < 0.6 ? [1.6, 0.42, 0.08] : scale(mixRgb(tint, [1, 1, 1], 0.1), 1.3);
  const vein = (x, y, z) => smooth(0.05, 0.0, Math.abs(fbm(x * 0.7 + seed, y * 0.7, z * 0.7) - 0.5));
  const field = (x, y, z) => {
    const d = Math.hypot(x * 0.85, (y - r * 0.55) * 1.1, z) - r + (fbm(x * 0.55 + seed, y * 0.55, z * 0.55) - 0.5) * r * 0.8 + vein(x, y, z) * 0.14;
    // The bank of earth it threw up.
    const ring = Math.hypot(x, z), bank = y - 0.75 * Math.exp(-(((ring - r * 2.4) / (r * 0.6)) ** 2)) * (0.6 + 0.8 * fbm(x * 0.5, seed, z * 0.5)) + 0.1 + 0.7 * smooth(r * 2.8, r * 3.9, ring);
    return Math.min(d, bank * 0.75);
  };
  const near = (p) => Math.hypot(p[0], p[2]) < r * 1.5;
  return carved(field, [[-r * 4, -0.5, -r * 4], [r * 4, r * 2.1, r * 4]], Math.max(r * 0.095, 0.17), (p) => scale(near(p) ? [0.075, 0.068, 0.066] : mixRgb([0.16, 0.13, 0.11], [0.05, 0.045, 0.04], smooth(3.6, 1.8, Math.hypot(p[0], p[2]) / r)), 0.7 + 0.7 * fbm(p[0] * 2, p[1] * 2, p[2] * 2)), (p) => (near(p) && p[1] > 0.1 ? scale(hot, vein(...p) * 0.9) : [0, 0, 0])).build();
}

/** Something small and made, come down on its own: a lander, or a lifeboat. */
export function lostProbe(random) {
  const m = new MeshMaker(), kind = random() < 0.5, metal = [0.42, 0.42, 0.41], foil = [0.62, 0.42, 0.12], dust = [0.36, 0.28, 0.2];
  const paint = (c) => (p) => scale(mixRgb(c, dust, smooth(1.4, 0, p[1]) * 0.55), 0.8 + 0.3 * noise(p[0] * 4, p[1] * 4, p[2] * 4));
  if (kind) {
    // Four legs, a drum, a dish: one leg has given way.
    const tip = (x, y, z) => [x + y * 0.16, y * 0.96 - x * 0.12, z];
    const ring = (r, y) => Array.from({ length: 9 }, (_, i) => tip(Math.cos((i / 8) * TAU + 0.39) * r, y, Math.sin((i / 8) * TAU + 0.39) * r));
    const levels = [ring(0.9, 0.9), ring(1.25, 1.1), ring(1.25, 1.9), ring(0.7, 2.25), ring(0.02, 2.3)];
    for (let k = 0; k < 4; k++) for (let i = 0; i < 8; i++) m.facet([levels[k][i], levels[k + 1][i], levels[k + 1][i + 1], levels[k][i + 1]], paint(k < 2 ? foil : metal), undefined, STILL);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + 0.39, foot = [Math.cos(a) * 2.5, 0.05, Math.sin(a) * 2.5];
      for (const y of [1.1, 1.85]) m.tube([tip(Math.cos(a) * 1.2, y, Math.sin(a) * 1.2), foot], () => 0.055, 6, { colour: paint(metal) });
      m.tube([foot, [foot[0], -0.07, foot[2]]], () => 0.36, 12, { colour: paint(metal) });
      m.ball([foot[0], 0.02, foot[2]], 0.3, scale(metal, 0.8), STILL);
    }
    const mast = tip(0.4, 2.2, 0.2), top = tip(0.5, 3.7, 0.3);
    m.tube([mast, top], () => 0.04, 6, { colour: paint(metal) });
    for (let i = 0; i < 14; i++) for (let j = 0; j < 3; j++) {
      const q = (g, k) => { const a = (g / 14) * TAU, r = k * 0.28; return [top[0] + r * r * 0.5 - 0.1, top[1] + Math.cos(a) * r, top[2] + Math.sin(a) * r]; };
      m.facet([q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1)], paint([0.7, 0.7, 0.67]), undefined, STILL);
    }
    m.ball(tip(-0.2, 2.42, 0), 0.07, [1, 0.3, 0.1], [0, 0, 0, -1]);
  } else {
    const long = 2.6 + random() * 1.4, at = (t, a, r) => [Math.cos(a) * r, 0.75 + Math.sin(a) * r + t * 0.35 * long, (t - 0.5) * long * 2];
    const r = (t) => 1.25 * Math.sqrt(clamp(1 - (2 * t - 1) ** 4)) + 0.02;
    for (let i = 0; i < 20; i++) for (let j = 0; j < 18; j++) {
      const t = [i / 20, (i + 1) / 20], a = [(j / 18) * TAU, ((j + 1) / 18) * TAU];
      if (i > 7 && i < 13 && j > 1 && j < 5) continue;
      const q = [[0, 0], [0, 1], [1, 1], [1, 0]].map(([u, v]) => at(t[u], a[v], r(t[u])));
      const c = i === 5 || i === 14 ? [0.55, 0.2, 0.05] : [0.6, 0.6, 0.57];
      m.facet(q, paint(i < 3 ? [0.05, 0.045, 0.045] : c), undefined, STILL);
      m.facet(q.map((p) => [p[0] * 0.95, 0.75 + (p[1] - 0.75) * 0.95, p[2] * 0.97]).reverse(), () => [0.09, 0.09, 0.1], undefined, STILL);
    }
    m.facet([[1.4, 0.05, -1], [3.1, 0.12, -0.8], [3.0, 0.1, 0.6], [1.5, 0.3, 0.5]], paint([0.6, 0.6, 0.57]), undefined, STILL);
    m.ball(at(0.8, 1.57, r(0.8) + 0.05), 0.09, [0.3, 1, 0.5], [0, 0, 0, -1]);
  }
  const from = m.count - 88;
  for (let i = Math.max(from, 0); i < m.count; i++) if (m.motion[i * 4 + 3] === -1) { m.glow[i * 3] = kind ? 3 : 0.4; m.glow[i * 3 + 1] = kind ? 0.5 : 3; m.glow[i * 3 + 2] = kind ? 0.1 : 0.9; }
  return m.build();
}

/** A low ring of leaning stones, pushed out by frost. */
export function stoneRing(random, rock) {
  const m = new MeshMaker(), seed = random() * 90, count = 9 + Math.floor(random() * 12), reach = 4 + random() * 6, paint = rockPaint(rock, seed);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + random() * 0.2, h = 0.5 + random() * 1.9, w = 0.35 + random() * 0.5, x = Math.cos(a) * reach, z = Math.sin(a) * reach, out = 0.1 + random() * 0.4;
    const s = limb([x, -0.4, z], [x + Math.cos(a) * h * out, h, z + Math.sin(a) * h * out], w, w * 0.5, { wide: 0.7 + random() * 0.6 });
    m.carve((px, py, pz) => limbDistance(s, px, py, pz) + (fbm(px * 1.4 + seed, py * 1.4, pz * 1.4) - 0.5) * 0.5, [[x - w * 2.4 - h * 0.5, -0.4, z - w * 2.4 - h * 0.5], [x + w * 2.4 + h * 0.5, h + w + 0.3, z + w * 2.4 + h * 0.5]], 0.19, { colour: paint });
  }
  return m.build();
}

/** A dome of rock shedding its skin in curved sheets. */
export function onionDome(random, rock) {
  const seed = random() * 90, r = 5 + random() * 7, tall = 0.45 + random() * 0.4;
  const field = (x, y, z) => {
    const d = Math.hypot(x, y / tall, z), a = fbm(x * 0.17 + seed, y * 0.17, z * 0.17);
    const sheets = Math.floor(a * 6) * r * 0.045;
    return (d - r + sheets) * tall + (fbm(x + seed, y, z) - 0.5) * 0.3;
  };
  return carved(field, [[-r - 0.6, -0.9, -r - 0.6], [r + 0.6, r * tall + 0.6, r + 0.6]], r * 0.055, rockPaint(rock, seed)).build();
}

/** The skull alone. What it belonged to had more eyes than it needed. */
export function loneSkull(random) {
  const seed = random() * 90, k = 0.7 + random() * 1.5, long = 1.6 + random() * 2.2, sockets = 1 + Math.floor(random() * 3), horned = random() < 0.65, wide = 0.75 + random() * 0.4;
  const parts = [limb([0, 1.2, -0.6], [0, 1.1, 0.7], 1.15, 1, { wide, tall: 0.85 }), limb([0, 1, 0.8], [0, 0.65, 0.8 + long], 0.85, 0.28, { wide: wide * 0.95, tall: 0.75 }), ...[-1, 1].map((s) => limb([s * 0.8 * wide, 0.5, 0], [s * 0.18, 0.12, 0.6 + long * 0.92], 0.24, 0.15))];
  if (horned) for (const s of [-1, 1]) { const o = 0.7 + random() * 1.3; parts.push(limb([s * 0.7 * wide, 1.8, -0.3], [s * (0.9 + o), 2.4 + o * 0.4, -0.9], 0.3, 0.2), limb([s * (0.9 + o), 2.4 + o * 0.4, -0.9], [s * (0.8 + o * 1.1), 3.1 + o * 0.7, -0.1 - o * 0.3], 0.2, 0.03)); }
  const holes = [-1, 1].flatMap((s) => [...Array.from({ length: sockets }, (_, i) => limb([s * 1.05 * wide, 1.35 - i * 0.12, 0.55 + i * 0.55], [s * 0.7 * wide, 1.3 - i * 0.12, 0.6 + i * 0.55], 0.36 - i * 0.07)), limb([s * 0.17, 0.95, 0.7 + long * 0.92], [s * 0.14, 0.7, 0.7 + long], 0.11)]);
  const solid = bodyOf(parts, 0.4);
  const teeth = [-1, 1].flatMap((s) => Array.from({ length: 7 }, (_, i) => { const t = 0.35 + i * 0.09, z = 0.8 + long * t, x = s * mix(0.62 * wide, 0.2, t); return limb([x, 0.55, z], [x, 0.18, z + 0.06], 0.075, 0.02, { k: 0.03 }); }));
  const bite = bodyOf(teeth, 0.03);
  const field = (x, y, z) => { let d = Math.min(solid(x, y, z), bite(x, y, z)); for (const h of holes) d = Math.max(d, -limbDistance(h, x, y, z)); return d + (fbm(x * 2 + seed, y * 2, z * 2) - 0.5) * 0.12; };
  const m = carved(field, [[-4.2, -0.3, -2.3], [4.2, 5, long + 1.5]], 0.115, (p) => scale(mixRgb([0.58, 0.5, 0.38], [0.84, 0.8, 0.7], fbm(p[0] * 1.4 + seed, p[1] * 1.4, p[2] * 1.4)), mix(0.45, 1, smooth(-0.1, 1, p[1]))));
  for (let i = 0; i < m.position.length; i++) m.position[i] *= k;
  return m.build();
}

/** Molten rock spat into a chimney, with the throat still alight. */
export function spatterCone(random, rock) {
  const seed = random() * 90, high = 2.2 + random() * 5, r = high * (0.75 + random() * 0.4), throat = 0.4 + random() * 0.5, dark = mixRgb(rock, [0.06, 0.05, 0.05], 0.75);
  const inside = (x, z) => Math.hypot(x, z) / throat;
  const field = (x, y, z) => {
    const d = Math.hypot(x, z), t = clamp(y / high);
    return Math.max(d - mix(r, throat * 1.7, t ** 0.55), y - high, -(d - throat * (1 + 0.3 * fbm(y + seed, 0, 0)))) * 0.75 + (fbm(x * 0.8 + seed, y * 0.8, z * 0.8) - 0.5) * 0.9;
  };
  return carved(field, [[-r - 1, -0.7, -r - 1], [r + 1, high + 0.8, r + 1]], 0.23, (p) => scale(dark, 0.7 + 0.8 * fbm(p[0] * 2, p[1] * 2, p[2] * 2)), (p) => {
    const run = smooth(0.06, 0, Math.abs(noise(Math.atan2(p[2], p[0]) * 1.6 + seed, p[1] * 0.2, 4) - 0.5)) * 0.8;
    return scale([2.0, 0.45, 0.05], Math.max(smooth(1.7, 0.9, inside(p[0], p[2])), run * smooth(0.2, 1.2, p[1])));
  }).build();
}
