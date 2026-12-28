/**
 * Where a small body is, from its perihelion elements.
 *
 * One solution for every shape of orbit, by universal variables: asteroids go
 * round in ellipses, but a comet falling from the edge of the Sun's reach is
 * a hair from a parabola, where the usual equation breaks down, and the three
 * visitors from other stars are on hyperbolas, where there is no such equation.
 */

/** Gaussian constant: radians a day at one AU. */
export const GAUSS = 0.01720209895;
export const AU_KM = 149597870.7;
const DEG = Math.PI / 180;

/** Stumpff functions c2 and c3. */
function stumpff(z) {
  if (Math.abs(z) < 1e-3) return [1 / 2 - z / 24 + (z * z) / 720, 1 / 6 - z / 120 + (z * z) / 5040];
  if (z > 0) {
    const s = Math.sqrt(z);
    return [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (s * z)];
  }
  const s = Math.sqrt(-z);
  return [(1 - Math.cosh(s)) / z, (Math.sinh(s) - s) / (s * -z)];
}

/** The fixed part of an orbit, worked out once: its axes in the world's frame. */
export function prepareOrbit([q, e, inclDeg, nodeDeg, periDeg, tp]) {
  const [ci, si] = [Math.cos(inclDeg * DEG), Math.sin(inclDeg * DEG)];
  const [cn, sn] = [Math.cos(nodeDeg * DEG), Math.sin(nodeDeg * DEG)];
  const [cw, sw] = [Math.cos(periDeg * DEG), Math.sin(periDeg * DEG)];
  // Ecliptic (x, y, z) is the world's (x, z, -y).
  const P = [cn * cw - sn * sw * ci, sw * si, -(sn * cw + cn * sw * ci)];
  const Q = [-cn * sw - sn * cw * ci, cw * si, -(-sn * sw + cn * cw * ci)];
  const alpha = (1 - e) / q;
  return { q, e, tp, alpha, P, Q, v0: Math.sqrt((1 + e) / q), periodDays: alpha > 0 ? (2 * Math.PI) / (GAUSS * alpha ** 1.5) : Infinity };
}

function anomaly(orbit, t) {
  const { q, e, alpha } = orbit;
  const size = Math.abs(t);
  // Time grows steadily with the anomaly, so it can always be bracketed.
  let lo = 0;
  let hi = Math.max(size / q, 1e-9);
  let s = Math.min(hi, Math.cbrt((6 * size) / Math.max(e, 0.1)), alpha > 0 ? size * alpha + e * Math.sqrt(1 / alpha) : Infinity);
  for (let i = 0; i < 60; i++) {
    const [c2, c3] = stumpff(alpha * s * s);
    const miss = q * s + e * s ** 3 * c3 - size;
    if (Math.abs(miss) < 1e-11 * (1 + size)) break;
    if (miss > 0) hi = s; else lo = s;
    const next = s - miss / (q + e * s * s * c2);
    s = next > lo && next < hi ? next : (lo + hi) / 2;
  }
  return Math.sign(t) * s;
}

/** Heliocentric position in km, on a Julian day. */
export function minorPosition(orbit, jd, out) {
  let days = jd - orbit.tp;
  if (orbit.periodDays < Infinity) days -= Math.round(days / orbit.periodDays) * orbit.periodDays;
  const t = days * GAUSS;
  const s = anomaly(orbit, t);
  const [c2, c3] = stumpff(orbit.alpha * s * s);
  const x = (orbit.q - s * s * c2) * AU_KM;
  const y = (t - s ** 3 * c3) * orbit.v0 * AU_KM;
  const { P, Q } = orbit;
  return out.set(P[0] * x + Q[0] * y, P[1] * x + Q[1] * y, P[2] * x + Q[2] * y);
}

/** Points along the path: all of an ellipse, or the part of an open one near the Sun. */
export function minorPath(orbit, segments, makeVector, reachAu = 60) {
  const { q, e, P, Q } = orbit;
  const closed = e < 1 && (q * (1 + e)) / (1 - e) < 3000;
  const at = (nu) => {
    const r = ((q * (1 + e)) / (1 + e * Math.cos(nu))) * AU_KM;
    const [x, y] = [r * Math.cos(nu), r * Math.sin(nu)];
    return makeVector(P[0] * x + Q[0] * y, P[1] * x + Q[1] * y, P[2] * x + Q[2] * y);
  };
  if (closed) {
    const a = q / (1 - e);
    const b = a * Math.sqrt(1 - e * e);
    return {
      closed,
      points: Array.from({ length: segments }, (_, k) => {
        // Bunched towards the Sun, where a long orbit turns sharply.
        const u = (k / segments) * 2 - 1;
        const E = Math.PI * Math.sign(u) * Math.abs(u) ** (1 + e * 1.6);
        const [x, y] = [a * (Math.cos(E) - e) * AU_KM, b * Math.sin(E) * AU_KM];
        return makeVector(P[0] * x + Q[0] * y, P[1] * x + Q[1] * y, P[2] * x + Q[2] * y);
      }),
    };
  }
  const last = Math.acos(Math.max(-1, Math.min(1, ((q * (1 + e)) / Math.max(reachAu, q * 6) - 1) / e)));
  return { closed, points: Array.from({ length: segments }, (_, k) => at(last * ((k / (segments - 1)) * 2 - 1))) };
}
