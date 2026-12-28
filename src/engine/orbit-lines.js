import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Group, Line, LineBasicMaterial, LineLoop, LineSegments, Quaternion, Vector3,
} from 'three';
import { dateToJulianDay, J2000 } from '../astro.js';
import { heliocentric, PLANETS } from '../solar.js';
import { exoOrbit, moonOrbit, orbitPath } from './kepler.js';
import { minorPath } from './minor-orbit.js';
import { moonOffset } from './real-sky.js';
import { CHARON_SHARE } from './universe.js';

const AU_KM = 149597870.7;
const SEGMENTS = 360;

/**
 * Orbit paths, drawn as loops relative to whatever each body goes round.
 *
 * Solar System planets are traced through their own osculating elements over
 * one period, so the ellipses are the real ones, eccentric and inclined; moons
 * and the planets of other stars are drawn from the same Kepler ellipses they
 * are moved along.
 * Each loop is positioned on its parent every frame, by the same floating
 * origin as the bodies, and stays in single precision only relative to it.
 */
export function createOrbitLines() {
  const group = new Group();
  group.name = 'orbit-lines';
  group.visible = false;
  const planetMaterial = new LineBasicMaterial({
    color: 0x5a8fd8, transparent: true, opacity: 0.55, blending: AdditiveBlending, depthWrite: false,
  });
  const moonMaterial = new LineBasicMaterial({
    color: 0x4f7a9a, transparent: true, opacity: 0.4, blending: AdditiveBlending, depthWrite: false,
  });
  const starMaterial = new LineBasicMaterial({
    color: 0xffc46b, transparent: true, opacity: 0.7, blending: AdditiveBlending, depthWrite: false,
  });
  // Drawn over everything: it marks an empty point, and has nothing to be behind.
  const markMaterial = new LineBasicMaterial({
    color: 0xffd894, transparent: true, opacity: 0.95, blending: AdditiveBlending, depthWrite: false, depthTest: false,
  });
  /** @type {{line: LineLoop, parentKey: string, frameKey: string | null, world: () => Vector3}[]} */
  let solar = [];
  let exo = [];
  let solarBuiltAt = -Infinity;
  let exoFor = null;

  const loop = (points, material, closed = true) => {
    const array = new Float32Array(points.length * 3);
    points.forEach((p, i) => {
      array[i * 3] = p.x;
      array[i * 3 + 1] = p.y;
      array[i * 3 + 2] = p.z;
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(array, 3));
    const line = closed ? new LineLoop(geometry, material) : new Line(geometry, material);
    line.frustumCulled = false;
    line.renderOrder = 3;
    group.add(line);
    return line;
  };
  const ellipse = (orbit, tilt = null) => {
    const points = orbitPath(orbit, SEGMENTS, () => new Vector3());
    if (tilt) for (const p of points) p.applyQuaternion(tilt);
    return points;
  };
  /** A ring with a cross through it, kept the same size on screen, for a barycentre. */
  const markGeometry = (() => {
    const p = [];
    for (let k = 0; k < 32; k++) {
      for (const j of [k, k + 1]) p.push(Math.cos(j * Math.PI / 16) * 0.62, Math.sin(j * Math.PI / 16) * 0.62, 0);
    }
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) p.push(x * 0.2, y * 0.2, 0, x, y, 0);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
    return geometry;
  })();
  const marks = [];
  let marksUsed = 0;
  const MARK_PX = 9;
  function mark(world, key, place, facing, pixelsPerRadian) {
    let line = marks[marksUsed];
    if (!line) {
      line = marks[marksUsed] = new LineSegments(markGeometry, markMaterial);
      line.frustumCulled = false;
      line.renderOrder = 30;
      group.add(line);
    }
    marksUsed++;
    place(line, world, key);
    line.quaternion.copy(facing);
    line.scale.setScalar(line.position.length() * MARK_PX / Math.max(pixelsPerRadian, 1));
    line.visible = true;
  }
  /** A circle in the plane a star or a hole goes round in. */
  const circle = (km, along, across) => Array.from({ length: SEGMENTS }, (_, k) => {
    const t = (k / SEGMENTS) * Math.PI * 2;
    return along.clone().multiplyScalar(Math.cos(t) * km).addScaledVector(across, Math.sin(t) * km);
  });
  const flat = new Quaternion();
  const pairs = new Map();
  const small = new Map();
  const centreWorld = new Vector3();
  const fromHost = new Vector3();
  const clear = (list) => {
    for (const item of list) {
      item.line.geometry.dispose();
      item.line.removeFromParent();
    }
  };

  function buildSolar(universe, date) {
    clear(solar);
    solar = [];
    const T = (dateToJulianDay(date) - J2000) / 36525;
    for (const [key, planet] of Object.entries(PLANETS)) {
      if (!universe.get(key)) continue;
      const periodCenturies = 360 / Math.max(planet.rates[3], 1e-6);
      const points = [];
      for (let k = 0; k < SEGMENTS; k++) {
        const h = heliocentric(planet, T + (k / SEGMENTS) * periodCenturies);
        points.push(new Vector3(h.x * AU_KM, h.z * AU_KM, -h.y * AU_KM));
      }
      solar.push({ line: loop(points, planetMaterial), parentKey: 'sun', frameKey: null });
    }
    for (const state of universe.states.values()) {
      const spec = state.spec;
      if (!spec.orbitKm || spec.parent === 'sun') continue;
      const parent = universe.get(spec.parent);
      if (!parent) continue;
      if (spec.key === 'charon') {
        // Both of them, round the point between.
        const whole = ellipse(moonOrbit(spec), parent.tilt);
        for (const [share, centre] of [[1 - CHARON_SHARE, 'pluto:bary'], [CHARON_SHARE, 'pluto:bary']]) {
          solar.push({ line: loop(whole.map((p) => p.clone().multiplyScalar(share)), moonMaterial), parentKey: centre, frameKey: null });
        }
        continue;
      }
      if (spec.key === 'moon') {
        const days = dateToJulianDay(date) - J2000;
        const points = Array.from({ length: SEGMENTS }, (_, k) => moonOffset(days + (k / SEGMENTS - 0.5) * 27.55));
        solar.push({ line: loop(points, moonMaterial), parentKey: 'earth', frameKey: 'earth' });
        continue;
      }
      solar.push({
        line: loop(ellipse(moonOrbit(spec), parent.tilt), moonMaterial),
        parentKey: spec.parent,
        frameKey: spec.parent,
      });
    }
  }

  function buildExo(system) {
    clear(exo);
    exo = [];
    exoFor = system;
    if (!system) return;
    // The stars' own paths, each round the point it shares with the others and
    // not round one of them: equal suns chase each other round one circle, and
    // a heavy one barely moves inside the wide sweep of a light one.
    const { AB, BC, all } = system.centres;
    const [a, b, c] = system.suns;
    const path = (sun, km, centre) => {
      const across = new Vector3(0, Math.sin(sun.incl), Math.cos(sun.incl));
      exo.push({ line: loop(circle(km, new Vector3(1, 0, 0), across), starMaterial), centre });
    };
    /** Two parties, `sun` holding the orbit between them, circling `centre`. */
    const share = (sun, one, two, centre) => {
      path(sun, sun.separationKm * two / (one + two), centre);
      path(sun, sun.separationKm * one / (one + two), centre);
    };
    if (b && !c) share(b, a.massSol, b.massSol, all);
    else if (c?.about === 'B') {
      share(c, b.massSol, c.massSol, BC);
      share(b, a.massSol, b.massSol + c.massSol, all);
    } else if (c) {
      share(b, a.massSol, b.massSol, AB);
      share(c, a.massSol + b.massSol, c.massSol, all);
    }
    for (const item of system.planets) {
      exo.push({
        line: loop(ellipse(exoOrbit(item.spec)), planetMaterial),
        body: null,
        centre: item.centre,
        frameKey: system.key,
      });
      for (const moon of item.moons) {
        const whole = ellipse(moonOrbit(moon.spec));
        const point = system.barycentres().find((p) => p.moon === moon);
        if (!point) {
          exo.push({ line: loop(whole, moonMaterial), body: item, frameKey: item.spec.key });
          continue;
        }
        for (const part of [1 - moon.share, moon.share]) {
          exo.push({ line: loop(whole.map((p) => p.clone().multiplyScalar(part)), moonMaterial), centre: point });
        }
      }
    }
  }

  return {
    group,
    /**
     * @param {object} o
     * @param {boolean} o.visible
     * @param {(object: object, world: Vector3, key?: string) => void} o.place floating-origin placement
     * @param {object[]} o.holePairs black holes near the camera that circle something
     * @param {Quaternion} o.facing the camera's own, which the marks turn to
     */
    update({ visible, universe, date, exoSystem, place, nearHome, holePairs = [], facing = flat, pixelsPerRadian = 700, whereIs, selected = null }) {
      group.visible = visible;
      if (!visible) return;
      // Elements drift over centuries; a rebuild every simulated decade is plenty.
      if (Math.abs(date.getTime() - solarBuiltAt) > 3.15e11) {
        buildSolar(universe, date);
        solarBuiltAt = date.getTime();
      }
      // The path of a small body from when it is first visited.
      for (const state of universe.states.values()) {
        const { spec } = state;
        if (!spec.minorOrbit || small.has(spec.key)) continue;
        const { points, closed } = minorPath(spec.minorOrbit, SEGMENTS * 2, (x, y, z) => new Vector3(x, y, z));
        const line = loop(points, planetMaterial, closed);
        small.set(spec.key, line);
      }
      for (const [key, line] of small) {
        line.visible = nearHome && (key === selected || !universe.get(key).spec.minor);
        if (line.visible) place(line, universe.get('sun').position, null);
      }
      if (exoFor !== exoSystem) buildExo(exoSystem);
      for (const item of solar) {
        item.line.visible = nearHome;
        if (nearHome) place(item.line, universe.get(item.parentKey)?.position ?? whereIs(item.parentKey), item.frameKey);
      }
      for (const item of exo) {
        if (item.body) {
          item.line.visible = Boolean(item.body.world);
          if (item.body.world) place(item.line, item.body.world, item.frameKey);
          continue;
        }
        // From the host's own frame, in which a centre is only the difference
        // of two small offsets.
        centreWorld.copy(exoSystem.centre).add(item.centre.local);
        place(item.line, centreWorld, exoSystem.key, fromHost.copy(item.centre.local).sub(exoSystem.host.local));
      }
      for (const [pair, lines] of pairs) {
        if (!holePairs.includes(pair)) for (const line of lines) line.visible = false;
      }
      for (const pair of holePairs) {
        if (!pairs.has(pair)) pairs.set(pair, pair.radii.map((km) => loop(circle(km, pair.axisX, pair.axisZ), starMaterial)));
        for (const line of pairs.get(pair)) {
          line.visible = true;
          place(line, pair.home, pair.baryKey);
        }
      }

      marksUsed = 0;
      for (const point of exoSystem?.barycentres() ?? []) mark(point.world, point.key, place, facing, pixelsPerRadian);
      for (const pair of holePairs) mark(pair.home, pair.baryKey, place, facing, pixelsPerRadian);
      if (nearHome) mark(whereIs('pluto:bary'), null, place, facing, pixelsPerRadian);
      for (let i = marksUsed; i < marks.length; i++) marks[i].visible = false;
    },
  };
}
