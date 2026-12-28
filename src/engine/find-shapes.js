import { MeshMaker, bodyOf, clamp, fbm, join, limb, limbDistance, mix, mixRgb, noise, smooth } from './find-mesh.js';

/** The things that lie about on other worlds and aren't alive. Metres, standing on y = 0. */

const scale = (c, k) => c.map((v) => v * k);

/** A cluster of six-sided crystals growing out of one root. */
export function crystalCluster(random, tint) {
  const m = new MeshMaker();
  const count = 5 + Math.floor(random() * 6);
  for (let i = 0; i < count; i++) {
    const lean = i === 0 ? random() * 0.15 : 0.2 + random() * 0.75;
    const round = random() * Math.PI * 2;
    const axis = [Math.sin(lean) * Math.cos(round), Math.cos(lean), Math.sin(lean) * Math.sin(round)];
    const height = (i === 0 ? 1 : 0.3 + random() * 0.6) * (0.85 + random() * 0.3);
    const r = height * (0.1 + random() * 0.07);
    const side = Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = cross(side, axis), v = cross(axis, u);
    const ring = (h, k, at) => Array.from({ length: 6 }, (_, s) => {
      const w = (s / 6) * Math.PI * 2 + at;
      const wide = r * k * (s % 2 ? 0.86 : 1.08);
      return [0, 1, 2].map((c) => axis[c] * h + (u[c] * Math.cos(w) + v[c] * Math.sin(w)) * wide);
    });
    const twist = random() * 6;
    const foot = ring(-height * 0.18, 0.86, twist), neck = ring(height * 0.76, 1, twist);
    const tip = [0, 1, 2].map((c) => axis[c] * height + u[c] * r * (random() - 0.5) * 0.7);
    const tone = 0.75 + random() * 0.5;
    const colour = (p) => scale(mixRgb(scale(tint, 0.35), mixRgb(tint, [1, 1, 1], 0.35), clamp(p[1] / height)), tone);
    // Light caught inside gathers toward the tip.
    const glow = (p) => scale(tint, 0.05 + 0.3 * smooth(0, height, p[1]));
    for (let s = 0; s < 6; s++) {
      const n = (s + 1) % 6;
      m.facet([foot[s], neck[s], neck[n], foot[n]], colour, glow, [0, 0, 0, 0]);
      m.facet([neck[s], tip, neck[n]], colour, glow, [0, 0, 0, 0]);
    }
  }
  return m.build();
}

function cross(a, b) {
  const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const l = Math.hypot(...c) || 1;
  return c.map((v) => v / l);
}

/** Layered rock, for arches and caves: which band a height falls in, and how worn. */
function rockColour(rock, seed) {
  return (p) => {
    const layer = noise(seed, p[1] * 0.55 + fbm(p[0] * 0.08, seed, p[2] * 0.08) * 1.6, 3);
    const grain = 0.82 + 0.36 * fbm(p[0] * 0.7, p[1] * 0.7 + seed, p[2] * 0.7);
    return scale(mixRgb(scale(rock, 0.72), mixRgb(rock, [0.8, 0.74, 0.66], 0.3), layer), grain);
  };
}

/** A natural arch, worn through a fin of rock. About 26 m high. */
export function stoneArch(random, rock) {
  const seed = random() * 90;
  const span = 11 + random() * 8, high = 17 + random() * 9;
  const steps = 9;
  const limbs = [];
  let last = null;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI;
    const p = [-Math.cos(a) * span, Math.sin(a) ** 0.75 * high - 2, Math.sin(a * 2 + seed) * 1.6];
    const r = mix(5.6, 2.5, Math.sin(a) ** 0.8) * (0.85 + random() * 0.3);
    if (last) limbs.push(limb(last.p, p, last.r, r));
    last = { p, r };
  }
  const solid = bodyOf(limbs, 2.5);
  const field = (x, y, z) => solid(x, y, z) + (fbm(x * 0.16 + seed, y * 0.16, z * 0.16) - 0.5) * 4.4
    + (noise(seed, y * 0.75, 0) - 0.5) * 0.9 + (fbm(x * 0.7, y * 0.9 + seed, z * 0.7) - 0.5) * 0.9;
  return new MeshMaker().carve(field, [[-span - 9, -5, -10], [span + 9, high + 7, 10]], 0.62, { colour: rockColour(rock, seed) }).build();
}

