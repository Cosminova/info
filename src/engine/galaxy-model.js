import { GALAXY_PORTRAITS } from './galaxy-portraits.js';
import { PC_KM } from './units.js';

/**
 * Galaxy density models and the seeded randomness they are built with, shared
 * by the star cells in cosmos.js and the sprite galaxies in galaxy-sprites.js.
 *
 * Densities are stars per cubic parsec in the galaxy's own frame: x and y in
 * the disc, z along its axis, all in parsecs.
 */

export const SUN_GC_PC = 8178;

// --------------------------------------------------------------- randomness

export function mix32(h) {
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

export function hashCell(seed, level, i, j, k) {
  let h = mix32(seed ^ 0x9e3779b9);
  h = mix32(h ^ Math.imul(level + 17, 0x27d4eb2d));
  h = mix32(h ^ Math.imul(i | 0, 0x165667b1));
  h = mix32(h ^ Math.imul(j | 0, 0x2545f491));
  h = mix32(h ^ Math.imul(k | 0, 0x6c8e9cf5));
  return h || 1;
}

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function poisson(random, mean) {
  if (mean <= 0) return 0;
  if (mean > 40) return Math.max(0, Math.round(mean + Math.sqrt(mean) * gaussian(random)));
  const limit = Math.exp(-mean);
  let k = 0;
  let p = random();
  while (p > limit && k < 200) {
    k++;
    p *= random();
  }
  return k;
}

export function gaussian(random) {
  const u = Math.max(random(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
}

/** Smooth value noise in three dimensions, for the cosmic web. */
export function valueNoise3(x, y, z, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const fx = x - xi;
  const fy = y - yi;
  const fz = z - zi;
  const s = (t) => t * t * (3 - 2 * t);
  const h = (a, b, c) => mix32(hashCell(seed, 99, a, b, c)) / 4294967296;
  const ux = s(fx);
  const uy = s(fy);
  const uz = s(fz);
  const lerp = (a, b, t) => a + (b - a) * t;
  return lerp(
    lerp(lerp(h(xi, yi, zi), h(xi + 1, yi, zi), ux), lerp(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), ux), uy),
    lerp(lerp(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), ux), lerp(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), ux), uy),
    uz,
  );
}

/**
 * Overdensity of the cosmic web at a point, in Mpc. Ridged noise makes sheets
 * and filaments with voids between them rather than evenly spread blobs; the
 * exponent is what turns the ridges into clusters.
 */
export function cosmicWeb(xMpc, yMpc, zMpc) {
  let total = 0;
  let amplitude = 1;
  let frequency = 1 / 38;
  for (let o = 0; o < 3; o++) {
    const n = valueNoise3(xMpc * frequency, yMpc * frequency, zMpc * frequency, 0x51ab + o);
    total += (1 - Math.abs(n * 2 - 1)) * amplitude;
    amplitude *= 0.5;
    frequency *= 2.3;
  }
  return Math.exp((total / 1.75 - 0.55) * 4.2);
}

// ----------------------------------------------------------- galaxy models

export const sech2 = (t) => {
  const c = Math.cosh(Math.min(Math.abs(t), 30));
  return 1 / (c * c);
};

/** The shape families the density model knows, from the catalogue morph code. */
export function familyOf(code) {
  if (code < 0.6) return 'elliptical';
  if (code < 1.6) return 'lenticular';
  if (code > 5.5) return 'irregular';
  return code >= 3.5 ? 'barred' : 'spiral';
}

/**
 * A galaxy's model, in its own frame: x and y in the disc, z along its axis,
 * all in parsecs. Densities are stars per cubic parsec, normalised to the
 * Milky Way's 0.1 at the Sun.
 */
