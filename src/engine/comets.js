import {
  AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, PlaneGeometry, Quaternion, ShaderMaterial, Vector3,
} from 'three';
import { AU_KM, GAUSS, minorPosition } from './minor-orbit.js';
import { cometVigour } from './minor-bodies.js';
import { hashName } from './classify.js';

/**
 * What the Sun does to a comet: the cloud round it, and its two tails.
 *
 * The dust tail is the sheet the dust really makes. Grains let go at different
 * times and pushed by sunlight to different degrees fall behind the comet along
 * different curves, all in the plane of its orbit; the sheet is drawn from
 * those curves, so it bends the way it should, fans out near the Sun, and
 * closes to a line seen edge on. The gas tail is blown straight out by the
 * solar wind. Both grow as the comet comes in and are gone past Jupiter.
 */

const MOST = 7;
const AGES = 44;
const PUSHES = 26;
const SHEETS = 9;
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

const sizeOf = (vigour) => clamp(vigour, 1e-4, 30) ** 0.28;
/** How long the dust tail gets, in km. */
const reachOf = (vigour, au) => 0.24 * sizeOf(vigour) * AU_KM * clamp(au, 0.25, 1.6);

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.28 + noise(p * 4.3 + 3.0) * 0.17; }
`;

const DUST_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 grain;       // distance 0..1, coarseness 0..1, sheet -1..1
  uniform vec3 uAway;
  uniform vec3 uBack;
  uniform vec3 uNormal;
  uniform float uReachKm;
  uniform float uCurl;
  uniform float uSpreadKm;
  varying vec3 vGrain;
  void main() {
    vGrain = grain;
    // A grain pushed b as hard as gravity pulls is b t^2 out after a time t and
    // has fallen b t^3 behind: fine dust goes nearly straight, coarse dust lags.
    float b = pow(0.025, grain.y);
    float lag = uCurl * sqrt(grain.x / b);
    lag /= 1.0 + 0.3 * lag;
    float open = sqrt(grain.x + 0.0004) * uSpreadKm;
    vec3 p = uAway * (grain.x * uReachKm)
           + uBack * (grain.x * uReachKm * lag + open * (grain.y - 0.5))
           + uNormal * (grain.z * open);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

const DUST_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vGrain;
  uniform float uStrength;
  uniform float uSeed;
  ${NOISE}
  void main() {
    #include <logdepthbuf_fragment>
    // On a sliver of a sheet these run past their ends, and the powers below
    // then have no answer.
    vec3 grain = clamp(vGrain, vec3(0.0, 0.0, -1.0), vec3(1.0));
    float out1 = grain.x, coarse = grain.y;
    float age = sqrt(out1 / pow(0.025, coarse));
    // Let go in puffs: faint bands where everything is of one age.
    float bands = 0.82 + 0.36 * noise(vec2(age * 21.0 + uSeed, coarse * 0.7)) * smoothstep(0.25, 0.7, age)
      + 0.14 * noise(vec2(age * 55.0, uSeed)) * smoothstep(0.4, 0.8, age);
    float streams = 0.84 + 0.32 * fbm(vec2(coarse * 6.0 + uSeed, out1 * 1.2));
    // Fullest among the fine grains, thinning away gently to the coarse side.
    float sides = smoothstep(0.0, 0.3, coarse) * pow(1.0 - coarse, 1.1) * 1.5;
    float along = pow(1.0 - out1, 2.6) * 0.13 / (out1 + 0.09) * smoothstep(2.6, 0.3, age);
    float thick = exp(-grain.z * grain.z * 3.6);
    float light = along * sides * thick * bands * streams;
    vec3 tint = mix(vec3(1.0, 0.93, 0.80), vec3(1.0, 0.84, 0.66), smoothstep(0.0, 0.7, out1));
    gl_FragColor = vec4(tint * light * uStrength, 1.0);
  }
`;

const GAS_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform vec3 uAway;
  uniform vec3 uSide;
  uniform float uLengthKm;
  uniform float uWidthKm;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    float along = uv.y;
    vec3 p = uAway * (along * uLengthKm) + uSide * ((uv.x - 0.5) * 2.0 * uWidthKm * (0.05 + 0.95 * pow(along, 0.8)));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