/** A tower of rock with a cap harder than its stem. */
export function stoneSpire(random, rock) {
  const seed = random() * 90, high = 9 + random() * 12;
  const field = (x, y, z) => {
    const t = clamp(y / high);
    const r = mix(3.3, 1.3, smooth(0, 0.8, t)) + smooth(0.78, 0.9, t) * 1.7 + (noise(seed, y * 0.8, 1) - 0.5) * 1.1;
    const side = Math.hypot(x + Math.sin(t * 2 + seed) * 0.8, z) - r;
    return Math.max(side, y - high) + (fbm(x * 0.35 + seed, y * 0.35, z * 0.35) - 0.5) * 2;
  };
  return new MeshMaker().carve(field, [[-7, -3, -7], [7, high + 2, 7]], 0.45, { colour: rockColour(rock, seed) }).build();
}

/**
 * A lava tube standing open at both ends, 46 m long, walked through along z.
 * Glowing growths hang inside; `lights` are where, and the walls near them are
 * lit in their colour.
 */
export function glowingCave(random, rock, tint) {
  const seed = random() * 90;
  const bend = (z) => Math.sin(z * 0.07 + seed) * 4 - Math.sin(seed) * 4;
  const lights = Array.from({ length: 34 }, () => {
    const z = mix(-17, 17, random()), a = mix(-0.25, 1.25, random()) * Math.PI;
    return { z, a, size: 0.35 + random() ** 2 * 1.3 };
  });
  const inner = (x, y, z) => {
    const wide = 4.4 + Math.sin(z * 0.21 + seed) * 0.9;
    return Math.hypot((x - bend(z)) / 1.1, (y - 1.2) * 0.86) - wide;
  };
  const field = (x, y, z) => {
    const long = Math.abs(z) / 23;
    const outer = Math.hypot((x - bend(z)) / 1.35, y * 1.05) - mix(10.5, 6.6, smooth(0.35, 1, long));
    const shell = Math.max(outer, Math.abs(z) - 21) + (fbm(x * 0.13 + seed, y * 0.13, z * 0.13) - 0.5) * 6;
    const hole = inner(x, y, z) + (fbm(x * 0.34, y * 0.34 + seed, z * 0.34) - 0.5) * 2.4;
    return Math.max(shell, -hole);
  };
  // Each light is stood on the wall it grows from.
  for (const l of lights) {
    const dir = [Math.cos(l.a), Math.sin(l.a)];
    let r = 1;
    while (r < 9 && field(bend(l.z) + dir[0] * r, 1.2 + dir[1] * r, l.z) > 0) r += 0.2;
    l.p = [bend(l.z) + dir[0] * r, 1.2 + dir[1] * r, l.z];
    l.dir = [-dir[0], -dir[1], 0];
  }
  const m = new MeshMaker();
  const paint = rockColour(rock, seed);
  m.carve(field, [[-20, -4, -25], [20, 14, 25]], 0.62, {
    colour: (p) => scale(paint(p), mix(0.55, 1, smooth(0, 3, inner(...p)))),
    glow: (p) => {
      if (inner(...p) > 3.2) return [0, 0, 0];
      let sum = 0;
      for (const l of lights) {
        const d2 = (p[0] - l.p[0]) ** 2 + (p[1] - l.p[1]) ** 2 + (p[2] - l.p[2]) ** 2;
        sum += l.size / (1 + d2 * 0.7);
      }
      return scale(tint, Math.min(sum * 0.24, 0.55));
    },
  });
  for (const l of lights) {
    const strands = 3 + Math.floor(random() * 4);
    for (let i = 0; i < strands; i++) {
      const off = [(random() - 0.5) * l.size, 0, (random() - 0.5) * l.size];
      const long = l.size * (0.6 + random());
      const points = Array.from({ length: 6 }, (_, j) => {
        const t = j / 5;
        // Out from the wall and then down, or up from the floor.
        const drop = l.dir[1] < 0 ? -1 : 0.6;
        return [l.p[0] + off[0] + l.dir[0] * long * t * 0.5, l.p[1] - l.dir[1] * 0.3 + drop * long * t * t + l.dir[1] * long * t * 0.4, l.p[2] + off[2] + Math.sin(t * 3 + i) * 0.1];
      });
      const pale = mixRgb(tint, [1, 1, 1], 0.3);
      m.tube(points, (t) => l.size * 0.07 * (1 - t * 0.7) + (t > 0.9 ? l.size * 0.09 : 0), 6, {
        colour: () => pale,
        glow: (_, t) => scale(pale, 0.35 + t * t * 2.2),
        motion: (_, t) => [i * 0.7, 0, 0, t * 0.05],
      });
    }
  }
  return m.build();
}

