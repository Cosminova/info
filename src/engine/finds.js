import { Vector3 } from 'three';
import { hashName, rng } from './classify.js';
import { LANDING_SITES } from './craft-data.js';
import { describeSpecies, speciesOf } from './creatures.js';
import { clamp, mixRgb } from './find-mesh.js';

/**
 * What there is to find on the ground of a world, and where.
 *
 * On an invented world it is drawn from the world's name, so it is the same on
 * every visit; which of some thirty kinds of formation it has follows from what
 * the place is like. The Sun's own worlds get their real places instead.
 * Nothing is ever put on Earth.
 */

/** What a world is like, for deciding what belongs on it. */
function characterOf(spec) {
  const life = spec.life ?? spec.details?.life, t = spec.details?.temperatureK ?? spec.temperatureK ?? 250, air = spec.atmosphere?.density ?? 0;
  const molten = (spec.molten?.[0] ?? 0) > 0.15 || t > 900;
  return {
    t, air, molten,
    cold: t < 240, icy: t < 200, hot: t > 420,
    wet: (spec.oceanFraction ?? 0) > 0.02 && !molten,
    living: Boolean(life && life !== 'none' && air > 0),
    complex: air > 0 && (life === 'multicellular' || life === 'exotic'),
    small: spec.radiusKm < 3000,
  };
}

/**
 * Every kind of formation: how likely it is somewhere, what it is called, what
 * is said about it, and how solid it is to walk into.
 */
