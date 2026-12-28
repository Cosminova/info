import { clamp, fbm, limb, limbDistance, mix, mixRgb, noise, smooth } from './find-mesh.js';

/** What every kind of animal is put together from: hide, legs, eyes. */

export const scale = (c, k) => c.map((v) => v * k);
export const TAU = Math.PI * 2;
export const box = (x, top, back, front) => [[-x, -0.06, back], [x, top, front]];

/** Paint for a hide: dark above and pale below, with the species' markings. */
export function hide(s, seed, top, low) {
  const d = (x) => clamp(x, 0.012, 0.9);
  return (p, n) => {
    const [x, y, z] = p.map((v) => v / s.unit);
    let k = 1 - 0.22 * fbm(x * 9 + seed, y * 9, z * 9);
    if (s.pattern === 'stripes') k *= 1 - s.dark * smooth(0.52, 0.6, noise(z * 7 + seed, y * 1.3, 2) * 0.8 + 0.2 * noise(x * 6, y * 6, z * 6));
    if (s.pattern === 'spots') k *= 1 - s.dark * smooth(0.6, 0.68, noise(x * 10 + seed, y * 10, z * 10));
    if (s.pattern === 'patches') k *= 1 - s.dark * smooth(0.5, 0.56, fbm(x * 3 + seed, y * 3, z * 3));
    const under = smooth(0.25, -0.75, n[1]) * smooth(low, top, p[1]);
    const c = mixRgb(s.base, mixRgb(s.base, [0.62, 0.56, 0.46], 0.6), under * 0.7);
    // Darker down in the folds, where the sky does not reach.
    const shade = mix(0.55, 1, smooth(-1, 0.4, n[1]));
    return c.map((v) => d(v * k * shade));
  };
}

/**
 * Which leg a point belongs to, if any, for the walk.
 * @returns {[number, number, number, number]} step phase, swing, nod, sway
 */
export function gait(legs, field, unit) {
  return (p) => {
    let best = null, near = 1e9;
    for (const leg of legs) for (const part of leg.parts) {
      const d = limbDistance(part, ...p);
      if (d < near) { near = d; best = leg; }
    }
    const swing = best && near < unit * 0.12 ? smooth(best.hip, 0, p[1]) * smooth(unit * 0.12, 0, near) : 0;
    return [best?.phase ?? 0, swing, field.nod?.(p) ?? 0, field.sway?.(p) ?? 0];
  };
}

export function eyes(m, places, r, nod) {
  for (const p of places) m.ball(p, r, [0.012, 0.011, 0.014], [0, 0, nod, 0]);
}

export function leggedPair(at, reach, hip, thick, phase, bow, lean) {
  return [-1, 1].map((side) => {
    const top = [side * at[0], hip, at[2]];
    const knee = [side * (at[0] + reach * 0.35), hip * 0.52, at[2] + bow];
    const foot = [side * (at[0] + reach), 0.05 * hip, at[2] + lean];
    return {
      hip: hip * 0.92,
      phase: (phase + (side > 0 ? 0.5 : 0)) % 1,
      // Run together only a little below the hip: any more and the joints swell.
      parts: [limb(top, knee, thick * 1.15, thick * 0.66), limb(knee, foot, thick * 0.64, thick * 0.42, { k: thick * 0.25 }), limb(foot, [foot[0], thick * 0.34, foot[2] + thick * 0.7], thick * 0.48, thick * 0.4, { k: thick * 0.3 })],
    };
  });
}
