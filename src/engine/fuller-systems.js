import { hashName } from './classify.js';
import { seededRandom } from './random.js';
import { AU_KM } from './units.js';

/**
 * How many moons a world has, and what is likely to be round a real star
 * besides the planets found so far.
 *
 * Neither is usually seen. No moon of a planet beyond the Sun's has been
 * confirmed, and most of the stars with a known planet have only the one,
 * because the ones that are found are the big or the close-in ones. The Sun's
 * own giants have dozens of moons each, though, and counts corrected for what
 * the surveys miss come out at several planets to a star.
 */

const EARTH_KM = 6371;
const EARTH_GM = 398600.4;
const SUN_IN_EARTHS = 332946;

/** Out to where a planet can hold on to anything, km. */
function hillKm(aAu, massEarth, starMassSol) {
  return aAu * AU_KM * Math.cbrt(massEarth / (3 * SUN_IN_EARTHS * Math.max(starMassSol, 0.08)));
}

const between = (random, low, high) => low + Math.floor(random() * (high - low + 1));

/** How many moons grew with the planet, and how many small ones it caught. */
function moonCounts(random, radiusEarth) {
  if (radiusEarth > 6) return [between(random, 4, 8), between(random, 6, 16)];
  if (radiusEarth > 3.2) return [between(random, 3, 6), between(random, 3, 9)];
  if (radiusEarth > 1.7) return [between(random, 0, 4), between(random, 0, 3)];
  const roll = random();
  return [roll < 0.12 ? 2 : roll < 0.5 ? 1 : 0, random() < 0.2 ? between(random, 1, 2) : 0];
}

/**
 * The moons of one planet. The large ones lie in its equator, spaced the way
 * Jupiter's are; the rest are caught rubble, far out on tilted orbits. All of
 * them inside the reach of the planet's own pull, so a world close to its star
 * has few or none.
 */
export function inventMoons(name, { radiusEarth, massEarth, aAu }, starMassSol, label = (m) => `${name}${m}`) {
  const random = seededRandom(hashName(`${name}:moons`) || 1);
  const planetKm = radiusEarth * EARTH_KM;
  const reach = hillKm(aAu, massEarth, starMassSol);
  const [grown, caught] = moonCounts(random, radiusEarth);
  const moons = [];
  const add = (km, moonRadius, inclinationDeg) => moons.push({
    name: label(moons.length + 1),
    radiusEarth: moonRadius,
    aAu: km / AU_KM,
    periodDays: (2 * Math.PI * Math.sqrt(km ** 3 / (EARTH_GM * massEarth))) / 86400,
    inclinationDeg,
  });
  const rocky = radiusEarth <= 1.7;
  let km = planetKm * (rocky ? 9 + random() * 40 : 3.4 + random() * 2.4);
  // What a giant's moons add up to is about a ten-thousandth of it.
  const heaviest = rocky ? massEarth * 0.012 * random() ** 1.5 : massEarth * 1.6e-4;
  for (let m = 0; m < grown && km < reach * 0.3; m++) {
    const mass = heaviest * (0.02 + 0.98 * random() ** 2);
    add(km, Math.min(Math.max(Math.cbrt(mass / 0.36), 0.015), 0.8), random() * 2);
    km *= 1.38 + random() * 0.5;
  }
  const inner = Math.max(reach * 0.08, km * 1.3);
  const outer = reach * 0.42;
  if (inner < outer) {
    const far = Array.from({ length: caught }, () => inner * (outer / inner) ** random()).sort((p, q) => p - q);
    for (const at of far) add(at, 0.0004 + 0.02 * random() ** 3, random() * 180);
  }
  return moons;
}

/**
 * Draws what the moons of an invented planet used to take from its system's
 * stream, and drops it. The planets after it come out of the same stream, and
 * a world someone has been to has to be there, unchanged, when they go back.
 */
export function skipMoonDraws(random, radiusEarth, most) {
  const giant = radiusEarth > 3;
  const regular = giant ? 1 + Math.floor(random() * 5)
    : radiusEarth > 1.2 ? (random() > 0.5 ? 1 + Math.floor(random() * 2) : 0)
      : random() > 0.86 ? 1 : 0;
  const moonlets = giant ? Math.floor(random() ** 2 * most[0]) : Math.floor(random() ** 3 * most[1]);
  for (let k = (regular + moonlets) * 4; k > 0; k--) random();
}

/**
 * More planets for an invented system, beyond the last it has: cold and far
 * out, which is where most of the Sun's own are too.
 *
 * @param {(k: number) => string} nameOf what the planet at a place in line is called
 */