export const FORMATIONS = {
  crystal: { names: ['Crystal field', 'Crystal grove', 'Giant crystals'], text: 'Crystals grown slowly out of hot, mineral-heavy water, and left standing when the ground around them wore away.', odds: () => 1.1, many: [3, 9], spread: 26, gloss: 1, thin: 0.6 },
  arch: { names: ['Stone arch', 'Natural bridge'], text: 'What is left of a rock wall after the wind has eaten through the middle of it.', odds: (w) => 0.4 + w.air },
  spire: { names: ['Stone spires', 'Hoodoos'], text: 'Columns of soft rock, each kept from wearing away by a hard cap on top.', odds: (w) => 0.4 + w.air, many: [2, 6], spread: 34 },
  cave: { names: ['Glowing cave', 'Lava tube'], text: 'A tunnel left when a river of lava drained out of its own crust. Something on the walls gives off light. You can walk through it.', odds: () => 1 },
  bones: { names: ['Giant bones', 'Ribcage'], text: 'The skeleton of something much bigger than anything alive here now.', odds: (w) => (w.complex ? 1.6 : w.living ? 0.5 : 0.22) },
  skull: { names: ['Lone skull'], text: 'A skull with more eye sockets than seem necessary. The rest of it is nowhere near.', odds: (w) => (w.complex ? 1.2 : w.living ? 0.3 : 0.12), solid: true },
  wreck: { names: ['Crashed ship', 'Derelict'], text: 'A ship nobody has a record of, broken in half. One light is still blinking.', odds: () => 0.55 },
  probe: { names: ['Lost probe', 'Escape pod'], text: 'Someone sent this here, and nobody came back for it. Its beacon still works.', odds: () => 0.5, solid: true },
  vent: { names: ['Geyser', 'Steam vents', 'Geyser field'], text: 'Water boils underground until it bursts out, then the ground goes quiet while it fills up again.', odds: (w) => (w.molten ? 0.8 : 1.2), many: [2, 5], spread: 40, plume: true },
  columns: { names: ['Basalt columns', 'Stone causeway'], text: 'Lava that cooled evenly, and cracked into packed columns as it shrank.', odds: () => 1, solid: true },
  balanced: { names: ['Balancing rock', 'Stacked boulders'], text: 'It has stood like this for thousands of years, and looks as if it will fall over today.', odds: () => 1, many: [1, 3], spread: 40, solid: true },
  mushroom: { names: ['Mushroom rocks'], text: 'Blown sand stays close to the ground, so it only cuts away the bottom.', odds: (w) => w.air * 1.4, many: [2, 6], spread: 30, solid: true },
  blades: { names: ['Ice blades', 'Field of ice blades'], text: 'Old snow that turned straight to vapor in the sun, leaving blades that all lean the same way.', odds: (w) => (w.icy ? 1.8 : w.cold ? 1 : 0), many: [6, 14], spread: 34, gloss: 0.8, thin: 0.5 },
  terraces: { names: ['Terraced pools'], text: 'Mineral-rich water laid this down one thin sheet at a time, building a rim around every pool.', odds: (w) => (w.wet ? 1.3 : 0.3), many: [1, 3], spread: 40, gloss: 0.5 },
  sphere: { names: ['Stone spheres'], text: 'Round stones that grew underground, layer by layer around a pebble, until the softer rock washed away.', odds: () => 0.9, many: [5, 13], spread: 24, solid: true },
  geode: { names: ['Broken geode', 'Split geodes'], text: 'Plain stone outside, crystal inside. This one has cracked open.', odds: () => 0.9, many: [1, 4], spread: 18, solid: true, gloss: 0.6 },
  wave: { names: ['Stone wave'], text: 'A cliff worn into the shape of a breaking wave, striped where water ran down it.', odds: (w) => 0.3 + w.air * 0.8 },
  needles: { names: ['Stone forest', 'Needle forest'], text: 'Rain dissolved the rock along its cracks and left a maze of knife edges.', odds: (w) => (w.wet ? 1.3 : 0.45), many: [3, 8], spread: 34 },
  glass: { names: ['Glass spires', 'Obsidian shards'], text: 'Lava that froze too fast to form crystals. It is volcanic glass, and the edges are sharper than steel.', odds: (w) => (w.molten ? 2 : w.hot ? 1.1 : 0.5), many: [3, 9], spread: 26, gloss: 1.6 },
  forest: { names: ['Petrified forest', 'Stone logs'], text: 'Trees that were buried whole and turned to stone, one grain at a time.', odds: (w) => (w.living ? 1.3 : 0.12), many: [2, 5], spread: 36 },
  shell: { names: ['Giant shell', 'Shell bed'], text: 'The coiled shell of something that lived here when this was the bottom of a sea.', odds: (w) => (w.living ? 1.1 : w.wet ? 0.35 : 0.08), many: [1, 4], spread: 20, solid: true },
  eggs: { names: ['Nest of eggs'], text: 'Eggs as tall as a person, in a ring of stones. Some have hatched. It may be best not to stay.', odds: (w) => (w.complex ? 1.1 : 0.03), many: [1, 3], spread: 24 },
  holed: { names: ['Honeycomb rock', 'Hollow rocks'], text: 'Salt crystals grew in the pores of this rock and pried it apart, leaving holes.', odds: () => 0.8, many: [1, 4], spread: 32, solid: true },
  tufa: { names: ['Mineral towers'], text: 'Built up on the floor of a lake, where springs bubbled out of the mud. The lake has gone.', odds: (w) => (w.wet ? 1.2 : 0.5), many: [3, 7], spread: 28, solid: true },
  fulgurite: { names: ['Lightning glass'], text: 'Lightning struck the sand here and melted a path through it. The wind has since dug the glass out.', odds: (w) => w.air * 0.8, many: [3, 8], spread: 18, gloss: 0.7 },
  meteorite: { names: ['Fresh meteorite'], text: 'It landed recently enough that the inside is still glowing through the cracks.', odds: (w) => (w.air < 0.2 ? 1.1 : 0.55) },
  ring: { names: ['Stone ring', 'Standing stones'], text: 'Frost pushes stones out of the ground and sorts them into rings. That is probably all this is.', odds: (w) => (w.cold ? 0.9 : 0.45) },
  dome: { names: ['Peeling dome'], text: 'Rock that formed deep down and is shedding its skin in sheets now that the weight is off.', odds: () => 0.7, solid: true },
  spatter: { names: ['Lava chimney', 'Spatter cones'], text: 'Blobs of lava thrown out of a vent landed on each other and stuck. The throat is still molten.', odds: (w) => (w.molten ? 2.4 : w.hot ? 0.9 : 0.3), many: [2, 5], spread: 32, solid: true },
};

