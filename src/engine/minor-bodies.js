import { hashName, rng } from './classify.js';
import { minorPosition, prepareOrbit } from './minor-orbit.js';

/**
 * Asteroids, comets, and the small worlds past Neptune.
 *
 * Seven thousand of them, so none is made until it is wanted: a row of the
 * catalogue becomes a body, with a shape and a surface, when something asks to
 * look at it. Sizes, spins and shapes are measured where they have been; the
 * colour comes from what each is made of, which its spectrum tells.
 */

const between = (random, lo, hi) => lo + random() * (hi - lo);
const shade = (rgb, k) => rgb.map((v) => Math.min(v * k, 1));

/** Four tones each, as planet.js takes them: ground, shadow, bright, fresh. */
const tones = (rgb, contrast = 1) => [rgb, shade(rgb, 1 - 0.32 * contrast), shade(rgb, 1 + 0.32 * contrast), shade(rgb, 1 + 0.75 * contrast)];

const MADE_OF = {
  carbon: { rgb: [0.17, 0.16, 0.155], label: 'Carbonaceous', albedo: 0.06 },
  organic: { rgb: [0.2, 0.145, 0.11], label: 'Organic-rich', albedo: 0.05 },
  stone: { rgb: [0.47, 0.39, 0.31], label: 'Stony', albedo: 0.22 },
  basalt: { rgb: [0.56, 0.5, 0.44], label: 'Basaltic', albedo: 0.35 },
  metal: { rgb: [0.44, 0.41, 0.385], label: 'Metal-rich', albedo: 0.15 },
  enstatite: { rgb: [0.72, 0.71, 0.68], label: 'Bright enstatite', albedo: 0.45 },
  nucleus: { rgb: [0.115, 0.1, 0.09], label: 'Dark ice and dust', albedo: 0.04 },
  greyIce: { rgb: [0.5, 0.5, 0.51], label: 'Icy', albedo: 0.12 },
  brightIce: { rgb: [0.86, 0.87, 0.88], label: 'Bright ice', albedo: 0.7 },
  redIce: { rgb: [0.55, 0.33, 0.22], label: 'Ice reddened by radiation', albedo: 0.12 },
};

function madeOf(row, comet, random) {
  if (comet) return 'nucleus';
  const letter = row.s?.[0];
  if (row.c === 'TNO' || row.c === 'CEN') return random() < 0.55 ? 'redIce' : 'greyIce';
  if (row.c === 'TJN') return letter === 'C' ? 'carbon' : 'organic';
  if (letter) {
    if ('CBFG'.includes(letter)) return 'carbon';
    if ('DPTZ'.includes(letter)) return 'organic';
    if (letter === 'V') return 'basalt';
    if (letter === 'E') return 'enstatite';
    if ('XM'.includes(letter)) return (row.al ?? 0.15) > 0.3 ? 'enstatite' : (row.al ?? 0.15) < 0.08 ? 'carbon' : 'metal';
    return 'stone';
  }
  if (row.al) return row.al < 0.1 ? 'carbon' : row.al > 0.38 ? 'basalt' : 'stone';
  // The nearer the Sun, the more of them are stone.
  return random() < (row.o[0] / (1 - row.o[1]) < 2.6 ? 0.65 : 0.25) ? 'stone' : 'carbon';
}

