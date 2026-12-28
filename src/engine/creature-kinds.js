import { MeshMaker, bodyOf, clamp, fbm, limb, mix, mixRgb, noise, smooth } from './find-mesh.js';
import { TAU, box, eyes, gait, hide, leggedPair, scale } from './creature-parts.js';

/** More kinds of animal. Each takes a species and its random stream, and gives back a mesh in metres. */

const BONE = [0.62, 0.57, 0.47];
const steps = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const both = (f) => [-1, 1].map(f);
const paintOf = (s, top, low) => hide(s, s.seed % 97, top, low);

/**
 * A walker on four or six legs with a neck in front and a tail behind: what
 * the long-necked, sailed, shelled and antlered kinds are all variations on.
 */
function walker(s, random, { unit, legs: count = 4, hip, girth, long, thick, neck, rise, headLong = 0.3, tail = 0.4, cell = 0.052, extra = [], reach = 0 }) {
  s.unit = unit;
  s.legs = count;
  const rows = count / 2, hipY = hip + girth * 0.3;
  const legs = steps(rows - 1, (t) => leggedPair([girth * 0.62, 0, mix(-long * 0.74, long * 0.74, t)], girth * (0.12 + reach), hip, thick, t * (rows - 1) * 0.27, t ? -unit * 0.03 : unit * 0.07, unit * 0.02)).flat();
  const a = [0, hipY + girth * 0.2, long * 0.9], mid = [0, a[1] + Math.sin(rise * 0.75) * neck * 0.5, a[2] + Math.cos(rise * 0.75) * neck * 0.5];
  const b = [0, mid[1] + Math.sin(rise * 1.15) * neck * 0.5, mid[2] + Math.cos(rise * 1.15) * neck * 0.5];
  const nose = [0, b[1] - unit * 0.09, b[2] + unit * headLong];
  const flesh = [
    limb([0, hipY, -long * 0.8], [0, hipY + girth * 0.1, long * 0.75], girth, girth * 1.04, { wide: 0.88 }),
    limb(a, mid, girth * 0.52, girth * 0.3), limb(mid, b, girth * 0.3, unit * 0.11), limb(b, nose, unit * 0.14, unit * 0.075),
    limb([0, hipY + girth * 0.15, -long * 0.95], [0, hipY - girth * 0.35, -long - unit * tail], girth * 0.36, unit * 0.03),
    ...legs.flatMap((l) => l.parts), ...extra.map((f) => f({ hipY, a, b, nose })),
  ];
  const top = Math.max(b[1] + unit * 0.24, hipY + girth * 1.7);
  const m = new MeshMaker();
  m.carve(bodyOf(flesh, unit * 0.14), box(girth * (1.6 + reach) + unit * 0.12, top, -long - unit * (tail + 0.12), nose[2] + unit * 0.2), unit * cell, {
    colour: paintOf(s, hipY, hip * 0.6),
    motion: gait(legs, { nod: (p) => smooth(a[2] - unit * 0.05, b[2], p[2]) * smooth(hip * 0.8, hipY, p[1]), sway: (p) => smooth(-long * 0.95, -long - unit * tail, p[2]) * unit * 0.25 }, unit),
  });
  eyes(m, both((k) => [k * unit * 0.115, b[1] + unit * 0.01, b[2] + unit * 0.06]), unit * 0.027, 1);
  return { m, hipY, hip, a, b, nose, top };
}

/** The wide flat wings of things that glide, thin and lit from both faces. */
function wing(m, s, spine, width, colour, face0 = 0.003, waves = 0) {
  for (const face of [1, -1]) {
    m.leaf(spine.map((p) => [p[0], p[1] + face * face0, p[2]]), width, [0, 0, face], 0.06 + waves, {
      colour: (p, t, e) => scale(colour(p, t, e * face), face > 0 ? 0.9 : 1.25),
      glow: s.glowing ? (_, t) => scale(s.accent, smooth(0.65, 1, t) * 0.7) : undefined, motion: (_, t) => [0, 0, -1 - t, 0],
    });
  }
}