export function makeModel(galaxy) {
  const radiusPc = galaxy.radiusKm / PC_KM;
  const f = Math.max(radiusPc / 15000, 0.02);
  const family = familyOf(galaxy.morph);
  const magellanicBar = family === 'irregular' && galaxy.morph < 5.8;
  const seedPhase = (galaxy.seed % 10000) / 10000 * Math.PI * 2;
  const model = {
    family,
    radiusPc,
    boundPc: radiusPc * (family === 'elliptical' ? 1.6 : 1.35),
    discScale: 2600 * f,
    discHeight: Math.max(300 * f ** 0.6, 25),
    bulgeScale: (family === 'lenticular' ? 900 : 550) * f,
    discPeak: family === 'irregular' ? 0.04 : 0.1 * Math.exp(SUN_GC_PC / 2600),
    bulgePeak: family === 'irregular' ? 0 : family === 'lenticular' ? 3.5 : 2.2,
    armContrast: family === 'spiral' || family === 'barred' ? 1.0 : 0,
    arms: family === 'barred' ? 2 : 2 + ((galaxy.seed >>> 3) & 1) * 2,
    pitch: Math.tan((family === 'barred' ? 13 : 11 + (galaxy.seed % 7)) * Math.PI / 180),
    phase: seedPhase,
    // The Magellanic barred ones carry a bar too, off-centre and fat, which
    // is the brightest thing in the Large Cloud.
    barLength: family === 'barred' ? 3200 * f : magellanicBar ? 4600 * f : 0,
    barPeak: family === 'barred' ? 0.9 : 0,
    barOffset: magellanicBar ? radiusPc * 0.12 : 0,
    ellipticalScale: radiusPc * 0.22,
    flattening: 0.55 + ((galaxy.seed >>> 7) % 40) / 100,
    seed: galaxy.seed,
  };
  // Small galaxies are thinner in surface density as well as smaller.
  model.discPeak *= Math.min(1, f ** 0.4);
  if (magellanicBar) model.barPeak = model.discPeak * 5;
  if (galaxy.kind !== 'milky-way') {
    const { bulgePeak, bulgeScale, barLength, discPeak, discScale } = model;
    model.plain = { bulgePeak, bulgeScale, barLength, discPeak, discScale };
    vary(model, galaxy.seed >>> 0, galaxy.stage);
    // A dwarf spheroidal is a thin, even scatter of old stars and nothing else.
    if (galaxy.spheroidal) Object.assign(model, { agn: 0, jet: 0, shells: 0, dustDisc: 0, polarPeak: 0, ellipticalScale: radiusPc * 0.42, tint: [1, 1, 1] });
    const portrait = GALAXY_PORTRAITS[galaxy.id];
    if (portrait) portray(model, portrait);
    // The apparent shape of a real elliptical is measured.
    if (galaxy.flattening && family === 'elliptical') model.flattening = portrait?.flattening ?? galaxy.flattening;
  }
  return model;
}

/** Hubble stage, 1 for Sa to 9 for Sm, from a type such as "SBbc"; undefined where it has none. */
export function hubbleStage(type = '') {
  const m = /^S[AB]{0,2}(ab|bc|cd|dm|a|b|c|d|m)/.exec(type.replace(/\s|\(.*?\)/g, ''));
  return m ? { a: 1, ab: 2, b: 3, bc: 4, c: 5, cd: 6, d: 7, dm: 8, m: 9 }[m[1]] : undefined;
}

/**
 * Within a family, galaxies differ the way real ones do: arm count and
 * winding, grand-design or flocculent, big bulge or none, rings, lopsided
 * discs, shells round ellipticals, starbursts and quenched red discs. Every
 * figure is drawn over a range rather than picked from a few settings, so no
 * two come out alike. A catalogue galaxy's type narrows the draw: an Sa is
 * wound tight round a big bulge, an Sd is loose with hardly any.
 */