/** What is known of the ones that have been visited, or watched closely. */
const KNOWN = {
  136199: { r: 1163, kind: 'Dwarf planet', of: 'brightIce', rgb: [0.88, 0.87, 0.85], contrast: 0.35, moons: 1 },
  136108: { r: 780, kind: 'Dwarf planet', of: 'brightIce', axes: [1050, 840, 537], rgb: [0.84, 0.85, 0.88], contrast: 0.5 },
  136472: { r: 715, kind: 'Dwarf planet', of: 'redIce', rgb: [0.78, 0.6, 0.46], contrast: 0.6 },
  225088: { r: 615, kind: 'Dwarf planet', of: 'redIce', rgb: [0.5, 0.27, 0.18] },
  50000: { r: 545, kind: 'Dwarf planet', of: 'redIce', rgb: [0.5, 0.36, 0.28] },
  90377: { r: 453, kind: 'Dwarf planet', of: 'redIce', rgb: [0.6, 0.28, 0.17], contrast: 0.7 },
  90482: { r: 455, kind: 'Dwarf planet', of: 'greyIce', rgb: [0.58, 0.59, 0.61] },
  120347: { r: 423, of: 'greyIce', rgb: [0.24, 0.22, 0.21] },
  20000: { r: 334, of: 'redIce' }, 28978: { r: 355, of: 'redIce' }, 174567: { r: 370, of: 'greyIce' },
  307261: { r: 398, of: 'greyIce' }, 55565: { r: 364, of: 'redIce' }, 208996: { r: 384, of: 'greyIce' }, 19521: { r: 227, of: 'redIce' },
  486958: { r: 9.1, of: 'redIce', rgb: [0.46, 0.24, 0.16], axes: [17.5, 10, 6], waist: 0.55, smooth: 1, visit: 'New Horizons' },
  433: { of: 'stone', rgb: [0.55, 0.42, 0.31], waist: 0.12, visit: 'NEAR Shoemaker' },
  243: { of: 'stone', axes: [29.9, 12.7, 9.3], visit: 'Galileo' },
  951: { of: 'stone', axes: [9.1, 5.2, 4.4], visit: 'Galileo' },
  253: { of: 'carbon', axes: [33, 24, 23], visit: 'NEAR Shoemaker' },
  21: { of: 'metal', axes: [60.5, 50.5, 37.5], visit: 'Rosetta' },
  2867: { of: 'enstatite', axes: [3.3, 2.7, 2.2], visit: 'Rosetta' },
  25143: { of: 'stone', waist: 0.22, boulders: 1, visit: 'Hayabusa' },
  162173: { of: 'carbon', rgb: [0.13, 0.125, 0.12], top: 1, boulders: 1, visit: 'Hayabusa2' },
  101955: { of: 'carbon', rgb: [0.12, 0.125, 0.135], top: 1, boulders: 1, visit: 'OSIRIS-REx' },
  65803: { of: 'stone', top: 1, boulders: 1, visit: 'DART' },
  16: { of: 'metal', rgb: [0.5, 0.45, 0.4], visit: 'Psyche (arriving 2029)' },
  99942: { of: 'stone', axes: [0.225, 0.17, 0.16], waist: 0.2 },
  4179: { of: 'stone', axes: [2.3, 1.2, 0.95], waist: 0.4, visit: 'Chang\u2019e 2' },
  216: { of: 'metal', axes: [138, 47, 39], waist: 0.45 },
  '2017 U1': { r: 0.08, kind: 'Interstellar visitor', of: 'organic', axes: [115, 110, 19], rgb: [0.42, 0.2, 0.13] },
  '1P': { axes: [7.6, 4.1, 3.9], waist: 0.2, visit: 'Giotto' },
  '67P': { r: 1.75, axes: [2.4, 1.6, 1.3], waist: 0.5, visit: 'Rosetta' },
  '9P': { axes: [3.8, 2.7, 2.5], visit: 'Deep Impact' },
  '81P': { axes: [2.75, 2, 1.65], visit: 'Stardust' },
  '19P': { axes: [4, 1.6, 1.6], waist: 0.35, visit: 'Deep Space 1' },
  '103P': { r: 0.57, axes: [1.16, 0.42, 0.42], waist: 0.5, visit: 'EPOXI' },
  '2019 Q4': { r: 0.4, kind: 'Interstellar comet' },
  '2025 N1': { r: 1.3, kind: 'Interstellar comet' },
};

const ALSO = {
  '2019 Q4': ['2I/Borisov'], '2025 N1': ['3I/ATLAS'], '2017 U1': ['1I/\u02bbOumuamua', '1I/2017 U1'], '1995 O1': ['Great Comet of 1997'],
  '1P': ['Halley\u2019s Comet'], '67P': ['Rosetta\u2019s comet'], 136108: ['Haumea'], '2020 F3': ['Comet NEOWISE'], '2023 A3': ['Comet Tsuchinshan\u2013ATLAS'],
  '2006 P1': ['Comet McNaught', 'Great Comet of 2007'],
};

const CLASS_NAME = {
  MBA: 'Main-belt asteroid', IMB: 'Inner-belt asteroid', OMB: 'Outer-belt asteroid', MCA: 'Mars-crossing asteroid', TJN: 'Jupiter trojan',
  AMO: 'Near-Earth asteroid', APO: 'Near-Earth asteroid', ATE: 'Near-Earth asteroid', IEO: 'Near-Earth asteroid', CEN: 'Centaur',
  TNO: 'Trans-Neptunian object', AST: 'Asteroid', HYA: 'Interstellar visitor', PAA: 'Asteroid',
};
const COMET_NAME = {
  HTC: 'Halley-type comet', JFc: 'Short-period comet', JFC: 'Short-period comet', ETc: 'Short-period comet', CTc: 'Chiron-type comet',
  COM: 'Long-period comet', PAR: 'Long-period comet', HYP: 'Comet leaving the Sun for good',
};

function radiusOf(row, known, comet, make, random) {
  if (known?.r) return known.r;
  if (row.D) return row.D / 2;
  if (comet) return between(random, 0.6, 1.4) * Math.min(Math.max(1.2 * 10 ** (-0.09 * ((row.M ?? 11) - 11)), 0.4), 9);
  return (1329 / Math.sqrt(row.al ?? MADE_OF[make].albedo)) * 10 ** (-0.2 * (row.H ?? 15)) / 2;
}

function axesOf(row, known) {
  const given = known?.axes ?? (row.x && (row.x.length === 3 ? row.x : [row.x[0], row.x[1], row.x[1]]));
  if (!given) return undefined;
  const [a, b, c] = given;
  const mean = Math.cbrt(a * b * c);
  return [a / mean, c / mean, b / mean];
}

