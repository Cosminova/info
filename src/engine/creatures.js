import { hashName, rng } from './classify.js';
import { MORE_ANIMALS } from './creature-kinds.js';
import { TAU, box, eyes, gait, hide, leggedPair, scale } from './creature-parts.js';
import { MeshMaker, bodyOf, clamp, fbm, limb, mix, mixRgb, noise, smooth } from './find-mesh.js';

/**
 * The living things of invented worlds.
 *
 * Every world with life has a handful of its own species, drawn from its name,
 * so they are the same on every visit. How they are built follows from where
 * they live: heavy worlds keep them low and thick-legged, light ones let them
 * stand tall, and thick air holds up things that float.
 */


const STARTS = ['v', 'th', 'k', 'or', 's', 'm', 'dr', 'el', 'n', 'gr', 'y', 'ph', 'z', 'ar', 'cal', 'br', 'l', 'os', 'q', 'tr', 'um', 'h', 'ish', 'r'];
const MIDDLES = ['a', 'e', 'o', 'i', 'u', 'ae', 'ia', 'ou', 'y', 'ei'];
const JOINS = ['l', 'r', 'n', 'm', 'ss', 'th', 'v', 'rr', 'k', 'd', 'lm', 'nd', 'sk', 'x', 'ph', 'rn'];
const ENDS = ['a', 'on', 'is', 'ex', 'ul', 'ith', 'or', 'en', 'ak', 'une', 'ar', 'ol', 'ine', 'ut'];
const pick = (random, list) => list[Math.floor(random() * list.length)];

function speciesName(random) {
  const word = pick(random, STARTS) + pick(random, MIDDLES) + pick(random, JOINS) + (random() < 0.4 ? pick(random, MIDDLES) + pick(random, JOINS) : '') + pick(random, ENDS);
  return word[0].toUpperCase() + word.slice(1);
}

/** @returns {{animals: object[], plants: object[], mats: object[]}} what lives on a world */
export function speciesOf(spec) {
  const life = spec.life ?? spec.details?.life;
  const none = { animals: [], plants: [], mats: [] };
  if (!life || life === 'none' || life === 'aerial' || spec.gaseous || !(spec.atmosphere?.density > 0)) return none;
  const random = rng(hashName(`${spec.name}:species-v1`));
  const gravity = clamp((spec.massEarth ?? (spec.radiusKm / 6371) ** 3) / (spec.radiusKm / 6371) ** 2, 0.2, 4);
  const air = spec.atmosphere?.density ?? 0;
  const tint = spec.groundLife?.tint ?? [0.12, 0.2, 0.08];
  const names = new Set();
  const named = (made, i, sort) => {
    let name = speciesName(random);
    while (names.has(name)) name = speciesName(random);
    names.add(name);
    return { ...made, name, id: `${sort}${i}`, seed: Math.floor(random() * 2147483646) + 1 };
  };
  if (life === 'unicellular') {
    return { ...none, mats: [named({ kind: 'mat', group: 'Microbes', tint: pick(random, [[0.5, 0.2, 0.05], [0.42, 0.36, 0.06], [0.1, 0.3, 0.2], [0.42, 0.1, 0.16]]), size: 0.5 + random() * 0.7 }, 0, 'm')] };
  }
  const exotic = life === 'exotic';
  // Walkers first and then whatever else the air allows, so that most worlds have some of each.
  const walkers = ['grazer', 'strider', 'hopper', 'longneck', 'sailback', 'shellback', 'antlered', 'tripod', 'beaked', 'mantis'];
  const creepers = ['crawler', 'serpent', 'snail', 'crab', 'tentacled', 'puffball'];
  const fliers = [...(air > 0.35 ? ['flyer', 'moth'] : []), ...(air > 0.8 || exotic ? ['floater', 'ray'] : [])];
  const animals = [];
  const take = (list) => {
    if (!list.length) return;
    const kind = list.splice(Math.floor(random() * list.length), 1)[0];
    animals.push(named({ kind, group: 'Animal', gravity, glowing: exotic || random() < 0.25, ...coat(random, tint, exotic) }, animals.length, 'a'));
  };
  for (const list of [walkers, creepers, walkers, fliers]) take(list);
  const more = 1 + Math.floor(random() * 4);
  for (let i = 0; i < more; i++) take(pick(random, [walkers, walkers, creepers, fliers]));
  const forms = ['umbrella', 'frond', 'bulb', 'fan', 'coil'];
  const plants = [];
  for (let i = 0; i < 4; i++) {
    const kind = forms.splice(Math.floor(random() * forms.length), 1)[0];
    plants.push(named({ kind, group: 'Plant', gravity, tint: tint.map((c) => clamp(c * (0.7 + random() * 0.8) + random() * 0.03)), glowing: exotic || random() < 0.2, accent: accent(random) }, i, 'p'));
  }
  return { animals, plants, mats: [] };
}