/** Something very large that died here. Lies along z, half sunk, about 45 m. */
export function giantBones(random) {
  const seed = random() * 90;
  const bone = (p) => {
    const worn = fbm(p[0] * 0.8 + seed, p[1] * 0.8, p[2] * 0.8);
    return scale(mixRgb([0.62, 0.55, 0.43], [0.85, 0.81, 0.71], worn), mix(0.42, 1, smooth(-0.4, 1.8, p[1])) * 0.95);
  };
  const m = new MeshMaker();
  const curve = random() * 0.02 - 0.01;
  const spine = (z) => [curve * z * z, 3.4 + Math.cos(z * 0.09) * 2.6 - Math.max(-z - 8, 0) * 0.2, z];
  const pieces = [];
  for (let z = -23; z < 12; z += 1.35) {
    const size = clamp(1 - Math.max(-z - 2, 0) / 26, 0.22, 1);
    const a = spine(z), b = spine(z + 0.85);
    pieces.push(limb(a, b, 0.62 * size, 0.62 * size));
    if (random() > 0.12) pieces.push(limb(a, [a[0] + 0.1, a[1] + 1.9 * size, a[2] - 0.7 * size], 0.26 * size, 0.09 * size));
  }
  const ribs = [];
  for (let z = -8; z < 10; z += 1.75) {
    const reach = Math.sin(((z + 10) / 21) * Math.PI) * 5.2 + 2.2;
    for (const s of [-1, 1]) {
      if (random() < 0.13) continue;
      const kept = random() < 0.25 ? 0.4 + random() * 0.4 : 1;
      const top = spine(z);
      let last = top;
      for (let i = 1; i <= 7; i++) {
        const t = (i / 7) * kept, a = t * 2.35;
        const p = [top[0] + s * Math.sin(a) * reach, top[1] - (1 - Math.cos(a)) * reach * 0.62, z - t * 1.6];
        ribs.push(limb(last, p, mix(0.34, 0.15, (t * (i - 1)) / i), mix(0.34, 0.15, t)));
        last = p;
      }
    }
  }
  // A head like nothing on Earth: a long wedge, two pairs of sockets, tusks.
  const h = spine(12);
  const head = [
    limb([h[0], h[1] + 0.2, 12.6], [h[0], h[1] - 0.6, 16.2], 2.0, 1.55, { wide: 0.95, tall: 0.78 }),
    limb([h[0], h[1] - 0.8, 16], [h[0], h[1] - 2.1, 21.5], 1.35, 0.55, { wide: 0.9, tall: 0.7 }),
    limb([h[0], h[1] + 1, 13], [h[0], h[1] + 2.6, 10.6], 0.8, 0.2),
  ];
  const jaw = [-1, 1].map((s) => limb([h[0] + s * 1.5, h[1] - 1.6, 13.6], [h[0] + s * 0.35, h[1] - 3.3, 20.4], 0.42, 0.26));
  const tusks = [-1, 1].flatMap((s) => {
    const a = [h[0] + s * 1.0, h[1] - 1.9, 19], b = [h[0] + s * 2.4, h[1] - 2.9, 22], c = [h[0] + s * 2.7, h[1] - 1.7, 25];
    return [limb(a, b, 0.42, 0.3), limb(b, c, 0.3, 0.06)];
  });
  const holes = [-1, 1].flatMap((s) => [
    limb([h[0] + s * 1.75, h[1] + 0.35, 15.4], [h[0] + s * 1.2, h[1] + 0.2, 15.2], 0.62),
    limb([h[0] + s * 1.5, h[1] - 0.35, 17.6], [h[0] + s * 1.0, h[1] - 0.4, 17.4], 0.42),
  ]);
  const legs = [[-7, 1], [-7, -1], [8, 1], [8, -1]].flatMap(([z, s]) => {
    const a = spine(z), knee = [a[0] + s * (6.5 + random() * 2), 0.6, z + 2 + random() * 3], foot = [knee[0] + s * (1 + random() * 3), 0, knee[2] - 4 - random() * 2];
    return [limb([a[0] + s * 4.4, 1.2, z], knee, 0.62, 0.55), limb(knee, foot, 0.5, 0.4)];
  });
  const rough = (d, x, y, z) => d + (fbm(x * 1.1 + seed, y * 1.1, z * 1.1) - 0.5) * 0.26;
  const spineField = bodyOf(pieces, 0.3), ribField = bodyOf(ribs, 0.1), legField = bodyOf(legs, 0.3);
  const skull = bodyOf(head, 1.2), jawField = bodyOf([...jaw, ...tusks], 0.3);
  m.carve((x, y, z) => rough(join(spineField(x, y, z), ribField(x, y, z), 0.4), x, y, z), [[-9, -1.6, -24], [9, 8.6, 12.6]], 0.3, { colour: bone });
  m.carve((x, y, z) => rough(legField(x, y, z), x, y, z), [[-14, -1.6, -13], [14, 2.6, 16]], 0.32, { colour: bone });
  m.carve((x, y, z) => {
    let d = skull(x, y, z);
    for (const hole of holes) d = Math.max(d, -limbDistance(hole, x, y, z));
    return rough(join(d, jawField(x, y, z), 0.3), x, y, z);
  }, [[-4.5, -1.6, 9.6], [4.5, 8.6, 25.6]], 0.24, { colour: bone });
  return m.build();
}