const pick = (random, list) => list[Math.floor(random() * list.length)];
const GLOWS = [[0.16, 0.75, 0.7], [0.35, 0.4, 1], [0.75, 0.3, 0.85], [0.25, 0.8, 0.35], [1, 0.55, 0.15], [0.95, 0.25, 0.35], [0.2, 0.6, 1]];

/** The colour of the ground, so rock looks as if it came out of it. */
function rockOf(spec) {
  const [base = [0.3, 0.26, 0.22], , high = base] = spec.palette ?? [];
  return mixRgb(base, high, 0.55).map((v) => clamp(v * 0.9, 0.035, 0.62));
}

/** The model for one formation, in the colours of its world. */
export function orderFor(shape, seed, spec, random) {
  const rock = rockOf(spec), tint = pick(random, GLOWS), own = mixRgb(rock, pick(random, [[0.45, 0.22, 0.12], [0.5, 0.45, 0.36], [0.2, 0.2, 0.22], rock, rock]), 0.35);
  const colours = shape === 'crystal' || shape === 'vent' ? [shape === 'vent' ? mixRgb([0.75, 0.55, 0.25], own, 0.4) : tint] : ['bones', 'wreck', 'skull', 'probe'].includes(shape) ? [] : [own, tint];
  return { shape, seed, colours: colours.map((c) => c.map((v) => Math.round(v * 1000) / 1000)) };
}

function choose(random, spec, count, not = []) {
  const world = characterOf(spec);
  const bag = Object.entries(FORMATIONS).filter(([k]) => !not.includes(k)).map(([kind, f]) => ({ kind, w: f.odds(world) })).filter((x) => x.w > 0);
  const out = [];
  while (out.length < count && bag.length) {
    let at = random() * bag.reduce((n, x) => n + x.w, 0), i = 0;
    while (i < bag.length - 1 && (at -= bag[i].w) > 0) i++;
    out.push(bag.splice(i, 1)[0].kind);
  }
  return out;
}

/** A formation as a place: how many of it there are, how far apart, and what it is called. */
function formation(kind, seed, spec) {
  const random = rng(seed), f = FORMATIONS[kind];
  const count = f.many ? f.many[0] + Math.floor(random() * (f.many[1] - f.many[0] + 1)) : 1;
  const names = kind === 'probe' ? [] : f.names;
  const orders = Array.from({ length: Math.min(count, 1 + Math.floor(random() * 3)) }, () => orderFor(kind, 1 + Math.floor(random() * 2147483000), spec, random));
  // One place is one colour, however many models it took to fill.
  for (const o of orders) o.colours = orders[0].colours;
  return { sort: 'formation', kind, name: names.length ? pick(random, names) : 'Lost probe', text: f.text, orders, count, spread: count > 1 ? f.spread : 0, solid: Boolean(f.solid), gloss: f.gloss ?? 0, thin: f.thin ?? 0, plume: f.plume ? { heightM: 18 + random() * 45, tint: [0.9, 0.93, 0.96] } : null, seed };
}

function herdOf(species, seed) {
  const random = rng(seed);
  const plant = species.group !== 'Animal';
  return { sort: 'life', kind: species.kind, name: species.name, species, text: '', orders: [{ species }], count: plant ? 14 + Math.floor(random() * 26) : 0, spread: plant ? 42 : 34, seed };
}

export function speciesList(spec) {
  const s = speciesOf(spec);
  return [...s.animals, ...s.plants, ...s.mats];
}

