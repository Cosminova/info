import { AU_KM, SOLAR_RADIUS_KM } from './units.js';

/**
 * The system from the film Interstellar.
 *
 * Kip Thorne's figures where he gives them: a hole of a hundred million Suns
 * ten billion light years off, turning almost as fast as one can, with a thin
 * cool disk and no jets. Its horizon is about as wide as Earth's orbit.
 *
 * The one liberty is how far out Miller's planet is. In the book it skims the
 * horizon, which here would put it inside the disk's own glow; at twenty-odd
 * radii the hole still fills the sky over it. Mann's is far enough out to
 * freeze, and Edmunds' circles an ordinary star of its own, Pantagruel.
 */

const MASS_SOL = 1e8;
const RS_AU = (MASS_SOL * 2.953) / AU_KM;

/** Days to go round the hole at a distance in au. */
const holeDays = (aAu) => 365.25 * Math.sqrt(aAu ** 3 / MASS_SOL);

/** Mass in Earths for a radius in Earths and a surface gravity in g. */
const massFor = (radiusEarth, g) => radiusEarth ** 2 * g;

/** None of the oddities an invented world might be given. */
const PLAIN = {
  rings: false, molten: undefined, surfacePattern: undefined, snow: undefined, flattening: undefined, groundLife: undefined,
  heatGlow: 0, cloudTint: [1, 0.99, 0.97],
};

const MILLER = {
  name: 'Miller\u2019s planet',
  aAu: RS_AU * 21,
  periodDays: holeDays(RS_AU * 21),
  radiusEarth: 1.02,
  massEarth: massFor(1.02, 1.3),
  equilibriumK: 281,
  // Knee-deep from pole to pole, with a wave a kilometre high going round it.
  nature: { oceanLevel: 0.97, volatiles: 'superoceanic', kind: 'oceanic', life: 'none', lifeNote: 'None found', gaseous: false },
  portrait: {
    // The sea bed lies flat under its few metres of water.
    exoMountains: [0, 1, 0],
    terrain: 0.00001,
    macroRelief: 0,
    roughness: 0,
    terrace: 0,
    erosion: 0,
    gullies: undefined,
    geology: null,
    fixedSeaLevel: true,
    seaLevelKm: 1.2,
    palette: [[0.33, 0.34, 0.33], [0.24, 0.26, 0.26], [0.42, 0.43, 0.41], [0.7, 0.72, 0.72]],
    oceanFraction: 1,
    seaDeep: [0.035, 0.066, 0.076],
    seaShallow: [0.07, 0.115, 0.12],
    specular: 0.8,
    iceLatitude: 0,
    cloudCover: 0.4,
    cloudFreq: 3.2,
    ...PLAIN,
    craterOctaves: 0,
    greatSwell: { heightKm: 1.1, spacingKm: 26, frontKm: 0.95, backKm: 2.6, speedKmS: 0.07 },
    atmosphere: { height: 0.02, density: 0.85, tint: [0.5, 0.62, 0.78], aerosol: 0.03, aerosolHeight: 1.2 },
    classLabel: 'Shallow ocean world',
  },
};

const MANN = {
  name: 'Mann\u2019s planet',
  aAu: RS_AU * 62,
  periodDays: holeDays(RS_AU * 62),
  radiusEarth: 0.86,
  massEarth: massFor(0.86, 0.8),
  equilibriumK: 195,
  nature: { oceanLevel: 0, volatiles: 'desertic', kind: 'glacial', life: 'none', lifeNote: 'None, whatever Dr. Mann reported', gaseous: false },
  portrait: {
    palette: [[0.46, 0.53, 0.58], [0.17, 0.2, 0.23], [0.6, 0.65, 0.68], [0.78, 0.81, 0.84]],
    oceanFraction: 0,
    seaLevelKm: 0,
    specular: 0,
    iceLatitude: 0,
    craterOctaves: 0,
    erosion: 2.8,
    exoMountains: [6.5, 130, 6],
    cloudCover: 0.5,
    cloudFreq: 4.5,
    ...PLAIN,
    atmosphere: { height: 0.02, density: 0.45, tint: [0.55, 0.68, 0.85], aerosol: 0.006, aerosolHeight: 1 },
    classLabel: 'Ice world, clouds of frozen ammonia',
  },
};

const EDMUNDS = {
  name: 'Edmunds\u2019 planet',
  orbits: 'B',
  aAu: 1.036,
  periodDays: 385,
  radiusEarth: 1.1,
  massEarth: massFor(1.1, 0.95),
  equilibriumK: 268,
  nature: { oceanLevel: 0, volatiles: 'desertic', kind: 'desert', life: 'none', lifeNote: 'Air people can breathe', gaseous: false },
  portrait: {
    palette: [[0.64, 0.5, 0.36], [0.42, 0.31, 0.22], [0.76, 0.64, 0.48], [0.84, 0.79, 0.72]],
    oceanFraction: 0,
    seaLevelKm: 0,
    specular: 0,
    iceLatitude: 0.93,
    craterOctaves: 1,
    rockDensity: 0.5,
    erosion: 2.2,
    exoMountains: [5, 120, 3],
    cloudCover: 0.16,
    ...PLAIN,
    atmosphere: { height: 0.026, density: 1, tint: [0.36, 0.56, 1], aerosol: 0.02, aerosolHeight: 1 },
    classLabel: 'Desert world with breathable air',
  },
};

export const GARGANTUA_SYSTEM = {
  host: 'Gargantua',
  film: true,
  starClass: 'black-hole',
  massSol: MASS_SOL,
  radiusSol: (MASS_SOL * 2.953) / SOLAR_RADIUS_KM,
  // The colour of its light and how much of it: what the disk gives Miller's
  // planet is a bright overcast day.
  teff: 5000,
  luminositySol: (RS_AU * 21) ** 2 * 1.1,
  ra: 150.1,
  dec: 2.2,
  distPc: 3.07e9,
  holeLook: {
    name: 'Gargantua', spin: 0.998, inclinationDeg: 3, jet: 0, jetPc: 0, brightness: 1, palette: 'gargantua',
    activity: 'Quiet, with a cool disk', diskOuterRs: 13, beaming: 0.12, viewTiltDeg: 5, viewRs: 34, generated: false, distPc: 3.07e9,
  },
  companionStar: { name: 'Pantagruel', teff: 5700, radiusSol: 1, massSol: 1, separationAu: 267, periodDays: 9e6, phase: 0.9, incl: 0.05 },
  planets: [MILLER, MANN, EDMUNDS],
};