const accent = (random) => pick(random, [[0.75, 0.25, 0.08], [0.12, 0.5, 0.6], [0.7, 0.55, 0.1], [0.6, 0.12, 0.25], [0.35, 0.3, 0.75], [0.15, 0.6, 0.35]]);

/** Hide colours: earthy more often than not, since something has to not be seen. */
function coat(random, tint, exotic) {
  const earthy = [[0.34, 0.25, 0.17], [0.22, 0.19, 0.17], [0.46, 0.38, 0.27], [0.25, 0.28, 0.25], [0.4, 0.22, 0.14], [0.17, 0.2, 0.26], [0.5, 0.46, 0.4]];
  const base = mixRgb(pick(random, earthy), tint, random() * 0.3);
  return {
    base: exotic ? mixRgb(base, accent(random), 0.35) : base,
    pattern: pick(random, ['plain', 'stripes', 'spots', 'patches']),
    dark: 0.25 + random() * 0.4,
    accent: accent(random),
  };
}

const metres = (h) => (h < 1 ? `${Math.round(h * 100)} cm` : `${h.toFixed(1)} m`);

/** A line about a species, for its card. `height` is known once it has been built. */
export function describeSpecies(s, height) {
  const h = metres(height);
  switch (s.kind) {
    case 'grazer': return `A ${s.legs === 6 ? 'six' : 'four'}-legged grazer, ${h} tall. It moves in small herds.`;
    case 'strider': return `A stilt-legged browser, ${h} tall. It trails its feelers over the ground as it walks.`;
    case 'crawler': return `An armoured crawler with ${s.legs} legs, ${h} high.`;
    case 'hopper': return `A two-legged runner, ${h} tall, which balances on its tail.`;
    case 'flyer': return `A glider ${h} across. It rides the wind and hardly ever lands.`;
    case 'floater': return `A living balloon, ${h} from top to trailing tip. It drifts on the wind and feeds from the air.`;
    case 'longneck': return `A browser ${h} tall, most of it neck. It can see you coming from a long way off.`;
    case 'sailback': return `A low-slung walker, ${h} tall, which turns its sail to the light to warm up.`;
    case 'shellback': return `A slow walker under a domed shell, ${h} high. It is in no hurry.`;
    case 'antlered': return `A shy animal ${h} tall to the tips of its branching crown.`;
    case 'tripod': return `It stands ${h} tall on three legs, and is never seen to sit.`;
    case 'beaked': return `A two-legged wader, ${h} tall, that probes the ground with its beak.`;
    case 'mantis': return `An upright hunter of small things, ${h} tall, with folded arms.`;
    case 'serpent': return `A legless swimmer of loose ground, ${h} high where it arches.`;
    case 'snail': return `A shell ${h} high, carried about on one foot.`;
    case 'crab': return `A wide, flat scuttler ${h} high, with one claw bigger than the other.`;
    case 'tentacled': return `It walks on its arms, ${h} high, and tastes the ground as it goes.`;
    case 'puffball': return `A ball of quills ${h} high, on feet too small to see.`;
    case 'ray': return `A broad glider, ${h} across, that ripples from edge to edge.`;
    case 'moth': return `Four-winged and soft, ${h} across. It gathers near anything that glows.`;
    case 'umbrella': return `A shade tree, ${h} tall, that opens its canopy to the light.`;
    case 'frond': return `A ground plant with arching leaves, ${h} high.`;
    case 'bulb': return `Stalks ${h} high, each ending in a swollen pod of water.`;
    case 'fan': return `A fan ${h} high that turns its flat side to the wind.`;
    case 'coil': return `A spiral stem, ${h} high, that winds tighter in the dark.`;
    case 'mat': return `Living rock, ${h} high: layer upon layer of microbes, each growing on the dead ones below.`;
    default: return '';
  }
}

// ------------------------------------------------------------------ animals