const GAS_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec2 vUv;
  uniform float uStrength;
  uniform float uSeed;
  uniform float uTime;
  ${NOISE}
  void main() {
    #include <logdepthbuf_fragment>
    float x = (vUv.x - 0.5) * 2.0;
    float y = vUv.y;
    // Many fine rays out of the head, that waver and break into knots as the
    // wind carries them off, in a haze of the same gas.
    float sway = (fbm(vec2(y * 3.5 - uTime * 0.05, uSeed)) - 0.5) * 0.55 * y;
    float ray = 0.0;
    for (int k = 0; k < 11; k++) {
      float f = float(k);
      float at = (hash(vec2(f, uSeed)) - 0.5) * 1.25 + sway * (0.5 + 0.9 * hash(vec2(f, 3.0)));
      float w = 0.018 + 0.06 * hash(vec2(f, 9.0)) + 0.05 * y;
      float far = 0.35 + 0.65 * hash(vec2(f, 5.0));
      float q = (x - at) / w;
      ray += exp(-q * q) * smoothstep(far, far * 0.2, y) * (0.15 + 1.1 * fbm(vec2(y * 11.0 - uTime * 0.09 + f * 5.0, f)));
    }
    float body = exp(-x * x * 5.0) * (0.3 + 0.35 * fbm(vec2(y * 7.0 - uTime * 0.07, x * 2.0 + uSeed)));
    float fall = max(1.0 - y, 0.0);
    float light = (ray * 0.34 + body) * fall * fall * (0.3 + 0.14 / (y + 0.07)) * smoothstep(1.0, 0.55, abs(x));
    gl_FragColor = vec4(mix(vec3(0.50, 0.74, 1.0), vec3(0.26, 0.50, 1.0), smoothstep(0.0, 0.45, y)) * light * uStrength, 1.0);
  }
`;

const COMA_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  uniform float uRadiusKm;
  varying vec2 vUv;
  void main() {
    vUv = position.xy;
    vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    mv.xy += position.xy * uRadiusKm;
    gl_Position = projectionMatrix * mv;
    #include <logdepthbuf_vertex>
  }
`;

const COMA_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec2 vUv;
  uniform float uStrength;
  uniform float uSeed;
  uniform float uInside;      // 1 once the camera is well within the cloud
  uniform float uNucleus;     // nucleus radius over coma radius
  uniform vec2 uSunward;      // towards the Sun, on the screen
  uniform float uTime;
  uniform float uPixel;       // coma radii a pixel covers
  uniform float uThin;        // less of it to look through from inside
  ${NOISE}
  void main() {
    #include <logdepthbuf_fragment>
    float r = length(vUv);
    if (r > 1.0) discard;
    float edge = (1.0 - r) * (1.0 - r);
    // Gas thins as one over the distance, so its brightness across the sky does.
    float cloud = 0.034 / (r + clamp(uPixel * 9.0, 1e-7, 0.014)) * edge * uThin;
    float core = exp(-pow(r / max(uPixel * 1.8, 1e-7), 2.0)) * 1.6 * (1.0 - uInside);
    vec3 dust = vec3(1.0, 0.9, 0.74);
    vec3 gas = vec3(0.62, 1.0, 0.86);
    vec3 light = mix(dust, gas, smoothstep(0.08, 0.7, r)) * cloud + dust * core;
    // Jets off the day side, seen from close by.
    float n = r / uNucleus;
    if (uInside > 0.01 && n < 60.0) {
      vec2 d = vUv / max(r, 1e-9);
      float turn = atan(d.y, d.x);
      float day = smoothstep(-0.25, 0.9, dot(d, uSunward));
      float jets = pow(noise(vec2(turn * 5.0 + uSeed, 1.0)), 3.0) + 0.7 * pow(noise(vec2(turn * 13.0, uSeed)), 4.0);
      jets *= 0.6 + 0.6 * fbm(vec2(turn * 9.0, n * 0.35 - uTime * 0.25));
      float reach = exp(-n * 0.09) / (0.6 + n * 0.35) * smoothstep(0.75, 1.15, n);
      light += dust * (jets * 1.1 * day + 0.05) * reach * uInside;
    }
    gl_FragColor = vec4(light * uStrength, 1.0);
  }
