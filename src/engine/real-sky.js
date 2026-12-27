import { Matrix4, Quaternion, Vector3 } from 'three';
import { DEG, J2000 } from '../astro.js';

/**
 * Which way the Solar System's worlds are really facing, and where the Moon
 * and Jupiter's four big moons really are, for a given moment.
 *
 * World frame: +Y ecliptic north, +X the vernal equinox. A body's own frame has
 * +Y at its north pole and longitude zero on -X, where the terrain shader puts
 * the middle of an equirectangular map.
 */

const OBLIQUITY = 23.4392911 * DEG;

/** A unit vector for a right ascension and declination, in the world frame. */
export function skyDirection(raDeg, decDeg, out = new Vector3()) {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  const x = Math.cos(dec) * Math.cos(ra);
  const y = Math.cos(dec) * Math.sin(ra);
  const z = Math.sin(dec);
  const c = Math.cos(OBLIQUITY);
  const s = Math.sin(OBLIQUITY);
  // Equatorial to ecliptic, then ecliptic (x, y, z) to world (x, z, -y).
  return out.set(x, z * c - y * s, -(y * c + z * s));
}

/**
 * North pole (right ascension, declination) and prime meridian (angle at J2000
 * and degrees a day), from the IAU working group's report on rotational
 * elements. The small precession terms are left out: under half a degree a
 * century.
 */
const ROTATION = {
  sun: [286.13, 63.87, 84.176, 14.1844],
  mercury: [281.01, 61.414, 329.5988, 6.1385108],
  venus: [272.76, 67.16, 160.2, -1.4813688],
  mars: [317.681, 52.887, 176.63, 350.89198226],
  ceres: [291.418, 66.764, 170.65, 952.1532],
  vesta: [309.031, 42.235, 285.39, 1617.3329428],
  jupiter: [268.057, 64.495, 284.95, 870.536],
  saturn: [40.589, 83.537, 38.9, 810.7939024],
  uranus: [257.311, -15.175, 203.81, -501.1600928],
  neptune: [299.36, 43.46, 249.978, 541.1397757],
  pluto: [132.993, -6.163, 302.695, 56.3625225],
};

/**
 * The frame a body spins in: +Y its pole, -X the point its prime meridian is
 * measured from, or null for a body with no measured pole.
 */
export function poleFrame(key) {
  const spec = ROTATION[key];
  if (!spec) return null;
  const y = skyDirection(spec[0], spec[1]);
  const x = skyDirection(spec[0] + 90, 0).negate();
  const z = new Vector3().crossVectors(x, y);
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z));
}

/** How far round a body has turned, in radians, or null when it is not on record. */
export function meridianAngle(key, daysSinceJ2000) {
  const spec = ROTATION[key];
  if (!spec) return null;
  return ((spec[2] + spec[3] * daysSinceJ2000) % 360) * DEG;
}

/**
 * Mean longitudes of the Galilean moons, degrees at JD 2443000.5 and degrees a
 * day (Lieske). Good to about a degree, which is where they are seen from Earth.
 */
const GALILEAN = {
  io: [106.07719, 203.48895579],
  europa: [175.73161, 101.374724735],
  ganymede: [120.55883, 50.317609207],
  callisto: [84.44459, 21.571071177],
};

/** Where round its orbit a moon is, in radians from +X of its planet's pole frame, or null. */
export function moonLongitude(key, daysSinceJ2000) {
  const spec = GALILEAN[key];
  if (!spec) return null;
  const days = daysSinceJ2000 + J2000 - 2443000.5;
  // -X of the frame is the equator's crossing two degrees short of the equinox.
  return ((spec[0] + spec[1] * days + 180 + 1.94) % 360) * DEG;
}

/** Longitude terms: multiples of D, M, M', F and the coefficient in degrees. */
const MOON_LONGITUDE = [
  [0, 0, 1, 0, 6.288774], [2, 0, -1, 0, 1.274027], [2, 0, 0, 0, 0.658314], [0, 0, 2, 0, 0.213618],
  [0, 1, 0, 0, -0.185116], [0, 0, 0, 2, -0.114332], [2, 0, -2, 0, 0.058793], [2, -1, -1, 0, 0.057066],
  [2, 0, 1, 0, 0.053322], [2, -1, 0, 0, 0.045758], [0, 1, -1, 0, -0.040923], [1, 0, 0, 0, -0.03472],
  [0, 1, 1, 0, -0.030383], [2, 0, 0, -2, 0.015327],
];
const MOON_LATITUDE = [
  [0, 0, 0, 1, 5.128122], [0, 0, 1, 1, 0.280602], [0, 0, 1, -1, 0.277693], [2, 0, 0, -1, 0.173237],
  [2, 0, -1, 1, 0.055413], [2, 0, -1, -1, 0.046271], [2, 0, 0, 1, 0.032573], [0, 0, 2, 1, 0.017198],
];
const MOON_DISTANCE = [
  [0, 0, 1, 0, -20905.355], [2, 0, -1, 0, -3699.111], [2, 0, 0, 0, -2955.968], [0, 0, 2, 0, -569.925],
  [0, 1, 0, 0, 48.888], [2, 0, -2, 0, 246.158], [2, -1, -1, 0, -152.138], [2, 0, 1, 0, -170.733],
  [2, -1, 0, 0, -204.586], [0, 1, -1, 0, -129.62], [1, 0, 0, 0, 108.743], [0, 1, 1, 0, 104.755],
];

/** The Moon from the Earth's centre in the world frame, km (Meeus, shortened: within a few arcminutes). */
export function moonOffset(daysSinceJ2000, out = new Vector3()) {
  const T = daysSinceJ2000 / 36525;
  const args = [
    297.8501921 + 445267.1114034 * T,
    357.5291092 + 35999.0502909 * T,
    134.9633964 + 477198.8675055 * T,
    93.272095 + 483202.0175233 * T,
  ].map((v) => (v % 360) * DEG);
  const sum = (terms, wave) => terms.reduce(
    (total, term) => total + term[4] * wave(term[0] * args[0] + term[1] * args[1] + term[2] * args[2] + term[3] * args[3]), 0,
  );
  // Back from the equinox of the day to that of J2000, which the rest is in.
  const lon = (218.3164477 + 481267.88123421 * T + sum(MOON_LONGITUDE, Math.sin) - 1.39697 * T) * DEG;
  const lat = sum(MOON_LATITUDE, Math.sin) * DEG;
  const km = 385000.56 + sum(MOON_DISTANCE, Math.cos);
  return out.set(
    km * Math.cos(lat) * Math.cos(lon),
    km * Math.sin(lat),
    -km * Math.cos(lat) * Math.sin(lon),
  );
}