const ANIMALS = {
  grazer(s, random) {
    const squat = clamp(s.gravity ** -0.4, 0.6, 1.5);
    const unit = 0.8 + random() * 1.5;
    s.unit = unit;
    s.legs = random() < 0.35 ? 6 : 4;
    const hip = unit * (0.75 + random() * 0.5) * squat, girth = unit * (0.27 + random() * 0.12), long = unit * (0.55 + random() * 0.45);
    const thick = unit * 0.1 * clamp(s.gravity ** 0.3, 0.8, 1.4);
    const rows = s.legs / 2;
    const legs = Array.from({ length: rows }, (_, i) => leggedPair([girth * 0.62, 0, mix(-long * 0.72, long * 0.72, i / (rows - 1))], girth * 0.16, hip, thick, i * (rows === 3 ? 0.33 : 0.25), i === 0 ? unit * 0.08 : -unit * 0.03, unit * 0.02)).flat();
    const neck = unit * (0.35 + random() * 0.75), rise = 0.25 + random() * 0.9;
    const hipY = hip + girth * 0.35;
    const a = [0, hipY + girth * 0.25, long * 0.9], b = [0, a[1] + Math.sin(rise) * neck, a[2] + Math.cos(rise) * neck];
    const head = [0, b[1] - unit * 0.1, b[2] + unit * (0.26 + random() * 0.12)];
    const flesh = [
      limb([0, hipY, -long * 0.8], [0, hipY + girth * 0.12, long * 0.75], girth, girth * 1.06, { wide: 0.86 }),
      limb([0, hipY - girth * 0.2, -long * 0.15], [0, hipY - girth * 0.2, long * 0.2], girth * 0.98, girth * 0.95),
      limb(a, b, girth * 0.55, unit * 0.12),
      limb(b, head, unit * 0.15, unit * 0.085),
      limb([0, hipY + girth * 0.2, -long * 0.95], [0, hipY - girth * 0.4, -long * 1.35 - unit * 0.25], girth * 0.3, unit * 0.03),
      ...legs.flatMap((l) => l.parts),
    ];
    if (random() < 0.5) flesh.push(limb([0, hipY + girth * 0.8, long * 0.35], [0, hipY + girth * 0.9, -long * 0.2], girth * 0.5, girth * 0.35));
    const m = new MeshMaker();
    const nod = (p) => smooth(a[2] - unit * 0.05, b[2], p[2]) * smooth(hip * 0.8, hipY, p[1]);
    const field = { nod, sway: (p) => smooth(-long * 0.95, -long * 1.5, p[2]) * unit * 0.3 };
    const top = Math.max(b[1], hipY + girth * 1.5) + unit * 0.3;
    m.carve(bodyOf(flesh, unit * 0.15), box(girth * 2.2, top, -long * 1.35 - unit * 0.45, head[2] + unit * 0.25), unit * 0.052, { colour: hide(s, s.seed % 97, hipY, hip * 0.6), motion: gait(legs, field, unit) });
    eyes(m, [-1, 1].map((k) => [k * unit * 0.125, b[1] + unit * 0.005, b[2] + unit * 0.07]), unit * 0.027, 1);
    const horn = random();
    if (horn < 0.65) {
      const reach = unit * (0.25 + random() * 0.5), out = random();
      for (const k of [-1, 1]) {
        m.tube(Array.from({ length: 9 }, (_, i) => {
          const t = i / 8;
          return [k * (unit * 0.07 + out * reach * Math.sin(t * 1.9)), b[1] + unit * 0.09 + reach * t * 0.8, b[2] - reach * (0.5 * t - t * t * 0.6)];
        }), (t) => unit * 0.034 * (1 - t * 0.92), 7, { colour: (_, t) => mixRgb([0.3, 0.26, 0.2], [0.62, 0.57, 0.47], t), motion: () => [0, 0, 1, 0] });
      }
    } else {
      // Plates down the back, which flush with colour.
      for (let i = 0; i < 9; i++) {
        const t = i / 8, z = mix(long * 0.75, -long * 0.8, t), h = unit * 0.3 * Math.sin((t * 0.85 + 0.12) * Math.PI);
        m.leaf([[0, hipY + girth * 0.85, z], [0, hipY + girth * 0.85 + h * 0.6, z - h * 0.2], [0, hipY + girth * 0.85 + h, z - h * 0.55]], (u) => unit * 0.11 * (1 - u * 0.8), [0, 0, 1], 0, { colour: (_, u) => mixRgb(s.base, s.accent, u), glow: s.glowing ? (_, u) => scale(s.accent, u * 0.7) : undefined });
      }
    }
    return { mesh: m, height: top - unit * 0.2, speed: unit * 0.45, stride: hip * 1.1, herd: [3, 8] };
  },

  strider(s, random) {
    const unit = 1.1 + random() * 1.1;
    s.unit = unit;
    const hip = unit * (3.1 + random() * 1.9) * clamp(s.gravity ** -0.5, 0.45, 1.5);
    const body = unit * 0.5;
    const legs = [leggedPair([body * 0.5, 0, body * 0.65], unit * 0.75, hip, unit * 0.115, 0, unit * 0.45, unit * 0.35), leggedPair([body * 0.5, 0, -body * 0.65], unit * 0.75, hip, unit * 0.115, 0.27, -unit * 0.45, -unit * 0.35)].flat();
    const m = new MeshMaker();
    const flesh = [limb([0, hip + body * 0.1, -body], [0, hip + body * 0.3, body], body * 0.62, body * 0.56, { wide: 1.1, tall: 0.75 }), limb([0, hip + body * 0.3, body * 1.2], [0, hip - body * 0.1, body * 2.1], body * 0.32, body * 0.2), ...legs.flatMap((l) => l.parts)];
    const cell = unit * 0.06;
    m.carve(bodyOf(flesh, unit * 0.12), box(body * 0.5 + unit * 1.05, hip + body * 1.2, -body * 2.4 - unit * 0.2, body * 2.6 + unit * 0.2), cell, { colour: hide(s, s.seed % 97, hip, hip * 0.7), motion: gait(legs, { nod: (p) => smooth(body, body * 2, p[2]) * smooth(hip * 0.75, hip * 0.9, p[1]) }, unit) });
    eyes(m, [-1, 1].flatMap((k) => [[k * body * 0.24, hip + body * 0.13, body * 1.85], [k * body * 0.19, hip + body * 0.02, body * 2.12]]), unit * 0.032, 1);
    for (let i = 0; i < 7; i++) {
      const x = (random() - 0.5) * body * 1.1, z = body * (0.3 + random() * 1.5), long = hip * (0.55 + random() * 0.35);
      m.tube(Array.from({ length: 10 }, (_, j) => { const t = j / 9; return [x + Math.sin(t * 3 + i) * unit * 0.08, hip - body * 0.2 - long * t, z + t * t * unit * 0.2]; }), (t) => unit * 0.028 * (1 - t * 0.7) + (t > 0.93 ? unit * 0.03 : 0), 5, { colour: (_, t) => mixRgb(s.base, s.accent, t), glow: s.glowing ? (_, t) => scale(s.accent, t ** 4 * 1.6) : undefined, motion: (_, t) => [i / 7, 0, 0, t * unit * 0.5] });
    }
    return { mesh: m, height: hip + body, speed: unit * 0.9, stride: hip * 0.75, herd: [1, 4] };
  },

  crawler(s, random) {
    const unit = 0.35 + random() * 1.1;
    s.unit = unit;
    const rows = 4 + Math.floor(random() * 3), hip = unit * 0.34, long = unit * (0.9 + random() * 0.5);
    s.legs = rows * 2;
    const legs = Array.from({ length: rows }, (_, i) => leggedPair([unit * 0.28, 0, mix(-long * 0.75, long * 0.75, i / (rows - 1))], unit * 0.42, hip, unit * 0.055, i * 0.22, 0, 0)).flat();
    const m = new MeshMaker();
    const shell = Array.from({ length: 7 }, (_, i) => {
      const t = i / 6, z = mix(-long, long * 0.9, t), r = unit * (0.24 + 0.17 * Math.sin((0.12 + t * 0.8) * Math.PI));
      return limb([0, hip + unit * 0.03, z - unit * 0.06], [0, hip + unit * 0.06, z + unit * 0.07], r, r * 0.88, { wide: 1.25, tall: 0.72, k: unit * 0.035 });
    });
    const flesh = [...legs.flatMap((l) => l.parts.map((p) => ({ ...p, k: unit * 0.06 }))), ...shell, limb([0, hip, long], [0, hip - unit * 0.06, long + unit * 0.24], unit * 0.2, unit * 0.13, { wide: 1.2 })];
    const paint = hide(s, s.seed % 97, hip * 1.4, hip * 0.4);
    m.carve(bodyOf(flesh, unit * 0.05), box(unit * 0.92, hip + unit * 0.5, -long - unit * 0.55, long + unit * 0.5), unit * 0.033, { colour: (p, n) => mixRgb(paint(p, n), s.accent, 0.35 * smooth(hip + unit * 0.2, hip + unit * 0.36, p[1])), motion: gait(legs, {}, unit * 0.6) });
    eyes(m, [-1, 1].flatMap((k) => [0, 1].map((i) => [k * unit * (0.09 + i * 0.07), hip + unit * (0.06 - i * 0.03), long + unit * (0.33 - i * 0.05)])), unit * 0.026, 0);
    for (const k of [-1, 1]) m.tube(Array.from({ length: 8 }, (_, i) => { const t = i / 7; return [k * unit * (0.06 + t * 0.3), hip + unit * (0.05 + 0.34 * Math.sin(t * 2.2)), long + unit * (0.25 + t * 0.55)]; }), (t) => unit * 0.016 * (1 - t * 0.7), 5, { colour: () => scale(s.base, 0.6), motion: (_, t) => [k * 0.2, 0, 0, t * unit * 0.12] });
    return { mesh: m, height: hip + unit * 0.42, speed: unit * 0.4, stride: hip * 1.5, herd: [3, 9] };
  },

  hopper(s, random) {
    const unit = 0.6 + random() * 0.9;
    s.unit = unit;
    const hip = unit * (0.85 + random() * 0.4) * clamp(s.gravity ** -0.35, 0.65, 1.4), girth = unit * 0.25;
    const legs = leggedPair([girth * 0.62, 0, 0], unit * 0.05, hip, unit * 0.115, 0, unit * 0.2, unit * 0.03);
    const chest = [0, hip + unit * 0.24, unit * 0.42], neck = [0, hip + unit * (0.62 + random() * 0.3), unit * 0.68], nose = [0, neck[1] - unit * 0.05, neck[2] + unit * 0.34];
    const flesh = [
      limb([0, hip + unit * 0.05, -unit * 0.12], chest, girth, girth * 0.82, { wide: 0.88 }), limb(chest, neck, girth * 0.56, unit * 0.1), limb(neck, nose, unit * 0.125, unit * 0.055),
      limb([0, hip + unit * 0.05, -unit * 0.25], [0, hip + unit * 0.02, -unit * 0.9], girth * 0.66, unit * 0.09), limb([0, hip + unit * 0.02, -unit * 0.9], [0, hip + unit * 0.16, -unit * 1.5], unit * 0.09, unit * 0.02),
      ...[-1, 1].map((k) => limb([k * girth * 0.7, chest[1] - unit * 0.06, chest[2] + unit * 0.05], [k * girth * 0.8, chest[1] - unit * 0.28, chest[2] + unit * 0.2], unit * 0.05, unit * 0.022)),
      ...legs.flatMap((l) => l.parts),
    ];
    const m = new MeshMaker();
    const field = { nod: (p) => smooth(chest[2], neck[2], p[2]) * smooth(hip, chest[1], p[1]), sway: (p) => smooth(-unit * 0.3, -unit * 1.5, p[2]) * unit * 0.5 };
    m.carve(bodyOf(flesh, unit * 0.12), box(girth * 2.2, neck[1] + unit * 0.25, -unit * 1.62, nose[2] + unit * 0.16), unit * 0.042, { colour: hide(s, s.seed % 97, hip * 1.2, hip * 0.7), motion: gait(legs, field, unit) });
    eyes(m, [-1, 1].map((k) => [k * unit * 0.1, neck[1] + unit * 0.035, neck[2] + unit * 0.07]), unit * 0.03, 1);
    for (let i = 0; i < 6; i++) {
      const t = i / 5, z = neck[2] - unit * (0.02 + t * 0.12), long = unit * (0.42 - t * 0.12);
      m.leaf([[0, neck[1] + unit * 0.08 - t * unit * 0.05, z], [0, neck[1] + long * 0.6, z - long * 0.35], [0, neck[1] + long * 0.75, z - long * 0.95]], (u) => unit * 0.045 * (1 - u * 0.6), [1, 0, 0], 0.4, { colour: (_, u) => mixRgb(s.base, s.accent, 0.3 + u * 0.7), glow: s.glowing ? (_, u) => scale(s.accent, u * 0.8) : undefined, motion: (_, u) => [t, 0, 1, u * unit * 0.12] });
    }
    return { mesh: m, height: neck[1] + unit * 0.2, speed: unit * 1.5, stride: hip * 1.6, herd: [2, 7] };
  },

  flyer(s, random) {
    const unit = 0.7 + random() * 1.5;
    s.unit = unit;
    const m = new MeshMaker();
    const span = unit * (1.3 + random() * 0.7), chord = unit * (0.32 + random() * 0.2);
    m.carve(bodyOf([limb([0, 0, -unit * 0.45], [0, 0, unit * 0.4], unit * 0.1, unit * 0.17, { tall: 0.8 }), limb([0, 0, unit * 0.45], [0, -unit * 0.03, unit * 0.85], unit * 0.12, unit * 0.045), limb([0, 0, -unit * 0.5], [0, unit * 0.02, -unit * 1.5], unit * 0.06, unit * 0.012)], unit * 0.12), [[-unit * 0.35, -unit * 0.3, -unit * 1.62], [unit * 0.35, unit * 0.3, unit]], unit * 0.04, { colour: hide(s, s.seed % 97, 0.1, -0.1), motion: (p) => [0, 0, 0, smooth(-0.5 * unit, -1.5 * unit, p[2]) * 0.3 * unit] });
    for (const k of [-1, 1]) {
      const spine = Array.from({ length: 12 }, (_, i) => { const t = i / 11; return [k * (unit * 0.1 + span * t), unit * 0.05 * Math.sin(t * 2.4), unit * (0.16 + 0.22 * Math.sin(t * 2.2)) - span * 0.4 * t ** 2.4]; });
      // `nod` below minus one is a wing: how far out along it, and which side is told from x.
      for (const face of [1, -1]) m.leaf(spine.map((p) => [p[0], p[1] + face * 0.003, p[2]]), (t) => chord * (1 - t ** 3 * 0.94) * (0.85 + 0.15 * Math.sin(t * 22)), [0, 0, face], 0.1, { colour: (_, t, e) => mixRgb(scale(s.base, face > 0 ? 0.85 : 1.35), s.accent, smooth(0.55, 0.95, t) * 0.7 + (e === face * -1 ? 0.15 : 0)), glow: s.glowing ? (_, t) => scale(s.accent, smooth(0.7, 1, t) * 0.7) : undefined, motion: (_, t) => [0, 0, -1 - t, 0] });
    }
    eyes(m, [-1, 1].map((k) => [k * unit * 0.075, unit * 0.045, unit * 0.68]), unit * 0.02, 0);
    return { mesh: m, height: span * 2, speed: unit * 3.4, stride: unit * 5, herd: [3, 9], flies: [7, 24] };
  },

  floater(s, random) {
    const unit = 0.8 + random() * 2.0;
    s.unit = unit;
    const m = new MeshMaker();
    const ribs = 8 + Math.floor(random() * 6), tall = 0.8 + random() * 0.4;
    const pale = mixRgb(s.base, s.accent, 0.45);
    const bell = (x, y, z) => {
      const a = Math.atan2(z, x);
      const r = Math.hypot(x, z) * (1 + 0.045 * Math.cos(a * ribs));
      const outer = Math.hypot(r, y / tall) - unit;
      return Math.max(outer, -(Math.hypot(r, (y + unit * 0.45) / (tall * 0.75)) - unit * 0.72), -(y + unit * 0.55));
    };
    m.carve(bell, [[-unit * 1.12, -unit * 0.7, -unit * 1.12], [unit * 1.12, unit * tall * 1.1, unit * 1.12]], unit * 0.068, {
      colour: (p) => mixRgb(pale, mixRgb(s.base, [0.75, 0.7, 0.62], 0.5), 0.5 + 0.5 * Math.cos(Math.atan2(p[2], p[0]) * ribs)),
      glow: (p) => scale(s.accent, (s.glowing ? 0.4 : 0.1) * smooth(unit * 0.6, -unit * 0.5, p[1])),
      motion: (p) => [0, 0, 0, smooth(0, -unit * 0.5, p[1]) * 0.12 * unit],
    });
    const arms = 9 + Math.floor(random() * 8);
    let longest = 0;
    for (let i = 0; i < arms; i++) {
      const a = (i / arms) * TAU, r = unit * (i % 3 ? 0.74 : 0.25), long = unit * (1.5 + random() * 2.2);
      longest = Math.max(longest, long);
      m.tube(Array.from({ length: 13 }, (_, j) => { const t = j / 12; return [Math.cos(a) * r * (1 - t * 0.35) + Math.sin(t * 5 + i) * unit * 0.09 * t, -unit * 0.42 - long * t, Math.sin(a) * r * (1 - t * 0.35) + Math.cos(t * 4 + i * 2) * unit * 0.09 * t]; }), (t) => unit * (i % 3 ? 0.03 : 0.07) * (1 - t * 0.8), 5, { colour: (_, t) => mixRgb(pale, s.accent, t), glow: (_, t) => scale(s.accent, (s.glowing ? 0.9 : 0.12) * t), motion: (_, t) => [i / arms, 0, 0, 0.1 * unit + t * t * unit * 0.55] });
    }
    return { mesh: m, height: unit * (tall + 0.45) + longest, speed: unit * 0.28, stride: unit * 2, herd: [3, 8], flies: [longest * 0.8 + 2.5, longest + 11] };
  },
};


