import { AU_KM } from './units.js';

/**
 * The stars people know by name: every one with an article of its own, from
 * the record holders (Stephenson 2-18, UY Scuti, VY Canis Majoris) down to the
 * coldest brown dwarfs. `public/data/notable.json` holds them, built by
 * scripts/build-notable.py, one row a star: `n` name, `ra`, `dec`, `d` parsecs,
 * `r` radii and `m` masses of the Sun, `t` kelvin, `s` spectral type, `k` what
 * sort of star it is, `a` other names, `b` its companion, `x` when the size is
 * worked out rather than measured. `i` is its place in the HYG catalogue and
 * `h` its host name in the exoplanet archive, when it has one.
 */

/** What a star's own figures add to a system, whichever catalogue the system came from. */
export function starFigures(row) {
  const companion = row.b && {
    name: row.b.n ?? `${row.n} B`,
    cls: row.b.r < 0.03 ? 'white-dwarf' : undefined,
    teff: row.b.t,
    radiusSol: row.b.r,
    massSol: row.b.m,
    separationAu: row.b.au,
  };
  return {
    teff: row.t,
    radiusSol: row.r,
    // The mass a star of that light would have, when none is given.
    massSol: row.m ?? Math.min(Math.max((row.r ** 2 * (row.t / 5772) ** 4) ** (1 / 3.5), 0.05), 60),
    nature: row.k,
    ...(companion && { companionStar: companion }),
  };
}

export function notableSystem(row) {
  return {
    host: row.n,
    ra: row.ra,
    dec: row.dec,
    distPc: row.d,
    spectralType: row.s,
    ...starFigures(row),
    planets: WORLDS[row.n] ?? [],
  };
}

/** An invented family is only kept where its star leaves room for it. */
export function planetsOutside(planets, radiusSol) {
  return planets.filter((p) => !p.aAu || p.aAu > radiusSol * 0.00465 * 1.6);
}

/**
 * Worlds the exoplanet archive leaves out.
 *
 * J1407b crossed its star in 2007 behind a ring system two hundred times the
 * width of Saturn's: thirty-seven rings out to 90 million km, with a clear gap
 * near 61 million where a moon may have swept them. It has not been seen since,
 * so how far out it is remains a guess.
 */
const J1407B_GAP_KM = 6.1e7;
const WORLDS = {
  'V1400 Centauri': [{
    name: 'J1407b',
    aAu: 5,
    periodDays: 4130,
    radiusEarth: 11.8,
    massEarth: 6350,
    equilibriumK: 900,
    portrait: {
      ringSet: { innerKm: 2.2e6, outerKm: 9e7, count: 37, gapKm: J1407B_GAP_KM, gapWidthKm: 4e6 },
      viewRadii: 2300,
    },
    moons: [{ name: 'J1407b I', aAu: J1407B_GAP_KM / AU_KM, periodDays: 680, radiusEarth: 0.94, massEarth: 0.8, inclinationDeg: 0 }],
  }],
};
