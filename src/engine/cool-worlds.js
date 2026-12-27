import { hashName, rng } from './classify.js';

/**
 * The faces of things too cool to be stars: brown dwarfs, and the planets that
 * go round nothing at all. Each is drawn once from its own name, so no two are
 * alike and each is the same on every visit.
 *
 * What they have in common is by temperature. The hot ones (L, above about
 * 1300 K) are wrapped in cloud of iron and sand, thick and torn. Around 1200 K
 * that cloud breaks and sinks, and the ones just cooler (T) are clear and
 * streaky, a deep magenta. The coldest (Y) have white cloud of salts and water
 * over an almost black deck.
 */

const between = (random, lo, hi) => lo + random() * (hi - lo);
const pick = (random, list) => list[Math.floor(random() * list.length)];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Deck, glow and cloud top, linear RGB. */
const HOT = [
  [[0.24, 0.03, 0.015], [2.1, 0.62, 0.2], [0.75, 0.3, 0.16]],
  [[0.16, 0.025, 0.03], [1.8, 0.42, 0.22], [0.6, 0.22, 0.2]],
  [[0.3, 0.07, 0.02], [2.0, 0.86, 0.34], [0.86, 0.46, 0.24]],
];
const CLEAR = [
  [[0.12, 0.012, 0.04], [1.25, 0.22, 0.42], [0.5, 0.14, 0.3]],
  [[0.08, 0.012, 0.06], [0.95, 0.24, 0.62], [0.4, 0.16, 0.42]],
  [[0.14, 0.02, 0.02], [1.35, 0.32, 0.3], [0.56, 0.2, 0.2]],
];
const COLD = [
  [[0.03, 0.02, 0.05], [0.42, 0.18, 0.46], [0.42, 0.38, 0.56]],
  [[0.02, 0.025, 0.05], [0.26, 0.24, 0.52], [0.4, 0.48, 0.62]],
  [[0.04, 0.02, 0.03], [0.5, 0.18, 0.28], [0.52, 0.42, 0.42]],
];
/** Lit by nothing but starlight and what is left of their own heat. */
const ADRIFT = [
  [[0.012, 0.022, 0.05], [0.1, 0.2, 0.38], [0.3, 0.42, 0.56]],
  [[0.01, 0.035, 0.04], [0.08, 0.3, 0.3], [0.32, 0.52, 0.5]],
  [[0.04, 0.02, 0.012], [0.4, 0.2, 0.09], [0.52, 0.4, 0.28]],
  [[0.03, 0.012, 0.045], [0.3, 0.12, 0.4], [0.46, 0.34, 0.56]],
  [[0.02, 0.02, 0.022], [0.2, 0.2, 0.22], [0.48, 0.48, 0.46]],
  [[0.045, 0.012, 0.014], [0.55, 0.12, 0.08], [0.5, 0.28, 0.24]],
];
const AURORAS = [[0.2, 1.0, 0.5], [0.9, 0.25, 0.75], [0.25, 0.65, 1.0], [0.95, 0.3, 0.25]];

const STYLES = {
  // belts, warp, cell size, cover, streak, contrast
  belted: (r) => [between(r, 9, 20), between(r, 0.02, 0.05), between(r, 4, 7), between(r, -0.1, 0.25), 3.6, 1],
  torn: (r) => [between(r, 4, 9), between(r, 0.08, 0.16), between(r, 3, 5), between(r, -0.3, 0.3), 2.2, 1.35],
  streaked: (r) => [between(r, 16, 34), between(r, 0.012, 0.03), between(r, 6, 10), between(r, 0, 0.4), 7, 0.75],
  mottled: (r) => [between(r, 1.5, 4), between(r, 0.1, 0.22), between(r, 6, 12), between(r, -0.2, 0.3), 1.15, 1.2],
  veiled: (r) => [between(r, 5, 10), between(r, 0.03, 0.07), between(r, 2.5, 4), between(r, -0.75, -0.4), 3, 0.5],
};

/** Oval storms, each a direction and a size; w is negative for a dark one. */
function storms(random, most) {
  const count = Math.floor(random() * (most + 1));
  return Array.from({ length: 4 }, (_, k) => {
    const lat = between(random, -0.75, 0.75);
    const lon = random() * Math.PI * 2;
    const size = between(random, 0.09, 0.3) * (k ? 0.65 : 1) * (random() < 0.4 ? -1 : 1);
    const c = Math.sqrt(1 - lat * lat);
    return [c * Math.cos(lon), lat, c * Math.sin(lon), k < count ? size : 0];
  });
}

export function coolLook(name, teff, radiusSol, rogue) {
  const random = rng(hashName(`${name}:cool-v1`));
  const icy = rogue && radiusSol < 0.03;
  const kind = rogue && teff < 1000 ? ADRIFT : teff > 1350 ? HOT : teff > 550 ? CLEAR : COLD;
  const style = icy ? 'frozen'
    : pick(random, kind === HOT ? ['belted', 'torn', 'torn', 'mottled', 'veiled'] : kind === CLEAR ? ['streaked', 'streaked', 'belted', 'torn'] : ['belted', 'veiled', 'streaked', 'mottled', 'torn']);
  const [a, b] = [pick(random, kind), pick(random, kind)];
  const blend = random();
  const [deck, glow, top] = a.map((c, i) => mix(c, b[i], blend));
  const power = kind === ADRIFT ? 0.75 : 1;
  return {
    belt: (STYLES[style] ?? STYLES.mottled)(random),
    deck, top,
    hot: glow.map((v) => v * power),
    storms: storms(random, style === 'mottled' ? 1 : 4),
    // A fast spin and a strong field: rogues glow at the poles, and some dwarfs.
    aurora: rogue || random() < 0.3 ? pick(random, AURORAS).map((v) => v * between(random, 0.35, 0.9)) : [0, 0, 0],
    tilt: [random() - 0.5, 1.6, random() - 0.5],
    ice: icy ? 1 : 0,
    glare: rogue ? 0.02 : 0.3 * Math.min(teff / 2300, 1) ** 1.6,
  };
}