function vary(m, seed, stage) {
  const random = mulberry((seed ^ 0x9e3779b9) >>> 0);
  const between = (lo, hi) => lo + random() * (hi - lo);
  const late = stage === undefined ? random() : Math.min(1, Math.max(0, (stage - 1) / 7 + between(-0.12, 0.12)));
  m.youngBias = 0;
  m.knotRate = 1;
  m.fray = 0;
  m.dust = between(0.4, 1.5);
  // Old light ranges from straw to rose and young from white to deep blue;
  // the same model in two galaxies should not come out the same colour.
  m.tint = [between(0.86, 1.16), between(0.94, 1.06), between(0.8, 1.22)];
  // An active nucleus: a point brighter than the bulge round it.
  m.agn = random() < 0.12 ? between(0.5, 3) : 0;
  if (m.family !== 'elliptical' && m.family !== 'irregular' && random() < 0.3) {
    // Warped at the edge, as most discs are when looked at closely.
    m.warp = between(0.04, 0.16);
  }
  if (m.family === 'spiral' || m.family === 'barred') {
    const roll = random();
    m.arms = m.family === 'barred'
      ? (roll < 0.68 ? 2 : roll < 0.8 ? 3 : roll < 0.95 ? 4 : 1)
      : (roll < 0.42 ? 2 : roll < 0.58 ? 3 : roll < 0.78 ? 4 : roll < 0.88 ? 5 : roll < 0.95 ? 6 : 1);
    m.pitch = Math.tan((6 + late * 19 + between(0, 9)) * Math.PI / 180);
    // Two clean arms at one end; patches with no overall pattern at the other.
    m.fray = random() ** 1.4 * (m.arms > 3 ? 1 : 0.8);
    m.armContrast = between(0.45, 1.6) * (1 - m.fray * 0.25);
    m.discScale *= between(0.72, 1.4);
    const bulge = Math.max(0.12, (1.9 - late * 1.7) * between(0.6, 1.35));
    m.bulgePeak *= bulge;
    m.bulgeScale *= 0.65 + bulge * 0.4;
    if (m.family === 'barred') m.barLength *= between(0.45, 1.7);
    m.lopsided = random() < 0.35 ? between(0.12, 0.55) : 0;
    const shape = random();
    if (shape < 0.05 && stage === undefined) {
      // A ring galaxy: the disc swept out into one bright ring round a core.
      m.ringR = between(0.5, 0.84);
      m.ringW = between(0.045, 0.1);
      m.ringPeak = 25;
      m.discPeak *= 0.15;
      m.armContrast = 0;
      m.barLength = 0;
      m.knotRate = 3;
    } else if (shape < 0.25) {
      m.ringR = between(0.22, 0.75);
      m.ringW = between(0.03, 0.09);
      m.ringPeak = between(1.2, 3.6);
    }
    m.youngBias = (late - 0.45) * 0.35;
    m.knotRate = 0.4 + late * 2.2 * random();
    const mood = random();
    if (mood < 0.1) {
      m.youngBias = 0.35;
      m.knotRate = Math.max(m.knotRate, 3.8);
    } else if (mood < 0.2) {
      m.youngBias = -0.6;
      m.knotRate = 0.12;
      m.dust *= 0.4;
    }
    if (random() < (stage === undefined ? 0.1 : 0.03)) {
      // Interacting: two long tails pulled out past the disc by a passing
      // neighbour, loose and blue with the stars the encounter set forming.
      m.tidal = between(0.5, 1.2);
      m.tidalPhase = random() * Math.PI * 2;
      m.boundPc = m.radiusPc * 2.1;
      m.knotRate = Math.max(m.knotRate, 2);
    }
    if (random() < 0.035) m.outflow = between(0.4, 1);
  } else if (m.family === 'lenticular') {
    m.bulgePeak *= between(0.5, 1.7);
    m.discScale *= between(0.7, 1.35);
    m.youngBias = -0.25;
    m.knotRate = 0.1;
    m.dust *= random() < 0.4 ? 1.3 : 0.25;
    if (random() < 0.35) {
      m.ringR = between(0.3, 0.75);
      m.ringW = between(0.04, 0.09);
      m.ringPeak = between(1.2, 3.5);
    }
    if (random() < 0.12) polarRing(m, random);
  } else if (m.family === 'elliptical') {
    if (random() < 0.06) polarRing(m, random);
    m.flattening = between(0.35, 1);
    m.ellipticalScale *= between(0.6, 1.45);
    m.dust = 0;
    if (random() < 0.25) {
      m.shells = 3 + Math.floor(random() * 3);
      m.shellPhase = random() * Math.PI * 2;
    }
    if (random() < 0.1) m.dustDisc = between(0.1, 0.35);
    if (m.agn > 1.2) m.jet = between(0.06, 0.3);
  } else if (m.family === 'irregular') {
    m.clumpPc = between(0.05, 0.2) * m.radiusPc;
    m.youngBias = random() * 0.25;
    m.knotRate = between(1.2, 4);
    m.dust *= 0.5;
    m.lopsided = between(0, 0.5);
    m.discScale *= between(0.8, 1.6);
  }
}