`;

function dustSheets() {
  const count = AGES * PUSHES * SHEETS;
  const grain = new Float32Array(count * 3);
  const index = [];
  let at = 0;
  for (let s = 0; s < SHEETS; s++) {
    for (let a = 0; a < AGES; a++) {
      for (let p = 0; p < PUSHES; p++) {
        const v = at / 3;
        grain[at++] = (a / (AGES - 1)) ** 2;
        grain[at++] = p / (PUSHES - 1);
        grain[at++] = (s / (SHEETS - 1)) * 2 - 1;
        if (a && p) index.push(v, v - 1, v - PUSHES, v - 1, v - PUSHES - 1, v - PUSHES);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('grain', new BufferAttribute(grain, 3));
  geometry.setIndex(index);
  return geometry;
}

const glow = (vertexShader, fragmentShader, uniforms) => new ShaderMaterial({
  vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
});
const value = (v) => ({ value: v });

class CometGlow {
  constructor(shapes) {
    this.group = new Group();
    this.dust = new Mesh(shapes.dust, glow(DUST_VERTEX, DUST_FRAGMENT, {
      uAway: value(new Vector3()), uBack: value(new Vector3()), uNormal: value(new Vector3()),
      uReachKm: value(1), uCurl: value(0.3), uSpreadKm: value(1), uStrength: value(1), uSeed: value(0),
    }));
    this.gas = new Mesh(shapes.plane, glow(GAS_VERTEX, GAS_FRAGMENT, {
      uAway: value(new Vector3()), uSide: value(new Vector3()), uLengthKm: value(1), uWidthKm: value(1),
      uStrength: value(1), uSeed: value(0), uTime: value(0),
    }));
    this.coma = new Mesh(shapes.plane2, glow(COMA_VERTEX, COMA_FRAGMENT, {
      uRadiusKm: value(1), uStrength: value(1), uSeed: value(0), uInside: value(0), uNucleus: value(0.001),
      uSunward: value({ x: 0, y: 1 }), uTime: value(0), uPixel: value(0.01), uThin: value(1),
    }));
    this.parts = [this.dust, this.gas, this.coma];
    this.parts.forEach((mesh, i) => { mesh.frustumCulled = false; mesh.renderOrder = 6 + i; this.group.add(mesh); });
  }
}

export class CometField {
  constructor(minor) {
    this.minor = minor;
    this.group = new Group();
    this.group.name = 'comets';
    const shapes = { dust: dustSheets(), plane: new PlaneGeometry(1, 1, 1, 40), plane2: new PlaneGeometry(2, 2) };
    this.slots = Array.from({ length: MOST }, () => {
      const slot = new CometGlow(shapes);
      slot.group.visible = false;
      this.group.add(slot.group);
      return slot;
    });
    /** The ones lit up now: `{ key, world, vigour }`, for labels and clicks. */
    this.lit = [];
    this.rankedAt = -Infinity;
    this.best = [];
    this.tmp = { v: new Vector3(), away: new Vector3(), ahead: new Vector3(), look: new Vector3(), next: new Vector3(), sun: new Vector3(), turn: new Quaternion() };
  }

  /**
   * Where to look at a comet from while it has a tail: off to the side, far
   * enough back to have it all in view. Null for a bare, dark nucleus.
   */
  vantage(key, jd) {
    const entry = this.minor.rows.get(key);
    if (!entry?.comet) return null;
    const orbit = this.minor.orbitOf(entry);
    const at = minorPosition(orbit, jd, new Vector3());
    const au = at.length() / AU_KM;
    const vigour = cometVigour(entry.row, au);
    if (vigour < 1.5e-3) return null;
    const away = at.clone().normalize();
    const ahead = minorPosition(orbit, jd + 0.02, new Vector3()).sub(at);
    ahead.addScaledVector(away, -ahead.dot(away)).normalize();
    const over = new Vector3().crossVectors(away, ahead);
    if (over.y < 0) over.negate();
    return { distanceKm: reachOf(vigour, au) * 1.7, direction: over.multiplyScalar(0.8).addScaledVector(ahead, 0.35).addScaledVector(away, 0.3).normalize() };
  }

  /** The brightest few on this date, out of all of them. */
  rank(jd) {
    if (Math.abs(jd - this.rankedAt) < 4) return;
    this.rankedAt = jd;
    const scored = [];
    for (const entry of this.minor.comets) {
      const orbit = this.minor.orbitOf(entry);
      // Not within a decade of coming in: nowhere near the Sun, so dark.
      const away = orbit.periodDays < Infinity ? 0 : Math.abs(jd - orbit.tp);
      if (away > 3600) continue;
      const au = minorPosition(orbit, jd, this.tmp.v).length() / AU_KM;
      if (au > 6) continue;
      const vigour = cometVigour(entry.row, au);
      if (vigour > 0.002) scored.push({ entry, vigour });
    }
    this.best = scored.sort((a, b) => b.vigour - a.vigour).slice(0, MOST - 1).map((s) => s.entry);
  }

  /**
   * @param {object} o
   * @param {number} o.jd
   * @param {string} o.target what is being looked at, which is always drawn if it is a comet
   * @param {(group: object, world: Vector3, key: string) => void} o.place
   */
  update({ jd, target, place, camera, pixelsPerRadian, time, show }) {
    this.lit = [];
    for (const slot of this.slots) slot.group.visible = false;
    if (!show) return;
    this.rank(jd);
    const wanted = [...this.best];
    const chosen = this.minor.rows.get(target);
    if (chosen?.comet && !wanted.includes(chosen)) wanted.unshift(chosen);
    const { away, ahead, look, next } = this.tmp;
    wanted.slice(0, MOST).forEach((entry, i) => {
      const slot = this.slots[i];
      slot.world ??= new Vector3();
      const orbit = this.minor.orbitOf(entry);
      minorPosition(orbit, jd, slot.world);
      const au = slot.world.length() / AU_KM;
      const vigour = cometVigour(entry.row, au);
      if (vigour < 2e-5) return;
      this.lit.push({ key: entry.key, world: slot.world, vigour, radiusKm: this.minor.spec(entry.key).radiusKm });
      place(slot.group, slot.world, entry.key);
      slot.group.visible = true;

      const seed = (hashName(entry.key) % 1000) / 10;
      const size = sizeOf(vigour);
      away.copy(slot.world).normalize();
      minorPosition(orbit, jd + 0.02, next);
      ahead.copy(next).sub(slot.world).addScaledVector(away, -next.sub(slot.world).dot(away));
      const across = ahead.length() / 0.02 / AU_KM;
      ahead.normalize();
      const distance = slot.group.position.length();
      look.copy(slot.group.position).normalize();
      const strength = clamp(0.2 + 0.22 * Math.log10(vigour * 1e3 + 1), 0, 1.15) * clamp(vigour / 2e-4, 0, 1);

      // How far the dust gets in the weeks it stays bright, and how much its
      // slower circling leaves it behind: both follow from the orbit.
      const reach = reachOf(vigour, au);
      const weeks = Math.sqrt((2 * reach) / AU_KM) * au / GAUSS;
      const d = slot.dust.material.uniforms;
      d.uAway.value.copy(away);
      d.uBack.value.copy(ahead).negate();
      d.uNormal.value.crossVectors(away, ahead);
      d.uReachKm.value = reach;
      d.uCurl.value = clamp((2 / 3) * (across / au) * weeks, 0.12, 1.3);
      d.uSpreadKm.value = reach * 0.12;
      // Edge on, every sheet is behind every other.
      const flat = Math.abs(look.dot(d.uNormal.value));
      d.uStrength.value = 0.6 * strength * (0.35 + 0.65 * flat);
      d.uSeed.value = seed;

      const g = slot.gas.material.uniforms;
      g.uAway.value.copy(away).addScaledVector(ahead, -0.06).normalize();
      g.uSide.value.crossVectors(g.uAway.value, look).normalize();
      g.uLengthKm.value = reach * 1.7;
      g.uWidthKm.value = reach * 0.13;
      g.uStrength.value = 0.36 * strength * clamp(1.6 / au, 0.15, 1) * Math.sqrt(1 - Math.min(look.dot(away) ** 2, 0.98));
      g.uSeed.value = seed;
      g.uTime.value = time;

      const c = slot.coma.material.uniforms;
      const comaKm = clamp(1.5e6 * size, 2e4, 4e6);
      const nucleus = this.minor.spec(entry.key).radiusKm;
      c.uRadiusKm.value = comaKm;
      c.uNucleus.value = nucleus / comaKm;
      c.uInside.value = 1 - clamp((Math.log10(distance / comaKm) + 2.4) / 1.7, 0, 1);
      c.uThin.value = clamp(distance / comaKm, 0, 1);
      c.uStrength.value = strength * 1.1;
      c.uPixel.value = distance / pixelsPerRadian / comaKm;
      c.uSeed.value = seed;
      c.uTime.value = time;
      const sun = this.tmp.sun.copy(away).negate().applyQuaternion(this.tmp.turn.copy(camera.quaternion).invert());
      const flatSun = Math.hypot(sun.x, sun.y) || 1;
      c.uSunward.value.x = sun.x / flatSun;
      c.uSunward.value.y = sun.y / flatSun;
      // A tail is emptier than any vacuum made on Earth: from within it there is
      // nothing to see, only from far enough off to look through all of it.
      const near = clamp(distance / (reach * 0.55), 0, 1) ** 0.85;
      d.uStrength.value *= near;
      g.uStrength.value *= near;
    });
  }
}