/** Real places on the Sun's own worlds: latitude and east longitude, and what is there. */
const REAL = {
  moon: [
    ['Tycho', -43.31, -11.36, 'A crater 85 km across and only about 108 million years old, with rays that cross half the Moon.'],
    ['Copernicus', 9.62, -20.08, 'A 93 km crater with stepped walls and three mountains in the middle.'],
    ['Shackleton rim', -89.4, 20, 'The south pole. The floor of this crater has not seen sunlight for billions of years, and may hold ice.'],
    ['Hadley Rille', 26.1, 3.6, 'A channel cut by flowing lava, more than a kilometer wide. Apollo 15 parked beside it.'],
    ['Montes Apenninus', 19.9, 0.03, 'Mountains thrown up in one go by the impact that made Mare Imbrium.'],
    ['Reiner Gamma', 7.5, -59, 'A bright swirl painted on flat ground, under a small magnetic field of its own.'],
  ],
  mars: [
    ['Olympus Mons', 18.65, -133.8, 'The tallest volcano known, about 22 km high. Its slopes are so gentle you would not see the top from here.'],
    ['Valles Marineris', -13.9, -59.2, 'A canyon as long as the United States is wide, and up to 7 km deep.'],
    ['Gale crater', -5.4, 137.8, 'Curiosity has been climbing the mountain in this crater since 2012. There was once a lake here.'],
    ['Jezero crater', 18.44, 77.45, 'An old river delta, where Perseverance is collecting rocks that may hold signs of life.'],
    ['Hellas Planitia', -42.4, 70.5, 'The deepest place on Mars, more than 7 km below the average.'],
    ['North polar cap', 87, 10, 'Water ice up to 3 km thick, dusted with frozen carbon dioxide each winter.'],
    ['Cydonia', 40.75, -9.46, 'The hill that looked like a face in 1976. In sharper pictures it is a hill.'],
  ],
  mercury: [
    ['Caloris Basin', 30.5, 170.2, 'One of the biggest impact scars in the Solar System, 1,550 km across.'],
    ['Kuiper', -11.3, -31.1, 'A bright young crater with rays, on top of an older one.'],
    ['Discovery Rupes', -56.3, -38.3, 'A cliff 650 km long, formed as the whole planet cooled and shrank.'],
  ],
  venus: [
    ['Maxwell Montes', 65.2, 3.3, 'Mountains 11 km high, with a frost of metal on top.'],
    ['Aphrodite Terra', -5.8, 104.8, 'Highlands the size of Africa.'],
    ['Maat Mons', 0.5, 194.6, 'A volcano 8 km high that changed shape between two radar pictures in 1991, so it was probably erupting.'],
  ],
  io: [
    ['Loki Patera', 13, -51.2, 'The most powerful volcano known: a lake of lava 200 km across.'],
    ['Pele', -18.7, -105.3, 'Its plume has been seen reaching 300 km up.', { heightM: 2600, tint: [0.75, 0.72, 0.6] }],
    ['Tvashtar', 62.8, -123.5, 'New Horizons filmed this one erupting on its way past.', { heightM: 2200, tint: [0.7, 0.72, 0.8] }],
  ],
  europa: [
    ['Conamara Chaos', 9.7, -272.7 + 360, 'Ice that has broken up, drifted and frozen again, over a hidden ocean.'],
    ['Pwyll', -25.2, -271.4 + 360, 'One of the youngest craters on Europa, with bright rays of clean ice.'],
  ],
  ganymede: [['Galileo Regio', 35, -137.6, 'The oldest, darkest ground on the largest moon of all.']],
  callisto: [['Valhalla', 14.7, -56, 'A bullseye of rings 3,800 km across, from a single impact.']],
  enceladus: [
    ['Damascus Sulcus', -79.5, 290 - 360, 'A crack 130 km long that sprays seawater into space.', { heightM: 3200, tint: [0.92, 0.96, 1] }],
    ['Baghdad Sulcus', -86.5, 40, 'The most active crack of the four. Its spray made one of Saturn\u2019s rings.', { heightM: 4200, tint: [0.92, 0.96, 1] }],
    ['Alexandria Sulcus', -75, 145, 'Ice falls back here as snow finer than any on Earth.', { heightM: 2400, tint: [0.92, 0.96, 1] }],
  ],
  mimas: [['Herschel', 1.4, -111.8, 'A crater a third as wide as the moon it is on.']],
  iapetus: [['Equatorial ridge', 0, 170, 'A wall of mountains up to 20 km high that runs along the equator. Nobody is sure why.']],
  titan: [
    ['Huygens landing site', -10.57, 167.55, 'The only landing ever made in the outer Solar System, on 14 January 2005.'],
    ['Kraken Mare', 68, 50, 'A sea of liquid methane larger than the Caspian.'],
  ],
  triton: [
    ['Hili plume', -57, 28, 'Nitrogen gas bursting out from under clear ice and rising 8 km.', { heightM: 3600, tint: [0.22, 0.2, 0.2] }],
    ['Cantaloupe terrain', 10, 20, 'Ground that looks like the skin of a melon, and is found nowhere else.'],
  ],
  pluto: [
    ['Sputnik Planitia', 25, 175, 'A glacier of frozen nitrogen that churns so slowly it takes half a million years to turn over.'],
    ['Wright Mons', -21.4, 173.3, 'A mountain 4 km high with a hole in the top: probably a volcano of ice.'],
    ['Tartarus Dorsa', 12, 230, 'Blades of methane ice as tall as skyscrapers.'],
  ],
  charon: [['Mordor Macula', 81, 0, 'A red stain at the pole, made of gas that escaped from Pluto.']],
  ceres: [
    ['Occator', 19.82, 239.3, 'The bright spots in this crater are salt, left behind by water that came up from below.'],
    ['Ahuna Mons', -10.5, 316.2, 'A lone mountain 4 km high, built by salty mud.'],
  ],
  vesta: [['Rheasilvia', -75, 301, 'A crater nearly as wide as Vesta, with a central peak that rivals Olympus Mons.']],
};