/** Sets a well-known galaxy's features over the ones drawn for it; see galaxy-portraits.js. */
function portray(m, p) {
  const { bulgeScale, barLength, discPeak, discScale } = m.plain;
  m.lopsided = p.lopsided ?? 0;
  m.ringPeak = 0;
  m.tidal = 0;
  m.outflow = p.outflow ?? 0;
  m.jet = p.jet ?? 0;
  m.shells = p.shells ?? 0;
  m.shellPhase = m.shellPhase ?? 1;
  m.dustDisc = p.dustDisc ?? 0;
  m.polarPeak = 0;
  m.agn = p.agn ?? 0;
  m.warp = p.warp ?? 0;
  m.tint = [1, 1, 1];
  m.arms = p.arms ?? m.arms;
  if (p.pitch) m.pitch = Math.tan(p.pitch * Math.PI / 180);
  m.armContrast = p.contrast ?? m.armContrast;
  m.fray = p.fray ?? 0;
  m.dust = p.dust ?? m.dust;
  m.dustRim = p.dustRim ?? 0;
  m.youngBias = p.young ?? m.youngBias;
  m.knotRate = p.knots ?? m.knotRate;
  m.flattening = p.flattening ?? m.flattening;
  if (m.family !== 'irregular') {
    m.discScale = discScale;
    m.discPeak = discPeak * (p.disc ?? 1);
    if (p.bulge !== undefined) {
      m.bulgePeak = m.plain.bulgePeak * p.bulge;
      m.bulgeScale = bulgeScale * (p.bulgeSize ?? 0.65 + p.bulge * 0.4);
    }
    m.barLength = barLength * (p.bar ?? (p.arms ? 0 : 1));
    if (p.bar && !m.barLength) m.barLength = 0.21 * m.radiusPc * p.bar;
    if (m.barLength && !m.barPeak) m.barPeak = 0.9;
  }
  if (p.ring) [m.ringR, m.ringW, m.ringPeak] = p.ring;
  if (p.tidal) {
    m.tidal = p.tidal;
    m.tidalPhase = 1;
    m.boundPc = m.radiusPc * 2.1;
  }
  if (p.polar) {
    polarRing(m, () => 0.5);
    m.polarR = p.polar;
  }
}

/** A ring of gas and young stars over the poles, captured from another galaxy. */
function polarRing(m, random) {
  m.polarR = 0.45 + random() * 0.3;
  m.polarW = 0.05 + random() * 0.04;
  const r = m.radiusPc * m.polarR;
  m.polarPeak = (discSurface(m, r, 0) + spheroidCore(m, r, 0, 0)) * (2 + random() * 3);
}

/** Height of a warped disc's midplane at (x, y), in parsecs. */
export function warpAt(m, x, y) {
  if (!m.warp) return 0;
  const t = Math.max(Math.hypot(x, y) / m.radiusPc - 0.55, 0);
  return m.warp * m.radiusPc * t * t * 2.5 * Math.sin(Math.atan2(y, x) - m.phase);
}

/** Spiral arm modulation at disc position (x, y): 1 on an arm, low between. */
export function armFactor(m, x, y) {
  if (!m.armContrast) return 1;
  const R = Math.hypot(x, y) + 1;
  const theta = Math.atan2(y, x);
  const phase = m.arms * (theta - Math.log(R / 1000) / m.pitch) + m.phase;
  const ridge = Math.exp(-((1 - Math.cos(phase)) * 2.6));
  const c = Math.min(m.armContrast, 1.6);
  return Math.max(1 - 0.58 * c, 0.05) + 1.75 * c * ridge;
}