// ------------------------------------------------------------------- plants

const PLANTS = {
  umbrella(s, random) {
    const m = new MeshMaker();
    const high = (3.2 + random() * 5) * clamp(s.gravity ** -0.5, 0.5, 1.7), lean = (random() - 0.5) * 0.5;
    const bark = mixRgb(s.tint, [0.22, 0.17, 0.12], 0.75);
    const trunk = (t) => [lean * high * t * t * 0.4, high * t, Math.sin(t * 3) * 0.05 * high];
    m.tube(Array.from({ length: 10 }, (_, i) => trunk(i / 9)), (t) => high * (0.045 - 0.026 * t + 0.035 * Math.exp(-t * 14)), 9, { colour: (p) => scale(bark, 0.75 + 0.5 * noise(p[0] * 9, p[1] * 2, p[2] * 9)), motion: (_, t) => [0, 0, 0, t * t * 0.12] });
    const tiers = 1 + Math.floor(random() * 3), blades = 9 + Math.floor(random() * 5);
    for (let k = 0; k < tiers; k++) {
      const top = trunk(1 - k * 0.2), reach = high * (0.33 + k * 0.09) * (0.8 + random() * 0.3);
      for (let i = 0; i < blades; i++) {
        const a = (i / blades + k * 0.05) * TAU, dir = [Math.cos(a), Math.sin(a)];
        const spine = Array.from({ length: 7 }, (_, j) => { const t = j / 6; return [top[0] + dir[0] * reach * t, top[1] + reach * (0.24 * Math.sin(t * 2.3) - 0.2 * t * t), top[2] + dir[1] * reach * t]; });
        m.leaf(spine, (t) => reach * 0.29 * Math.sin(Math.min(t * 1.25 + 0.06, 1) * Math.PI * 0.62) * (t > 0.99 ? 0.45 : 1), [-dir[1], 0, dir[0]], -0.16, { colour: (_, t, e) => scale(mixRgb(s.tint, s.accent, smooth(0.75, 1, t) * 0.25), (e === 0 ? 0.75 : 1.05) * (0.9 + random() * 0.2)), glow: s.glowing ? (_, t) => scale(s.accent, smooth(0.6, 1, t) * 0.35) : undefined, motion: (_, t) => [i / blades, 0, 0, 0.12 + t * t * 0.3] });
      }
    }
    return { mesh: m, height: high * 1.05, spread: 0.16 };
  },

  frond(s, random) {
    const m = new MeshMaker();
    const leaves = 11 + Math.floor(random() * 9), long = (0.6 + random() * 1.0) * clamp(s.gravity ** -0.3, 0.7, 1.3);
    let high = 0;
    for (let i = 0; i < leaves; i++) {
      const a = i * 2.39996, up = mix(1.3, 0.35, i / leaves), dir = [Math.cos(a), Math.sin(a)], l = long * (0.75 + random() * 0.4);
      const spine = Array.from({ length: 8 }, (_, j) => { const t = j / 7; return [dir[0] * l * t * Math.cos(up * (1 - t * 0.6)), l * (Math.sin(up) * t * 1.15 - 0.55 * t * t * t) + 0.02, dir[1] * l * t * Math.cos(up * (1 - t * 0.6))]; });
      high = Math.max(high, ...spine.map((p) => p[1]));
      const tone = 0.7 + random() * 0.5;
      m.leaf(spine, (t) => l * 0.075 * Math.sin(Math.min(t * 0.93 + 0.09, 1) * Math.PI) ** 0.7 + 0.004, [-dir[1], 0, dir[0]], 0.4, { colour: (_, t, e) => scale(mixRgb(scale(s.tint, 0.55), mixRgb(s.tint, s.accent, 0.2), t), tone * (e ? 1.1 : 0.7)), motion: (_, t) => [i / leaves, 0, 0, t * t * 0.14] });
    }
    return { mesh: m, height: high, spread: 0.55 };
  },

  bulb(s, random) {
    const m = new MeshMaker();
    const stalks = 4 + Math.floor(random() * 6);
    let high = 0;
    for (let i = 0; i < stalks; i++) {
      const a = random() * TAU, h = (0.6 + random() * 1.7) * clamp(s.gravity ** -0.4, 0.6, 1.5), out = 0.12 + random() * 0.5, r = 0.09 + random() * 0.13;
      high = Math.max(high, h + r * 2);
      const tip = [Math.cos(a) * out, h, Math.sin(a) * out];
      m.tube(Array.from({ length: 8 }, (_, j) => { const t = j / 7; return [tip[0] * t ** 0.6, h * t, tip[2] * t ** 0.6]; }), (t) => 0.034 - 0.018 * t, 7, { colour: (_, t) => mixRgb(scale(s.tint, 0.6), s.tint, t), motion: (_, t) => [i / stalks, 0, 0, t * t * 0.14] });
      const pod = Array.from({ length: 12 }, (_, j) => [tip[0], h + r * 2.3 * (j / 11), tip[2]]);
      m.tube(pod, (t) => r * Math.sqrt(Math.max(Math.sin((t * 0.94 + 0.03) * Math.PI), 0)) * (1 - 0.3 * t), 12, { colour: (_, t) => mixRgb(s.tint, s.accent, smooth(0.15, 0.8, t)), glow: (_, t) => scale(s.accent, (s.glowing ? 0.8 : 0.05) * smooth(0.1, 0.7, t)), motion: () => [i / stalks, 0, 0, 0.14] });
    }
    return { mesh: m, height: high, spread: 0.4 };
  },

  fan(s, random) {
    const m = new MeshMaker();
    const high = (1.1 + random() * 1.9) * clamp(s.gravity ** -0.4, 0.6, 1.4);
    const colour = (_, t) => mixRgb(scale(s.tint, 0.6), mixRgb(s.tint, s.accent, 0.5), t);
    const grow = (p, a, long, thick, depth, from) => {
      const q = [p[0] + Math.sin(a) * long, p[1] + Math.cos(a) * long, p[2] + (random() - 0.5) * long * 0.3];
      const to = Math.min(from + long / high, 1);
      m.tube([p, [(p[0] + q[0]) / 2 + Math.cos(a) * long * 0.05, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], q], (t) => thick * (1 - t * 0.35), depth > 2 ? 6 : 4, {
        colour: (_, t) => colour(0, mix(from, to, t)), glow: s.glowing ? (_, t) => scale(s.accent, mix(from, to, t) ** 3 * 0.8) : undefined, motion: (_, t) => [0.2, 0, 0, mix(from, to, t) ** 2 * 0.18],
      });
      if (depth) for (const k of [-1, 1]) grow(q, a + k * (0.26 + random() * 0.24), long * (0.72 + random() * 0.14), thick * 0.65, depth - 1, to);
    };
    for (const a of [-0.45, 0, 0.45]) grow([a * 0.1, -0.05, 0], a, high * 0.3, high * 0.026, 4, 0);
    return { mesh: m, height: high * 1.05, spread: 0.3 };
  },

  coil(s, random) {
    const m = new MeshMaker();
    const high = (1.2 + random() * 2.6) * clamp(s.gravity ** -0.45, 0.55, 1.5), turns = 1.6 + random() * 1.6;
    const path = (t) => { const a = t * turns * TAU, r = high * 0.13 * (1 - t) ** 0.7 + 0.02; return [Math.cos(a) * r, high * t ** 0.85, Math.sin(a) * r]; };
    m.tube(Array.from({ length: 40 }, (_, i) => path(i / 39)), (t) => high * 0.03 * (1 - t * 0.75), 8, { colour: (_, t) => mixRgb(scale(s.tint, 0.55), s.accent, t * 0.6), glow: (_, t) => scale(s.accent, (s.glowing ? 1 : 0.03) * smooth(0.55, 1, t)), motion: (_, t) => [0, 0, 0, t * t * 0.2] });
    for (let i = 0; i < 16; i++) {
      const t = 0.1 + (i / 16) * 0.82, p = path(t), l = high * 0.2 * (1 - t * 0.6), a = t * turns * TAU, d = [Math.cos(a), Math.sin(a)];
      m.leaf([p, [p[0] + d[0] * l * 0.55, p[1] + l * 0.24, p[2] + d[1] * l * 0.55], [p[0] + d[0] * l, p[1] + l * 0.08, p[2] + d[1] * l]], (u) => l * 0.23 * (u < 0.1 ? 0.3 : 1 - u * 0.75), [-d[1], 0, d[0]], 0.3, { colour: (_, u) => mixRgb(s.tint, scale(s.tint, 1.4), u), motion: (_, u) => [t, 0, 0, t * t * 0.2 + u * 0.06] });
    }
    return { mesh: m, height: high, spread: 0.26 };
  },

  mat(s, random) {
    const m = new MeshMaker();
    const seed = random() * 90, r = s.size, high = r * (0.55 + random() * 0.5);
    const field = (x, y, z) => {
      const a = Math.hypot(x, z) / r, layer = 0.09 * noise(seed, (y / high) * 13, 0);
      return (Math.hypot(a * (1 + layer), Math.max(y, 0) / high) - 1 + (fbm(x * 3 + seed, y * 3, z * 3) - 0.5) * 0.36) * r * 0.6;
    };
    m.carve(field, [[-r * 1.4, -0.12, -r * 1.4], [r * 1.4, high * 1.45, r * 1.4]], r * 0.075, { colour: (p) => scale(mixRgb([0.3, 0.26, 0.21], s.tint, smooth(high * 0.25, high * 0.95, p[1])), 0.6 + 0.7 * noise(seed, (p[1] / high) * 13, 0)) });
    return { mesh: m, height: high, spread: 0.7 };
  },
};

/** Builds one species. Slow enough to be done off the main thread. */
export function buildSpecies(s) {
  const own = { ...s };
  const made = (ANIMALS[s.kind] ?? MORE_ANIMALS[s.kind] ?? PLANTS[s.kind])(own, rng(s.seed));
  const { mesh, ...rest } = made;
  return { geometry: mesh.build(), figures: { ...rest, unit: own.unit ?? made.height, text: describeSpecies(own, made.height) } };
}