/** Rock and ice that is really found on these worlds, though not at these very spots. */
const NATURAL = {
  mars: ['columns', 'holed', 'dome', 'spire', 'balanced'], moon: ['balanced', 'dome'], mercury: ['balanced'], venus: ['columns', 'dome'],
  io: ['spatter', 'columns', 'glass'], europa: ['blades'], callisto: ['spire'], ganymede: ['spire'], pluto: ['blades'], titan: ['sphere', 'terraces'], triton: ['blades'], enceladus: ['blades'],
};

/** Latitude and east longitude as a direction in a body's own frame. */
export function directionOf(latDeg, lonDeg, out = new Vector3()) {
  const lat = latDeg * Math.PI / 180, lon = lonDeg * Math.PI / 180;
  return out.set(-Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon));
}

function realPlaces(spec) {
  const places = (REAL[spec.key] ?? []).map(([name, lat, lon, text, plume]) => ({
    sort: 'place', kind: plume ? 'plume' : 'landmark', name, text, dir: directionOf(lat, lon), orders: [], count: 0, spread: 0, plume: plume ? { ...plume, steady: true } : null,
  }));
  const landings = LANDING_SITES.filter((s) => s.body === spec.key && s.name !== 'Huygens').map((s) => ({
    sort: 'place', kind: 'landing', name: `${s.name} landing site`, text: [s.date && `Landed ${s.date}.`, s.note].filter(Boolean).join(' '), dir: directionOf(s.latDeg, s.lonDeg), orders: [], count: 0, spread: 0, plume: null, near: 0.03,
  }));
  const seen = new Set(places.map((p) => p.name));
  return [...places, ...landings.filter((l) => !seen.has(l.name))];
}

/**
 * Everything there is to find on a world.
 *
 * `groundAt(dirs)` gives heights in km; it is asked so that nothing ends up
 * under water or on the side of a cliff.
 */