/** Disc surface term (without the vertical profile), per pc³ at the midplane. */
export function discSurface(m, x, y) {
  const R = Math.hypot(x, y);
  if (m.family === 'elliptical') return 0;
  const truncation = 1 / (1 + Math.exp((R - m.radiusPc) / (m.radiusPc * 0.06)));
  let d = m.discPeak * Math.exp(-R / m.discScale) * truncation;
  if (m.family === 'irregular') {
    const s = m.clumpPc ?? 900;
    const clump = valueNoise3(x / s, y / s, 0, m.seed) * valueNoise3(x / (s * 2.9), y / (s * 2.9), 1, m.seed);
    d *= 0.2 + 3.2 * clump;
  }
  if (m.lopsided) d *= 1 + m.lopsided * Math.cos(Math.atan2(y, x) - m.phase * 1.7) * Math.min((2 * R) / m.radiusPc, 1);
  let arms = armFactor(m, x, y);
  if (m.fray) {
    // Arms broken into patches and spurs, by noise a few arm-widths across.
    const s = m.radiusPc * 0.085;
    const n = valueNoise3(x / s, y / s, 2, m.seed);
    arms *= 1 - m.fray + m.fray * (0.25 + 2.6 * n * n);
  }
  d *= arms;
  if (m.ringPeak) {
    const t = (R / m.radiusPc - m.ringR) / m.ringW;
    // Against the disc's own density at the ring's radius.
    d += m.discPeak * m.ringPeak * Math.exp(-t * t - (m.radiusPc * m.ringR) / m.discScale) * truncation;
  }
  if (m.tidal) {
    // Two open arms continuing past the truncation, fading by twice the radius.
    const r = R / m.radiusPc;
    if (r > 0.45) {
      const phase = 2 * (Math.atan2(y, x) - Math.log(r + 0.2) / 0.32) + m.tidalPhase;
      const ridge = Math.exp(-(1 - Math.cos(phase)) * 6);
      const along = smooth01((r - 0.45) / 0.3) * (1 - smooth01((r - 1.3) / 0.75));
      d += m.discPeak * m.tidal * 0.3 * Math.exp(-m.radiusPc * 0.6 / m.discScale) * ridge * along;
    }
  }
  return d;
}

