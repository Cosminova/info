import { Group, Quaternion, Vector3 } from 'three';
import { BlackHole } from './black-hole.js';
import { hashName, rng as seeded } from './classify.js';
import { NeutronStar } from './deep-objects.js';
import { Star } from './star.js';
import { starClass } from './star-class.js';
import { starLook, starTint, surfaceBrightness } from './stellar.js';
import { AU_KM, SOLAR_RADIUS_KM } from './units.js';

/**
 * What a star system can be made of: ordinary stars, and what stars leave
 * behind. Every kind answers to the same few things, `radius`, `group`,
 * `update`, so a system can hold any of them where it holds a star.
 */

export const NEUTRON_STAR_KM = 12;
const DAY = 86400;

export function starBody(teff, radiusSol, seedName, nature) {
  const star = new Star({
    radiusKm: radiusSol * SOLAR_RADIUS_KM,
    colour: starTint(teff, nature),
    intensity: 0.95 * surfaceBrightness(teff),
    look: starLook(teff, radiusSol, hashName(seedName), nature, seedName),
  });
  star.kind = 'star';
  return star;
}

/** A neutron star: a pulsar's beams and field close to, a hard blue point from its planets. */
function neutronBody(seedName, massSol) {
  const random = seeded(hashName(`${seedName}:pulsar`));
  const star = new Star({ radiusKm: NEUTRON_STAR_KM, colour: [0.72, 0.85, 1.25], intensity: 1.4 });
  const spec = {
    key: `ns:${seedName}`, name: seedName, type: random() < 0.15 ? 'magnetar' : 'pulsar', periodS: 0.02 + random() ** 2 * 3,
    massSol, ra: 0, dec: 0, distPc: 0,
  };
  const pulsar = new NeutronStar(spec);
  star.group.add(pulsar.group);
  // The pulsar brings its own surface; the plain disc would sit inside it.
  star.mesh.scale.setScalar(0.5);
  const update = star.update.bind(star);
  star.update = (o) => {
    update(o);
    pulsar.update(o.time, o.distanceKm, o.cameraQuaternion ?? new Quaternion());
  };
  star.kind = 'neutron-star';
  star.spec = spec;
  return star;
}

/** A black hole. It is drawn by the same pass as every other one, so it only stands here for where it is. */
function holeBody(seedName, massSol, feeding, look) {
  const random = seeded(hashName(`${seedName}:hole`));
  const hole = new BlackHole({
    key: seedName, name: seedName, massSol, spin: 0.3 + random() * 0.65, inclinationDeg: 20 + random() * 60,
    jet: feeding && random() < 0.6 ? 1 : 0, jetPc: 0.0004, brightness: feeding ? 0.8 : 0.05,
    activity: feeding ? 'X-ray binary' : 'Dormant', generated: true, ra: 0, dec: 0, distPc: 0, ...look,
  });
  return { kind: 'black-hole', radius: hole.rs, group: new Group(), spec: hole.spec, hole, update() {} };
}

export function bodyFor({ cls, teff, radiusSol, massSol, close, look, nature }, seedName) {
  if (cls === 'black-hole') return holeBody(seedName, massSol, close, look);
  if (cls === 'neutron-star') return neutronBody(seedName, massSol);
  return starBody(teff, radiusSol, seedName, nature);
}

/** The name of what one of a system's suns is, for people. */
export function describeSun({ cls, whiteDwarf, teff, radiusSol, massSol }) {
  const mass = `${massSol?.toFixed(massSol < 10 ? 1 : 0)} \u00d7 Sun`;
  if (cls === 'black-hole') return `Black hole, ${mass}`;
  if (cls === 'neutron-star') return `Neutron star, ${mass}`;
  if (whiteDwarf || cls === 'white-dwarf') return 'White dwarf';
  return `${starClass({ teff, radiusSol, massSol })}, ${Math.round(teff).toLocaleString('en-US')} K, ${radiusSol.toFixed(2)} \u00d7 the Sun\u2019s size`;
}

/**
 * A catalogued black hole and what it is paired with, a star or a second hole,
 * going round the point between them. Both move: the lighter one furthest.
 */
export class HolePair {
  constructor(key, hole) {
    const { companion: c } = hole.spec;
    this.key = key;
    this.hole = hole;
    this.home = hole.world.clone();
    this.massA = hole.spec.massSol;
    this.massB = c.massSol ?? Math.min(Math.max(c.lum, 0.02) ** (1 / 3.5), 45);
    this.sepKm = (c.sepAu ?? 0) * AU_KM || c.sepKm;
    this.name = c.name;
    this.kind = c.kind ?? 'star';
    this.partnerKey = `${key}:b`;
    this.baryKey = `${key}:bary`;
    this.teff = c.teff;
    this.luminositySol = c.lum ?? 0;
    // Filling no more than its share of the space between them.
    this.radiusSol = c.teff ? Math.min(Math.sqrt(c.lum) * (5772 / c.teff) ** 2, (this.sepKm / SOLAR_RADIUS_KM) * 0.42) : 0;
    this.radius = this.kind === 'star' ? this.radiusSol * SOLAR_RADIUS_KM : 2.953 * this.massB;
    this.periodS = 2 * Math.PI * Math.sqrt(this.sepKm ** 3 / ((this.massA + this.massB) * 1.32712440018e11));
    this.phase = (hashName(key) % 6283) / 1000;
    this.localA = new Vector3();
    this.localB = new Vector3();
    this.world = this.home.clone();
    this.axisX = new Vector3(1, 0, 0).applyQuaternion(hole.group.quaternion);
    this.axisZ = new Vector3(0, 0, 1).applyQuaternion(hole.group.quaternion);
    this.star = null;
  }

  /** How far each stands from the point they circle, km. */
  get radii() {
    const total = this.massA + this.massB;
    return [this.sepKm * this.massB / total, this.sepKm * this.massA / total];
  }

  get periodDays() { return this.periodS / DAY; }

  spec() {
    return { ...(this.partner?.spec ?? {}), key: this.partnerKey, name: this.name, massSol: this.massB, radiusKm: this.radius, parent: this.key };
  }

  /** The partner is only built once the camera comes near enough to see it. */
  build() {
    if (this.kind === 'star' && !this.star) this.star = starBody(this.teff, this.radiusSol, this.name);
    return this.star;
  }

  place(seconds) {
    const angle = this.phase + ((seconds / this.periodS) % 1) * Math.PI * 2;
    const [a, b] = this.radii;
    this.localB.copy(this.axisX).multiplyScalar(Math.cos(angle)).addScaledVector(this.axisZ, Math.sin(angle));
    this.localA.copy(this.localB).multiplyScalar(-a);
    this.localB.multiplyScalar(b);
    this.hole.world.copy(this.home).add(this.localA);
    this.world.copy(this.home).add(this.localB);
    if (this.partner) this.partner.world.copy(this.world);
  }

  localOf(key) {
    if (key === this.key) return this.localA;
    if (key === this.partnerKey) return this.localB;
    return key === this.baryKey ? ORIGIN : null;
  }
}
const ORIGIN = Object.freeze(new Vector3());