export function outerPlanets(planets, { host, massSol, lumSol, most, nameOf }) {
  if (!planets.length) return planets;
  const random = seededRandom(hashName(`${host}:outer`) || 1);
  const snowAu = 2.7 * Math.sqrt(lumSol);
  const wanted = Math.min(most, Math.max(planets.length, 4 + between(random, 0, 5)));
  const out = [...planets];
  let aAu = Math.max(...planets.map((p) => p.aAu));
  while (out.length < wanted) {
    aAu *= 1.4 + random() * 0.55;
    if (aAu > 90 * Math.sqrt(massSol)) break;
    const radiusEarth = sizeOf(random, aAu, snowAu, massSol);
    const massEarth = massOf(random, radiusEarth);
    const name = nameOf(out.length);
    out.push({
      name,
      aAu,
      periodDays: 365.25 * Math.sqrt(aAu ** 3 / massSol),
      radiusEarth,
      massEarth,
      equilibriumK: 279 * lumSol ** 0.25 / Math.sqrt(aAu) * 0.92,
      eccentricity: random() ** 2 * 0.1,
      habitable: false,
      moons: inventMoons(name, { radiusEarth, massEarth, aAu }, massSol),
    });
  }
  return out;
}

// ------------------------------------------------- planets not found yet

/** Orbits near a known planet that it would have cleared, as [from, to] in AU. */
function clearedBy(planet, starMassSol) {
  const reach = planet.aAu * Math.cbrt((planet.massEarth || 5) / (3 * SUN_IN_EARTHS * starMassSol));
  const e = Math.min(planet.eccentricity ?? 0, 0.95);
  return [planet.aAu * (1 - e) * 0.76 - 6 * reach, planet.aAu * (1 + e) * 1.32 + 6 * reach];
}

function sizeOf(random, aAu, snowAu, starMassSol) {
  // A giant close in would have been found by now.
  if (aAu > snowAu * 1.2 && random() < 0.3 * starMassSol + 0.08) return 7 + random() * 5;
  if (aAu > snowAu && random() < 0.55) return 3.3 + random() * 1.5;
  return random() < 0.6 ? 0.45 + random() * 1.05 : 1.7 + random() * 1.3;
}

function massOf(random, r) {
  if (r < 1.6) return r ** 3.6;
  if (r < 6) return 2.7 * r ** 1.3 * (0.8 + random() * 0.5);
  return 60 + random() ** 1.5 * 500;
}

/** Whether there is an ordinary star here, long-lived and settled, that would keep planets. */
const ordinary = (system) => !system.starClass && !system.nature && system.teff > 2300 && system.teff < 7600
  && (system.radiusSol || 1) < 2.6;

/**
 * Gives a real system what has probably been missed: more planets where there
 * is room for them, and moons round the ones that could hold any. Everything
 * added is marked `modeled` and says so in its name. Run once, on a first visit.
 *
 * @param {object} system the catalogue's record, whose planet list is replaced
 * @param {{close: boolean, separationAu: number} | null} companion another star, if any
 */
export function fillOut(system, companion) {
  if (system.filled || system.generated || system.film || system.world) return;
  system.filled = true;
  const starMass = system.massSol || 1;
  const known = system.planets.map((planet) => ({
    ...planet,
    aAu: planet.aAu ?? (planet.periodDays ? Math.cbrt((planet.periodDays / 365.25) ** 2 * starMass) : undefined),
  }));
  const placed = known.filter((planet) => planet.aAu);
  const added = [];
  if (ordinary(system) && placed.length && !companion?.close) {
    const random = seededRandom(hashName(`${system.host}:unseen`) || 1);
    const light = (system.radiusSol || 1) ** 2 * (system.teff / 5772) ** 4;
    const snowAu = 2.7 * Math.sqrt(light);
    const cleared = placed.map((planet) => clearedBy(planet, starMass));
    // A hot Jupiter got there by sweeping its neighbours out of the way.
    const swept = placed.some((p) => p.aAu < 0.12 && (p.radiusEarth ?? 0) > 7) ? 0.6 * Math.sqrt(starMass) : 0;
    const wanted = 5 + between(random, 0, 4);
    const edge = companion ? companion.separationAu * 0.24 : 45 * Math.sqrt(starMass);
    let aAu = Math.max(0.05 * Math.sqrt(light), 0.012, swept) * (1 + random());
    while (aAu < edge && placed.length + added.length < wanted) {
      const blocked = cleared.find(([from, to]) => aAu > from && aAu < to);
      if (blocked) { aAu = blocked[1] * (1 + random() * 0.15); continue; }
      const radiusEarth = sizeOf(random, aAu, snowAu, starMass);
      added.push({
        name: `${system.host} planet ${added.length + 1} (modeled)`,
        modeled: true,
        aAu,
        periodDays: 365.25 * Math.sqrt(aAu ** 3 / starMass),
        radiusEarth,
        massEarth: massOf(random, radiusEarth),
        equilibriumK: 279 * light ** 0.25 / Math.sqrt(aAu) * 0.92,
        eccentricity: random() ** 2 * 0.08,
      });
      aAu *= 1.45 + random() * 0.6;
    }
  }
  system.planets = [...known, ...added].map((planet) => {
    if (planet.moons || !planet.aAu || !planet.radiusEarth) return planet;
    const massEarth = planet.massEarth || massOf(() => 0.3, planet.radiusEarth);
    const moons = inventMoons(planet.name, { ...planet, massEarth }, starMass,
      (m) => `${planet.name.replace(' (modeled)', '')} moon ${m} (modeled)`);
    return { ...planet, moons };
  }).sort((p, q) => (p.aAu ?? 0) - (q.aAu ?? 0));
}