export function findsOf(spec, { groundAt, seaKm = null, real = false }) {
  if (spec.key === 'earth' || spec.gaseous) return { sites: [], species: [] };
  const seed = hashName(`${spec.name}:finds-v1`), random = rng(seed);
  const species = real ? [] : speciesList(spec);
  const wanted = [];
  if (real) {
    for (const kind of NATURAL[spec.key] ?? []) wanted.push({ ...formation(kind, 1 + Math.floor(random() * 2147483000), spec), natural: true });
  } else {
    for (const s of species) wanted.push(herdOf(s, 1 + Math.floor(random() * 2147483000)));
    const small = spec.radiusKm < 1200;
    for (const kind of choose(random, spec, (small ? 5 : 8) + Math.floor(random() * 5))) wanted.push(formation(kind, 1 + Math.floor(random() * 2147483000), spec));
  }
  const spots = dryLevelSpots(random, spec.radiusKm, wanted.length, groundAt, seaKm);
  const sites = wanted.slice(0, spots.length).map((w, i) => ({ ...w, dir: spots[i] }));
  const all = [...(real ? realPlaces(spec) : []), ...sites];
  all.forEach((s, i) => { s.id = `${s.sort}:${s.kind}:${s.species?.id ?? s.name}`; s.index = i; s.heading = random() * Math.PI * 2; });
  return { sites: all, species };
}

/** Points spread over a world that are above water and not on a slope. */
function dryLevelSpots(random, radiusKm, count, groundAt, seaKm) {
  if (!count) return [];
  const tries = Math.max(count * 5, 40), step = 0.035 / radiusKm;
  const dirs = [], centres = [], turn = random() * Math.PI * 2;
  for (let i = 0; i < tries; i++) {
    // Even over the sphere, then shaken, and kept off the poles.
    const y = (1 - (2 * i + 1) / tries) * 0.94 + (random() - 0.5) * 0.05, r = Math.sqrt(1 - y * y), a = turn + i * 2.399963 + (random() - 0.5) * 0.6;
    const c = new Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
    const e = new Vector3(-Math.sin(a), 0, Math.cos(a)), n = new Vector3().crossVectors(c, e);
    centres.push(c);
    dirs.push(c, c.clone().addScaledVector(e, step).normalize(), c.clone().addScaledVector(e, -step).normalize(), c.clone().addScaledVector(n, step).normalize(), c.clone().addScaledVector(n, -step).normalize());
  }
  const h = groundAt(dirs);
  const scored = centres.map((dir, i) => {
    const at = h.slice(i * 5, i * 5 + 5), low = Math.min(...at), high = Math.max(...at);
    return { dir, wet: seaKm !== null && low < seaKm + 0.004, slope: (high - low) / 0.07, order: random() };
  }).filter((s) => !s.wet && Number.isFinite(s.slope));
  // The levelest two thirds or so, in no particular order.
  scored.sort((a, b) => a.slope - b.slope);
  return scored.slice(0, Math.max(count, Math.ceil(scored.length * 0.65))).sort((a, b) => a.order - b.order).slice(0, count).map((s) => s.dir);
}

/**
 * What a patch of ground about half a kilometre across has on it, for coming
 * across things without having been told. Null for most patches of most worlds.
 */
export function wildOf(spec, species, cellKey) {
  const random = rng(hashName(`${spec.name}:wild-v1:${cellKey}`));
  const out = [], roll = random();
  if (species.length) {
    const animals = species.filter((s) => s.group === 'Animal'), still = species.filter((s) => s.group !== 'Animal');
    for (const s of still) if (random() < (s.group === 'Microbes' ? 0.45 : 0.62)) out.push(herdOf(s, 1 + Math.floor(random() * 2147483000)));
    if (animals.length && random() < 0.5) out.push(herdOf(pick(random, animals), 1 + Math.floor(random() * 2147483000)));
    if (roll < 0.22) out.push(formation(choose(random, spec, 1, ['wreck', 'cave', 'bones'])[0], 1 + Math.floor(random() * 2147483000), spec));
  } else if (roll < 0.3) out.push(formation(choose(random, spec, 1, ['wreck', 'cave', 'bones', 'eggs', 'probe'])[0], 1 + Math.floor(random() * 2147483000), spec));
  return out.map((s, i) => ({ ...s, wild: true, id: `${s.sort}:${s.kind}:${s.species?.id ?? s.name}`, wildId: `${cellKey}:${i}`, heading: random() * Math.PI * 2, off: [(random() - 0.5) * 0.36, (random() - 0.5) * 0.36] }));
}

export { describeSpecies };
