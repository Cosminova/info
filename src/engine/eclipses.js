import { Vector3 } from 'three';
import { ECLIPSES } from './events-data.js';

/** The running of an eclipse: which one, when it is deepest, and where to watch from. */

/** Either side of the deepest moment, ms. */
const SOLAR_SPAN = 95 * 60e3;
const LUNAR_SPAN = 150 * 60e3;
/** How long the whole of it is shown in, s. */
const SHOWN_S = 36;

const _a = new Vector3();
const _b = new Vector3();

export class Eclipses {
  /**
   * @param {object} o
   * @param {(date: Date) => void} o.place puts every body where it is at a date
   * @param {(key: string) => Vector3} o.where of a body, now
   */
  constructor({ place, where }) {
    this.place = place;
    this.where = where;
    this.byKey = new Map(ECLIPSES.map((row) => [`ec:${row.key}`, row]));
    this.active = null;
  }

  get(key) { return this.byKey.get(key) ?? null; }

  /** How far the shadow's axis passes from the middle of what it falls on, km. */
  miss(row, ms) {
    this.place(new Date(ms));
    const sun = this.where('sun');
    const moon = this.where('moon');
    const earth = this.where('earth');
    const [near, far] = row.solar ? [moon, earth] : [earth, moon];
    const axis = _a.subVectors(near, sun).normalize();
    const to = _b.subVectors(far, near);
    return to.addScaledVector(axis, -to.dot(axis)).length();
  }

  /** Found with the app's own sun and moon, so the shadow is really there to be seen. */
  begin(key) {
    const row = this.get(key);
    if (!row) return null;
    let best = Date.parse(row.at);
    for (const step of [20 * 60e3, 4 * 60e3, 60e3, 15e3]) {
      const middle = best;
      let least = Infinity;
      for (let i = -7; i <= 7; i++) {
        const miss = this.miss(row, middle + i * step);
        if (miss < least) { least = miss; best = middle + i * step; }
      }
    }
    const span = row.solar ? SOLAR_SPAN : LUNAR_SPAN;
    this.active = { key, row, deepest: best, start: best - span, end: best + span, rate: (span * 2) / 1000 / SHOWN_S };
    this.place(new Date(best));
    // Over where the shadow lands, or from the Earth's side of the Moon.
    const sun = this.where('sun');
    const moon = this.where('moon');
    const earth = this.where('earth');
    const axis = new Vector3().subVectors(moon, sun).normalize();
    this.active.toSun = axis.clone().negate();
    if (row.solar) {
      const to = new Vector3().subVectors(moon, earth);
      const b = to.dot(axis);
      const root = b * b - to.lengthSq() + 6371 ** 2;
      this.active.from = root > 0 ? to.addScaledVector(axis, -b - Math.sqrt(root)).normalize() : axis.clone().multiplyScalar(-1);
      this.active.central = root > 0;
    } else {
      this.active.from = new Vector3().subVectors(earth, moon).normalize();
    }
    return this.active;
  }

  end() { this.active = null; }

  /** What to say of it at a moment. */
  note(ms) {
    const { row, deepest } = this.active;
    const minutes = Math.round((ms - deepest) / 60e3);
    if (row.solar) {
      if (Math.abs(minutes) < 6) return `The middle of the eclipse. The Moon\u2019s shadow is on its way across ${row.where}.`;
      return minutes < 0 ? 'The Moon has come between the Sun and the Earth, and its shadow is crossing the ground at about 2,000 km an hour or more.'
        : 'The shadow runs on towards sunset, and slides off the edge of the Earth.';
    }
    if (Math.abs(minutes) < 40) return `Totally eclipsed, as seen from ${row.where}. The red is the light of every sunrise and sunset on Earth at once.`;
    return minutes < 0 ? 'The Moon is moving into the shadow of the Earth.' : 'The Moon is coming back out into the sunlight.';
  }
}