/** A ship that came down hard: a torn hull 34 m long, its ribs showing. Lies along z. */
export function wreck(random) {
  const m = new MeshMaker();
  const seed = random() * 90, long = 34, rows = 64, cols = 42;
  const hull = 0.6 + random() * 0.25;
  const paint = [[0.62, 0.62, 0.6], [0.5, 0.53, 0.56], [0.66, 0.6, 0.5]][Math.floor(random() * 3)];
  const mark = [[0.5, 0.16, 0.07], [0.09, 0.2, 0.36], [0.5, 0.36, 0.07]][Math.floor(random() * 3)];
  const breakAt = 0.6 + random() * 0.08;
  const radius = (t) => 3.6 * (t < 0.16 ? Math.sqrt(1 - (1 - t / 0.16) ** 2) * 0.96 + 0.04 : 1) * mix(1, hull + 0.18, smooth(0.7, 1, t));
  // Broken in two: the tail lies skewed from the rest.
  const place = (t, a, r) => {
    const tail = smooth(breakAt - 0.01, breakAt + 0.01, t);
    const x = Math.cos(a) * r * 1.35, y = Math.sin(a) * r;
    const z = (0.5 - t) * long - tail * 2.6;
    return [x + tail * ((0.5 - t) * -5 - 1.6), y + 1.0 + (0.45 - t) * 3.4 * (1 - tail) + tail * -0.4, z];
  };
  const torn = (t, a) => {
    const n = fbm(t * 9 + seed, Math.cos(a) * 1.4, Math.sin(a) * 1.4);
    const edge = Math.exp(-(((t - breakAt) / 0.05) ** 2)) * 0.5 + smooth(0.88, 1, t) * 0.3;
    return n + edge > 0.7;
  };
  const skin = (t, a) => {
    const seam = Math.min(Math.abs(((t * 15) % 1) - 0.5), Math.abs((((a / Math.PI) * 6) % 1) - 0.5)) > 0.47 ? 0.6 : 1;
    const band = t > 0.2 && t < 0.25 || Math.abs(Math.sin(a) - 0.1) < 0.09 ? mark : paint;
    const burnt = smooth(0.42, 0.66, fbm(t * 5 + seed, Math.cos(a), Math.sin(a) + 7) + 0.18 * Math.exp(-(((t - breakAt) / 0.12) ** 2)));
    return scale(mixRgb(band, [0.045, 0.04, 0.037], burnt * 0.9), seam * (0.93 + 0.14 * noise(t * 14, a * 3, seed)));
  };
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const t = [i / rows, (i + 1) / rows], a = [(j / cols) * Math.PI * 2, ((j + 1) / cols) * Math.PI * 2];
    if (torn((t[0] + t[1]) / 2, (a[0] + a[1]) / 2)) continue;
    const buckle = (tt, aa) => radius(tt) * (1 - 0.13 * smooth(0.5, 0.8, fbm(tt * 7 + seed, Math.cos(aa) * 1.8, Math.sin(aa) * 1.8)));
    const corners = [[0, 0], [0, 1], [1, 1], [1, 0]].map(([p, q]) => place(t[p], a[q], buckle(t[p], a[q])));
    const inner = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([p, q]) => place(t[p], a[q], buckle(t[p], a[q]) - 0.14));
    const spots = [[0, 0], [0, 1], [1, 1], [1, 0]].map(([p, q]) => skin(t[p], a[q]));
    let corner = 0;
    m.facet(corners, () => spots[corner++]);
    m.facet(inner, () => [0.06, 0.06, 0.065]);
  }
  const metal = [0.2, 0.2, 0.21];
  for (let i = 1; i < 15; i++) {
    const t = i / 15;
    const hoop = Array.from({ length: 25 }, (_, j) => place(t, (j / 24) * Math.PI * 2, radius(t) - 0.26));
    m.tube(hoop, () => 0.12, 5, { colour: () => metal });
  }
  for (let j = 0; j < 6; j++) {
    const a = (j / 6) * Math.PI * 2 + 0.3;
    m.tube(Array.from({ length: 14 }, (_, i) => place(0.06 + (i / 13) * (breakAt - 0.07), a, radius(0.3) - 0.3)), () => 0.09, 5, { colour: () => metal });
  }
  // Two engines at the back, one of them thrown clear.
  for (const [at, tilt] of [[place(1, 0.5, 2.0), 0.1], [[9.5, 0.9, -21], 1.1]]) {
    const bell = Array.from({ length: 7 }, (_, i) => [at[0] + Math.sin(tilt) * i * 0.4, at[1] - i * 0.03, at[2] - Math.cos(tilt) * i * 0.4]);
    m.tube(bell, (t) => 0.55 + t * t * 0.95, 18, { colour: (_, t) => mixRgb([0.24, 0.19, 0.16], [0.05, 0.045, 0.045], t) });
    m.tube(bell.slice().reverse(), (t) => 0.5 + (1 - t) ** 2 * 0.95, 18, { colour: () => [0.03, 0.028, 0.03] });
  }
  // A swept wing still on, and the other's plates strewn behind.
  const plate = (o, u, v, c) => {
    const p = [o, u.map((x, i) => x + o[i]), u.map((x, i) => x + v[i] + o[i]), v.map((x, i) => x + o[i])];
    m.facet(p, () => c);
    m.facet(p.slice().reverse(), () => scale(c, 0.35));
  };
  for (let i = 0; i < 5; i++) plate([4.2 + i * 1.9, 0.7 - i * 0.22, -2 - i * 1.5], [1.86, -0.21, -1.45], [0, 0.05, -5 + i * 0.75], scale(paint, 0.65 + random() * 0.35));
  for (let i = 0; i < 16; i++) {
    const o = [(random() - 0.6) * 24, random() * 0.25, -8 - random() * 26], s = 0.5 + random() * 1.7, w = random() * 6;
    plate(o, [Math.cos(w) * s, random() * 0.7, Math.sin(w) * s], [-Math.sin(w) * s * 0.7, random() * 0.6, Math.cos(w) * s * 0.7], scale(paint, 0.3 + random() * 0.5));
  }
  // One light has not gone out.
  const lamp = place(0.3, 1.35, radius(0.3) + 0.12);
  const before = m.count;
  m.ball(lamp, 0.16, [1, 0.3, 0.12], [0, 0, 0, 0]);
  for (let i = before; i < m.count; i++) { m.glow[i * 3] = 3; m.glow[i * 3 + 1] = 0.5; m.glow[i * 3 + 2] = 0.1; m.motion[i * 4 + 3] = -1; }
  return m.build();
}

