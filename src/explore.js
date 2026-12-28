import { Quaternion, Vector3 } from 'three';
import { FindField, rangeOf } from './engine/find-field.js';
import { model } from './engine/find-factory.js';
import { previewSpec, exoKey } from './engine/exo-system.js';
import { speciesList } from './engine/finds.js';
import { Discoveries, givenNames } from './discoveries.js';

/**
 * Exploring: finding what is on a world from orbit, going down to it, scanning
 * it on foot, keeping a log of it all, and being sent somewhere new.
 *
 * `app` is what this needs of space.js; the drawing of it is ui/discovery-ui.js.
 */

const SETTLED_MS = 2600;
const SWEEP_MS = 1900;
/** How far round a world is too far to come straight down from. */
const FAR_ROUND = Math.cos(0.75);
const PIC = [480, 300];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const some = (list) => list[Math.floor(Math.random() * list.length)];

export function createExplore(app) {
  const { state, controls, camera, renderer } = app;
  const log = new Discoveries();
  const field = new FindField({ renderer });
  const inverse = new Quaternion(), a = new Vector3(), b = new Vector3(), ray = new Vector3();
  const watch = { key: null, at: 0, moved: false, first: state.target };
  const recorded = new Set();
  let started = false, sweep = null, shown = null, aimed = null, aimAt = 0, shots = [];
  let view = null;

  /** The body being looked at or stood on, if it is one with ground of its own. */
  function here(key = state.target) {
    const resolved = app.resolveWorld(key), surface = app.surfaceOf(key);
    if (!resolved?.spec || !surface || !app.walkable(key)) return null;
    return { key, name: resolved.name, spec: resolved.spec, planet: surface.planet, surface, real: app.isReal(key) };
  }

  const worldOf = (at) => field.world(at.key, at.planet, at.spec, at.real);

  /** What has been found on a world against what there is. */
  function progress(key) {
    const world = field.worlds.get(key), found = log.get(key)?.finds ?? {};
    const life = world?.sites.filter((s) => s.sort === 'life') ?? [], other = world?.sites.filter((s) => s.sort !== 'life') ?? [];
    const count = (list) => list.filter((s) => found[s.id]).length;
    return { life: life.length, lifeFound: count(life), sights: other.length, sightsFound: count(other), found };
  }

  // ------------------------------------------------------------- the log

  /** Copies the picture just drawn. Called straight after a frame, or it would be blank. */
  function picture(width = PIC[0], height = PIC[1], close = 1) {
    const from = renderer.domElement, to = document.createElement('canvas');
    to.width = width;
    to.height = height;
    const share = Math.min(from.width / width, from.height / height) * close, w = width * share, h = height * share;
    to.getContext('2d').drawImage(from, (from.width - w) / 2, (from.height - h) / 2, w, h, 0, 0, width, height);
    return to.toDataURL('image/jpeg', 0.82);
  }

  const kindOf = (key, resolved) => app.kindOf(key, resolved);

  function visit(key, pic) {
    const old = log.get(key), resolved = app.resolveWorld(key);
    if (!resolved) return;
    if (old) {
      log.save({ ...old, visits: (old.visits ?? 1) + 1, last: Date.now(), pic: old.pic ?? pic });
      return;
    }
    const home = app.homeOf(key);
    log.save({ key, name: resolved.name, kind: kindOf(key, resolved), at: Date.now(), last: Date.now(), visits: 1, invented: app.isInvented(key), host: home?.key ?? null, group: home?.name ?? null, point: home?.point ?? null, pic, finds: {} });
    view?.logged(log.get(key));
  }

  /** Records a find, once, with a picture of it as it is seen now. */
  function found(at, site, close) {
    const place = log.get(at.key);
    if (!place) return;
    if (place.finds?.[site.id]) return;
    const entry = { name: site.name, sort: site.sort, kind: site.kind, group: site.species?.group ?? null, text: site.text, at: Date.now(), pic: null };
    log.save({ ...place, finds: { ...place.finds, [site.id]: entry } });
    shots.push(() => {
      const now = log.get(at.key);
      if (now?.finds[site.id]) log.save({ ...now, finds: { ...now.finds, [site.id]: { ...now.finds[site.id], pic: picture(320, 200, close) } } });
      view?.pictured(at.key, site);
    });
  }

  function rename(key, name) {
    const place = log.get(key);
    if (!place?.invented) return;
    const given = name.trim().slice(0, 40);
    log.save({ ...place, given: given && given !== place.name ? given : undefined });
    app.nameChanged(key, given || place.name);
  }

  function goBack(key) {
    const place = log.get(key);
    if (!place || !app.reach(place)) { app.notice('That place has drifted off the map. It can only be found again by flying there.'); return; }
    app.selectTarget(key, { fly: true });
  }

  // ------------------------------------------------------------ scanning

  function scan() {
    if (controls.mode === 'walk') { scanAhead(); return; }
    const key = state.target, at = here(key), resolved = app.resolveWorld(key);
    if (key === 'earth') { app.notice('Earth has been mapped already. Scan another world to find what is on it.'); return; }
    if (!at) {
      app.notice(resolved?.kind === 'body' ? `${resolved.name} has no solid ground to scan.` : 'Go to a planet or a moon first, then scan it.');
      return;
    }
    if (controls.flying) { app.notice('Scanning starts once you have arrived.'); return; }
    const far = controls.worldPosition.distanceTo(app.resolveWorld(key).position) / at.surface.radius;
    if (far > 14 || state.viewFromEarth) {
      app.selectTarget(key, { fly: true, mode: 'orbit', onArrive: () => scan() });
      return;
    }
    sweep = { key, from: performance.now() };
    view?.sweep(key, SWEEP_MS);
  }

  function endSweep() {
    const at = here(sweep.key);
    sweep = null;
    if (!at) return;
    const world = worldOf(at);
    shown = at.key;
    if (!log.get(at.key)) shots.push(() => { visit(at.key, picture()); log.update(at.key, { scanned: true, total: world.sites.length }); });
    else log.update(at.key, { scanned: true, total: world.sites.length });
    view?.results(at, world, progress(at.key));
  }

  /** Scans whatever is in the middle of the view. */
  function scanAhead() {
    const at = here(field.key);
    if (!at) { app.notice('There is nothing to scan here.'); return; }
    const hit = aim();
    if (!hit) { app.notice('Nothing to scan there. Point the middle of the view at an animal, a plant or a landmark.'); return; }
    if (!log.get(at.key)) shots.push(() => visit(at.key, picture()));
    shots.push(() => {
      const before = Boolean(log.get(at.key)?.finds?.[hit.site.id]);
      // Close enough in to fill the picture, but not so close that it is only a few pixels.
      found(at, hit.site, clamp((2.4 * hit.high) / (hit.km * 1000) / ((camera.fov * Math.PI) / 180), 0.2, 1));
      view?.card(at, hit.site, progress(at.key), !before);
      if (shown === at.key) view?.results(at, worldOf(at), progress(at.key));
    });
  }

  /** Standing by a place that is ground rather than a thing to point at counts as having found it. */
  function arriveAt(at) {
    const place = log.get(at.key), R = at.surface.radius;
    const site = worldOf(at).sites.find((s) => s.sort === 'place' && !place?.finds?.[s.id] && s.dir.distanceTo(controls.walkLocal) * R < 4);
    if (!site || shots.length) return;
    shots.push(() => {
      if (!log.get(at.key)) visit(at.key, picture());
      found(at, site, 1);
      view?.card(at, site, progress(at.key), true);
    });
  }

  function aim() {
    const surface = app.surfaceOf(field.key);
    if (!surface) return null;
    camera.getWorldDirection(ray).applyQuaternion(inverse.copy(surface.orientation).invert());
    return field.lookedAt(ray, 0.28);
  }

  // ---------------------------------------------------- landing by a find

  /** The Sun's height over a spot at a time, as a sine. Moves the world there; put it back after. */
  function sunOver(key, dir, ms) {
    app.placeAt(ms);
    const surface = app.surfaceOf(key);
    return app.sunDirection(a, key).applyQuaternion(inverse.copy(surface.orientation).invert()).dot(dir);
  }

  /** Moves the clock on to when a spot next has the sun well up, if it is dark there now. */
  function toDaylight(at, dir) {
    const start = state.date.getTime();
    if (sunOver(at.key, dir, start) > 0.2) return;
    const period = app.dayMs(at.key, at.spec);
    let best = start, high = -1;
    for (let i = 1; i <= 72; i++) {
      const ms = start + (period * i) / 72, sun = sunOver(at.key, dir, ms);
      if (sun > high) { high = sun; best = ms; }
      if (sun > 0.55) break;
    }
    if (high < 0.03) best = start;
    app.setDate(best);
    if (best === start) { app.notice('The sun never gets high there, so it will be dark.'); return; }
    const hours = (best - start) / 3600000;
    app.notice(`It was night there, so the clock moved on ${hours < 48 ? `${Math.max(1, Math.round(hours))} hours` : `${Math.round(hours / 24)} days`}.`);
  }

  /** Where to stand to see a find: level, dry, with nothing in the way, and the light behind. */
  function standBy(at, site, figures) {
    const R = at.surface.radius, dir = site.dir;
    const e = new Vector3().crossVectors(Math.abs(dir.y) < 0.95 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0), dir).normalize(), n = new Vector3().crossVectors(dir, e);
    const bare = !site.orders.length && !site.plume;
    if (bare) return { dir: dir.clone(), heading: n };
    const away = site.plume ? clamp((site.plume.heightM ?? 20) * 1.6, 60, 900) : figures.flies ? 26
      : site.species?.group === 'Animal' ? clamp(rangeOf(figures) * 0.6 + figures.height * 3 + 5, 11, 42)
      : site.sort === 'life' ? clamp(figures.topM * 5 + 6, 9, 40)
      : clamp(figures.reachM * 1.9 + site.spread * 0.4 + 8, 18, 85);
    const sun = app.sunDirection(b, at.key).applyQuaternion(inverse.copy(at.surface.orientation).invert());
    const ways = [], asks = [dir];
    for (let i = 0; i < 12; i++) {
      // A cave is open at its two ends, so it is seen from one of them.
      const g = site.kind === 'cave' ? site.heading + (i % 2) * Math.PI + (Math.floor(i / 2) - 2.5) * 0.1 : (i / 12) * Math.PI * 2;
      const way = e.clone().multiplyScalar(Math.sin(g)).addScaledVector(n, Math.cos(g));
      const point = (m) => dir.clone().addScaledVector(way, m / 1000 / R).normalize();
      ways.push({ way, at: point(away) });
      asks.push(point(away), point(away + 3), point(away * 0.75), point(away * 0.5), point(away * 0.25));
    }
    const h = at.planet.standingHeightsKm(renderer, asks), sea = worldOf(at).seaKm, foot = h[0];
    let best = null;
    ways.forEach((w, i) => {
      const [stand, beside, ...between] = h.slice(1 + i * 5, 6 + i * 5);
      const eye = stand + 0.0017;
      // How far the ground on the way rises over the line of sight to a little above the find's foot.
      const hidden = Math.max(...between.map((v, k) => v - (eye + (foot + 0.0015 - eye) * [0.25, 0.5, 0.75][k])), 0) * 1000;
      const drop = Math.abs(stand - foot) * 1000, slope = (Math.abs(beside - stand) * 1000) / 3;
      const wet = sea !== null && stand < sea + 0.001 ? 40 : 0;
      const score = hidden * 2 + drop * 0.35 + slope * 8 + wet - w.way.dot(sun) * 3;
      if (!best || score < best.score) best = { ...w, score };
    });
    const heading = dir.clone().sub(best.at);
    return { dir: best.at, heading: heading.addScaledVector(best.at, -heading.dot(best.at)).normalize() };
  }

  async function landBy(key, site) {
    const [made] = await Promise.all(site.orders.slice(0, 1).map((order) => model(order)));
    const at = here(key);
    if (!at) return;
    toDaylight(at, site.dir);
    const spot = standBy(here(key), site, made?.figures), surface = app.surfaceOf(key);
    const out = a.copy(spot.dir).applyQuaternion(surface.orientation);
    const eye = b.copy(controls.worldPosition).sub(app.resolveWorld(key).position), far = eye.length() / surface.radius;
    if (far > 30 || eye.normalize().dot(out) < FAR_ROUND) app.selectTarget(key, { fly: true, mode: 'orbit', from: out.clone(), duration: 2600, onArrive: () => app.beginWalk(key, spot) });
    else app.beginWalk(key, spot);
  }

  // --------------------------------------------------------- surprise me

  const temperature = (spec) => spec.details?.temperatureK ?? 250;
  const animals = (spec) => speciesList(spec).filter((s) => s.group === 'Animal').length;
  const WORLDS = [
    { odds: 5, fits: ({ spec }) => animals(spec) > 0, why: ({ spec }) => `Something lives here: ${animals(spec)} kinds of animal. Scan it to find them.` },
    { odds: 1.4, fits: ({ spec }) => !spec.gaseous && temperature(spec) > 1000, why: ({ spec }) => `Hot enough to melt rock, at ${Math.round(temperature(spec) - 273)} \u00b0C.` },
    { odds: 1, fits: ({ spec }) => !spec.gaseous && spec.oceanFraction > 0.95, why: () => 'One ocean from pole to pole, with hardly any land.' },
    { odds: 1.4, fits: ({ ringName }) => Boolean(ringName), why: () => 'A world with rings of its own.' },
    { odds: 1.4, fits: ({ spec, system }) => !spec.gaseous && (system.multiple?.length || system.multiple === true), why: () => 'More than one sun rises here.' },
    { odds: 1.2, fits: ({ spec }) => !spec.gaseous && ['methane and ethane'].includes(spec.details?.oceanKind), why: () => 'Its lakes are liquid methane, not water.' },
    { odds: 1.6, fits: ({ spec }) => !spec.gaseous && ['mesa', 'rifted', 'alpine', 'salt', 'sulfur', 'carbon', 'verdant', 'archipelago'].includes(spec.landscapeKind), why: () => 'Nobody has stood on this one yet. Scan it to see what is down there.' },
  ];
  const PLACES = [
    { odds: 1.2, kind: 'black-hole', why: 'A black hole. Nothing that goes in comes out, light included.' },
    { odds: 0.8, kind: 'neutron-star', why: 'A star heavier than the Sun, crushed to the width of a city.' },
    { odds: 1.2, kind: 'nebula', why: 'A cloud of glowing gas between the stars.' },
    { odds: 0.7, kind: 'cluster', why: 'Stars that were all born together.' },
    { odds: 0.8, kind: 'event', why: 'Something is happening to a star here.' },
    { odds: 1.2, kind: 'galaxy', why: 'A whole galaxy of stars, each one somewhere to go.' },
  ];

  function drawFrom(list) {
    let left = Math.random() * list.reduce((sum, c) => sum + c.odds, 0);
    return list.find((c) => (left -= c.odds) < 0) ?? list[0];
  }

  function surprise(only = null) {
    for (let round = 0; round < 8; round++) {
      const kind = only ?? drawFrom([...WORLDS, ...PLACES]);
      if (kind.kind && !only) {
        const fresh = app.destinations.filter((d) => d.kind === kind.kind && !log.get(d.key) && d.key !== state.target);
        if (!fresh.length) continue;
        const dest = some(fresh);
        app.selectTarget(dest.key, { fly: true });
        view?.arrive(dest.name, kind.why);
        return dest.key;
      }
      for (let i = 0; i < 160; i++) {
        const star = app.sampleStar();
        if (!star) continue;
        const { system } = star, planet = some(system.planets);
        if (!planet) continue;
        const seen = previewSpec(system, exoKey(planet.name));
        if (!seen || seen.spec.radiusKm > 20000 || !kind.fits({ ...seen, system })) continue;
        const made = app.registerStar(star.point), dest = app.destByKey.get(made);
        const key = dest?.system?.planets.map((p) => exoKey(p.name)).find((k) => k === exoKey(planet.name));
        if (!key || log.get(key)) continue;
        app.selectTarget(key, { fly: true });
        view?.arrive(planet.name, kind.why({ ...seen, system }));
        return key;
      }
    }
    app.notice('Could not find anywhere new this time. Try once more.');
    return null;
  }

  // -------------------------------------------------------------- frames

  function frame(dt, now, resolved) {
    const walking = controls.mode === 'walk', key = walking ? state.target : app.nearKey(), at = here(key);
    if (at && key !== 'earth') {
      const eye = at.planet.material.uniforms.uCameraLocal.value, up = walking ? controls.walkEyeKm : app.heightOver(key, eye, at.surface.radius);
      field.update({ ...at, eye, up, dt: Math.min(dt, 0.1), now: now / 1000, walking: walking && !controls._descent });
    } else field.leave();

    if (sweep) {
      if (state.target !== sweep.key || controls.flying) { sweep = null; view?.sweep(null); }
      else if (now - sweep.from > SWEEP_MS) endSweep();
    }
    if (state.target !== watch.key || controls.flying || state.viewFromEarth || controls._descent) {
      if (watch.key !== null && state.target !== watch.first) watch.moved = true;
      watch.key = state.target;
      watch.at = now;
    }
    if (controls.mode !== 'orbit') watch.moved = true;
    if (started && watch.moved && now - watch.at > SETTLED_MS && !recorded.has(watch.key) && app.loggable(resolved)) {
      recorded.add(watch.key);
      const settled = watch.key;
      shots.push(() => visit(settled, picture()));
    }
    if (walking && now - aimAt > 140) {
      aimAt = now;
      aimed = field.here ? aim() : null;
      if (field.here && started && !controls._descent) arriveAt(at);
    } else if (!walking) aimed = null;
    view?.frame({ at: shown && shown === state.target && !controls.flying ? here(shown) : null, walking, aimed, known: aimed ? Boolean(log.get(field.key)?.finds?.[aimed.site.id]) : false });
    if (shown && state.target !== shown) { shown = null; view?.results(null); }
  }

  /** After the frame is drawn, while its picture is still there to be copied. */
  function drawn() {
    const waiting = shots;
    shots = [];
    for (const take of waiting) take();
  }

  return {
    log, field, scan, surprise: () => surprise(), surpriseBy: (i) => surprise(WORLDS[i]), landBy, rename, goBack, frame, drawn, progress, here, worldOf, givenNames,
    newPicture(key) { if (state.target === key) shots.push(() => log.update(key, { pic: picture() })); },
    /** Opens what is known of a world already scanned. */
    reopen(key = state.target) {
      const at = here(key);
      if (!at || !log.get(key)?.scanned) return false;
      shown = key;
      view?.results(at, worldOf(at), progress(key));
      return true;
    },
    close() { shown = null; view?.results(null); },
    start() { started = true; },
    set view(made) { view = made; },
  };
}