export const MORE_ANIMALS = {
  longneck(s, random) {
    const unit = 1.5 + random() * 2.1, squat = clamp(s.gravity ** -0.35, 0.6, 1.35);
    const w = walker(s, random, { unit, hip: unit * (1.05 + random() * 0.4) * squat, girth: unit * 0.36, long: unit * 0.62, thick: unit * 0.13, neck: unit * (1.7 + random() * 1.3) * squat, rise: 0.75 + random() * 0.45, tail: 1.0 + random() * 0.6, cell: 0.062 });
    for (const k of [-1, 1]) w.m.tube([[k * unit * 0.05, w.b[1] + unit * 0.08, w.b[2]], [k * unit * 0.09, w.b[1] + unit * 0.27, w.b[2] - unit * 0.05]], (t) => unit * (0.022 + 0.018 * t), 7, { colour: (_, t) => mixRgb(s.base, s.accent, t), motion: () => [0, 0, 1, 0] });
    return { mesh: w.m, height: w.top, speed: unit * 0.4, stride: w.hip * 1.1, herd: [2, 5] };
  },

  sailback(s, random) {
    const unit = 0.8 + random() * 1.4, girth = unit * 0.27, long = unit * (0.75 + random() * 0.4);
    const w = walker(s, random, { unit, hip: unit * 0.42, girth, long, thick: unit * 0.1, neck: unit * 0.3, rise: 0.25, headLong: 0.4, tail: 0.9 + random() * 0.5, reach: 0.9 });
    const high = unit * (0.5 + random() * 0.6), foot = w.hipY + girth * 0.8, spines = 17, lopside = 0.6 + random() * 0.8;
    const edge = (t) => high * Math.sin(Math.PI * t ** lopside) ** 0.7;
    // The sail: skin between tall spines, thinner and brighter toward the top.
    for (let i = 0; i < spines - 1; i++) {
      const t = [i / (spines - 1), (i + 1) / (spines - 1)], z = t.map((q) => mix(long * 0.95, -long * 0.95, q));
      const strip = steps(5, (v) => [0, foot + mix(edge(t[0]), edge(t[1]), 0.5) * v * (0.96), (z[0] + z[1]) / 2]);
      w.m.leaf(strip, () => Math.abs(z[0] - z[1]) * 0.52, [0, 0, 1], 0, { colour: (_, v, e) => scale(mixRgb(s.base, s.accent, smooth(0.15, 0.9, v)), (e ? 0.8 : 1.1) * (1 - s.dark * 0.6 * smooth(0.5, 0.6, noise(v * 5, i * 0.35, s.seed % 50)))), glow: s.glowing ? (_, v) => scale(s.accent, v * v * 0.6) : undefined });
      w.m.tube([[0, foot, z[0]], [0, foot + edge(t[0]) * 1.03, z[0]]], (v) => unit * 0.016 * (1 - v * 0.6), 5, { colour: () => scale(s.base, 0.7) });
    }
    return { mesh: w.m, height: foot + high, speed: unit * 0.35, stride: w.hip * 1.5, herd: [2, 5] };
  },

  shellback(s, random) {
    const unit = 0.7 + random() * 1.7, girth = unit * 0.36, long = unit * 0.62, plates = 5 + Math.floor(random() * 4), spiky = random() < 0.5;
    const w = walker(s, random, { unit, legs: random() < 0.3 ? 6 : 4, hip: unit * 0.42, girth, long, thick: unit * 0.14, neck: unit * 0.38, rise: 0.35 + random() * 0.5, tail: 0.3, reach: 0.35 });
    const r = [girth * 1.55, unit * (0.6 + random() * 0.3), long * 1.35], y0 = w.hip * 0.95, seed = s.seed % 71;
    const seam = (x, y, z) => { const u = Math.atan2(x, Math.max(y - y0, 0.001)) * 2.2, v = (z / r[2]) * plates * 0.6, a = Math.abs(u - Math.round(u)), b = Math.abs(v + 0.5 * (Math.round(u) & 1) - Math.round(v + 0.5 * (Math.round(u) & 1))); return smooth(0.36, 0.5, Math.max(a, b)); };
    const shell = (x, y, z) => Math.max((Math.hypot(x / r[0], (y - y0) / r[1], z / r[2]) - 1) * Math.min(...r) + seam(x, y, z) * unit * 0.035, y0 - y);
    w.m.carve(shell, [[-r[0] * 1.08, y0 - unit * 0.1, -r[2] * 1.08], [r[0] * 1.08, y0 + r[1] * 1.12, r[2] * 1.08]], unit * 0.052, { colour: (p) => scale(mixRgb(scale(s.base, 0.75), s.accent, 0.45 * smooth(0.4, 0.75, fbm(p[0] * 3 / unit + seed, p[1] * 3 / unit, p[2] * 3 / unit))), (1 - 0.6 * seam(...p)) * (0.75 + 0.4 * smooth(y0, y0 + r[1], p[1]))) });
    if (spiky) for (let i = 0; i < 9; i++) { const z = mix(-0.8, 0.8, i / 8), y = y0 + r[1] * Math.sqrt(1 - z * z); w.m.tube([[0, y - unit * 0.04, z * r[2]], [0, y + unit * 0.2 * (1 - z * z * 0.6), z * r[2] - unit * 0.07]], (t) => unit * 0.06 * (1 - t * 0.95), 6, { colour: (_, t) => mixRgb(scale(s.base, 0.6), BONE, t) }); }
    return { mesh: w.m, height: y0 + r[1], speed: unit * 0.16, stride: w.hip * 0.9, herd: [2, 6] };
  },

  antlered(s, random) {
    const unit = 0.8 + random() * 0.9, squat = clamp(s.gravity ** -0.4, 0.65, 1.4);
    const w = walker(s, random, { unit, hip: unit * (1.0 + random() * 0.35) * squat, girth: unit * 0.24, long: unit * 0.55, thick: unit * 0.075, neck: unit * 0.62, rise: 0.85 + random() * 0.3, headLong: 0.3, tail: 0.12 });
    let top = w.top;
    const grow = (p, d, size, thick, depth) => {
      const q = p.map((v, i) => v + d[i] * size);
      top = Math.max(top, q[1]);
      w.m.tube([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - size * 0.08, (p[2] + q[2]) / 2], q], (t) => thick * (1 - t * (depth ? 0.35 : 0.85)), 6, { colour: () => scale(mixRgb(BONE, s.accent, depth ? 0.1 : 0.55), 0.8), glow: s.glowing && !depth ? (_, t) => scale(s.accent, t * 0.9) : undefined, motion: () => [0, 0, 1, 0] });
      if (depth) for (const k of [-1, 1]) grow(q, [d[0] + k * 0.42 + (random() - 0.5) * 0.3, Math.abs(d[1]) * 0.85 + 0.25, d[2] - 0.15 + (random() - 0.5) * 0.7], size * (0.6 + random() * 0.25), thick * 0.68, depth - 1);
    };
    for (const k of [-1, 1]) grow([k * unit * 0.06, w.b[1] + unit * 0.09, w.b[2] - unit * 0.02], [k * 0.75, 0.8, -0.2], unit * (0.24 + random() * 0.12), unit * 0.026, 3);
    for (const k of [-1, 1]) w.m.leaf([[k * unit * 0.1, w.b[1] + unit * 0.05, w.b[2] - unit * 0.04], [k * unit * 0.22, w.b[1] + unit * 0.09, w.b[2] - unit * 0.1], [k * unit * 0.31, w.b[1] + unit * 0.06, w.b[2] - unit * 0.17]], (t) => unit * 0.045 * Math.sin((t * 0.8 + 0.2) * Math.PI), [0, 1, 0.4], 0.3, { colour: () => scale(s.base, 1.05), motion: () => [0, 0, 1, 0] });
    return { mesh: w.m, height: top, speed: unit * 0.75, stride: w.hip * 1.3, herd: [2, 7] };
  },

  tripod(s, random) {
    const unit = 0.8 + random() * 1.5, hip = unit * (1.7 + random() * 1.5) * clamp(s.gravity ** -0.5, 0.5, 1.5), r = unit * (0.34 + random() * 0.14);
    s.unit = unit;
    s.legs = 3;
    const legs = steps(2, (t) => {
      const a = t * 2 * TAU / 3 + Math.PI / 2, d = [Math.cos(a), Math.sin(a)], at = (q, y) => [d[0] * q, y, d[1] * q], th = unit * 0.1;
      const top = at(r * 0.6, hip), knee = at(r + unit * 0.55, hip * 0.68), foot = at(r + unit * 0.75, hip * 0.03);
      return { hip: hip * 0.9, phase: t * 0.667, parts: [limb(top, knee, th * 1.2, th * 0.7), limb(knee, foot, th * 0.7, th * 0.36, { k: th * 0.3 }), limb(foot, at(r + unit * 0.9, th * 0.25), th * 0.5, th * 0.3, { k: th * 0.3 })] };
    });
    const tall = 0.75 + random() * 0.9, crown = hip + r * tall;
    const flesh = [limb([0, hip - r * 0.2, 0], [0, crown, 0], r, r * 0.72), limb([0, crown, r * 0.35], [0, crown - r * 0.2, r * 1.05], r * 0.42, r * 0.24), ...legs.flatMap((l) => l.parts)];
    const m = new MeshMaker(), wide = r + unit * 1.1;
    m.carve(bodyOf(flesh, unit * 0.13), [[-wide, -0.06, -wide], [wide, crown + r, wide]], unit * 0.062, { colour: paintOf(s, crown, hip * 0.7), motion: gait(legs, {}, unit) });
    const ringed = 3 + Math.floor(random() * 4);
    eyes(m, steps(ringed - 1, (t) => { const a = mix(0.25, 0.75, t) * Math.PI, q = r * 0.74; return [Math.cos(a) * q, crown + r * 0.18, Math.sin(a) * q]; }), unit * 0.035, 0);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, l = unit * (0.3 + random() * 0.35); m.tube(steps(6, (t) => [Math.cos(a) * (r * 0.4 + t * l * 0.5), crown + r * 0.5 + l * t, Math.sin(a) * (r * 0.4 + t * l * 0.5)]), (t) => unit * 0.018 * (1 - t * 0.5) + (t > 0.95 ? unit * 0.025 : 0), 5, { colour: (_, t) => mixRgb(s.base, s.accent, t), glow: s.glowing ? (_, t) => scale(s.accent, t ** 5 * 1.6) : undefined, motion: (_, t) => [i / 9, 0, 0, t * t * unit * 0.12] }); }
    return { mesh: m, height: crown + r * 0.8, speed: unit * 0.6, stride: hip * 0.8, herd: [1, 4] };
  },

  beaked(s, random) {
    const unit = 0.6 + random() * 1.3, hip = unit * (1.15 + random() * 0.8) * clamp(s.gravity ** -0.4, 0.6, 1.4), girth = unit * 0.3;
    s.unit = unit;
    const legs = leggedPair([girth * 0.5, 0, 0], unit * 0.04, hip, unit * 0.075, 0, -unit * 0.14, unit * 0.05);
    const a = [0, hip + girth * 0.5, unit * 0.32], bend = [0, a[1] + unit * (0.35 + random() * 0.3), a[2] + unit * 0.02], b = [0, bend[1] + unit * (0.25 + random() * 0.3), bend[2] + unit * 0.2];
    const flesh = [limb([0, hip + girth * 0.3, -unit * 0.22], [0, hip + girth * 0.35, unit * 0.2], girth * 0.9, girth, { wide: 0.92 }), limb(a, bend, girth * 0.42, unit * 0.085), limb(bend, b, unit * 0.085, unit * 0.1), limb(b, [0, b[1], b[2] + unit * 0.06], unit * 0.125, unit * 0.1), limb([0, hip + girth * 0.4, -unit * 0.35], [0, hip + girth * 0.65, -unit * 0.75], girth * 0.45, unit * 0.04), ...legs.flatMap((l) => l.parts)];
    const m = new MeshMaker(), nod = (p) => smooth(hip + girth * 0.9, b[1], p[1]);
    m.carve(bodyOf(flesh, unit * 0.1), box(girth * 1.5, b[1] + unit * 0.22, -unit * 0.86, b[2] + unit * 0.26), unit * 0.042, { colour: paintOf(s, hip * 1.2, hip * 0.7), motion: gait(legs, { nod }, unit) });
    const long = unit * (0.35 + random() * 0.55), droop = random() * 0.5, stout = 0.045 + random() * 0.045;
    m.tube(steps(8, (t) => [0, b[1] - unit * 0.02 - long * droop * t * t, b[2] + unit * 0.1 + long * t]), (t) => unit * stout * (1 - t * 0.93), 8, { colour: (_, t) => mixRgb(s.accent, [0.05, 0.045, 0.04], smooth(0.6, 1, t)), motion: () => [0, 0, 1, 0] });
    eyes(m, both((k) => [k * unit * 0.1, b[1] + unit * 0.035, b[2] + unit * 0.06]), unit * 0.027, 1);
    for (let i = 0; i < 8; i++) { const a2 = mix(-0.7, 0.7, i / 7), l = unit * (0.45 + random() * 0.3); m.leaf(steps(4, (t) => [Math.sin(a2) * l * t, hip + girth * 0.6 + l * (0.5 * t - 0.1 * t * t), -unit * 0.68 - l * t * Math.cos(a2)]), (t) => unit * 0.055 * Math.sin((t * 0.85 + 0.12) * Math.PI), [1, 0, 0], 0.2, { colour: (_, t) => mixRgb(s.base, s.accent, smooth(0.3, 0.9, t)), motion: (_, t) => [i / 8, 0, 0, t * unit * 0.05] }); }
    return { mesh: m, height: b[1] + unit * 0.16, speed: unit * 0.9, stride: hip * 1.2, herd: [3, 9] };
  },

  mantis(s, random) {
    const unit = 0.5 + random() * 1.3, hip = unit * 0.62;
    s.unit = unit;
    s.legs = 4;
    const legs = [0, 1].flatMap((i) => leggedPair([unit * 0.12, 0, -unit * (0.1 + i * 0.4)], unit * 0.62, hip, unit * 0.05, i * 0.3, i ? -unit * 0.15 : unit * 0.12, i ? -unit * 0.3 : unit * 0.22));
    const chest = [0, hip + unit * 0.72, unit * 0.42], head = [0, chest[1] + unit * 0.24, chest[2] + unit * 0.12];
    const arms = both((k) => { const a = [k * unit * 0.12, chest[1] - unit * 0.05, chest[2]], e = [k * unit * 0.24, chest[1] - unit * 0.4, chest[2] + unit * 0.4], h = [k * unit * 0.17, chest[1] + unit * 0.05, chest[2] + unit * 0.58]; return [limb(a, e, unit * 0.05, unit * 0.06), limb(e, h, unit * 0.075, unit * 0.03), limb(h, [k * unit * 0.12, chest[1] - unit * 0.3, chest[2] + unit * 0.7], unit * 0.035, unit * 0.008)]; }).flat();
    const flesh = [limb([0, hip + unit * 0.02, unit * 0.02], chest, unit * 0.13, unit * 0.1), limb([0, hip, -unit * 0.15], [0, hip + unit * 0.02, -unit * 1.15], unit * 0.2, unit * 0.07), limb(chest, head, unit * 0.07, unit * 0.06), limb([-unit * 0.13, head[1] + unit * 0.03, head[2]], [unit * 0.13, head[1] + unit * 0.03, head[2]], unit * 0.08), limb(head, [0, head[1] - unit * 0.14, head[2] + unit * 0.06], unit * 0.08, unit * 0.035), ...arms, ...legs.flatMap((l) => l.parts)];
    const m = new MeshMaker(), nod = (p) => 0.5 * smooth(chest[1], head[1], p[1]);
    m.carve(bodyOf(flesh, unit * 0.055), box(unit * 0.95, head[1] + unit * 0.22, -unit * 1.35, unit * 1.25), unit * 0.036, { colour: paintOf(s, hip * 1.4, hip), motion: gait(legs, { nod }, unit * 0.6) });
    eyes(m, both((k) => [k * unit * 0.17, head[1] + unit * 0.06, head[2] + unit * 0.02]), unit * 0.062, 0.5);
    for (const k of [-1, 1]) {
      m.tube(steps(8, (t) => [k * unit * (0.05 + t * 0.22), head[1] + unit * (0.09 + 0.4 * t - 0.1 * t * t), head[2] + unit * 0.4 * t * t]), (t) => unit * 0.01 * (1.2 - t), 4, { colour: () => scale(s.base, 0.5), motion: (_, t) => [k * 0.3, 0, 0.5, t * unit * 0.05] });
      m.leaf(steps(7, (t) => [k * unit * (0.08 + 0.13 * Math.sin(t * 2.6)), hip + unit * (0.24 - 0.12 * t), unit * (0.05 - 1.35 * t)]), (t) => unit * 0.15 * Math.sin((t * 0.88 + 0.1) * Math.PI), [1, 0.35 * k, 0], 0.12, { colour: (_, t) => mixRgb(scale(s.base, 1.15), s.accent, t * 0.6), glow: s.glowing ? (_, t) => scale(s.accent, t * t * 0.5) : undefined });
    }
    return { mesh: m, height: head[1] + unit * 0.12, speed: unit * 0.7, stride: hip * 1.2, herd: [1, 4] };
  },

  serpent(s, random) {
    const unit = 0.6 + random() * 1.9, long = unit * (4 + random() * 4), r = unit * (0.17 + random() * 0.06), humps = 1.5 + random() * 1.5;
    s.unit = unit;
    const m = new MeshMaker(), paint = hide(s, s.seed % 97, r * 2, 0);
    const high = (t) => r * 0.75 + unit * 0.75 * smooth(0.16, 0, t) + unit * 0.35 * Math.max(Math.sin(t * humps * TAU - 1.2), 0) * smooth(1, 0.7, t) * smooth(0.1, 0.25, t);
    const path = (t) => [Math.sin(t * 9) * unit * 0.32 * smooth(0, 0.3, t), high(t), unit * 1.1 - long * t];
    const wave = (t) => [t * -1.6, 0, 0, unit * 0.13 * smooth(0.02, 0.4, t)];
    m.tube(steps(90, path), (t) => r * (t < 0.05 ? 0.62 + 0.5 * Math.sin((t / 0.05) * 2.4) : 1.02) * (1 - smooth(0.45, 1, t) * 0.93), 14, { colour: (p, t) => { const c = path(t); return paint(p, [0, (p[1] - c[1]) / r, 0]).map((v) => v * (1 - 0.18 * (Math.sin(t * 260) > 0.6))); }, motion: (_, t) => wave(t) });
    const head = path(0);
    m.carve(bodyOf([limb([0, head[1], head[2] - r * 0.4], [0, head[1] - r * 0.15, head[2] + r * 1.5], r * 0.92, r * 0.5, { wide: 1.15 })], 0.1), [[-r * 1.5, head[1] - r * 1.4, head[2] - r * 1.6], [r * 1.5, head[1] + r * 1.2, head[2] + r * 2.3]], r * 0.17, { colour: paint });
    eyes(m, both((k) => [k * r * 0.72, head[1] + r * 0.38, head[2] + r * 0.65]), r * 0.17, 0);
    const fins = Math.round(long / unit * 5), crest = random() < 0.65;
    if (crest) for (let i = 0; i < fins; i++) { const t = 0.03 + (i / fins) * 0.8, p = path(t), h = unit * 0.24 * (1 - t * 0.8) * (0.7 + random() * 0.4); m.leaf([[p[0], p[1] + r * 0.8 * (1 - t * 0.5), p[2]], [p[0], p[1] + r * 0.8 + h * 0.6, p[2] - h * 0.3], [p[0], p[1] + r * 0.7 + h, p[2] - h * 0.8]], (u) => unit * 0.09 * (1 - u * 0.85), [0, 0, 1], 0, { colour: (_, u) => mixRgb(s.base, s.accent, u), glow: s.glowing ? (_, u) => scale(s.accent, u * 0.8) : undefined, motion: () => wave(t) }); }
    return { mesh: m, height: head[1] + r, speed: unit * 0.55, stride: long * 0.5, herd: [1, 3] };
  },

  snail(s, random) {
    const unit = 0.5 + random() * 1.6, r = unit * (0.42 + random() * 0.16), turns = 3.4, grow = 0.115, seed = s.seed % 83;
    s.unit = unit;
    const m = new MeshMaker(), paint = paintOf(s, unit * 0.3, 0);
    const neck = [0, unit * 0.42, unit * 0.82];
    m.carve(bodyOf([limb([0, unit * 0.1, -unit * 0.85], [0, unit * 0.13, unit * 0.5], unit * 0.08, unit * 0.2, { wide: 1.5 }), limb([0, unit * 0.16, unit * 0.45], neck, unit * 0.19, unit * 0.12), limb(neck, [0, neck[1] - unit * 0.05, neck[2] + unit * 0.12], unit * 0.125, unit * 0.1)], unit * 0.12), box(unit * 0.42, unit * 0.62, -unit * 1.02, unit * 1.12), unit * 0.036, { colour: paint });
    const at = (t) => { const a = -(t * turns * TAU) + 0.5, q = r * Math.exp((t - 1) * turns * TAU * grow) * 0.72; return [r * 0.42 * (1 - t) * 1.2 - r * 0.06, unit * 0.2 + r * 0.86 + Math.sin(a) * q, -unit * 0.08 + Math.cos(a) * q]; };
    m.tube(steps(130, at), (t) => r * Math.exp((t - 1) * turns * TAU * grow) * 0.34, 14, { colour: (p, t) => scale(mixRgb(scale(s.base, 1.1), s.accent, smooth(0.35, 0.65, noise(t * 60, seed, 0))), 0.72 + 0.35 * noise(p[0] * 8 / unit, p[1] * 8 / unit, p[2] * 8 / unit)), glow: s.glowing ? (_, t) => scale(s.accent, smooth(0.35, 0.65, noise(t * 60, seed, 0)) * 0.3) : undefined });
    for (const k of [-1, 1]) for (const [h, z] of [[0.36, 0.1], [0.15, 0.2]]) { const top = [k * unit * 0.17, neck[1] + unit * h, neck[2] + unit * z]; m.tube([[k * unit * 0.06, neck[1] + unit * 0.05, neck[2] + unit * 0.05], [(top[0] + k * unit * 0.05) / 2, (top[1] + neck[1]) / 2, top[2] - unit * 0.03], top], (t) => unit * 0.02 * (1.2 - t * 0.5), 6, { colour: () => s.base }); if (h > 0.2) eyes(m, [top], unit * 0.034, 0); }
    return { mesh: m, height: unit * 0.2 + r * 1.9, speed: unit * 0.05, stride: unit, herd: [2, 7] };
  },

  crab(s, random) {
    const unit = 0.35 + random() * 1.0, hip = unit * 0.42, big = random() < 0.5 ? -1 : 1;
    s.unit = unit;
    s.legs = 8;
    const legs = steps(3, (t) => leggedPair([unit * 0.42, 0, mix(-unit * 0.32, unit * 0.22, t)], unit * 0.62, hip, unit * 0.055, t * 0.75, 0, mix(-unit * 0.35, unit * 0.2, t)).map((l) => {
      const [upper, lower, toe] = l.parts, raise = hip * 0.45;
      return { ...l, parts: [limb(upper.a, [lower.a[0], lower.a[1] + raise, lower.a[2]], unit * 0.065, unit * 0.045), limb([lower.a[0], lower.a[1] + raise, lower.a[2]], toe.a, unit * 0.05, unit * 0.026)] };
    })).flat();
    const claws = both((k) => { const g = k === big ? 1.6 : 0.85, e = [k * unit * 0.72, hip + unit * 0.06, unit * 0.5], w = [k * unit * 0.45, hip + unit * 0.12, unit * 0.78]; return [limb([k * unit * 0.4, hip, unit * 0.25], e, unit * 0.075, unit * 0.075), limb(e, w, unit * 0.08 * g, unit * 0.095 * g), limb(w, [w[0] - k * unit * 0.2 * g, w[1] + unit * 0.13 * g, w[2] + unit * 0.24 * g], unit * 0.07 * g, unit * 0.015), limb(w, [w[0] - k * unit * 0.24 * g, w[1] - unit * 0.06 * g, w[2] + unit * 0.2 * g], unit * 0.055 * g, unit * 0.012)]; }).flat();
    const solid = bodyOf([limb([-unit * 0.22, hip + unit * 0.03, -unit * 0.05], [unit * 0.22, hip + unit * 0.03, -unit * 0.05], unit * 0.36, unit * 0.36, { tall: 0.62 }), ...claws, ...legs.flatMap((l) => l.parts)], unit * 0.05);
    const m = new MeshMaker(), paint = paintOf(s, hip * 1.3, hip * 0.6), seed = s.seed % 60;
    m.carve((x, y, z) => solid(x, y, z) + (noise((x * 9) / unit + seed, (y * 9) / unit, (z * 9) / unit) - 0.5) * unit * 0.025, [[-unit * 1.22, -0.04, -unit * 0.95], [unit * 1.22, hip + unit * 0.52, unit * 1.3]], unit * 0.037, { colour: (p, n) => mixRgb(paint(p, n), s.accent, 0.5 * smooth(0.3, 0.75, n[1]) * smooth(0.4, 0.6, fbm(p[0] * 5 / unit + seed, 0, p[2] * 5 / unit))), motion: gait(legs, {}, unit * 0.5) });
    for (const k of [-1, 1]) { const q = [k * unit * 0.14, hip + unit * 0.4, unit * 0.4]; m.tube([[k * unit * 0.12, hip + unit * 0.12, unit * 0.32], q], () => unit * 0.02, 6, { colour: () => s.base }); eyes(m, [q], unit * 0.042, 0); }
    return { mesh: m, height: hip + unit * 0.44, speed: unit * 0.8, stride: hip * 1.6, herd: [3, 10] };
  },

  tentacled(s, random) {
    const unit = 0.6 + random() * 1.6, arms = 6 + Math.floor(random() * 4), hip = unit * (0.6 + random() * 0.4), seed = s.seed % 91;
    s.unit = unit;
    s.legs = arms;
    const m = new MeshMaker(), tall = 0.9 + random() * 0.7, paint = paintOf(s, hip + unit * 0.6, hip * 0.6);
    m.carve(bodyOf([limb([0, hip + unit * 0.05, 0], [0, hip + unit * 0.08, 0], unit * 0.33), limb([0, hip + unit * 0.2, -unit * 0.06], [0, hip + unit * 0.42 * tall, -unit * 0.3], unit * 0.3, unit * 0.36)], unit * 0.2), [[-unit * 0.6, hip - unit * 0.42, -unit * 0.85], [unit * 0.6, hip + unit * (0.42 * tall + 0.5), unit * 0.5]], unit * 0.05, { colour: paint });
    for (let i = 0; i < arms; i++) {
      const a = ((i + 0.5) / arms) * TAU, d = [Math.cos(a), Math.sin(a)], reach = unit * (0.95 + random() * 0.5), curl = 0.5 + random() * 0.5;
      const path = (t) => { const q = unit * 0.18 + reach * t, y = t < 0.62 ? mix(hip, unit * 0.05, smooth(0, 0.62, t)) + unit * 0.22 * Math.sin((t / 0.62) * Math.PI) : unit * 0.05 + unit * 0.2 * curl * ((t - 0.62) / 0.38) ** 2, w = Math.sin(t * 5 + i) * unit * 0.1 * t; return [d[0] * q - d[1] * w, y, d[1] * q + d[0] * w]; };
      m.tube(steps(18, path), (t) => unit * 0.12 * (1 - t * 0.88), 9, { colour: (p, t) => mixRgb(paint(p, [0, 0.3, 0]), s.accent, smooth(0.55, 1, t) * 0.7), glow: s.glowing ? (_, t) => scale(s.accent, smooth(0.7, 1, t) * 0.8) : undefined, motion: (_, t) => [(i * 0.37) % 1, smooth(0.05, 0.6, t), 0, smooth(0.6, 1, t) * unit * 0.06] });
    }
    eyes(m, both((k) => [k * unit * 0.2, hip + unit * 0.2, unit * 0.25]), unit * 0.055, 0);
    return { mesh: m, height: hip + unit * (0.42 * tall + 0.34), speed: unit * 0.4, stride: hip, herd: [1, 5] };
  },

  puffball(s, random) {
    const unit = 0.25 + random() * 0.7, r = unit * 0.5, quills = 260;
    s.unit = unit;
    const m = new MeshMaker(), y = r * 0.95, paint = paintOf(s, y * 1.4, y * 0.5);
    const feet = leggedPair([r * 0.4, 0, r * 0.1], 0, r * 0.4, r * 0.18, 0, 0, 0);
    m.carve(bodyOf([limb([0, y, 0], [0, y, r * 0.15], r * 0.82), limb([0, y - r * 0.1, r * 0.7], [0, y - r * 0.18, r * 1.08], r * 0.3, r * 0.13), ...feet.flatMap((l) => l.parts)], r * 0.2), box(r * 1.2, y + r * 1.2, -r * 1.2, r * 1.5), r * 0.105, { colour: paint, motion: gait(feet, {}, unit) });
    for (let i = 0; i < quills; i++) {
      const u = 1 - (2 * (i + 0.5)) / quills, a = i * 2.39996, q = Math.sqrt(1 - u * u), n = [q * Math.cos(a), u, q * Math.sin(a)];
      if (n[2] > 0.72 || n[1] < -0.65) continue;
      const l = r * (0.42 + random() * 0.4), base = [n[0] * r * 0.76, y + n[1] * r * 0.76, n[2] * r * 0.76];
      m.tube([base, [base[0] + n[0] * l * 0.5, base[1] + n[1] * l * 0.5, base[2] + n[2] * l * 0.5 - l * 0.08], [base[0] + n[0] * l, base[1] + n[1] * l, base[2] + n[2] * l - l * 0.35]], (t) => r * 0.036 * (1 - t * 0.9), 4, { colour: (_, t) => mixRgb(scale(s.base, 0.55 + 0.5 * (i % 3) * 0.5), s.accent, t * t * 0.8), glow: s.glowing ? (_, t) => scale(s.accent, t ** 3 * 0.9) : undefined, motion: (_, t) => [a % 1, 0, 0, t * r * 0.05] });
    }
    eyes(m, both((k) => [k * r * 0.23, y + r * 0.06, r * 0.88]), r * 0.075, 0);
    return { mesh: m, height: y + r * 1.25, speed: unit * 0.9, stride: r * 1.6, herd: [3, 11] };
  },

  ray(s, random) {
    const unit = 1.0 + random() * 2.8, span = unit * (1.1 + random() * 0.4), long = unit * 0.95, seed = s.seed % 77;
    s.unit = unit;
    const m = new MeshMaker(), paint = hide(s, seed, unit * 0.1, -unit * 0.1);
    m.carve(bodyOf([limb([0, 0, -long * 0.6], [0, 0, long * 0.55], unit * 0.12, unit * 0.2, { tall: 0.55, wide: 1.5 }), limb([0, 0, -long * 0.6], [0, 0, -long * 1.2], unit * 0.1, unit * 0.03), ...both((k) => limb([k * unit * 0.2, -unit * 0.02, long * 0.6], [k * unit * 0.15, -unit * 0.08, long * 0.92], unit * 0.05, unit * 0.025))], unit * 0.1), [[-unit * 0.5, -unit * 0.26, -long * 1.35], [unit * 0.5, unit * 0.26, long * 1.05]], unit * 0.05, { colour: paint });
    for (const k of [-1, 1]) wing(m, s, steps(14, (t) => [k * (unit * 0.08 + span * t), unit * 0.04 * Math.sin(t * 2), long * (0.02 - 0.28 * t * t)]), (t) => long * 0.68 * (1 - t ** 1.7) ** 0.8 + 0.01, (p, t, e) => scale(mixRgb(paint(p, [0, 1, 0]), s.accent, 0.6 * smooth(0.5, 0.64, noise((p[0] * 4) / unit + seed, 0, (p[2] * 4) / unit)) + (e ? 0.25 : 0)), 1), unit * 0.012);
    const tail = unit * (1.4 + random() * 1.4);
    m.tube(steps(16, (t) => [0, 0, -long * 1.1 - tail * t]), (t) => unit * 0.032 * (1 - t * 0.85), 6, { colour: () => scale(s.base, 0.7), glow: s.glowing ? (_, t) => scale(s.accent, t ** 4) : undefined, motion: (_, t) => [t * -0.6, 0, 0, t * t * unit * 0.3] });
    eyes(m, both((k) => [k * unit * 0.26, unit * 0.08, long * 0.52]), unit * 0.03, 0);
    return { mesh: m, height: span * 2, speed: unit * 1.7, stride: unit * 5, herd: [2, 6], flies: [5, 22] };
  },

  moth(s, random) {
    const unit = 0.25 + random() * 0.8, span = unit * (0.95 + random() * 0.4), seed = s.seed % 67;
    s.unit = unit;
    const m = new MeshMaker();
    m.carve(bodyOf([limb([0, 0, -unit * 0.7], [0, 0, -unit * 0.05], unit * 0.07, unit * 0.13), limb([0, unit * 0.02, unit * 0.05], [0, unit * 0.02, unit * 0.2], unit * 0.16, unit * 0.13), limb([0, 0, unit * 0.36], [0, 0, unit * 0.42], unit * 0.1)], unit * 0.05), [[-unit * 0.3, -unit * 0.25, -unit * 0.85], [unit * 0.3, unit * 0.3, unit * 0.6]], unit * 0.035, { colour: (p) => scale(mixRgb(s.base, s.accent, Math.sin((p[2] * 26) / unit) > 0.3 && p[2] < 0 ? 0.5 : 0), 0.8 + 0.4 * noise((p[0] * 30) / unit, (p[1] * 30) / unit, (p[2] * 30) / unit)) });
    const spot = (t, e) => { const d = Math.hypot((t - 0.66) * 2.4, e * 0.7); return [smooth(0.32, 0.26, d), smooth(0.18, 0.13, d)]; };
    for (const k of [-1, 1]) for (const back of [0, 1]) {
      const path = steps(12, (t) => [k * (unit * 0.08 + span * (back ? 0.72 : 1) * t), unit * 0.02 * back, back ? unit * (-0.12 - 0.5 * t) : unit * (0.14 + 0.32 * t)]);
      wing(m, s, path, (t) => unit * (back ? 0.34 : 0.36) * Math.sin((t * 0.8 + 0.12) * Math.PI) ** 0.7 * (1 + 0.06 * Math.sin(t * 30)), (_, t, e) => { const [a, b] = spot(t, e); return mixRgb(mixRgb(mixRgb(s.base, s.accent, smooth(0.3, 0.9, noise(t * 6 + seed, e, back)) * 0.7), [0.72, 0.66, 0.5], a), [0.02, 0.018, 0.03], b); }, unit * 0.004);
    }
    eyes(m, both((k) => [k * unit * 0.085, unit * 0.03, unit * 0.45]), unit * 0.045, 0);
    for (const k of [-1, 1]) m.leaf(steps(6, (t) => [k * unit * (0.04 + 0.26 * t), unit * (0.07 + 0.2 * t), unit * (0.44 + 0.22 * t)]), (t) => unit * 0.05 * Math.sin((t * 0.9 + 0.08) * Math.PI), [0, 0.5, 1], 0.1, { colour: () => scale(s.accent, 0.9) });
    return { mesh: m, height: span * 2, speed: unit * 2.2, stride: unit * 3, herd: [4, 12], flies: [2, 8] };
  },
};