/** The mouth of a geyser: a low terraced cone of what the water left behind. */
export function geyserVent(random, tint) {
  const seed = random() * 90;
  const field = (x, y, z) => {
    const r = Math.hypot(x, z);
    const h = 1.25 * Math.exp(-(((r - 0.75) / 0.8) ** 2)) + 0.5 * Math.exp(-((r / 3.6) ** 2));
    const step = Math.floor(h * 6 + fbm(x + seed, 0, z) * 0.9) / 6;
    return (y - mix(h, step, 0.55) * (r < 0.55 ? smooth(0.05, 0.55, r) : 1) + 0.12) * 0.6 + (fbm(x * 2 + seed, y * 2, z * 2) - 0.5) * 0.1;
  };
  return new MeshMaker().carve(field, [[-5.4, -0.7, -5.4], [5.4, 1.9, 5.4]], 0.16, {
    colour: (p) => {
      const r = Math.hypot(p[0], p[2]);
      // Rings of colour round a hot spring: pale at the lip, stained further out.
      const c = mixRgb([0.78, 0.76, 0.7], tint, smooth(0.8, 2.4, r + fbm(p[0], seed, p[2])));
      return scale(mixRgb(c, [0.3, 0.26, 0.21], smooth(3, 5, r)), 0.8 + 0.3 * fbm(p[0] * 3, p[1] * 3, p[2] * 3));
    },
  }).build();
}