function buildSpec(key, row, comet) {
  const random = rng(hashName(`${row.p}:minor`));
  const known = KNOWN[row.p];
  const make = known?.of ?? madeOf(row, comet, random);
  const stuff = MADE_OF[make];
  const radiusKm = radiusOf(row, known, comet, make, random);
  const icy = make === 'greyIce' || make === 'brightIce' || make === 'redIce';
  // Lighter or darker, warmer or cooler, but never green.
  const [light, warmth] = [between(random, 0.85, 1.18), between(random, -0.07, 0.07)];
  const rgb = known?.rgb ?? stuff.rgb.map((v, i) => v * light * (1 + warmth * (1 - i)));
  const round = radiusKm > (icy ? 220 : 380);
  const craters = comet || known?.smooth ? 0.16 : known?.boulders ? 0.22 : between(random, 0.4, 0.68);
  return {
    key,
    name: row.n,
    parent: 'sun',
    minor: true,
    radiusKm,
    rotationHours: row.P ?? between(random, 4, comet ? 30 : 16),
    tiltDeg: random() * 60,
    minorOrbit: prepareOrbit(row.o),
    palette: tones(rgb, known?.contrast ?? 0.9),
    paletteFreq: between(random, 1.6, 4),
    axes: axesOf(row, known) ?? (known?.top ? [1.03, 0.94, 1.03] : undefined),
    irregular: round ? 0 : known?.smooth ? 0.03 : known?.top ? 0.05 : between(random, 0.08, 0.2),
    waist: known?.waist ?? (radiusKm < 12 && random() < 0.16 ? between(random, 0.2, 0.5) : 0),
    craterFreq: Math.min(Math.max(20 + radiusKm * 0.5, 24), 260),
    craterOctaves: comet ? 3 : 5,
    craterDepth: icy ? 0.12 : 0.2,
    craterDensity: craters,
    roughness: known?.boulders ? 0.4 : comet ? 0.36 : round ? 0.1 : 0.24,
    photometry: 1,
    albedoBoost: make === 'brightIce' ? 0.62 : icy ? 1 : make === 'stone' || make === 'enstatite' ? 1 : 1.35,
    about: {
      kind: kindOf(row, comet),
      made: stuff.label, measuredSize: Boolean(known?.r || row.D), visit: known?.visit,
      magnitude: row.H, spectral: row.s, albedo: row.al,
    },
  };
}

function kindOf(row, comet) {
  return KNOWN[row.p]?.kind ?? (comet ? COMET_NAME[row.c] ?? 'Comet' : CLASS_NAME[row.c] ?? 'Asteroid');
}

/** How bright a comet is at a distance from the Sun, as its catalogue has it: 1 is a good one seen by eye. */
export function cometVigour(row, au) {
  const total = (row.M ?? 11) + (row.K ?? 10) * Math.log10(Math.max(au, 0.02));
  return 10 ** (-0.4 * (total - 6)) / (1 + (au / 6) ** 6);
}

export class MinorBodies {
  constructor(data, { add }) {
    this.rows = new Map();
    this.comets = [];
    this.specs = new Map();
    this.add = add;
    for (const row of data?.asteroids ?? []) this.rows.set(`min:${row.p}`, { row, comet: false });
    for (const row of data?.comets ?? []) {
      const entry = { key: `com:${row.p}`, row, comet: true };
      this.rows.set(entry.key, entry);
      this.comets.push(entry);
    }
  }

  has(key) { return this.rows.has(key); }

  isComet(key) { return Boolean(this.rows.get(key)?.comet); }

  spec(key) {
    const known = this.specs.get(key);
    if (known) return known;
    const entry = this.rows.get(key);
    if (!entry) return null;
    const spec = buildSpec(key, entry.row, entry.comet);
    this.specs.set(key, spec);
    return spec;
  }

  position(key, jd, out) { return minorPosition(this.spec(key).minorOrbit, jd, out); }

  orbitOf(entry) { return (entry.orbit ??= prepareOrbit(entry.row.o)); }

  /** Makes it one of the bodies the scene keeps track of. */
  adopt(key) {
    if (!this.has(key)) return null;
    const spec = this.spec(key);
    if (!spec.adopted) { spec.adopted = true; this.add(spec); }
    return spec;
  }

  /** What the search list and the catalogue need, for every one of them. */
  *destinations() {
    for (const [key, { row, comet }] of this.rows) {
      const kind = kindOf(row, comet);
      const numbered = !comet && /^\d+$/.test(row.p) ? `${row.p} ${row.n}` : null;
      yield {
        key, name: row.n, kind: 'body', group: comet ? 'Comets' : kind === 'Dwarf planet' ? 'Dwarf planets' : 'Asteroids',
        minor: comet ? 'comet' : kind === 'Dwarf planet' ? 'dwarf planet' : 'asteroid', subtype: kind, detail: kind, known: Boolean(KNOWN[row.p] ?? KNOWN[key]),
        aka: [numbered, comet && row.n.replace(/^[^/]+\/(?:[^(]*\((.+)\)|(.+))$/, (_, a, b) => `Comet ${a ?? b}`), comet && /\/([A-Z][a-z]+)$/.exec(row.n)?.[1], ...(ALSO[row.p] ?? [])].filter((n) => n && n !== row.n),
      };
    }
  }
}
