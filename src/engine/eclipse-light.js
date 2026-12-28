import { Vector3, Vector4 } from 'three';
import { lensTransmission } from './star.js';

/**
 * What stands between a world and its sun: which bodies throw a shadow on it,
 * and how much of the sun is left where the camera is.
 */

const ORIGIN = new Vector3();
const _to = new Vector3();
const _sun = new Vector3();
const _at = new Vector3();
const slots = [new Vector4(), new Vector4()];

/**
 * The two bodies whose shadows matter most on a world, or fewer.
 *
 * Counted from the edge of the world and not from its middle. Seen from the
 * middle of the Earth the Moon can pass two Moon-widths clear of the Sun while
 * its shadow is crossing Norway, and the shadows of Jupiter's moons fall
 * anywhere on its disc.
 *
 * @param {Vector3} at where the world is, in any frame the rest share
 * @param {number} radius of the world, km
 * @param {Vector3} sunAt
 * @param {number} sunRadius km
 * @param {Iterable<{at: Vector3, radius: number, air: boolean}>} others
 * @param {(v: Vector3) => Vector3} turn takes an offset into the world's own frame
 * @returns {{occluder?: Vector4, occluder2?: Vector4, air: boolean}} valid until the next call
 */
export function shadowsOn(at, radius, sunAt, sunRadius, others, turn) {
  _sun.subVectors(sunAt, at);
  const sunKm = _sun.length();
  const sunAngle = Math.asin(Math.min(sunRadius / sunKm, 1));
  _sun.divideScalar(sunKm);
  let first = null;
  let second = null;
  for (const other of others) {
    _to.subVectors(other.at, at);
    const km = _to.length();
    if (km <= other.radius || km > sunKm) continue;
    const angle = Math.asin(Math.min(other.radius / km, 0.999));
    const apart = Math.atan2(_at.crossVectors(_to, _sun).length(), _to.dot(_sun));
    // How far the place where it is overhead can be from where it is seen
    // from the middle of the world.
    const reach = Math.asin(Math.min(radius / km, 1));
    if (apart > angle + sunAngle + reach) continue;
    // By how much of the sun it can cover, and then by how squarely it does.
    const weight = Math.min((angle / sunAngle) ** 2, 1) * 10 + (angle - apart) / (angle + reach);
    const entry = { other, weight };
    if (!first || weight > first.weight) { second = first; first = entry; }
    else if (!second || weight > second.weight) second = entry;
  }
  const slot = (entry, into) => {
    if (!entry) return undefined;
    const v = turn(_to.subVectors(entry.other.at, at));
    return into.set(v.x, v.y, v.z, entry.other.radius);
  };
  return { occluder: slot(first, slots[0]), occluder2: slot(second, slots[1]), air: Boolean(first?.other.air) };
}

/** How much of the sun is showing at a point of a world, 0 to 1, given its shadows. */
export function sunLeftAt(point, sunDir, sunAngle, occluder, occluder2) {
  let left = 1;
  const far = 1e6;
  for (const o of [occluder, occluder2]) {
    if (!o || !(o.w > 1)) continue;
    _to.set(o.x, o.y, o.z).sub(point);
    const km = _to.length();
    if (km <= o.w) continue;
    // Only angles count here, so the sun is put at any distance past the body.
    const sunKm = Math.max(far, km * 4);
    left *= lensTransmission(ORIGIN, _at.copy(sunDir).multiplyScalar(sunKm), sunKm * Math.sin(sunAngle), _to, o.w);
  }
  return left;
}