function smooth01(t) {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** Everything that is not the thin disc: bulge, bar, or the whole elliptical. */
export function spheroid(m, x, y, z) {
  const polar = m.polarPeak ? polarRingAt(m, x, y, z) : 0;
  return polar + spheroidCore(m, x, y, z);
}

function polarRingAt(m, x, y, z) {
  const t = (Math.hypot(x, z) / m.radiusPc - m.polarR) / m.polarW;
  return m.polarPeak * Math.exp(-t * t) * sech2(y / Math.max(m.discHeight * 1.5, 40));
}

function spheroidCore(m, x, y, z) {
  if (m.family === 'elliptical') {
    const r = Math.hypot(x, y, z / m.flattening);
    let d = 40 * Math.exp(-7.67 * ((r / m.ellipticalScale) ** 0.25 - 1)) * 1e-4;
    if (m.shells) {
      // Faint arcs on alternating sides, left by a small galaxy it swallowed.
      const theta = Math.atan2(y, x);
      let shell = 0;
      for (let k = 0; k < m.shells; k++) {
        const rk = m.ellipticalScale * (1.2 + k * 0.9);
        const t = (r - rk) / (rk * 0.05);
        shell += Math.exp(-t * t) * Math.max(Math.cos(theta - m.shellPhase - k * Math.PI), 0);
      }
      d *= 1 + 2.5 * shell;
    }
    return d;
  }
  let d = 0;
  if (m.bulgePeak) {
    const r = Math.hypot(x, y, z * 1.6);
    d += m.bulgePeak * Math.exp(-((r / m.bulgeScale) ** 0.9));
  }
  if (m.barLength) {
    const ox = x - m.barOffset * Math.cos(m.phase + 1.9);
    const oy = y - m.barOffset * Math.sin(m.phase + 1.9);
    const bx = ox * Math.cos(m.phase) + oy * Math.sin(m.phase);
    const by = -ox * Math.sin(m.phase) + oy * Math.cos(m.phase);
    const q = Math.hypot(bx / m.barLength, by / (m.barLength * 0.3), z / (m.barLength * 0.12));
    d += m.barPeak * Math.exp(-q * 3);
  }
  return d;
}

export function densityAt(m, x, y, z) {
  return discSurface(m, x, y) * sech2((z - warpAt(m, x, y)) / m.discHeight) + spheroid(m, x, y, z);
}

/**
 * Expected stars of every magnitude in an axis-aligned box of the galaxy
 * frame. The disc is integrated through its thickness exactly — a kiloparsec
 * cell is mostly empty space above and below a disc a few hundred parsecs
 * thick, and sampling it at points either misses the disc or hits its
 * midplane — and everything else is sampled at eight points.
 */
export function expectedInBox(m, x0, y0, z0, s) {
  const zd = m.discHeight;
  const vertical = zd * (Math.tanh((z0 + s) / zd) - Math.tanh(z0 / zd));
  let disc = 0;
  let sph = 0;
  for (let a = 0; a < 2; a++) {
    for (let b = 0; b < 2; b++) {
      const x = x0 + (a + 0.5) * s * 0.5;
      const y = y0 + (b + 0.5) * s * 0.5;
      disc += discSurface(m, x, y);
      for (let c = 0; c < 2; c++) sph += spheroid(m, x, y, z0 + (c + 0.5) * s * 0.5);
    }
  }
  return (disc / 4) * vertical * s * s + (sph / 8) * s * s * s;
}


/** Phase of the spiral pattern at (x, y): an arm ridge sits where cos(phase) = 1. */
export function armPhase(m, x, y) {
  const R = Math.hypot(x, y) + 1;
  return m.arms * (Math.atan2(y, x) - Math.log(R / 1000) / m.pitch) + m.phase;
}


/** What `makeModel` needs to know of a catalogue galaxy. `morph` is its family code. */
export function catalogueShape(record, morph) {
  return {
    morph: GALAXY_PORTRAITS[record.id]?.morph ?? morph,
    stage: hubbleStage(record.morph),
    spheroidal: /^d?sph|^dE/i.test(record.morph ?? ''),
    tilt: GALAXY_PORTRAITS[record.id]?.tilt,
    flattening: record.aMin && record.aMaj ? Math.min(1, Math.max(0.3, record.aMin / record.aMaj)) : undefined,
  };
}

/**
 * The figures the far-off image of a galaxy is drawn from, taken from the same
 * model its stars and sprites are placed by, so that it is the same galaxy
 * before and after they take over: the same arms at the same angles.
 */
export function lookOf(m) {
  const wind = 1 / (m.pitch || 1);
  const arms = m.armContrast ? m.arms : 0;
  const turn = Math.PI * 2;
  const offset = (m.phase - arms * wind * Math.log(m.radiusPc / 1000)) % turn;
  // One feature each at most, as a whole number; the fraction is its strength.
  const feature = m.dustDisc ? 1 + m.dustDisc : m.shells ? 2.5 : m.outflow ? 3 + m.outflow * 0.9 : m.dustRim ? 4 + m.dustRim : 0;
  return [
    arms, wind, offset, m.armContrast,
    m.bulgePeak / 2.2, m.bulgeScale / m.radiusPc, m.barPeak ? m.barLength / m.radiusPc : 0, m.phase % turn,
    m.ringR ?? 0, m.ringW ?? 1, m.ringPeak ?? 0, m.fray ?? 0,
    m.youngBias ?? 0, m.knotRate ?? 1, m.dust ?? 1, feature,
  ];
}

/** How far the disc, or an elliptical's light, spreads: a fraction of the radius. */
export const spreadOf = (m) => (m.family === 'elliptical' ? m.ellipticalScale : m.discScale) / m.radiusPc;
