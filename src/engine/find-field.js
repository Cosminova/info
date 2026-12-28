import { BufferGeometry, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { hashName, rng } from './classify.js';
import { clamp } from './find-mesh.js';
import { model } from './find-factory.js';
import { plumeMaterial, shadowMaterial, standingMaterial } from './find-material.js';
import { findsOf, wildOf } from './finds.js';

/**
 * Puts the finds of a world on its ground, near whoever is walking there.
 *
 * Each place is a small group on the planet with its own origin, so positions
 * stay exact in single precision. Models come from a worker and heights from
 * the graphics card, both a little later than they are asked for, so a place
 * appears once both are in: far off, and fading in, long before you reach it.
 */

const Y = new Vector3(0, 1, 0);
const TAU = Math.PI * 2;
/** Across a patch of ground that has its own things to come across. */
const CELL_KM = 0.3;
const REACH = { formation: 1.9, life: 0.5, place: 60 };
const WILD_REACH = { formation: 0.8, life: 0.42 };
const PLUME_PARTS = 240;
const BATCH = 64;

const turned = new Quaternion();
const stood = new Quaternion();
const size = new Vector3();
const at = new Vector3();
const matrix = new Matrix4();

/** East and north on the ground at `dir`. */
function frameAt(dir) {
  const e = new Vector3().crossVectors(Math.abs(dir.y) < 0.95 ? Y : new Vector3(1, 0, 0), dir).normalize();
  return { e, n: new Vector3().crossVectors(dir, e) };
}

/** How far from the middle of its ground a kind of animal wanders, in metres: small ones keep closer. */
export const rangeOf = (figures) => (figures.flies ? 34 : clamp(5 + figures.height * 7, 8, 34));

/** One place that is standing on the ground now. */
class Placed {
  constructor(field, site) {
    this.field = field;
    this.site = site;
    this.group = new Group();
    this.random = rng(site.seed ?? hashName(site.id));
    Object.assign(this, frameAt(site.dir));
    this.things = [];
    this.meshes = [];
    this.ready = false;
    this.dead = false;
    this.models = null;
    Promise.all(site.orders.map((o) => model(o))).then((models) => {
      if (this.dead) return;
      this.models = models;
      this._plan();
    }).catch((error) => { console.warn('A find could not be built:', error); this.dead = true; });
  }

  get moves() { return this.site.species?.group === 'Animal'; }

  /** Metres east and north of the middle of this place, as a direction. */
  dirAt(x, z, out = new Vector3()) {
    const k = 0.001 / this.field.radius;
    return out.copy(this.site.dir).addScaledVector(this.e, x * k).addScaledVector(this.n, z * k).normalize();
  }

  /** Metres east and north of here that a direction lies. */
  offsetOf(dir) {
    const k = this.field.radius * 1000;
    return [dir.dot(this.e) * k, dir.dot(this.n) * k];
  }

  /** Decides where in the place each thing goes; heights are asked for next. */
  _plan() {
    const { site, random, models } = this, figures = models[0]?.figures ?? {};
    const count = this.moves ? figures.herd[0] + Math.floor(random() * (figures.herd[1] - figures.herd[0] + 1)) : site.count;
    const plume = Boolean(site.plume && !site.orders.length);
    this.home = this.moves ? rangeOf(figures) : site.spread;
    for (let i = 0; i < (plume ? 1 : count); i++) {
      const own = models[i % Math.max(models.length, 1)]?.figures ?? { reachM: 0 };
      // Sunflower spacing, shaken: spread out without lining up.
      const spread = Math.max(this.home, (figures.reachM ?? 0) * Math.sqrt(count) * 1.15), a = i * 2.399963 + random() * 0.8, r = count > 1 ? spread * Math.sqrt((i + 0.35) / count) * (0.8 + random() * 0.3) : 0;
      this.things.push({
        model: models.length ? i % models.length : -1, x: Math.cos(a) * r, z: Math.sin(a) * r, scale: count > 1 || this.site.wild ? 0.7 + random() * 0.65 : 1, own: random(),
        heading: count > 1 ? random() * TAU : site.heading, y: NaN, foot: own.footM ?? 0, reach: own.reachM ?? 0, top: own.topM ?? (site.plume ? site.plume.heightM * 0.4 : 0),
        state: 'graze', until: 2 + random() * 9, speed: 0, stride: random(), down: 0, tx: 0, tz: 0,
      });
    }
    this.asks = [];
    for (const t of this.things) {
      this.asks.push(this.dirAt(t.x, t.z));
      // Something with a base needs to know the ground under all of it.
      if (site.sort === 'formation' && this.things.length <= 16) for (let k = 0; k < 3; k++) { const g = (k / 3) * TAU + 0.5, r = clamp(t.foot * 0.8, 1.5, 16) * t.scale; this.asks.push(this.dirAt(t.x + Math.cos(g) * r, t.z + Math.sin(g) * r)); }
    }
  }

  /** The heights asked for in `asks`, in km. */
  settle(heights) {
    const { field, site } = this, sea = field.seaKm;
    const per = Math.round(this.asks.length / this.things.length), kept = [];
    let low = Infinity;
    this.things.forEach((t, i) => {
      const h = Array.from(heights.slice(i * per, i * per + per));
      if (!h.length || !h.every(Number.isFinite)) return;
      const bottom = Math.min(...h), top = Math.max(...h);
      if (sea !== null && bottom < sea + 0.002) return;
      if (per > 1 && site.wild && top - bottom > 0.0045) return;
      t.y = per > 1 ? bottom + (top - bottom) * 0.1 : h[0];
      t.to = t.y;
      t.lift = t.y - h[0];
      low = Math.min(low, t.y);
      kept.push(t);
    });
    this.things = kept;
    this.asks = null;
    this.ready = true;
    if (!kept.length) return;
    this.base = low;
    this.group.position.copy(site.dir).multiplyScalar(field.radius + low).multiply(field.axes);
    this._draw();
  }

  _draw() {
    const { field, site } = this;
    const life = site.sort === 'life', far = life ? (this.site.wild ? 0.42 : 0.6) : 2.4;
    this.models.forEach((made, which) => {
      const mine = this.things.filter((t) => t.model === which);
      if (!mine.length) return;
      const geometry = new BufferGeometry();
      for (const [name, a] of Object.entries(made.geometry.attributes)) geometry.setAttribute(name, a);
      geometry.setIndex(made.geometry.index);
      geometry.boundingSphere = made.geometry.boundingSphere;
      const lives = new InstancedBufferAttribute(new Float32Array(mine.length * 4), 4), floors = new InstancedBufferAttribute(new Float32Array(mine.length), 1);
      lives.setUsage(DynamicDrawUsage);
      floors.setUsage(DynamicDrawUsage);
      geometry.setAttribute('instanceLife', lives);
      geometry.setAttribute('instanceFloor', floors);
      const { figures } = made;
      const plant = life && !this.moves;
      const solid = standingMaterial(field.planet, field.clock, { gloss: site.gloss ?? 0, thin: plant ? 0.8 : site.thin ?? 0, far });
      const dark = shadowMaterial(field.planet, field.clock);
      for (const m of [solid, dark]) {
        m.uniforms.uReach.value = (figures.stride ?? 0) * 0.25;
        m.uniforms.uUnit.value = figures.unit ?? 1;
        const h = Math.max(figures.height ?? 1, 0.1);
        m.uniforms.uFlap.value.set(h * 0.12, site.kind === 'moth' ? 17 / Math.sqrt(h) : site.kind === 'ray' ? 3.4 / Math.sqrt(h) : 8 / Math.sqrt(h));
      }
      solid.uniforms.uEye = { value: new Vector3() };
      const mesh = new InstancedMesh(geometry, solid, mine.length);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.onBeforeRender = () => { solid.uniforms.uEye.value.copy(field.eye).sub(this.group.position); solid.uniformsNeedUpdate = true; };
      const shadow = new InstancedMesh(geometry, dark, mine.length);
      shadow.instanceMatrix = mesh.instanceMatrix;
      shadow.renderOrder = 5;
      for (const m of [mesh, shadow]) { m.frustumCulled = false; this.group.add(m); }
      this.meshes.push({ mesh, shadow, mine, lives, floors, figures });
    });
    this.write();
    if (site.plume) this._plume();
    field.root.add(this.group);
  }

  /** Puts every thing where it now is. */
  write() {
    const { field, site } = this, R = field.radius;
    for (const { mesh, mine, lives, floors, figures } of this.meshes) {
      mine.forEach((t, i) => {
        const dir = this.dirAt(t.x, t.z, at), up = figures.flies ? t.up ?? 0 : 0;
        stood.setFromUnitVectors(Y, dir);
        turned.setFromAxisAngle(Y, this._facing(dir) - t.heading);
        stood.multiply(turned);
        const s = t.scale / 1000;
        dir.multiplyScalar(R + t.y + up / 1000).multiply(field.axes).sub(this.group.position);
        matrix.compose(dir, stood, size.set(s, s, s));
        mesh.setMatrixAt(i, matrix);
        lives.setXYZW(i, t.stride, t.pace ?? 0, t.down, t.own);
        floors.setX(i, up / 1000);
      });
      mesh.instanceMatrix.needsUpdate = true;
      lives.needsUpdate = true;
      floors.needsUpdate = true;
    }
    this.site.at = this.group.position;
  }

  /** Which way, from north towards east, a model stood up here faces before it is turned. */
  _facing(dir) {
    if (this.north === undefined) {
      const z = new Vector3(0, 0, 1).applyQuaternion(new Quaternion().setFromUnitVectors(Y, dir));
      this.north = Math.atan2(z.dot(this.e), z.dot(this.n));
    }
    return this.north;
  }

  _plume() {
    const { field, site, random } = this, places = this.things, g = Math.max(field.gravity, 0.02);
    const parts = site.orders.length ? PLUME_PARTS : PLUME_PARTS * 3, count = places.length * parts, geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.instanceCount = count;
    const seed = new Float32Array(count * 4), vent = new Float32Array(count * 3), up = new Float32Array(count * 3), life = new Float32Array(count * 4);
    places.forEach((t, i) => {
      t.y0 = t.y;
      const dir = this.dirAt(t.x, t.z), foot = dir.clone().multiplyScalar(field.radius + t.y).multiply(field.axes).sub(this.group.position);
      const rhythm = [14 + random() * 22, random(), 0.5 + random() * 0.7, 0];
      for (let k = 0; k < parts; k++) {
        const j = i * parts + k;
        for (let c = 0; c < 4; c++) seed[j * 4 + c] = random();
        foot.toArray(vent, j * 3);
        dir.toArray(up, j * 3);
        life.set(rhythm, j * 4);
      }
    });
    geometry.setAttribute('seed', new InstancedBufferAttribute(seed, 4));
    geometry.setAttribute('vent', new InstancedBufferAttribute(vent, 3));
    geometry.setAttribute('ventUp', new InstancedBufferAttribute(up, 3));
    geometry.setAttribute('ventLife', new InstancedBufferAttribute(life, 4));
    const airy = field.air > 0.05, high = site.plume.heightM * (airy ? 1 : clamp(0.6 / g, 1, 4));
    const material = plumeMaterial(field.planet, { ...field.clock, uDay: field.plumeDay }, { heightM: high, fallS: airy ? 5 + high * 0.05 : clamp(2 * Math.sqrt((2 * high) / (g * 9.81)), 4, 46), wind: airy ? 0.6 * field.air : 0, tint: site.plume.tint, steady: site.plume.steady ? 1 : 0 });
    this.plume = new Mesh(geometry, material);
    this.plume.frustumCulled = false;
    this.plume.renderOrder = 8;
    this.group.add(this.plume);
  }

  /**
   * How much relief is drawn at a spot depends on where it is seen from, by a
   * metre and more on high ground, so what stands still has to follow it too.
   */
  follow(dt) {
    let far = 0;
    for (const t of this.things) {
      const gap = t.to - t.y;
      if (!(Math.abs(gap) > 0.00001)) continue;
      far = Math.max(far, Math.abs(gap));
      t.y += gap * Math.min(1, dt * 6);
    }
    if (far < 0.00001) return;
    this.write();
    if (this.plume) this.plume.position.copy(this.site.dir).multiplyScalar(this.things[0].y - this.things[0].y0);
  }

  /** One step in the life of a herd. `walker` is metres east and north of here. */
  step(dt, now, walker) {
    const { figures } = this.models[0], { home } = this, flies = figures.flies;
    for (const t of this.things) {
      if (flies) {
        this._drift(t, dt, now, figures);
        continue;
      }
      const wx = t.x - walker[0], wz = t.z - walker[1], away = Math.hypot(wx, wz), tall = (figures.height ?? 1) * t.scale;
      t.until -= dt;
      const shy = clamp(5 + 7 / Math.max(tall, 0.5), 5.5, 15);
      if (away < shy && t.state !== 'flee' && figures.speed > 0.12) {
        t.state = 'flee';
        t.until = 2.5 + t.own * 2;
        const a = Math.atan2(wx, wz) + (t.own - 0.5) * 1.2;
        t.tx = t.x + Math.sin(a) * 60;
        t.tz = t.z + Math.cos(a) * 60;
      } else if (t.until <= 0) {
        if (t.state === 'graze') {
          const a = this.random() * TAU, r = home * Math.sqrt(this.random());
          t.state = 'walk';
          t.tx = Math.cos(a) * r;
          t.tz = Math.sin(a) * r;
          t.until = 40;
        } else {
          t.state = 'graze';
          t.until = 4 + this.random() * 11;
        }
      }
      const dx = t.tx - t.x, dz = t.tz - t.z, left = Math.hypot(dx, dz);
      if (t.state === 'walk' && left < tall * 0.6 + 0.5) { t.state = 'graze'; t.until = 4 + this.random() * 11; }
      const top = figures.speed * t.scale * (t.state === 'flee' ? 2.6 : 1), wanted = t.state === 'graze' ? 0 : top;
      t.speed += (wanted - t.speed) * Math.min(1, dt * (t.state === 'flee' ? 4 : 1.6));
      if (t.state !== 'graze') {
        const turn = Math.atan2(Math.sin(Math.atan2(dx, dz) - t.heading), Math.cos(Math.atan2(dx, dz) - t.heading));
        t.heading += clamp(turn, -1, 1) * Math.min(1, dt * (t.state === 'flee' ? 5 : 1.7));
      }
      t.x += Math.sin(t.heading) * t.speed * dt;
      t.z += Math.cos(t.heading) * t.speed * dt;
      t.stride = (t.stride + (t.speed * dt) / Math.max(figures.stride * t.scale, 0.05)) % 1;
      t.pace = clamp(t.speed / Math.max(figures.speed * t.scale, 0.01), 0, 1.25);
      const eating = t.state === 'graze' && Math.sin(now * 0.23 + t.own * 40) > -0.2 ? 1 : 0;
      t.down += (eating - t.down) * Math.min(1, dt * 1.3);
      if (Number.isFinite(t.to)) t.y += (t.to - t.y) * Math.min(1, dt * 7);
    }
    this.write();
  }

  _drift(t, dt, now, figures) {
    const [lo, hi] = figures.flies, slow = figures.speed < 1;
    const r = 12 + t.own * 46, w = ((t.own > 0.5 ? 1 : -1) * figures.speed) / r, a = now * w + t.own * TAU * 7;
    t.x = Math.cos(a) * r + Math.sin(now * 0.05 + t.own * 9) * 14;
    t.z = Math.sin(a) * r + Math.cos(now * 0.041 + t.own * 5) * 14;
    t.heading = slow ? t.own * TAU + now * 0.03 : Math.atan2(-Math.sin(a) * w, Math.cos(a) * w);
    t.up = lo + (hi - lo) * (0.5 + 0.5 * Math.sin(now * (slow ? 0.12 : 0.27) + t.own * 30));
    t.pace = 0;
    if (Number.isFinite(t.to)) t.y += (t.to - t.y) * Math.min(1, dt * 2.5);
  }

  dispose() {
    this.dead = true;
    this.group.removeFromParent();
    for (const { mesh, shadow } of this.meshes) {
      // The shape is shared with every other place that uses it; only what is this place's own goes.
      const g = mesh.geometry;
      for (const name of ['position', 'normal', 'colour', 'glow', 'motion']) g.deleteAttribute(name);
      g.setIndex(null);
      g.dispose();
      mesh.material.dispose();
      shadow.material.dispose();
      mesh.dispose();
    }
    this.plume?.geometry.dispose();
    this.plume?.material.dispose();
  }
}

export class FindField {
  constructor({ renderer }) {
    this.renderer = renderer;
    this.root = new Group();
    this.root.name = 'finds';
    this.clock = { uTime: { value: 0 }, uDay: { value: 1 }, uShade: { value: 0.5 } };
    /** A plume stands up into the sunlight long after the ground under it is dark. */
    this.plumeDay = { value: 1 };
    this.eye = new Vector3();
    this.worlds = new Map();
    this.placed = new Map();
    this.probe = {};
    this.key = null;
    this.turn = 0;
  }

  /** What is to be found on a world. Worked out once, the first time it is asked. */
  world(key, planet, spec, real) {
    let known = this.worlds.get(key);
    if (known?.planet !== planet) {
      const u = planet.material.uniforms, wet = u.uHasOcean?.value > 0 || spec.oceanFraction > 0;
      const seaKm = wet ? u.uSeaLevelKm.value : null;
      known = { planet, spec, seaKm, ...findsOf(spec, { real, seaKm, groundAt: (dirs) => Array.from(planet.standingHeightsKm(this.renderer, dirs)) }) };
      this.worlds.set(key, known);
      if (this.worlds.size > 12) this.worlds.delete(this.worlds.keys().next().value);
    }
    return known;
  }

  _enter(key, planet, spec, real) {
    this.leave();
    this.key = key;
    this.planet = planet;
    this.radius = planet.radius;
    this.axes = planet.material.uniforms.uAxisScale?.value ?? new Vector3(1, 1, 1);
    this.air = spec.atmosphere?.density ?? 0;
    this.gravity = clamp((spec.massEarth ?? (spec.radiusKm / 6371) ** 3) / (spec.radiusKm / 6371) ** 2, 0.01, 4) * (spec.massEarth ? 1 : 0.8);
    this.here = this.world(key, planet, spec, real);
    this.seaKm = this.here.seaKm;
    this.real = real;
    planet.spin.add(this.root);
  }

  leave() {
    if (!this.key) return;
    for (const p of this.placed.values()) p.dispose();
    this.placed.clear();
    this.root.removeFromParent();
    this._releaseProbe();
    this.key = null;
    this.here = null;
    this.scannedAt = null;
  }

  _releaseProbe() {
    const { probe } = this;
    this.probe = {};
    const release = () => { probe._probeTargetAsync?.target.dispose(); probe._probeMaterial?.dispose(); };
    if (probe._asyncProbe) probe._asyncProbe.then(release, release);
    else release();
  }

  /** The places near a direction, fixed and wild, that ought to be standing. */
  _wanted(dir) {
    const out = [], R = this.radius;
    for (const site of this.here.sites) if (site.dir.distanceTo(dir) * R < REACH[site.sort] && (site.orders.length || site.plume)) out.push([site.id, site]);
    if (this.real) return out;
    const lat = Math.asin(clamp(dir.y, -1, 1)), lon = Math.atan2(dir.z, dir.x), band = Math.floor((lat * R) / CELL_KM);
    for (let b = band - 2; b <= band + 2; b++) {
      const middle = ((b + 0.5) * CELL_KM) / R, around = Math.floor((TAU * R * Math.cos(middle)) / CELL_KM);
      if (Math.abs(middle) > 1.5 || around < 6) continue;
      const column = Math.floor(((lon + Math.PI) / TAU) * around);
      for (let c = column - 2; c <= column + 2; c++) {
        const cell = `${b}:${((c % around) + around) % around}`;
        this.cells ??= new Map();
        const name = `${this.key}|${cell}`;
        let made = this.cells.get(name);
        if (!made) {
          const la = middle, lo = ((c + 0.5) / around) * TAU - Math.PI, centre = new Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)), f = frameAt(centre);
          made = wildOf(this.here.spec, this.here.species, cell).map((w) => ({ ...w, dir: centre.clone().addScaledVector(f.e, (w.off[0] * CELL_KM * 2) / R).addScaledVector(f.n, (w.off[1] * CELL_KM * 2) / R).normalize() }));
          this.cells.set(name, made);
          if (this.cells.size > 600) this.cells.delete(this.cells.keys().next().value);
        }
        for (const w of made) if (w.dir.distanceTo(dir) * R < WILD_REACH[w.sort]) out.push([w.wildId, w]);
      }
    }
    return out;
  }

  /**
   * Once a frame. `eye` is the camera in the body's own frame, in km; `up` how
   * far it is above the ground.
   */
  update({ key, planet, spec, real, eye, up, dt, now, walking }) {
    if (!planet || up > 9 || key === 'earth') {
      this.leave();
      return;
    }
    if (this.key !== key || this.planet !== planet) this._enter(key, planet, spec, real);
    this.eye.copy(eye);
    const dir = (this.dir ??= new Vector3()).copy(eye).divide(this.axes).normalize(), u = planet.material.uniforms;
    this.clock.uTime.value = now % 7200;
    const sun = dir.dot(u.uSunDir.value), left = planet.sunLeft ?? 1;
    this.sun = sun;
    // Dusk is short without air to scatter the light.
    this.clock.uDay.value = clamp((sun + (this.air > 0 ? 0.07 : 0.0)) / (this.air > 0 ? 0.24 : 0.05), 0.006, 1) * (0.04 + 0.96 * left);
    this.plumeDay.value = this.air > 0 ? this.clock.uDay.value : clamp((sun + 0.3) / 0.3, 0.006, 1) * left;
    this.clock.uShade.value = clamp((sun - 0.02) / 0.12) * left * (this.air > 0 ? 0.6 : 0.88) * (1 - 0.7 * (planet.overcast ?? 0));
    if (!this.scannedAt || this.scannedAt.distanceTo(dir) * this.radius > 0.02) {
      this.scannedAt = dir.clone();
      const wanted = new Map(this._wanted(dir));
      for (const [id, p] of this.placed) if (!wanted.has(id)) { p.dispose(); this.placed.delete(id); }
      for (const [id, site] of wanted) if (!this.placed.has(id)) this.placed.set(id, new Placed(this, site));
    }
    const step = Math.min(dt, 0.1);
    this.walker = walking ? dir : null;
    for (const p of this.placed.values()) {
      if (!p.ready || !p.things.length) continue;
      if (p.moves) p.step(step, now, p.offsetOf(dir));
      else p.follow(step);
    }
    this._ask();
  }

  /**
   * One batch of heights at a time, of the ground as it is drawn now: new
   * places first, and between them the ground under what is already standing.
   */
  _ask() {
    if (this.probe._asyncProbe) return;
    const all = [...this.placed.values()].filter((p) => !p.dead);
    const fresh = all.filter((p) => p.asks).sort((a, b) => a.site.dir.distanceToSquared(this.dir) - b.site.dir.distanceToSquared(this.dir))[0];
    this.turn++;
    if (fresh && (this.turn % 3 || !all.some((p) => p.ready))) {
      this._heights(fresh.asks.slice(0, BATCH), (h) => fresh.settle(h));
      return;
    }
    const herd = all.filter((p) => p.ready).flatMap((p) => p.things.map((t) => [p, t]));
    if (!herd.length) return;
    const from = (this.next ?? 0) % herd.length, some = [...herd.slice(from), ...herd.slice(0, from)].slice(0, BATCH);
    this.next = from + some.length;
    this._heights(some.map(([p, t]) => p.dirAt(t.x + Math.sin(t.heading) * t.speed * 0.2, t.z + Math.cos(t.heading) * t.speed * 0.2)), (h) => some.forEach(([, t], i) => {
      if (Number.isFinite(h[i])) t.to = (this.seaKm === null ? h[i] : Math.max(h[i], this.seaKm - 0.0004)) + t.lift;
    }));
  }

  _heights(dirs, done) {
    const key = this.key, read = this.planet.groundHeightsKmAsync(this.renderer, dirs, { owner: this.probe });
    read?.then((h) => { if (this.key === key) done(h); }).catch((error) => console.warn('Heights for finds were lost:', error));
  }

  /** What the crosshair is on: the nearest thing along `ray`, or null. */
  lookedAt(ray, withinKm = 0.25) {
    let best = null;
    for (const p of this.placed.values()) {
      if (!p.ready) continue;
      const { figures } = p.models?.[0] ?? {};
      for (const t of p.things) {
        const high = ((t.top || 2) * t.scale) / 2000, up = (figures?.flies ? t.up ?? 0 : 0) / 1000;
        at.copy(p.dirAt(t.x, t.z)).multiplyScalar(this.radius + t.y + up + (figures?.flies ? 0 : high)).multiply(this.axes).sub(this.eye);
        const km = at.length(), r = Math.max(high, ((t.reach || 1) * t.scale) / 2600);
        if (km > withinKm + r) continue;
        const off = Math.acos(clamp(at.dot(ray) / Math.max(km, 1e-9), -1, 1)) - Math.atan2(r, km);
        const score = Math.max(off, 0) * 9 + km * 0.8;
        if (off < 0.045 && (!best || score < best.score)) best = { score, km, high: high * 2000, site: p.site.text ? p.site : { ...p.site, text: figures?.text ?? '' } };
      }
    }
    return best;
  }

  /** Keeps a walker from going through anything solid: moves `dir` to the outside of it. */
  keepOut(dir) {
    for (const p of this.placed.values()) {
      if (!p.ready || !p.site.solid) continue;
      const [x, z] = p.offsetOf(dir);
      for (const t of p.things) {
        const r = t.foot * t.scale + 0.5, dx = x - t.x, dz = z - t.z, d = Math.hypot(dx, dz);
        if (d >= r || d < 1e-6) continue;
        p.dirAt(t.x + (dx / d) * r, t.z + (dz / d) * r, dir);
        return dir;
      }
    }
    return dir;
  }

  stats() {
    return { places: this.placed.size, standing: [...this.placed.values()].filter((p) => p.ready && p.things.length).length, things: [...this.placed.values()].reduce((n, p) => n + (p.ready ? p.things.length : 0), 0) };
  }
}
