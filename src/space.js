import { exoCharacter, naturalPalette } from './engine/exo-appearance.js';
import { sphereEntry } from './engine/swept-surface.js';
import { TEST_SITES, siteDirection } from './engine/test-world.js';
import { createTestWorldGuide } from './engine/test-world-guide.js';
import { WalkSupport } from './engine/walk-support.js';
/**
 * Cosminova: a real-scale, explorable universe.
 *
 * Everything is in kilometres. The camera sits at the origin and the world is
 * translated to it each frame, so float32 vertices stay precise from a crater
 * floor out to the Local Group.
 */
import {
  ACESFilmicToneMapping,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Quaternion,
  Scene,
  SphereGeometry,
  HalfFloatType,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  ShaderMaterial,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

import { loadSpaceData } from './data.js';
import { createMilkyWay, ECLIPTIC_OBLIQUITY } from './milkyway.js';
import { BODIES, BODY_BY_KEY, SUN } from './engine/bodies-data.js';
import { MOONS, MOON_BY_KEY } from './engine/moons-data.js';
import { MinorBodies } from './engine/minor-bodies.js';
import { prepareOrbit } from './engine/minor-orbit.js';
import { CometField } from './engine/comets.js';
import { loadBelt } from './engine/belt.js';
import { GalaxyClusters } from './engine/galaxy-clusters.js';
import { EVENT_KM, StarEvents } from './engine/events.js';
import { Eclipses } from './engine/eclipses.js';
import { createEventBar } from './ui/event-bar.js';
import { OldestLight, OLDEST_LIGHT_KM } from './engine/oldest-light.js';
import { Universe, CHARON_SHARE } from './engine/universe.js';
import { Planet, worldOptions } from './engine/planet.js';
import { shadowsOn } from './engine/eclipse-light.js';
import { Star, apparentMagnitude, pointVisibility, lensTransmission, starOptics } from './engine/star.js';
import { createRings } from './engine/rings.js';
import { physicalFor } from './engine/physical-data.js';
import {
  UMBRA_REFRACTED_LIGHT,
  displayedReflectance,
  illuminatedFraction,
  reflectedFraction,
} from './engine/shadow-glsl.js';
import { BodyTextures } from './engine/textures.js';
import { OrbitApproachControls } from './engine/camera-controls.js';
import { DeepField } from './engine/deep-field.js';
import { ExoSystem, exoKey, teffToBv } from './engine/exo-system.js';
import { inventBlackHoleSystems, inventGalaxySystems } from './engine/generated.js';
import { BlackHole, BLACK_HOLES, BLACK_HOLE_LAYER } from './engine/black-hole.js';
import { GARGANTUA_SYSTEM } from './engine/gargantua.js';
import { notableSystem, planetsOutside, starFigures } from './engine/notable.js';
import {
  createDeepObjects, CLUSTER_LABELS, NEBULA_LABELS, NEUTRON_LABELS,
  NEUTRON_STAR_RADIUS_KM, SKY,
} from './engine/deep-objects.js';
import { SkyTint } from './engine/sky-tint.js';
import { createOrbitLines } from './engine/orbit-lines.js';
import { buildColorLookup, colorIndexToLinearRgb } from './color.js';
import { starClass } from './engine/star-class.js';
import { describeStar, spectralTemperature, starLook, starTint, surfaceBrightness, SOLAR_TEFF } from './engine/stellar.js';
import { hashName } from './engine/classify.js';
import { createDitherPass } from './dither.js';
import { DRAW_SCALE, TemporalResolve } from './engine/temporal.js';
import { createAmbient, sceneWeights } from './engine/ambient.js';
import { createDistantBodies } from './engine/distant-bodies.js';
import { Warp } from './engine/warp.js';
import { createLooks } from './engine/looks.js';
import { PortraitStudio } from './engine/portrait.js';
import { LightMeter } from './engine/light-meter.js';
import { HolePair } from './engine/compact.js';
import { createQuality } from './engine/quality.js';
import { CraftField } from './engine/craft-motion.js';
import { createCraftRenderer } from './engine/craft-render.js';
import { CRAFT_KINDS, DATA_TIERS } from './engine/craft-missions.js';
import {
  AU_KM, EARTH_RADIUS_KM, formatDistance, MPC_KM, PC_KM, SOLAR_RADIUS_KM, equatorialToEcliptic,
} from './engine/units.js';
import { dateToJulianDay, equatorialToVector, vectorToEquatorial } from './astro.js';
import { Cosmos } from './engine/cosmos.js';
import { GaiaField, loadGaiaCatalog } from './engine/gaia-field.js';
import { Ship } from './engine/ship.js';
import { inventForCatalogStar, inventStarSystem } from './engine/procgen.js';
import { createExplorerUI } from './ui/explorer-ui.js';
import { createExplore } from './explore.js';
import { givenNames } from './discoveries.js';
import { createDiscoveryUI } from './ui/discovery-ui.js';
import { createHome } from './ui/home.js';
import { count } from './counter.js';
import { basePixelRatio, capTextureWidth, platform } from './engine/platform.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/*
 * Built before anything else in this file, because its first job is to take
 * itself away again: the start screen ships in the markup so that it is on the
 * screen at first paint, which means the hosts it does not apply to — the iOS
 * and macOS apps, and every capture script — are relying on this to remove it.
 * The sooner that is settled the less of it they see.
 */
const home = createHome();
count('players');

const MAJOR = new Set([
  'sun', 'mercury', 'venus', 'earth', 'moon', 'mars', 'jupiter', 'saturn',
  'uranus', 'neptune', 'pluto', 'io', 'europa', 'ganymede', 'callisto', 'titan',
]);

const LANDMARK_GALAXIES = new Set([
  'LMC', 'SMC', 'NGC 224', 'NGC 598', 'NGC 253', 'NGC 5128', 'NGC 5194', 'NGC 5457',
  'NGC 3031', 'NGC 4486',
]);

const state = {
  date: new Date(),
  timeRate: 1,
  playing: true,
  exposure: 1,
  bloom: true,
  showAtmospheres: true,
  showCraft: true,
  showTrajectories: true,
  target: 'moon',
  // The craft whose trajectory and marker are highlighted. Sticky rather than
  // "the target if it happens to be a craft", because seeing where a probe is
  // going means pulling back to the scale of the trajectory, and pulling back
  // usually means targeting the body it is going round.
  craftSelected: null,
  viewFromEarth: false,
  riding: null,
  uniformOverrides: [],
  showBlackHoles: true,
  showDistantMarkers: true,
  showRings: true,
  showOrbits: false,
  showNightLights: true,
  showCraftVectors: true,
  terrainShadows: true,
  // Which categories of name are allowed onto the screen. Read by
  // collectLabelItems; written by setView from the Display panel.
  labels: { planets: true, stars: false, galaxies: true, blackHoles: true, craft: true, exo: true },
};

/**
 * The interface, built once the scene and catalogues exist. Declared here so the
 * functions above it can notify the interface of changes they make — the ground
 * view switch, in particular, is reachable from both sides.
 */
let ui = null;

const canvas = $('view');
const renderer = new WebGLRenderer({
  canvas,
  // Off on mobile. Multisampling costs bandwidth in proportion to the frame,
  // which is the one resource a phone has least of, and this scene's edges are
  // mostly limb curves against black that the bloom and dither passes already
  // soften. Losing it buys resolution, which is worth more here.
  antialias: platform.antialias,
  logarithmicDepthBuffer: true,
  powerPreference: 'high-performance',
});
// Resolution is owned by the quality level from here on; resize() applies it.
// Deferred so a machine that cannot hold 60 fps never has to draw a full
// resolution frame to find that out.
const quality = createQuality({ onResolutionChange: () => resize() });
renderer.setPixelRatio(basePixelRatio() * quality.renderScale);
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
renderer.autoClear = false;
renderer.sortObjects = false;
// three checks a target is readable before every async read by asking the
// context, and in Chrome each of those questions is a synchronous round trip
// to the GPU process. The answer cannot change, so it is asked once.
for (const name of ['textureFormatReadable', 'textureTypeReadable']) {
  const ask = renderer.capabilities[name].bind(renderer.capabilities);
  const known = new Map();
  renderer.capabilities[name] = (value) => {
    if (!known.has(value)) known.set(value, ask(value));
    return known.get(value);
  };
}
// three asks for the context back when the GPU drops it (memory pressure, a
// driver reset, a Mac waking from sleep) and rebuilds everything from the
// data it still holds. If the GPU never hands it back, the canvas stays black
// and dead, so start again rather than leave a frozen frame.
let contextLost = false;
canvas.addEventListener('webglcontextlost', () => {
  contextLost = true;
  setTimeout(() => {
    if (contextLost) location.reload();
  }, 5000);
});
canvas.addEventListener('webglcontextrestored', () => {
  contextLost = false;
});

const scene = new Scene();
const camera = new PerspectiveCamera(52, 1, 0.001, 1e24);

const skyScene = new Scene();
const skyCamera = new PerspectiveCamera(52, 1, 0.05, 4000);

const controls = new OrbitApproachControls(camera, canvas);
const ship = new Ship({ touch: platform.touch });
scene.add(ship.group);

const universe = new Universe();
const sun = new Star({ radiusKm: SUN.radiusKm });
scene.add(sun.group);

const planets = new Map();
function moonSpec(spec) {
  if (MOONS.some(m=>m.key===spec.key)) {
    const c=exoCharacter(spec.name,{radiusKm:spec.radiusKm,temperatureK:150,oceanLevel:0,volatiles:'airless',gaseous:false});
    spec={...spec,exoMountains:c.mountains,landscapeKind:c.kind,naturalSurface:true,palette:naturalPalette(c.palette),geology:{...(spec.geology??{}),...c.geology},craterOctaves:Math.min(spec.craterOctaves??5,4)};
  }
  if (spec.radiusKm >= 400) return spec;
  return {
    ...spec,
    maxPatches: spec.radiusKm < 25 ? 1400 : 2200,
    maxLevel: 16,
    patchResolution: spec.radiusKm < 40 ? 20 : 24,
    pixelsPerQuad: 4.5,
    craterOctaves: Math.min(spec.craterOctaves ?? 4, 4),
    roughness: Math.max(spec.roughness ?? 0.08, spec.radiusKm < 80 ? 0.16 : spec.roughness ?? 0.08),
  };
}

let textures = null;
let ringSystem = null;
/** Asteroids, comets and the worlds past Neptune, once their catalogue is in. */
let minor = null;

function ensurePlanet(key) {
  if (key === 'sun') return null;
  if (planets.has(key)) return planets.get(key);
  const spec = BODY_BY_KEY.get(key) ?? minor?.adopt(key);
  if (!spec || spec.key === 'sun') return null;
  const planet = new Planet(moonSpec(spec));
  planets.set(key, planet);
  scene.add(planet.group);
  // Bodies are built on arrival, long after the options were restored, so each
  // one has to be caught up rather than assuming the defaults still hold.
  if (spec.atmosphere && !state.showAtmospheres && planet.atmosphere) planet.atmosphere.visible = false;
  if (!state.showNightLights) planet.setNightLights(false);
  if (!state.terrainShadows) planet.setTerrainShadows(false);
  if (textures) loadBodyTextures(key);
  return planet;
}

for (const spec of BODIES) ensurePlanet(spec.key);

const data = await loadSpaceData({
  maxTextureSize: renderer.capabilities.maxTextureSize,
});
textures = new BodyTextures(await fetch('textures/bodies.json').then((r) => r.json()), {
  anisotropy: renderer.capabilities.getMaxAnisotropy(),
});

// Full physical colour rather than pulled a sixth of the way to white. The
// dilution is meant to match what a dark-adapted eye reports, but that argument
// applies to a naked-eye sky and this is a telescope: the reds and blues the
// catalogue's colour indices carry are worth seeing, and washing them out was
// most of why the field looked like grey grain. Past physical, even, as
// SpaceEngine does: a point a few pixels wide goes through the tone curve at
// its core and comes out near white, and only a stronger tint survives into
// the halo where the eye reads colour, so M stars read orange and B stars blue
// instead of all of them cream.
minor = new MinorBodies(data.minor, {
  add(spec) {
    BODY_BY_KEY.set(spec.key, spec);
    universe.register(spec);
    minor.position(spec.key, dateToJulianDay(state.date), universe.get(spec.key).position);
  },
});
// Pluto, Ceres and Vesta on their real orbits, which the planets' table has not.
for (const [key, row] of Object.entries(data.minor?.fixed ?? {})) BODY_BY_KEY.get(key).minorOrbit = prepareOrbit(row.o);
// Whatever has a moon has to be there for the moon to go round.
for (const spec of MOONS) if (spec.parent.startsWith('min:')) minor.adopt(spec.parent);
const comets = new CometField(minor);
const oldestLight = new OldestLight();
scene.add(oldestLight.mesh);
let belt = null;
loadBelt().then((made) => { belt = made; scene.add(belt.object); }).catch((error) => console.warn(error));

const colorLookup = buildColorLookup(1024, 1.6);
const deepField = new DeepField({
  catalog: data.catalog,
  galaxies: data.galaxies,
  colorLookup,
  maxPointSize: platform.maxPointSize,
});

// Past the catalogues: stars generated inside every galaxy, galaxies generated
// past the edge of the survey, both in cells that load around the camera and
// unload behind it. See engine/cosmos.js.
const cosmos = new Cosmos({ deepField, colorLookup });
{
  const gl = renderer.getContext();
  cosmos.sprites.setMaxPointSize(gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1] ?? 0);
}
for (const object of cosmos.underlay) scene.add(object);
for (const object of deepField.objects) scene.add(object);
for (const object of cosmos.objects) scene.add(object);
// The Gaia stars arrive after the first frames; see the end of this file.
let gaia = null;

const milkyWay = createMilkyWay({
  texture: data.milkyWayTexture,
  longitudeSign: data.milkyWayMeta.longitudeSign ?? -1,
});
const skyGroup = new Group();
skyGroup.rotation.x = -ECLIPTIC_OBLIQUITY;
skyGroup.add(milkyWay.mesh);
skyScene.add(skyGroup);
const skyTint = new SkyTint();
skyScene.add(skyTint.mesh);

const extras = new Group();
scene.add(extras);
const earthHorizon = new Mesh(
  new SphereGeometry(1, 48, 24),
  new MeshBasicMaterial({ color: 0x010208 }),
);
earthHorizon.scale.setScalar(6371);
earthHorizon.visible = false;
earthHorizon.frustumCulled = false;
earthHorizon.renderOrder = -2;
scene.add(earthHorizon);
const distantBodies = createDistantBodies();
const orbitLines = createOrbitLines();
scene.add(orbitLines.group);
scene.add(distantBodies.object);
scene.add(comets.group);

// Spacecraft. The field holds where every craft is at the current date; the
// renderer decides how each one is drawn, from a marker a pixel across to a
// mesh you can fly around. Both live in the same kilometre world as the
// planets, so a craft is picked, labelled and flown to like any other target.
const craftField = await CraftField.load('');
// Anything sitting on a surface has to sit on the terrain that is drawn, and the
// only authority on where that is is the shader: the measured map is one term of
// it, and procedural relief displaces the ground further, by kilometres. So the
// height is read back from the terrain itself, batched once a frame and cached,
// because a landing site does not move and a readback per craft per frame would
// stall the pipeline for nothing. Until a probe has run — the first frame, or a
// body whose terrain is not loaded — the measured map alone is the best answer
// available, which is right to a few hundred metres and wrong by no more than
// the procedural relief it omits.
const groundCache = new Map();
const groundQueue = [];
const groundSite = new Vector3();

function demGroundKm(bodyKey, dir) {
  const km = textures?.elevationKm(bodyKey, dir);
  if (km === null || km === undefined) return null;
  const strength = planets.get(bodyKey)?.material.uniforms.uDemStrength?.value ?? 1;
  return km * strength;
}

craftField.groundKm = (bodyKey, dir) => {
  const key = `${bodyKey}|${dir.x.toFixed(6)},${dir.y.toFixed(6)},${dir.z.toFixed(6)}`;
  const entry = groundCache.get(key);
  if (entry) {
    entry.wanted = true;
    return entry.km;
  }
  const fallback = demGroundKm(bodyKey, dir);
  groundCache.set(key, {
    bodyKey, dir: dir.clone(), km: fallback, distanceKm: 0, demId: 0, wanted: true, probed: false,
  });
  return fallback;
};

/**
 * Refreshes the ground heights the craft field asked for.
 *
 * A height follows the relief the camera is currently being shown — octaves fade
 * in on approach, so the ground rises to meet it — which is why an entry is
 * re-probed once the distance to its body has moved a few per cent rather than
 * being read once and kept.
 */
function probeGround() {
  const byBody = new Map();
  for (const entry of groundCache.values()) {
    const wanted = entry.wanted;
    entry.wanted = false;
    if (!wanted) continue;
    const planet = planets.get(entry.bodyKey);
    const body = universe.get(entry.bodyKey);
    if (!planet || !body || !planet.group.visible) continue;
    // How far the camera is from the site, not from the body: the relief under a
    // lander sharpens over the last kilometre of an approach, and by then the
    // distance to the body's centre has stopped changing to four figures.
    const radiusKm = (body.spec.radiusKm ?? 1) + (entry.km ?? 0);
    groundSite.copy(entry.dir).applyQuaternion(body.orientation)
      .multiplyScalar(radiusKm).add(body.position);
    const distanceKm = Math.max(controls.worldPosition.distanceTo(groundSite), 1e-4);
    // Far enough out that no octave the probe would add is even a pixel across,
    // and the craft itself is a marker. Not worth a stall.
    if (distanceKm > (body.spec.radiusKm ?? 1) * 200 && entry.probed) continue;
    // A finer elevation map arriving moves the ground under a lander by as much
    // as a hundred metres, and it arrives while the camera is sitting still, so
    // distance alone is not enough to know the answer is still good.
    const demId = planet.material.uniforms.uDemMap.value?.id ?? 0;
    if (entry.probed && entry.demId === demId
        && Math.abs(Math.log(distanceKm / entry.distanceKm)) < 0.02) continue;
    entry.distanceKm = distanceKm;
    entry.demId = demId;
    if (!byBody.has(entry.bodyKey)) byBody.set(entry.bodyKey, []);
    byBody.get(entry.bodyKey).push(entry);
  }

  for (const [bodyKey, entries] of byBody) {
    const planet = planets.get(bodyKey);
    groundQueue.length = 0;
    for (const entry of entries) groundQueue.push(entry.dir);
    const heights = planet.groundHeightsKm(renderer, groundQueue);
    const limit = (planet.spec.radiusKm ?? 1) * 0.25;
    for (let i = 0; i < entries.length; i++) {
      const km = heights[i];
      // A float target the driver would not give us, or a NaN out of the noise:
      // keep the measured answer rather than teleporting a lander.
      if (!Number.isFinite(km) || Math.abs(km) > limit) continue;
      entries[i].km = km;
      entries[i].probed = true;
    }
  }
}
const craft = createCraftRenderer(craftField);
scene.add(craft.object);
let craftVisible = [];
universe.update(state.date);
craftField.update(state.date, universe);

let exoSystem = null;
let exoCraftKeys = [];
/**
 * Body lookup for anything that positions itself against a body.
 *
 * A craft orbits whatever it orbits, and that may belong to a procedurally
 * generated system rather than to the Solar System. The motion engine only ever
 * asks `get(key)`, so this is all it takes for the same code to fly a probe
 * around Proxima b as around Jupiter.
 */
const bodyFrames = {
  get: (key) => universe.get(key) ?? exoSystem?.get(key),
};
const starMeshes = new Map();
const blackHoles = new Map();
/** Catalogued holes that go round something, with what they go round. */
const holePairs = [];
const galaxyIndexByName = new Map();
data.galaxies.galaxies.forEach((g, i) => {
  galaxyIndexByName.set(g.id, i);
  if (g.name) galaxyIndexByName.set(g.name, i);
});
for (const spec of BLACK_HOLES) {
  const hole = new BlackHole(spec);
  // At the very centre of its galaxy as the galaxy is drawn, so flying to
  // one arrives at the other.
  const host = spec.host != null ? deepField.galaxyAt(galaxyIndexByName.get(spec.host)) : null;
  if (host) {
    hole.world.set(host.x, host.y, host.z);
    spec.world = hole.world.clone();
  }
  const key = `bh:${spec.key}`;
  blackHoles.set(key, hole);
  extras.add(hole.group);
  if (!spec.companion) continue;
  // What it is paired with: a star, or a second hole with a disk in the same plane.
  const pair = new HolePair(key, hole);
  holePairs.push(pair);
  if (pair.kind === 'black-hole') {
    pair.partner = new BlackHole({
      ...spec, ...spec.companion, key: `${spec.key}-b`, companion: undefined, massSol: pair.massB,
    });
    pair.partner.group.quaternion.copy(hole.group.quaternion);
    blackHoles.set(pair.partnerKey, pair.partner);
    extras.add(pair.partner.group);
  }
}
/** The pair a key belongs to: either body, or the point they circle. */
function pairOf(key) {
  return key?.startsWith('bh:') ? holePairs.find((pair) => pair.localOf(key)) ?? null : null;
}
/** Where a body of a system or a pair is from its centre, exactly; null for anything else. */
function localOf(key) {
  return exoSystem?.localOf(key) ?? pairOf(key)?.localOf(key) ?? null;
}
const deepObjects = createDeepObjects(data.deepSky, data.notable?.neutron);

/**
 * The sky's own glow from where the camera is: inside a nebula or a cluster,
 * or deep in a galaxy's bulge, where the unresolved light of its stars is a
 * golden haze over everything.
 */
const coreDir = new Vector3();
function skyLookFrom(cam) {
  if (atEvent(cam)) return null;
  let look = deepObjects.skyLook(cam);
  for (const galaxy of [cosmos.milkyWay, cosmos.active]) {
    if (!galaxy?.center) continue;
    const core = galaxy.radiusKm * 0.12;
    const d = cam.distanceTo(galaxy.center);
    if (d > core) continue;
    const strength = 0.06 * (1 - d / core) ** 1.6;
    if (look && look.strength >= strength) continue;
    look = {
      strength,
      colours: [[1.0, 0.72, 0.4], [0.9, 0.5, 0.28], [1.0, 0.9, 0.7]],
      centre: d > 1 ? coreDir.subVectors(galaxy.center, cam).normalize().clone() : new Vector3(0, 0, 1),
      seed: ((galaxy.seed ?? 7) % 1000) / 37,
    };
  }
  return look;
}
extras.add(deepObjects.group);

async function loadBodyTextures(key) {
  const planet = planets.get(key);
  const maps = await textures.loadFar(key);
  if (key === 'sun') {
    sun.setMap(maps.colour ?? null);
    return;
  }
  if (!planet) return;
  if (maps.colour) planet.setColourMap(maps.colour);
  if (maps.night) planet.setNightMap(maps.night);
  if (maps.ocean) planet.setOceanMap(maps.ocean);
  if (maps.clouds && key === 'earth') planet.setCloudMap(maps.clouds);
  if (maps.dem) planet.setDemMap(maps.dem, maps.demInfo);
  if (maps.norm) planet.setNormalMap(maps.norm);
    if (maps.rings && planet.spec.rings) {
    ringSystem = createRings({
      innerKm: planet.spec.rings.innerKm,
      outerKm: planet.spec.rings.outerKm,
      planetRadiusKm: planet.radius,
      texture: maps.rings,
    });
    planet.spin.add(ringSystem.mesh);
    ringSystem.mesh.visible = state.showRings;
    planet.setRings(maps.rings, planet.spec.rings.innerKm, planet.spec.rings.outerKm);
  }
}

await Promise.all([
  loadBodyTextures('sun'),
  ...BODIES.map((spec) => loadBodyTextures(spec.key)),
]);

const upgraded = new Set();
// Only what is applied below; anything else fetched at this tier sat on the
// GPU unused (Earth's 8192 cloud map, for one).
const NEAR_KINDS = ['colour', 'night', 'clouds'];
function considerUpgrade(key, apparentPixels) {
  if (upgraded.has(key) || apparentPixels < platform.nearUpgradePixels) return;
  upgraded.add(key);
  const kinds = NEAR_KINDS.filter((k) => textures.entry(key, k, 'near') && (k !== 'clouds' || key === 'earth'));
  textures.ensureNear(key, kinds).then(() => {
    // Left behind while the download was still running.
    if (!upgraded.has(key)) {
      textures.releaseNear(key);
      return;
    }
    const planet = planets.get(key);
    const colour = textures.best(key, 'colour');
    if (key === 'sun') {
      if (colour) sun.setMap(colour.texture);
      return;
    }
    if (!planet) return;
    if (colour) planet.setColourMap(colour.texture);
    const night = textures.best(key, 'night');
    if (night) planet.setNightMap(night.texture);
    const clouds = key === 'earth' && textures.best(key, 'clouds');
    if (clouds) planet.setCloudMap(clouds.texture);
  });
}

/**
 * The other half of considerUpgrade: once a body is small on screen again and
 * is not what you are looking at, its large maps go back to the small ones and
 * are freed. Only the place you are has its full detail loaded, the way only
 * the chunks around a player are. The gap between the two thresholds stops a
 * body at the boundary from loading and freeing over and over.
 */
function considerRelease(key, apparentPixels) {
  if (key === state.target || apparentPixels > platform.nearUpgradePixels * 0.3) return;
  if (upgraded.has(key)) {
    upgraded.delete(key);
    const colour = textures.far(key, 'colour');
    const night = textures.far(key, 'night');
    if (key === 'sun') {
      if (colour) sun.setMap(colour);
    } else {
      const planet = planets.get(key);
      if (planet && colour) planet.setColourMap(colour);
      if (planet && night) planet.setNightMap(night);
      if (planet && key === 'earth') planet.setCloudMap(textures.far(key, 'clouds'));
    }
    textures.releaseNear(key);
  }
  const planet = planets.get(key);
  if (planet?.spec.dem && apparentPixels < 40) {
    const dem = textures.demLevel(key, 256);
    if (dem) planet.setDemMap(dem.texture, dem.info);
    const normals = textures.level(key, 'norm', 512);
    if (normals) planet.setNormalMap(normals.texture);
  }
}

const destinations = [];
const destByKey = new Map();

function addDestination(entry) {
  // One entry per key. The map holds exactly one, so a second push under the
  // same key adds a row to the list that nothing can ever resolve to: it is
  // offered by search and appears in the label pass, and selecting it lands on
  // whichever entry the map kept. Callers that have something to contribute to
  // an existing entry — a catalogue system record for a star already listed
  // under its common name — say so explicitly rather than pushing again.
  const existing = destByKey.get(entry.key);
  if (existing) return existing;
  if (givenNames.has(entry.key)) entry.name = givenNames.get(entry.key);
  destinations.push(entry);
  destByKey.set(entry.key, entry);
  return entry;
}

/** For destinations that come and go: the craft of a procedural system. */
function removeDestination(key) {
  const index = destinations.findIndex((entry) => entry.key === key);
  if (index >= 0) destinations.splice(index, 1);
  destByKey.delete(key);
}

// Craft keys are namespaced in the destination list the way stars and galaxies
// are, so a probe named after its target cannot collide with the target.
const craftDestKey = (key) => `craft:${key}`;
const craftKeyOf = (key) => (typeof key === 'string' && key.startsWith('craft:') ? key.slice(6) : null);

addDestination({ key: 'sun', name: 'Sun', kind: 'star', group: 'Solar system' });
for (const spec of BODIES) {
  addDestination({
    key: spec.key,
    name: spec.name,
    kind: 'body',
    group: spec.parent === 'sun' || !spec.parent ? 'Solar system' : spec.parent,
  });
}
for (const spec of MOONS) {
  addDestination({
    key: spec.key,
    name: spec.name,
    kind: 'moon',
    group: BODY_BY_KEY.get(spec.parent)?.name ?? spec.parent,
  });
}

for (const dest of minor.destinations()) addDestination(dest);

// Spacecraft are grouped under whatever they are visiting, so searching for
// "Jupiter" turns up Juno and Galileo alongside the moons, and the ISS files
// itself under Earth.
for (const spec of craftField.specs) {
  addDestination({
    key: craftDestKey(spec.key),
    name: spec.name,
    kind: 'craft',
    group: bodyName(spec.target) ?? 'Spacecraft',
    craft: spec,
    detail: [spec.agency, spec.mission].filter(Boolean).join(' · '),
  });
}

function bodyName(key) {
  if (!key) return null;
  if (key === 'sun') return 'Solar system';
  const solar = BODY_BY_KEY.get(key)?.name ?? MOON_BY_KEY.get(key)?.name;
  if (solar) return solar;
  // Procedural bodies only have names while their system is loaded, which is
  // also the only time anything can be asking about them.
  const loaded = exoSystem?.get(key)?.spec?.name;
  if (loaded) return loaded;
  // Stars, galaxies and black holes are named in the destination list rather
  // than in the body tables, and a host star is exactly what gets asked for
  // when something wants to say what an exoplanet orbits.
  return destByKey.get(key)?.name ?? null;
}

const namedStars = [];
for (const entry of data.starNames) {
  if (!entry.n || !(entry.dist > 0)) continue;
  // Bright enough to have a name worth looking up, or near enough to be a
  // neighbour. There used to be a four-hundred-parsec cut on top of this, and
  // because the magnitude test already holds the list to a hundred and fifty
  // stars, all it excluded was the far end of the naked-eye sky: Deneb,
  // Alnilam, Wezen and Sadr, which are famous precisely because they are
  // luminous enough to be first-magnitude from several hundred parsecs.
  if (entry.mag > 2.4 && entry.dist > 20) continue;
  const i = entry.i;
  const key = `star:${entry.n}`;
  addDestination({
    key,
    name: entry.n,
    kind: 'star',
    group: 'Stars',
    catalogIndex: i,
    distPc: entry.dist,
    spect: entry.spect,
    mag: entry.mag,
    // Visual-band luminosity, which is what the radius is derived from.
    lum: entry.lum,
  });
  namedStars.push(entry);
}

/**
 * The exoplanet catalogue, all of it, planets included.
 *
 * This used to register host stars within twenty-five parsecs and nothing else,
 * which came to two hundred and fifty of the four and a half thousand systems
 * on file and left the planets themselves entirely unnamed. So there was no way
 * to search for an exoplanet: not Kepler-452b or WASP-12b, whose systems were
 * outside the cut, and not TRAPPIST-1e either, whose star was listed while its
 * seven planets were not. Every one of them was in the data the whole time.
 *
 * The distance cut is gone because it was throwing away the famous ones — the
 * Kepler field is hundreds of parsecs out, and a catalogue of exoplanets you
 * cannot look up Kepler-186f in is not much of a catalogue. The planets are
 * registered as destinations in their own right, which is what makes them
 * findable, and their system is loaded on arrival exactly as before.
 *
 * The cost is the size of the destination list, roughly twelve thousand entries
 * where it was two. Search prepares its index once at startup and the per-frame
 * label pass skips this kind on the first test, so neither grows with it.
 */
for (const system of data.exoplanets.systems) {
  const hostKey = `star:${system.host}`;
  // A host already listed under its common name keeps that entry, and gains the
  // system record so its planets can be loaded from it.
  if (destByKey.has(hostKey)) {
    destByKey.get(hostKey).system = system;
  } else {
    addDestination({
      key: hostKey,
      name: system.host,
      kind: 'star',
      group: 'Exoplanets',
      system,
      distPc: system.distPc,
    });
  }
  for (const planet of system.planets ?? []) {
    const key = exoKey(planet.name);
    // The invented systems inside nearby galaxies claim keys in this same
    // namespace, and a real planet must not quietly displace one.
    if (destByKey.has(key)) continue;
    addDestination({
      key,
      name: planet.name,
      kind: 'exo-planet',
      group: system.host,
      system,
      planetName: planet.name,
      distPc: system.distPc,
    });
  }
}

/*
 * Every star with a name of its own. One the catalogues above already have
 * gains its measured size, its kind and its other names; the rest, which are
 * too faint or too far for either, are added as systems.
 */
{
  const byIndex = new Map(destinations.filter((d) => d.catalogIndex != null).map((d) => [d.catalogIndex, d]));
  const named = new Map(data.starNames.map((entry) => [entry.i, entry]));
  const holes = BLACK_HOLES.filter((spec) => spec.ra && spec.distPc < 1e5);
  for (const row of data.notable?.stars ?? []) {
    // The star of a black hole that is here already.
    const hole = holes.find((s) => Math.abs(s.ra - row.ra) < 0.03 && Math.abs(s.dec - row.dec) < 0.03);
    if (hole) {
      hole.aka = [...(hole.aka ?? []), row.n, ...(row.a ?? [])].filter((name) => name !== hole.name);
      continue;
    }
    const about = { subtype: row.k, detail: row.k, spect: row.s, estimated: Boolean(row.x) };
    const entry = named.get(row.i);
    const own = [row.n, ...(row.a ?? []), entry?.n, entry?.d];
    const known = (row.h && destByKey.get(`star:${row.h}`)) || byIndex.get(row.i);
    if (known) {
      known.aka = [...new Set(own)].filter((name) => name && name !== known.name);
      for (const [key, value] of Object.entries(about)) known[key] ??= value;
      if (known.catalogIndex != null) known.figures = starFigures(row);
      continue;
    }
    const inField = entry?.dist > 0;
    const dest = addDestination({
      key: `star:${row.n}`, name: row.n, kind: 'star', group: 'Stars', distPc: inField ? entry.dist : row.d, mag: entry?.mag ?? row.v, ...about,
      ...(inField ? { catalogIndex: row.i, lum: entry.lum, figures: starFigures(row) } : { system: notableSystem(row) }),
    });
    dest.aka = [...new Set(own)].filter((name) => name && name !== dest.name);
    if (inField) byIndex.set(row.i, dest);
    for (const planet of (dest.system?.planets ?? []).flatMap((p) => [p, ...(p.moons ?? [])])) {
      addDestination({
        key: exoKey(planet.name), name: planet.name, kind: 'exo-planet', group: row.n, system: dest.system, planetName: planet.name, distPc: row.d,
      });
    }
  }
  // And the rest of the stars with a letter or a number in a constellation.
  for (const entry of data.starNames) {
    const name = entry.n || entry.d;
    if (!name || !(entry.dist > 0) || byIndex.has(entry.i)) continue;
    addDestination({
      key: `star:${name}`, name, kind: 'star', group: 'Stars', catalogIndex: entry.i, distPc: entry.dist, spect: entry.spect, mag: entry.mag, lum: entry.lum,
      aka: entry.n && entry.d ? [entry.d] : undefined,
    });
  }
}

/*
 * The stars of a double, told about each other.
 *
 * The archive keys a planet to the star it actually orbits, which is the right
 * answer to a different question: a binary where both components carry planets
 * arrives here as two systems with nothing to say they are the same place. Five
 * of them are — Gl 725, TOI-2267, HD 41004, HD 133131, WASP-94 — and each was
 * listed as two unrelated stars filed under "Exoplanets", one of them often
 * some tens of astronomical units from the other.
 *
 * Only where both components are present. The other hundred-odd lettered hosts
 * have a companion the archive names and knows nothing else about, and a row in
 * a system panel for a star with no position and no planets would be a claim
 * this atlas cannot make good on. The count in `starCount` says how many are up
 * there either way.
 */
const components = new Map();
for (const dest of destinations) {
  if (dest.kind !== 'star' || !dest.system?.host) continue;
  const stem = /^(.*?)[ -]([A-C])$/.exec(dest.system.host)?.[1];
  if (!stem) continue;
  if (!components.has(stem)) components.set(stem, []);
  components.get(stem).push(dest);
}
for (const [stem, stars] of components) {
  if (stars.length < 2) continue;
  for (const star of stars) {
    // Filed under the pair rather than under the catalogue at large, which is
    // the same rule the invented stars follow: a star belongs to its system.
    star.group = stem;
    star.system.companionRecords=stars.filter(other=>other!==star).map(other=>other.system);
    star.companions = stars.filter((other) => other !== star).map((other) => other.key);
  }
}

/** Its other names, with a Messier number also the way people type it. */
function galaxyAliases(g) {
  const names = [...new Set([g.id, ...(g.aka ?? [])])];
  const messier = [g.name, ...names].map((name) => /^(?:Messier |M)(\d+)a?$/.exec(name ?? '')?.[1]).find(Boolean);
  if (messier) names.unshift(`M${messier}`);
  return names.filter((name) => name !== g.name && (g.name || name !== g.id));
}

for (let i = 0; i < data.galaxies.galaxies.length; i++) {
  const g = data.galaxies.galaxies[i];
  if (destByKey.has(`gal:${g.id}`)) continue;
  // Every galaxy can be searched for and flown to; only the famous and the
  // near are named on the sky without being asked, since sixteen thousand
  // labels would be the whole screen.
  const famous = LANDMARK_GALAXIES.has(g.id) || g.note || (g.name && !g.wn && !g.w && g.d <= 20);
  addDestination({
    key: `gal:${g.id}`,
    name: g.name || g.id,
    kind: 'galaxy',
    group: 'Galaxies',
    galaxyIndex: i,
    distMpc: g.d,
    aka: galaxyAliases(g),
    quiet: !famous,
  });
}

// What happens, rather than what is: stars exploding and colliding, and eclipses.
const starEvents = new StarEvents((host) => {
  const i = data.galaxies.galaxies.findIndex((g) => g.id === host);
  if (i < 0) return null;
  const g = deepField.galaxyAt(i);
  return { position: new Vector3(g.x, g.y, g.z), normal: new Vector3(g.normal.x, g.normal.y, g.normal.z), radiusKm: g.radiusKm };
});
extras.add(starEvents.group);
for (const { key, row, kind, world } of starEvents.items.values()) {
  const distPc = world.length() / PC_KM;
  addDestination({
    key, name: row.name, kind: 'event', group: kind.group, subtype: kind.group, detail: row.imagined ? `${kind.label}, imagined` : kind.label,
    ...(distPc > 3e5 ? { distMpc: distPc / 1e6 } : { distPc }), aka: row.aka, quiet: true,
  });
}
const eclipses = new Eclipses({
  place: (date) => { state.date = date; universe.update(date); },
  where: (key) => universe.get(key).position,
});
for (const [key, row] of eclipses.byKey) {
  addDestination({ key, name: row.name, kind: 'event', eclipse: row, group: 'Eclipses', subtype: 'Eclipses', detail: `${row.type}, over ${row.where}`, quiet: true });
}

const galaxyClusters = new GalaxyClusters(data.clusters, () => data.galaxies.galaxies.map((_, i) => {
  const at = deepField.galaxyAt(i);
  return new Vector3(at.x, at.y, at.z);
}));
cosmos.clusters = galaxyClusters;
for (const cluster of galaxyClusters.byKey.values()) {
  addDestination({
    key: cluster.key, name: cluster.id, kind: 'galaxy-cluster', group: 'Galaxy clusters', cluster,
    subtype: cluster.label, detail: cluster.label, distMpc: cluster.row.d, aka: cluster.row.aka, quiet: true,
  });
}
addDestination({
  key: 'cmb', name: 'Cosmic microwave background', kind: 'galaxy-cluster', group: 'Galaxy clusters',
  subtype: 'The oldest light', detail: 'The oldest light', aka: ['CMB', 'Oldest light', 'Edge of the observable universe'], quiet: true,
});

/**
 * One invented system in the destination list: the host star, then its planets.
 *
 * The galaxies and the black holes both get systems out of engine/generated.js
 * and they are registered identically — the only difference is what the star
 * belongs to, which is the galaxy it is in or the hole it orbits. `group` is
 * what the search list and the catalogue file it under, so a star that hosts
 * planets is filed under the thing it is part of rather than under itself.
 */
function registerInventedSystem(system, hostGroup) {
  addDestination({
    key: `star:${system.host}`,
    name: system.host,
    kind: 'star',
    group: hostGroup,
    system,
  });
  for (const planet of system.planets) {
    addDestination({
      key: exoKey(planet.name),
      name: planet.name,
      kind: 'exo-planet',
      group: system.host,
      system,
      planetName: planet.name,
    });
  }
}

for (const system of inventGalaxySystems(data.galaxies.galaxies, deepField.galaxyWorld)) {
  registerInventedSystem(system, system.galaxy);
}

for (const spec of BLACK_HOLES) {
  addDestination({
    key: `bh:${spec.key}`,
    name: spec.name,
    kind: 'black-hole',
    group: 'Black holes',
    spec,
    distPc: spec.distPc,
    aka: spec.aka,
  });
}
// Every nebula and cluster in the catalogues, the hand-made ones named on the
// sky and the rest once you are among them.
for (const [key, { spec }] of deepObjects.nebulae) {
  addDestination({
    key, name: spec.name, kind: 'nebula', group: 'Nebulae', spec,
    subtype: spec.type, detail: spec.label ?? NEBULA_LABELS[spec.type], distPc: spec.distPc,
    quiet: !spec.curated,
  });
}
for (const [key, { spec }] of deepObjects.clusters) {
  addDestination({
    key, name: spec.name, kind: 'cluster', group: 'Star clusters', spec,
    subtype: spec.type, detail: CLUSTER_LABELS[spec.type], distPc: spec.distPc,
    quiet: !spec.curated,
  });
}
for (const { spec } of deepObjects.neutronStars.values()) {
  addDestination({
    key: `ns:${spec.key}`, name: spec.name, kind: 'neutron-star', group: 'Neutron stars', spec,
    subtype: spec.type, detail: NEUTRON_LABELS[spec.type], distPc: spec.distPc,
    aka: spec.aka, quiet: spec.quiet,
  });
}

/*
 * And what orbits them, which until now was nothing at all.
 *
 * Registered after the holes so a hole is in the destination list before the
 * stars that name it as theirs, and grouped under the hole's own name: the
 * search list and the catalogue then file these stars under Sagittarius A*
 * rather than in with the catalogue stars, and satellitesOf can hand the
 * hole's system panel its own contents. See inventBlackHoleSystems.
 */
for (const [host, ra, dec, distPc, massSol] of [
  ['PSR J0737\u22123039 A', 114.4635, -30.6613, 735, 1.338],
  ['PSR B1913+16 A', 288.8667, 16.1076, 5250, 1.438],
]) {
  registerInventedSystem({ host, ra, dec, distPc, massSol, teff: 3e4, radiusSol: 1.7e-5, starClass: 'neutron-star', planets: [] }, 'Neutron stars');
}
{
  // Out where the film has it, unannounced: found by whoever looks for it.
  const system = GARGANTUA_SYSTEM;
  const key = `star:${system.host}`;
  registerInventedSystem(system, system.host);
  const dest = destByKey.get(key);
  const spec = { key, massSol: system.massSol, ...system.holeLook, world: starWorld(dest) };
  Object.assign(dest, { kind: 'black-hole', group: 'Black holes', spec, distPc: system.distPc });
}
const holeSystems = inventBlackHoleSystems([...blackHoles.values()]);
for (const system of holeSystems) {
  registerInventedSystem(system, system.holeName);
}

/** Says what kind of star it is, "Red dwarf" or "Blue supergiant", wherever nobody has already. */
function nameStarKind(dest) {
  if (dest.kind !== 'star' || dest.key === 'sun') return;
  const own = dest.figures ?? dest.system;
  const derived = describeStar({
    lum: dest.lum,
    spect: dest.spect,
    colorIndex: dest.catalogIndex === undefined ? undefined : data.catalog.colorIndex[dest.catalogIndex],
  });
  dest.subtype ??= starClass({
    spect: dest.spect, cls: dest.system?.starClass, massSol: own?.massSol,
    teff: own?.teff ?? derived.teff,
    radiusSol: own?.radiusSol || (dest.lum > 0 ? derived.radiusSol : undefined),
  });
  dest.detail ??= dest.subtype;
}
for (const dest of destinations) nameStarKind(dest);

destinations.sort((a, b) => a.name.localeCompare(b.name));

/** The shortcut row in the navigation panel. */
const quickTargets = [SUN, ...BODIES.filter((b) => MAJOR.has(b.key))].map((spec) => ({
  key: spec.key,
  name: spec.name,
}));

/**
 * Size, temperature and colour of a star you can fly to, cached on its
 * destination record because `resolveWorld` runs every frame for the target.
 *
 * A measured radius wins where there is one: the exoplanet catalogue carries
 * the host's radius, and for those stars this does not need to guess. For the
 * named stars there is no radius in the catalogue at all, so it is derived from
 * the luminosity and spectral type — see engine/stellar.js.
 */
function starProfile(dest) {
  if (dest._profile) return dest._profile;
  const own = dest.figures ?? dest.system;
  const teff = own?.teff ?? spectralTemperature(dest.spect) ?? SOLAR_TEFF;
  const measured = own?.radiusSol;
  const derived = describeStar({
    lum: dest.lum,
    spect: dest.spect,
    colorIndex: dest.catalogIndex === undefined ? undefined : data.catalog.colorIndex[dest.catalogIndex],
  });
  const radiusSol = measured || derived.radiusSol;
  dest._profile = {
    teff,
    radiusSol,
    luminositySol: measured ? measured ** 2 * (teff / SOLAR_TEFF) ** 4 : derived.luminositySol,
    measured: Boolean(measured) && !dest.estimated,
    radiusKm: Math.max(radiusSol, dest.figures || dest.estimated != null ? 0.005 : 0.02) * SOLAR_RADIUS_KM,
    // The same photometric path the star field uses, so the star you arrive at
    // is the colour of the point you were looking at from a thousand parsecs —
    // but pushed well past its true chromaticity on purpose, and the reason is
    // the tone curve rather than the physics. A 3600 K blackbody is a pale
    // orange whose red channel is the brightest by a long way, and the filmic
    // curve compresses the brightest channel hardest, so the disc converges on
    // cream exactly as it gets big enough to look at. Saturating first is what
    // survives that. Measured, not guessed: see scripts/_star-tune.mjs.
    colour: starTint(teff, own?.nature),
    // And kept below the clipping point, for the same reason. A disc sitting
    // over it is tone mapped towards white whatever colour it was given, so a
    // red supergiant has to be allowed to be dimmer than the sun — which is
    // also true of it: surface brightness goes with temperature, and this one
    // is 3600 K against the sun's 5772.
    intensity: 0.95 * surfaceBrightness(teff),
    look: starLook(teff, radiusSol, hashName(dest.key ?? dest.name ?? ''), own?.nature, dest.name),
  };
  return dest._profile;
}

function resolveWorld(key) {
  const resolved = resolveAsBuilt(key);
  if (resolved && givenNames.size && givenNames.has(key)) resolved.name = givenNames.get(key);
  return resolved;
}

/** The same, under the name it was made with rather than the one the player gave it. */
function resolveAsBuilt(key) {
  const craftKey = craftKeyOf(key);
  if (craftKey) {
    const state = craftField.get(craftKey);
    if (!state?.present) return null;
    return {
      key,
      name: state.spec.name,
      position: state.position,
      // Half the craft's longest dimension, with a floor so a cubesat is still
      // something the flight code can aim at rather than a zero-radius point.
      radius: Math.max((state.spec.sizeM ?? 5) / 2, 1.5) / 1000,
      kind: 'craft',
      craft: state,
      spec: state.spec,
    };
  }
  const body = universe.get(key);
  if (body) {
    return { key, name: body.spec.name, position: body.position, radius: body.spec.radiusKm, kind: 'body', spec: body.spec };
  }
  if (minor.has(key)) {
    const spec = minor.spec(key);
    return { key, name: spec.name, position: minor.position(key, dateToJulianDay(state.date), new Vector3()), radius: spec.radiusKm, kind: 'body', spec };
  }
  if (exoSystem) {
    const companion=exoSystem.get(key);
    if (companion?.star) {
      return { key, name: companion.spec.name, position: companion.position, radius: companion.spec.radiusKm, kind: companion.star.kind ?? 'star', spec: companion.spec, starKind: kindOfPartner(companion, companion.star.radius) };
    }
    if (key === exoSystem.key) {
      return { key, name: exoSystem.system.host, position: exoSystem.position, radius: exoSystem.star.radius, kind: exoSystem.star.kind ?? 'star', spec: exoSystem.star.spec, dest: destByKey.get(key) };
    }
    if (key.startsWith(`${exoSystem.key}:bary`)) {
      const point = exoSystem.barycentres().find((p) => p.key === key);
      if (point) return { key, name: point.name, position: point.world, radius: point.reachKm * BARY_FRAME, kind: 'barycenter', spec: { key, name: point.name, reachKm: point.reachKm } };
    }
    const planet = exoSystem.planets.find((item) => item.spec.key === key);
    if (planet?.world) {
      return { key, name: planet.spec.name, position: planet.world, radius: planet.spec.radiusKm, kind: 'body', spec: planet.spec, generated: Boolean(invented(exoSystem.system) || planet.modeled) };
    }
    const moon = exoSystem.moons.find((item) => item.spec.key === key);
    if (moon?.world) {
      return { key, name: moon.spec.name, position: moon.world, radius: moon.spec.radiusKm, kind: 'body', spec: moon.spec, generated: true };
    }
  }
  if (key === 'pluto:bary') {
    const pluto = universe.get('pluto').position;
    return { key, name: 'Pluto\u2013Charon barycenter', position: pluto.clone().lerp(universe.get('charon').position, CHARON_SHARE), radius: 19591 * BARY_FRAME, kind: 'barycenter', spec: { key, name: 'Pluto\u2013Charon barycenter', reachKm: 19591 } };
  }
  const pair = pairOf(key);
  if (pair && key === pair.partnerKey) {
    return { key, name: pair.name, position: pair.world, radius: pair.radius, kind: pair.kind, spec: pair.spec(), starKind: kindOfPartner(pair, pair.radius) };
  }
  if (pair && key === pair.baryKey) {
    return { key, name: 'Barycenter', position: pair.home, radius: pair.sepKm * BARY_FRAME, kind: 'barycenter', spec: { key, name: 'Barycenter', reachKm: pair.sepKm } };
  }
  const dest = destByKey.get(key);
  if (!dest) return null;
  if (dest.key === 'cmb') {
    return { key, name: dest.name, position: new Vector3(), radius: OLDEST_LIGHT_KM, kind: 'galaxy-cluster', oldest: true };
  }
  if (dest.eclipse) return { ...resolveWorld(dest.eclipse.solar ? 'earth' : 'moon'), name: dest.name };
  if (dest.kind === 'event') {
    const event = starEvents.get(key);
    return { key, name: dest.name, position: event.world.clone(), radius: EVENT_KM, kind: 'event', event, dest };
  }
  if (dest.kind === 'galaxy-cluster') {
    const { cluster } = dest;
    return { key, name: dest.name, position: cluster.world.clone(), radius: cluster.radiusKm, kind: dest.kind, cluster };
  }
  if (dest.kind === 'galaxy' && dest.cosmic) {
    const g = dest.cosmic;
    return { key, name: dest.name, position: g.center.clone(), radius: g.radiusKm, kind: 'galaxy', normal: g.n };
  }
  if (dest.kind === 'galaxy') {
    const g = deepField.galaxyAt(dest.galaxyIndex);
    return {
      key,
      name: dest.name,
      position: new Vector3(g.x, g.y, g.z),
      radius: Math.max(g.radiusKm, 1e12),
      kind: 'galaxy',
      normal: g.normal,
    };
  }
  if (dest.kind === 'star') {
    const profile = starProfile(dest);
    return { key, name: dest.name, position: starWorld(dest), radius: profile.radiusKm, kind: 'star', dest, profile };
  }
  if (dest.kind === 'exo-planet') {
    const item = exoSystem?.planets.find((p) => p.spec.name === dest.planetName);
    if (item?.world) {
      return { key, name: dest.name, position: item.world, radius: item.spec.radiusKm, kind: 'body', spec: item.spec, generated: Boolean(invented(dest.system) || item.modeled) };
    }
    const moon = exoSystem?.moons.find((m) => m.spec.name === dest.planetName);
    if (moon?.world) {
      return { key, name: dest.name, position: moon.world, radius: moon.spec.radiusKm, kind: 'body', spec: moon.spec, generated: true };
    }
    const pos = starWorld({ system: dest.system });
    return { key, name: dest.name, position: pos, radius: 6371, kind: 'star', dest };
  }
  if (dest.kind === 'black-hole') {
    const hole = blackHoles.get(dest.key);
    // A generated hole is only built while you are near it; from further off
    // it is still somewhere to go.
    if (!hole) {
      return { key, name: dest.name, position: dest.spec.world.clone(), radius: 2.95 * dest.spec.massSol, kind: 'black-hole', spec: dest.spec };
    }
    return {
      key,
      name: dest.name,
      position: hole.world.clone(),
      radius: hole.rs,
      kind: 'black-hole',
      spec: dest.spec,
    };
  }
  if (dest.kind === 'nebula' || dest.kind === 'cluster' || dest.kind === 'neutron-star') {
    const item = deepObjects.get(key);
    return { key, name: dest.name, position: item.world.clone(), radius: item.radiusKm, kind: dest.kind, spec: dest.spec, dest };
  }
  return null;
}

/**
 * How big a barycentre counts as, against the distance between what circles it:
 * arriving at twelve of its radii, like a star, has the whole pair in view.
 */
const BARY_FRAME = 0.17;

function starWorld(dest) {
  if (dest.system?.world) return dest.system.world.clone();
  if (dest.catalogIndex != null) {
    const i = dest.catalogIndex;
    return new Vector3(deepField.world[i * 3], deepField.world[i * 3 + 1], deepField.world[i * 3 + 2]);
  }
  if (dest.system?.ra != null) {
    const dir = equatorialToVector(dest.system.ra, dest.system.dec);
    equatorialToEcliptic(dir);
    return dir.multiplyScalar(dest.system.distPc * PC_KM);
  }
  if (dest.distPc && dest.ra != null) {
    const dir = equatorialToVector(dest.ra, dest.dec);
    equatorialToEcliptic(dir);
    return dir.multiplyScalar(dest.distPc * PC_KM);
  }
  return new Vector3();
}

function setViewFromEarth(enabled) {
  state.viewFromEarth = enabled;
  // Routed through the controls so the field of view the user chose is restored
  // on the way out, rather than reset to a hardcoded default.
  controls.setGroundView(enabled);
  document.body.classList.toggle('from-earth', enabled);
  earthHorizon.visible = enabled;
  if (enabled) {
    controls.mode = 'orbit';
    controls.cruise = 0;
    controls._flight = null;
    controls.lookYaw = 0;
    controls.lookPitch = 0.06;
    controls.yawVelocity = 0;
    controls.pitchVelocity = 0;
    controls.zoomVelocity = 0;
    if (state.target === 'earth') selectTarget('moon', { fly: false });
  }
  ui?.syncCamera();
}

/**
 * Where to put the camera to look at a spacecraft.
 *
 * Named in the craft's own frame rather than the world's, which is the only way
 * to guarantee a view that shows its shape. A craft's attitude here is nose
 * along track with its panels turned to the Sun, so "approach from the sunward
 * side" — the obvious choice, and the one that guarantees it is lit — means
 * looking straight down its own up axis at every single craft. Anything long and
 * flat then arrives edge on: the station, seen that way, is a twenty-pixel
 * sliver four hundred pixels wide.
 *
 * A fixed three-quarter direction in the craft's frame shows all three axes of
 * whatever it is, and because up is sunward by construction, a direction with a
 * positive up component is lit for free.
 */
const CRAFT_VIEW_LOCAL = new Vector3(0.62, 0.55, -0.56).normalize();

function craftViewLocal(item, out) {
  out.copy(CRAFT_VIEW_LOCAL);
  // On the surface the attitude is local vertical, not flight, so tilt the view
  // down from above rather than looking along the ground.
  if (item.onSurface) out.y += 0.85;
  return out.normalize();
}

/** The same direction in world space, for an approach that has to be flown. */
function craftViewDirection(item, out) {
  return craftViewLocal(item, out).applyQuaternion(item.orientation);
}

/**
 * Ride a spacecraft, or stop riding.
 *
 * The camera stops being a distance from a target and becomes attached to the
 * craft, turning with it. What you look at is then whatever the craft is
 * pointed at, which for most of these is along the direction of flight.
 */
function setRiding(craftKey) {
  const state_ = craftKey ? craftField.get(craftKey) : null;
  if (craftKey && !state_?.present) return false;
  state.riding = craftKey ?? null;
  controls.setRiding(Boolean(craftKey));
  document.body.classList.toggle('riding', Boolean(craftKey));
  if (craftKey) {
    setViewFromEarth(false);
    // Look at whatever the craft is visiting, not at the craft itself.
    const centre = state_.centreKey;
    if (centre && centre !== 'sun') ensurePlanet(centre);
    if (state.target === craftDestKey(craftKey)) {
      selectTarget(centre && centre !== 'sun' ? centre : 'sun', { fly: false });
    }
  }
  ui?.syncCamera();
  return true;
}

const UP = new Vector3(0, 1, 0);
const tmpArrivalA = new Vector3();
const tmpArrivalB = new Vector3();
const tmpArrivalC = new Vector3();

/** Where the star that lights a body of the loaded system stands: the host unless another outshines it there. */
function exoSunWorld(key) {
  const local = exoSystem.localOf(key);
  return (local && exoSystem.lightAt(local).sun.world) ?? exoSystem.position;
}

/** The direction from a body of the loaded system to the star that lights it. */
function exoSunDirection(out, local) {
  return out.copy(exoSystem.lightAt(local).sun.local).sub(local).normalize();
}

/**
 * The colour a star's light gives the ground. Paler than the star itself: an
 * eye under a red sun adapts to it, and a planet lit in the full colour is
 * that colour and nothing else.
 */
function exoSunColour(sun) {
  if (!sun.light) {
    const [r, g, b] = colorIndexToLinearRgb(teffToBv(sun.teff ?? SOLAR_TEFF), 1);
    const peak = Math.max(r, g, b, 1e-6);
    sun.light = new Color(r / peak, g / peak, b / peak).lerp(new Color(1, 1, 1), 0.45);
  }
  return sun.light;
}

/** The star lighting a body, whether it is ours or the one its own system has. */
function lightSourceFor(resolved) {
  if (exoSystem && (resolved.key.startsWith('exo:') || resolved.key === exoSystem.key)) {
    return exoSunWorld(resolved.key);
  }
  return universe.get('sun')?.position ?? null;
}

/** Whatever a body goes round, if that is something other than its star. */
function primaryPositionOf(resolved) {
  const parent = resolved.spec?.parent;
  if (!parent || parent === 'sun') return null;
  const body = universe.get(parent);
  if (body) return body.position;
  const planet = exoSystem?.planets.find((item) => item.spec.key === parent);
  return planet?.world ?? null;
}

/**
 * A point on a cone around `axis`, as near `toward` as the cone allows.
 *
 * Both arrival rules are this shape: hold an angle to something, and within
 * that freedom face the light.
 */
function onCone(axis, angleRad, toward, out) {
  const perpendicular = tmpArrivalA.copy(toward ?? UP).addScaledVector(axis, -(toward ?? UP).dot(axis));
  if (perpendicular.lengthSq() < 1e-12) {
    perpendicular.set(-axis.y, axis.x, axis.z).addScaledVector(axis, -axis.z);
    if (perpendicular.lengthSq() < 1e-12) perpendicular.set(0, 1, 0);
  }
  perpendicular.normalize();
  return out
    .copy(axis)
    .multiplyScalar(Math.cos(angleRad))
    .addScaledVector(perpendicular, Math.sin(angleRad))
    .normalize();
}

/**
 * Which side of a body to come in on.
 *
 * Two things decide it, and neither was being asked. A world arrived at from
 * an arbitrary direction is as likely as not to be a dark crescent, which is
 * why Saturn used to come up three-quarters in shadow. And a moon was arrived
 * at from directly outboard of its planet — along the line joining them — which
 * is the one direction that puts the planet exactly behind the moon, where the
 * moon hides it: you could stand at Titan and never see Saturn.
 *
 * So: face the light, and where there is a primary, hold far enough off the
 * line to it that it clears the target's limb and sits beside it in frame.
 */
function arrivalDirection(resolved, distanceRadii, out) {
  const tail = comets.vantage(resolved.key, dateToJulianDay(state.date));
  if (tail) return out.copy(tail.direction);
  const lightAt = resolved.spec?.ringSet && lightSourceFor(resolved);
  const ringed = lightAt && exoSystem?.planets.find((item) => item.spec.key === resolved.key);
  if (ringed) {
    // Over the lit face of the rings, which are the thing to see.
    const sunward = tmpArrivalB.subVectors(lightAt, resolved.position).normalize();
    const pole = out.set(0, 1, 0).applyQuaternion(ringed.planet.spin.quaternion);
    if (pole.dot(sunward) < 0) pole.negate();
    const across = tmpArrivalA.crossVectors(pole, sunward).normalize();
    return pole.multiplyScalar(0.42).addScaledVector(across, 0.8).addScaledVector(sunward, 0.35).normalize();
  }
  // In a visited system, from each body's exact offset from its star: far
  // from home the absolute positions are too coarse to say which way a moon's
  // planet lies, and arriving on the wrong side left it a black disc.
  const local = exoSystem?.localOf(resolved.spec?.key ?? resolved.key);
  const parent = resolved.spec?.parent;
  const parentLocal = local && parent && !exoSystem.suns.some((sun) => sun.key === parent) ? exoSystem.localOf(parent) : null;
  const light = local ? null : lightSourceFor(resolved);
  const toLight = local ? exoSunDirection(tmpArrivalB, local)
    : light ? tmpArrivalB.subVectors(light, resolved.position) : null;
  if (toLight && toLight.lengthSq() > 1e-12) toLight.normalize();

  const primary = local ? parentLocal : primaryPositionOf(resolved);
  if (primary) {
    const outboard = out.subVectors(local ?? resolved.position, primary);
    if (outboard.lengthSq() < 1e-12) return null;
    outboard.normalize();
    // Enough to clear the target's own disc, plus a margin, and never so far
    // round that the primary leaves the frame.
    const limb = Math.asin(clamp(1 / Math.max(distanceRadii, 1.05), 0, 1));
    const axis = tmpArrivalC.copy(outboard);
    onCone(axis, clamp(limb + 0.16, 0.2, 0.52), toLight, out);
    if (!toLight || out.dot(toLight) > -0.05) return out;
    // Round the far side of its planet, where that framing is the moon's
    // night: a black disc in front of a black planet. Come in on the lit
    // side instead, leaning toward the planet.
    return onCone(toLight, 0.75, axis, out);
  }

  if (!toLight) return null;
  // Round a star that goes round a black hole, over the ground that has both
  // of them in its sky, since that is where a walk from here comes down.
  const hole = local && blackHoles.get(`bh:${exoSystem.system?.hole}`);
  if (hole) {
    const toHole = tmpArrivalC.subVectors(hole.world, exoSystem.position).normalize();
    const apart = toHole.angleTo(toLight);
    // On opposite sides of the sky, it is dusk with the hole just risen.
    return onCone(toLight, Math.max(Math.min(apart * 0.5, 1.1), apart - 1.36), toHole, out);
  }
  // Nothing to frame it against, so this is only about the light: a gibbous
  // phase, tipped so the star clears the body's limb and stays in shot.
  const sideways = tmpArrivalC.crossVectors(UP, toLight);
  if (sideways.lengthSq() < 1e-12) sideways.set(1, 0, 0);
  sideways.normalize().multiplyScalar(0.9).addScaledVector(UP, 0.45);
  return onCone(toLight, 0.56, sideways, out);
}

/** Winds the clock to an eclipse, and goes to where its shadow is about to fall. */
function watchEclipse(key) {
  const show = eclipses.begin(key);
  setSimulationDate(show.start);
  state.timeRate = show.rate;
  state.playing = true;
  const { solar } = show.row;
  selectTarget(solar ? 'earth' : 'moon', { fly: true, mode: 'orbit', from: show.from.clone() });
}

function endEclipse() {
  eclipses.end();
  state.timeRate = 1;
}

function setSimulationDate(ms) {
  state.date = new Date(ms);
  universe.update(state.date);
  craftField.update(state.date, bodyFrames);
  craft.invalidateTrajectory();
  trajectoryDate = state.date.getTime();
}

/** Whether the camera is at the event being shown, where nothing it will leave behind is there yet. */
function atEvent(cam) {
  return Boolean(starEvents.active) && tmpEvent.subVectors(cam, starEvents.active.world).length() < EVENT_KM * 2000;
}

/** What the caption bar is to show: a star event or an eclipse being watched, or nothing. */
function eventShow() {
  const { active } = starEvents;
  if (active && state.target === active.key) {
    return {
      title: `${active.row.name} \u00b7 ${starEvents.stage}`, note: starEvents.note, progress: starEvents.progress, playing: starEvents.playing,
      toggle: () => { if (starEvents.progress >= 1) starEvents.replay(); else starEvents.playing = !starEvents.playing; },
      seek: (f) => starEvents.seek(f),
    };
  }
  const eclipse = eclipses.active;
  if (!eclipse) return null;
  const now = state.date.getTime();
  const progress = clamp((now - eclipse.start) / (eclipse.end - eclipse.start), 0, 1);
  if (progress >= 1 && state.playing && state.timeRate === eclipse.rate) state.playing = false;
  return {
    title: `${eclipse.row.name} \u00b7 ${eclipse.row.type}`, note: eclipses.note(now), progress, playing: state.playing,
    toggle: () => {
      if (progress >= 1) setSimulationDate(eclipse.start);
      state.timeRate = eclipse.rate;
      state.playing = progress >= 1 || !state.playing;
    },
    seek: (f) => setSimulationDate(eclipse.start + f * (eclipse.end - eclipse.start)),
  };
}
const eventBar = createEventBar({ getShow: eventShow });

/**
 * `mode` is what the camera is in on arrival. Left out, someone flying free
 * stays flying free and everyone else ends up in orbit.
 */
function selectTarget(key, { fly = false, duration = 3200, mode = null, onArrive = null, from = null } = {}) {
  if (eclipses.get(key)) {
    watchEclipse(key);
    return;
  }
  // Going anywhere else is the end of it.
  if (eclipses.active && key !== (eclipses.active.row.solar ? 'earth' : 'moon')) endEclipse();
  const roaming = controls.mode === 'roam' || controls.arriveMode === 'roam';
  if (fly && ship.active) setShip(false);
  if (fly) setViewFromEarth(false);
  // Arriving somewhere new means loading its terrain and textures, and those
  // frames are slow for reasons the quality level cannot fix. Measuring them
  // would drop the resolution of a scene that is about to be fast again.
  quality.settle(2200);
  if ((BODY_BY_KEY.has(key) || minor.has(key)) && key !== 'sun') ensurePlanet(key);
  const craftKey = craftKeyOf(key);
  if (craftKey) {
    craft.invalidateTrajectory();
    // Bring in whatever the craft is flying around, so arriving at a Mars
    // orbiter means arriving at Mars rather than at a lit speck in the dark.
    const centre = craftField.get(craftKey)?.centreKey;
    if (centre && centre !== 'sun') ensurePlanet(centre);
    craftField.update(state.date, bodyFrames);
  }
  maybeLoadExo(key);
  if (exoSystem) exoSystem.place(state.date, controls.worldPosition);
  const resolved = resolveWorld(key);
  if (!resolved) return;
  state.target = key;
  starEvents.show(resolved.kind === 'event' ? key : null);
  if (craftKey) state.craftSelected = craftKey;
  if (state.viewFromEarth && key !== 'earth') {
    controls.lookYaw = 0;
    controls.lookPitch = 0.06;
    controls.setTarget(key, resolved.position, resolved.radius, { keepCamera: true });
    return;
  }
  if (fly) {
    controls.setTarget(key, resolved.position, resolved.radius, { keepCamera: true });
    const parentSpec = resolved.spec?.parent && resolved.spec.parent !== 'sun'
      ? BODY_BY_KEY.get(resolved.spec.parent)
      : null;
    const giantMoon = parentSpec && parentSpec.radiusKm > 20000 && resolved.spec.orbitKm;
    const tail = comets.vantage(key, dateToJulianDay(state.date));
    const distanceRadii =
      resolved.kind === 'galaxy' ? 2.4
      : resolved.oldest ? 0.75
      : resolved.kind === 'galaxy-cluster' ? ({ cluster: 0.24, group: resolved.cluster.radiusMpc < 0.2 ? 1.5 : 0.5, supercluster: 1.2 })[resolved.cluster.type]
      // A hole's radius is its horizon, and everything worth looking at is
      // outside it: the disk runs to 24 of them and the lensed image of its far
      // side to something like 40. Arriving at 18 puts the camera inside the
      // disk, looking at an orange fog.
      : resolved.kind === 'black-hole' ? resolved.spec?.viewRs ?? 95
      : resolved.kind === 'nebula' ? 2.6
      : resolved.kind === 'event' ? 3.5
      : resolved.kind === 'cluster' ? 2.2
      : resolved.kind === 'neutron-star' ? 70
      : key === 'sun' || resolved.kind === 'star' || resolved.kind === 'barycenter' ? 12
      : resolved.kind === 'craft' ? 5
      : giantMoon
        ? clamp(resolved.spec.orbitKm / (parentSpec.radiusKm * 0.42), 14, 32)
        : tail ? tail.distanceKm / resolved.radius : resolved.spec?.viewRadii ?? 3.4;
    let arriveFrom = null;
    if (resolved.kind === 'galaxy' && resolved.normal) {
      // Straight down the face of the billboard, with no artistic tilt.
      //
      // A galaxy here is a single flat quad carrying the ellipse it presents to
      // Earth, and its inclination is already baked into how squashed that
      // ellipse is rather than into any 3D orientation. So there is exactly one
      // direction worth arriving from, and an arbitrary approach has even odds
      // of ending up in the plane of the quad looking at a line. Tilting off
      // the normal for a three-quarter view, which is the right instinct for a
      // solid object, re-projects an already-projected image: on an inclined
      // galaxy like Andromeda it closes the thin axis the rest of the way and
      // arrives at a tenth of the disc it should be showing.
      arriveFrom = tmpVector
        .set(resolved.normal.x, resolved.normal.y, resolved.normal.z)
        .normalize();
    } else if (resolved.kind === 'craft') {
      arriveFrom = craftViewDirection(resolved.craft, tmpVector);
    } else if (resolved.kind === 'black-hole') {
      // Just above the plane of the disk. Face-on, the lensing does nothing you
      // can see — it is only from close to the edge that the far side of the
      // disk is lifted over the top of the shadow, and that arc is the whole
      // reason the object looks the way it does.
      arriveFrom = blackHoles.get(resolved.key)?.viewDirection(tmpVector) ?? null;
    } else if (resolved.kind === 'event') {
      arriveFrom = resolved.event.from ? tmpVector.copy(resolved.event.from) : null;
    } else if (resolved.kind === 'nebula') {
      // From our side, which is the side its photograph was taken from.
      arriveFrom = tmpVector.copy(resolved.position).negate().normalize();
    } else if (resolved.kind === 'body') {
      arriveFrom = arrivalDirection(resolved, distanceRadii, tmpVector);
    }
    if (from) arriveFrom = tmpVector.copy(from);
    // From a planet to its own moon the camera's offset from the moon is
    // known exactly; from two absolute positions far from home it is not.
    const startOffset = cameraFrame.relative(tmpArrivalC, key)?.negate() ?? undefined;
    controls.flyTo(key, {
      distanceRadii, duration, arriveFrom, startOffset, onArrive, arriveMode: mode ?? (roaming ? 'roam' : 'orbit'),
    });
  } else {
    controls.setTarget(key, resolved.position, resolved.radius, {
      keepCamera: false,
      distanceRadii: controls.distanceRadii,
    });
  }
}

/** The survey, cluster or generated star each destination was made from. */
const starPoints = new Map();

function unloadExo() {
  if (!exoSystem) return;
  // The craft go with the system: there are thousands of systems, and holding
  // every fleet ever visited would grow the roster without bound.
  craftField.drop(exoCraftKeys);
  craft.forget(exoCraftKeys);
  for (const craftKey of exoCraftKeys) removeDestination(craftDestKey(craftKey));
  exoCraftKeys = [];
  for (const sun of exoSystem.suns) {
    if (!sun.star.hole) continue;
    blackHoles.delete(sun.key);
    sun.star.hole.group.removeFromParent();
    disposeTree(sun.star.hole.group);
  }
  exoSystem.dispose();
  exoSystem = null;
  // Whichever point stood in for the host star is the star again.
  cosmos.hideStar(null);
  gaia?.hide(-1);
  deepObjects.hideStar(null);
}

function maybeLoadExo(key) {
  const dest = destByKey.get(key);
  const system = dest?.system;
  if (!system) return;
  if (exoSystem?.system.host === system.host) return;
  unloadExo();
  exoSystem = new ExoSystem(system);
  // What a first visit added to what is known there can be looked up as well.
  for (const planet of system.planets) {
    if (planet.modeled) addLive({ key: exoKey(planet.name), name: planet.name, kind: 'exo-planet', group: system.host, system, planetName: planet.name });
  }
  // The point that stood for this star in the sky gives way to the star.
  const point = starPoints.get(key) ?? starPoints.get(`star:${system.host}`);
  if (point?.kind === 'gen') cosmos.hideStar(point.seed);
  else if (point?.kind === 'gaia') gaia?.hide(point.index);
  else if (point?.kind === 'member') deepObjects.hideStar(point);
  for (const sun of exoSystem.suns) {
    extras.add(sun.star.group);
    const { hole } = sun.star;
    if (!hole) continue;
    // One of its suns is a black hole, which is drawn with all the others.
    hole.world = sun.world;
    blackHoles.set(sun.key, hole);
    extras.add(hole.group);
  }
  for (const item of exoSystem.planets) extras.add(item.planet.group);
  for (const moon of exoSystem.moons) extras.add(moon.planet.group);
  // Bodies have to be somewhere before anything can be put in orbit around them.
  exoSystem.place(state.date, controls.worldPosition);
  const specs = exoSystem.craftSpecs();
  craftField.add(specs);
  craftField.update(state.date, bodyFrames);
  exoCraftKeys = specs.map((spec) => spec.key);
  for (const spec of specs) {
    addDestination({
      key: craftDestKey(spec.key),
      name: spec.name,
      kind: 'craft',
      group: system.host,
      craft: spec,
      detail: [spec.mission, 'generated'].filter(Boolean).join(' · '),
    });
  }
}

/** Cached per key, and the cache holds the Star itself: callers want `.group`. */
function ensureStarMesh(resolved) {
  if (resolved.kind !== 'star' || resolved.key === 'sun') return;
  if (starMeshes.has(resolved.key)) return starMeshes.get(resolved.key);
  if (exoSystem?.key === resolved.key) return exoSystem.star;
  if(exoSystem?.get(resolved.key)?.star)return exoSystem.get(resolved.key).star;
  const pair = pairOf(resolved.key);
  if (pair) return pair.build();
  const { colour, intensity, look } = starProfile(resolved.dest);
  const star = new Star({ radiusKm: resolved.radius, colour, intensity, look });
  star.group.name = resolved.key;
  extras.add(star.group);
  starMeshes.set(resolved.key, star);
  return star;
}

const ambient = createAmbient();
const armMusic = () => {
  ambient.start();
  window.removeEventListener('pointerdown', armMusic);
  window.removeEventListener('keydown', armMusic);
};
window.addEventListener('pointerdown', armMusic, { once: true });
window.addEventListener('keydown', armMusic, { once: true });

function startTour() {
  setViewFromEarth(false);
  const resolved = resolveWorld(state.target) || resolveWorld('moon');
  if (resolved.kind === 'galaxy') {
    selectTarget('moon', { fly: false });
    controls.distanceRadii = 1.02;
  }
  controls.mode = 'orbit';
  controls.lookYaw = 0;
  controls.lookPitch = 0;
  controls.zoomVelocity = 0;
  controls.cruise = 1.15;
}

function startSaturnRun() {
  setViewFromEarth(false);
  const earth = universe.get('earth');
  if (earth) {
    controls.setTarget('earth', earth.position, earth.spec.radiusKm, { keepCamera: false, distanceRadii: 3.6 });
  }
  selectTarget('saturn', { fly: true, duration: 11000 });
}

function toggleViewFromEarth(enabled) {
  if (!enabled) {
    setViewFromEarth(false);
    const resolved = resolveWorld(state.target);
    if (resolved) {
      const distanceRadii = resolved.kind === 'galaxy' ? 2.4
        : resolved.kind === 'black-hole' ? 18
        : resolved.kind === 'nebula' ? 2.6
        : resolved.kind === 'cluster' ? 2.2
        : resolved.kind === 'neutron-star' ? 70
        : state.target === 'sun' || resolved.kind === 'star' ? 12
        : 3.4;
      controls.flyTo(state.target, { distanceRadii, duration: 2800 });
    }
    return;
  }
  setViewFromEarth(true);
}

/**
 * Everything the inspector needs about a spacecraft: the mission facts from the
 * roster, plus the live numbers that only exist once it has been placed at a
 * date. Kept here rather than in the panel because the distances are between
 * world positions the panel has no access to.
 */
/**
 * Where the position on screen actually came from, for this date.
 *
 * The mission record names the best data that exists for a craft, but one craft
 * can be a fitted cruise, then a Kepler orbit, then a fixed point on the
 * ground, and saying "fitted trajectory" while a rover sits on Mars overstates
 * what is known. So the tier follows how the state was placed this frame, and
 * only falls back to the record when the two agree.
 */
function craftProvenance(item) {
  const spec = item.spec;
  let tier = spec.data;
  // An invented craft is invented however it was placed. Everything else takes
  // its tier from how this frame's position was actually arrived at, since one
  // craft can be a fitted cruise, then a Kepler orbit, then a point on the
  // ground, and only the live source knows which.
  if (item.present && !spec.procedural) {
    if (item.source === 'surface') tier = spec.surfaceData ?? 'estimated';
    else if (item.source === 'elements' || item.source === 'fallback') tier = 'elements';
  }
  const custom = tier === spec.data ? spec.dataNote : null;
  return {
    data: tier,
    dataLabel: DATA_TIERS[tier]?.label ?? tier,
    dataNote: custom ?? DATA_TIERS[tier]?.blurb,
  };
}

function craftRecord(key) {
  const craftKey = craftKeyOf(key);
  if (!craftKey) return null;
  const item = craftField.get(craftKey);
  if (!item) return null;
  const spec = item.spec;
  const earth = universe.get('earth');
  const target = bodyFrames.get(spec.target);
  const t = state.date.getTime();
  // An invented craft eleven parsecs away has a distance from the Sun, and it is
  // 2.9 million AU of nothing. Its own star is the only reference that says
  // anything, so that is the one reported.
  const origin = spec.procedural && exoSystem?.key === `star:${spec.host}` ? exoSystem : null;

  const launched = spec.launched ? new Date(`${spec.launched}T00:00:00Z`) : null;
  const ended = spec.ended ? new Date(`${spec.ended}T00:00:00Z`) : null;
  const durationDays = launched
    ? Math.max(0, ((ended ? ended.getTime() : t) - launched.getTime()) / 86400e3)
    : null;

  const coverage = craftField.coverage(craftKey);
  return {
    key,
    name: spec.name,
    agency: spec.agency,
    mission: spec.mission,
    kind: spec.kind,
    note: spec.note,
    launched: spec.launched,
    ended: spec.ended,
    durationDays,
    stillFlying: !ended && durationDays !== null,
    present: item.present,
    phase: item.phase,
    onSurface: item.onSurface,
    speedKms: item.present ? item.speedKms : null,
    targetKey: spec.target,
    targetName: bodyName(spec.target),
    locationName: bodyName(item.centreKey) ?? 'Interplanetary space',
    distanceFromEarthKm: item.present && earth && !origin
      ? item.position.distanceTo(earth.position)
      : null,
    distanceToTargetKm: item.present && target ? item.position.distanceTo(target.position) : null,
    distanceFromSunKm: item.present && !origin ? item.position.length() : null,
    originName: origin ? spec.host : null,
    distanceFromOriginKm: origin && item.present ? item.position.distanceTo(origin.position) : null,
    ...craftProvenance(item),
    hasPath: craftField.hasPath(craftKey),
    coverage: coverage && {
      from: new Date(J2000_MS + coverage.from * 86400e3),
      to: new Date(J2000_MS + coverage.to * 86400e3),
    },
    riding: state.riding === craftKey,
  };
}

const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

/** How far out something circles, for putting a system's worlds in order; unknown is last. */
function orbitOrder(key) {
  const body = BODY_BY_KEY.get(key);
  if (body) return body.orbitKm ?? universe.get(key)?.position.distanceTo(universe.get(body.parent ?? 'sun').position) ?? Infinity;
  const live = exoSystem?.planets.find((item) => item.spec.key === key);
  if (live) return live.spec.orbitKm;
  const record = destByKey.get(key)?.system?.planets?.find((planet) => exoKey(planet.name) === key);
  if (!record) return Infinity;
  return (record.aAu ?? Math.cbrt((record.periodDays ?? Infinity) / 365.25) ** 2) * AU_KM;
}

/** Everything orbiting `key`, largest first, for the system panel and menus. */
function satellitesOf(key) {
  const carried = BODIES.filter((b) => b.parent === key);
  const moons = MOONS.filter((m) => m.parent === key);
  if (carried.length || moons.length) {
    return [...carried, ...moons].sort((a, b) => b.radiusKm - a.radiusKm);
  }
  const members = membersOf(key);
  return givenNames.size ? members?.map((m) => (givenNames.has(m.key) ? { ...m, name: givenNames.get(m.key) } : m)) : members;
}

/**
 * The same question asked of anything that is not a solar system body.
 *
 * BODIES and MOONS are the Sun's, so the answer above is "nothing" for every
 * other kind — and the system panel took that literally. Standing at TRAPPIST-1
 * with seven planets around it, or at a star in Andromeda with four, it said "no
 * known satellites"; at a black hole it said the same because nothing orbited
 * them at all, which is now no longer true. A system is a system wherever it is.
 *
 * Rows want `key`, `name` and either `radiusKm` or a `note` to show instead.
 */
const SUN_NOTES = { 'black-hole': 'companion black hole', 'neutron-star': 'companion neutron star' };

/** The kind of star a companion is. It has no record of its own, only what its system says of it. */
function kindOfPartner({ teff, massSol, whiteDwarf }, radiusKm) {
  if (whiteDwarf) return 'White dwarf';
  return teff > 0 ? starClass({ teff, massSol, radiusSol: radiusKm / SOLAR_RADIUS_KM }) : undefined;
}

function partnerNote(partner, kind, radiusKm) {
  if (SUN_NOTES[kind]) return SUN_NOTES[kind];
  const which = kindOfPartner(partner, radiusKm);
  return which ? `companion star \u00b7 ${which.toLowerCase()}` : 'companion star';
}

function membersOf(key) {
  const dest = destByKey.get(key);

  // A star with planets. Taken from the live system when this is the one that
  // is loaded, which it is whenever you are actually in it: those specs carry
  // the radii the scene is drawing rather than the archive's earth-radii.
  if (exoSystem?.suns.some((sun) => sun.key === key)) {
    // Each star lists the worlds it holds; the host also those round a pair or
    // round every star at once.
    const planets = exoSystem.planets
      .filter((item) => item.spec.parent === key)
      .map((item) => ({
        key: item.spec.key,
        name: item.spec.name,
        radiusKm: item.spec.radiusKm,
        note: item.centre.stars.length > 1 ? `circles ${item.centre.stars.length === 2 ? 'both' : 'all three'} stars` : undefined,
      }))
      .sort((a, b) => b.radiusKm - a.radiusKm);
    if (key !== exoSystem.key) return planets;
    const liveNames=[exoSystem.companion?.name,exoSystem.companion?.twin?.name];
    const companions = companionsOf(dest).filter(c=>!liveNames.includes(c.name));
    for (const c of [exoSystem?.companion, exoSystem?.companion?.twin]) {
      if (c && !companions.some(row => row.key === c.key)) companions.push({key:c.key,name:c.name ?? c.star?.group.name ?? 'Companion star',radiusKm:c.star.radius,note:partnerNote(c, c.star.kind, c.star.radius)});
    }
    const middle = exoSystem.barycentres().filter((p) => p.stars.length)
      .map((p) => ({ key: p.key, name: p.name, note: `what the ${p.stars.length === 2 ? 'two' : 'three'} circle` }));
    return [...planets, ...companions, ...middle];
  }
  if (exoSystem) {
    // A planet of one: its moons, which are not destinations of their own but
    // resolve by spec key, so the panel can still travel to them.
    const item = exoSystem.planets.find((planet) => planet.spec.key === key);
    if (item) {
      return item.moons
        .map((moon) => ({ key: moon.spec.key, name: moon.spec.name, radiusKm: moon.spec.radiusKm }))
        .sort((a, b) => b.radiusKm - a.radiusKm);
    }
  }
  // A planet of a system not loaded yet: its moons from the same record, so
  // they are listed under it from the moment the system panel opens.
  const record = dest?.system?.planets?.find((planet) => exoKey(planet.name) === key);
  if (record) {
    return (record.moons ?? [])
      .map((moon) => ({ key: exoKey(moon.name), name: moon.name, radiusKm: (moon.radiusEarth ?? 0.2) * EARTH_RADIUS_KM }))
      .sort((a, b) => b.radiusKm - a.radiusKm);
  }
  // The same star before its system has been loaded: the record is enough to
  // list what is there, so the panel is filled on arrival rather than a frame
  // later.
  if (dest?.system && dest.system.host === dest.name) {
    const planets = (dest.system.planets ?? [])
      .map((planet) => ({
        key: exoKey(planet.name),
        name: planet.name,
        radiusKm: (planet.radiusEarth ?? 1) * EARTH_RADIUS_KM,
      }))
      .sort((a, b) => b.radiusKm - a.radiusKm);
    return [...planets, ...companionsOf(dest)];
  }
  // A galaxy or a black hole: the stars filed under it, nearest first for the
  // hole since how far out they orbit is the thing that distinguishes them.
  if (dest?.kind === 'galaxy') return hostsIn((system) => system.galaxy === dest.name);
  if (dest?.kind === 'black-hole') {
    const pair = pairOf(key);
    return [
      ...(pair ? [
        { key: pair.partnerKey, name: pair.name, radiusKm: pair.radius, note: partnerNote(pair, pair.kind, pair.radius) },
        { key: pair.baryKey, name: 'Barycenter', note: 'what the two circle' },
      ] : []),
      ...hostsIn((system) => system.hole === dest.spec.key),
    ];
  }
  return [];
}

/** The other stars of a double, listed with the planets of this one. */
function companionsOf(dest) {
  return (dest?.companions ?? []).map((key) => {
    const other = destByKey.get(key);
    return {
      key,
      name: other?.name ?? key,
      note: other?.subtype ? `companion star \u00b7 ${other.subtype.toLowerCase()}` : 'companion star',
      radiusKm: (other?.system?.radiusSol ?? 1) * SOLAR_RADIUS_KM,
    };
  });
}

/** The invented host stars matching `predicate`, as system panel rows. */
function hostsIn(predicate) {
  const rows = [];
  for (const dest of destinations) {
    if (dest.kind !== 'star' || !dest.system || !predicate(dest.system)) continue;
    rows.push({
      key: dest.key,
      name: dest.name,
      // A radius in kilometres is no use next to a star, and for the holes the
      // orbit is the fact worth having.
      note: dest.system.orbitAu
        ? `${formatAu(dest.system.orbitAu)} out`
        : `${(dest.system.planets?.length ?? 0)} planets`,
      radiusKm: (dest.system.radiusSol ?? 1) * SOLAR_RADIUS_KM,
      orbitAu: dest.system.orbitAu ?? 0,
    });
  }
  return rows.sort((a, b) => (a.orbitAu || Infinity) - (b.orbitAu || Infinity)
    || b.radiusKm - a.radiusKm);
}

/** Astronomical units, or parsecs once they stop being a readable number. */
function formatAu(au) {
  const pc = (au * AU_KM) / PC_KM;
  if (pc >= 0.1) return `${pc.toFixed(pc >= 10 ? 0 : 1)} pc`;
  return `${au < 100 ? au.toFixed(0) : Math.round(au / 10) * 10} AU`;
}

controls.onClick = (x, y) => {
  const hit = pickAt(x, y);
  const key = hit && keyOfPick(hit);
  if (ui?.pickedInView) ui.pickedInView(key ?? null);
  else if (key) selectTarget(key, { fly: true });
};

/** A world with ground to stand on. Gas giants and stars have none. */
function walkable(key) {
  const resolved = resolveWorld(key);
  const spec = resolved?.spec;
  if (resolved?.kind !== 'body' || !spec || key === 'sun') return false;
  return !(spec.gaseous || (spec.banding ?? 0) > 0 || spec.radiusKm > 20000);
}

controls.canWalk = () => !state.viewFromEarth && !state.riding && walkable(state.target) && Boolean(surfaceOf(state.target));
controls.onWalk = () => {
  beginWalk(state.target);
  ui?.syncCamera?.();
};

/**
 * Stand on a world: the one asked for, or whatever is under the crosshair, or
 * failing that the nearest. Lands where the crosshair points when it is close
 * enough to aim at, and flies there first when it is not. `spot` is where to
 * stand instead, as a direction and a heading in the world's own frame.
 */
function beginWalk(wanted = null, spot = null) {
  if (state.viewFromEarth) setViewFromEarth(false);
  if (state.riding) setRiding(null);
  if (ship.active) setShip(false);
  const aimed = wanted ?? pointerOcclusion(0, 0).key;
  const key = aimed ?? nearestObject(true)?.key ?? state.target;
  const resolved = resolveWorld(key);
  if (!resolved) return false;
  if (!walkable(key)) {
    ui?.notice?.(resolved.kind === 'body'
      ? `${resolved.name} is a gas giant: there is no ground to walk on.`
      : `There is no ground to walk on at ${resolved.name}.`);
    return false;
  }
  if (BODY_BY_KEY.has(key) || minor.has(key)) ensurePlanet(key);
  const offset = cameraLocalIn(resolved.position, key, new Vector3());
  if (!surfaceOf(key) || offset.length() > resolved.radius * 40) {
    selectTarget(key, { fly: true, mode: 'orbit', onArrive: () => { beginWalk(key, spot); ui?.syncCamera?.(); } });
    return true;
  }
  controls.stopFlight();
  controls.stopRoam();
  if (state.target !== key) {
    state.target = key;
    controls.setTarget(key, resolved.position, resolved.radius, { keepCamera: true });
  }
  useWalkFrame(surfaceOf(key));
  controls.startWalk({ descend: true, offset, spot });
  ui?.syncCamera?.();
  return true;
}

/** Back into orbit, round whatever the camera is nearest to now. */
function orbitNearest() {
  if (ship.active) setShip(false);
  if (state.viewFromEarth) {
    selectTarget('earth', { fly: true, mode: 'orbit' });
    return;
  }
  if (state.riding) setRiding(null);
  const near = nearestObject();
  if (!near) return;
  const key = near.key ?? registerStar(near.star);
  if (controls.mode === 'orbit' && !controls.flying && state.target === key) return;
  const resolved = resolveWorld(key);
  if (!resolved) return;
  // Straight up from where you are, so the ground you were on is below you.
  const up = resolved.kind === 'body' ? cameraLocalIn(resolved.position, key, new Vector3()) : null;
  selectTarget(key, { fly: true, mode: 'orbit', from: up, duration: 2600 });
}

/**
 * Applies one row of the options table to the scene.
 *
 * Every option the interface offers arrives here, including the ones restored
 * from the saved preferences at startup, so there is exactly one description of
 * what each switch does. A visibility flag is set on the object rather than the
 * object being removed, because most of these are toggled repeatedly and
 * rebuilding a 119,000-point star field to hide it would cost far more than
 * drawing it.
 */
function setView(key, enabled) {
  switch (key) {
    case 'labelPlanets': state.labels.planets = enabled; break;
    case 'labelStars': state.labels.stars = enabled; break;
    case 'labelGalaxies': state.labels.galaxies = enabled; break;
    case 'labelBlackHoles': state.labels.blackHoles = enabled; break;
    case 'labelCraft': state.labels.craft = enabled; break;
    case 'labelExo': state.labels.exo = enabled; break;

    case 'stars':
      deepField.showStars = enabled;
      deepField.stars.visible = enabled;
      deepField.hostStars.points.visible = enabled;
      cosmos.starPoints.visible = enabled;
      if (gaia) gaia.points.visible = enabled;
      break;
    case 'galaxies':
      deepField.showGalaxies = enabled;
      deepField.galaxies.mesh.visible = enabled;
      cosmos.galaxyMesh.visible = enabled;
      cosmos.showClouds = enabled;
      break;
    case 'milkyWay':
      state.showMilkyWay = enabled;
      break;
    case 'nebulae':
      state.showNebulae = enabled;
      break;
    case 'richSky':
      state.skyGain = enabled ? 1.3 : 1;
      break;
    case 'glare':
      starOptics.glare.value = enabled ? 1 : 0;
      break;
    case 'spikes':
      starOptics.spikes.value = enabled ? 1 : 0;
      break;
    case 'streaks':
      state.showStreaks = enabled;
      break;
    case 'worldGlow':
      state.showGlow = enabled;
      break;
    case 'clouds':
      worldOptions.clouds = enabled;
      break;
    case 'brightLight':
      worldOptions.fill.value = enabled ? 0.42 : 0;
      break;
    case 'blackHoles':
      state.showBlackHoles = enabled;
      for (const hole of blackHoles.values()) hole.group.visible = enabled;
      break;
    case 'distantMarkers':
      state.showDistantMarkers = enabled;
      distantBodies.object.visible = enabled;
      break;

    case 'atmospheres':
      state.showAtmospheres = enabled;
      for (const planet of planets.values()) if (planet.atmosphere) planet.atmosphere.visible = enabled;
      for (const item of exoSystem?.planets ?? []) {
        if (item.planet.atmosphere) item.planet.atmosphere.visible = enabled;
      }
      break;
    case 'rings':
      state.showRings = enabled;
      if (ringSystem) ringSystem.mesh.visible = enabled;
      break;
    case 'orbits':
      state.showOrbits = enabled;
      break;
    case 'nightLights':
      state.showNightLights = enabled;
      for (const planet of planets.values()) planet.setNightLights(enabled);
      break;
    case 'terrainShadows':
      state.terrainShadows = enabled;
      for (const planet of planets.values()) planet.setTerrainShadows(enabled);
      break;

    case 'craft': state.showCraft = enabled; break;
    case 'trajectories': state.showTrajectories = enabled; break;
    case 'craftVectors': state.showCraftVectors = enabled; break;

    case 'bloom':
      state.bloom = enabled;
      bloomPass.enabled = enabled;
      break;
    case 'dither': dither.pass.enabled = enabled; break;
    case 'previews': break;
    case 'music': ambient.setMuted(!enabled); break;
    default: return false;
  }
  return true;
}

const studio = new PortraitStudio({
  renderer,
  skyClear: SKY,
  describe: createLooks({
    bodyByKey: { get: (key) => BODY_BY_KEY.get(key) ?? minor.spec(key) },
    moonSpec,
    textures: () => textures,
    exoSystem: () => exoSystem,
    destOf: (key) => destByKey.get(key),
    starProfile,
    pairOf,
    craftSpec: (key) => (craftKeyOf(key) ? craftField.get(craftKeyOf(key))?.spec : null),
    holeSpec: (key) => blackHoles.get(key)?.spec ?? (destByKey.get(key)?.kind === 'black-hole' ? destByKey.get(key).spec : null),
    deepObjects,
    galaxyFrame: (dest) => dest.cosmic ?? (dest.galaxyIndex === undefined ? cosmos.milkyWay : cosmos._catalogFrame(dest.galaxyIndex)),
  }),
});

ui = createExplorerUI({
  root: $('ui-root'),
  labelRoot: $('label-layer'),
  canvas,
  controls,
  camera,
  state,
  destinations,
  quickTargets,
  resolveWorld,
  hooks: {
    selectTarget: (key, options) => selectTarget(key, options),
    orbitNearest,
    beginWalk: (key) => beginWalk(key),
    explore: (what) => explore[what](),
    walkable,
    pickAt,
    keyOfPick,
    placeOfPick,
    setViewFromEarth: toggleViewFromEarth,
    tour: startTour,
    saturnRun: startSaturnRun,
    setDate(value) { setSimulationDate(value); },
    setView,
    setQualityPreset(preset) {
      quality.setPreset(preset);
    },
    setTargetFps(fps) {
      quality.setTargetFps(fps);
    },
    setMaxRenderScale(value) {
      quality.setMaxRenderScale(value);
    },
    roamReadout: () => roamReadout(performance.now()),
    qualityStats() {
      return {
        fps: smoothedFps,
        renderScale: quality.renderScale,
        quality: quality.level,
        preset: quality.settings.preset,
      renderedFrames,
      renderFocused,
      collisionWaiting: !!walkSupport?.pending,
      collisionBlockedSteps: walkSupport?.blockedSteps ?? 0,
      };
    },
    craftRecord,
    viewFromCraft(key) {
      const craftKey = craftKeyOf(key) ?? key;
      if (state.riding === craftKey) {
        setRiding(null);
        return false;
      }
      return setRiding(craftKey);
    },
    isRiding: () => state.riding,
    setExposure(value) {
      state.exposure = value;
    },
    pick,
  pickAt,
  selectTarget,
  resolveWorld,
  beginWalk,
  orbitNearest,
    satellitesOf,
    bodyName,
    orbitOrder,
    portraitLive: (key, canvas) => studio.show(key, canvas),
    portraitStill: (key, canvas) => studio.still(key, canvas),
    galaxyRecord(key) {
      const dest = destByKey.get(key);
      if (dest?.cosmic) {
        const g = dest.cosmic;
        return { generated: true, morph: galaxyType(g.morph), d: g.center.distanceTo(universe.get('sun').position) / (PC_KM * 1e6), radiusKm: g.radiusKm };
      }
      if (dest?.galaxyIndex === undefined) return null;
      return { ...data.galaxies.galaxies[dest.galaxyIndex], radiusKm: deepField.galaxyAt(dest.galaxyIndex)?.radiusKm };
    },
    sunDistanceTo(position) {
      return position.distanceTo(universe.get('sun').position);
    },
    collectLabelItems: collectLabelItems,
    liveDestinations: () => liveDests,
    setShip,
    shipActive: () => ship.active,
    toggleShipView: () => ship.active && ship.toggleView(),
    toggleWarp: () => ship.active && ship.toggleWarp(),
    shipBrake: () => ship.active && ship.brake(),
  },
});

// Everything is drawn into this rather than the canvas, so the canvas's own
// antialias never touches the scene: without samples here every ridge line and
// limb against the sky is a staircase.
const composerTarget = new WebGLRenderTarget(1, 1, {
  type: HalfFloatType,
  depthBuffer: true,
  stencilBuffer: true,
  samples: platform.antialias ? 4 : 0,
});
const composer = new EffectComposer(renderer, composerTarget);
// Only the scene has edges to smooth. The passes after it draw one flat quad
// each, and giving their target samples too meant resolving four per pixel
// again and again for a picture that could not change.
composer.renderTarget1.samples = 0;
/** The scene always lands in the sampled target, whichever one the last frame ended on. */
function renderFrame() {
  composer.writeBuffer = composer.renderTarget1;
  composer.readBuffer = composer.renderTarget2;
  const body = temporalBody();
  useTemporal(Boolean(body));
  if (!body) {
    composer.render();
    return;
  }
  const picture = temporal.render(renderer, scenePasses, [camera, skyCamera], body);
  pictureMaterial.uniforms.tDiffuse.value = picture.texture;
  // The scene is drawn; what is left of the chain works on the finished picture.
  const enabled = scenePasses.map((pass) => pass.enabled);
  for (const pass of scenePasses) pass.enabled = false;
  sanitizePass.enabled = false;
  picturePass.enabled = true;
  composer.render();
  picturePass.enabled = false;
  sanitizePass.enabled = true;
  scenePasses.forEach((pass, i) => { pass.enabled = enabled[i]; });
}

/** Off only for checks that want every pixel drawn afresh. */
let temporalAllowed = true;
let temporalOn = false;
let smoothEdges = true;
const temporal = new TemporalResolve();
// Share of the screen's height a world has to fill before its pixels are what
// the frame is spent on. Apart, so that hovering between them does not flap.
const TEMPORAL_FROM = 0.4;
const TEMPORAL_UNTIL = 0.3;

/**
 * The world the picture can be built up over several frames for, or null when
 * every pixel should be drawn each frame: out among the stars, where drawing is
 * cheap and points of light are better sharp, and wherever something fills the
 * view that does not turn with the world, like a cockpit.
 */
function temporalBody() {
  if (!temporalAllowed || state.riding || state.viewFromEarth || ship.active) return null;
  const key = cameraFrame.key;
  // A hole seen from space moves against the world in front of it; one that
  // hangs in a world's sky as its sun is as still there as the clouds.
  if (holePass.enabled && !(controls.mode === 'walk' && exoSystem?.star.hole && exoSystem.localOf(key))) return null;
  const surface = surfaceOf(key);
  if (!surface?.planet.group.visible) return null;
  const centre = surface.planet.group.position;
  const distance = Math.max(centre.distanceTo(camera.position), surface.radius);
  const share = (2 * Math.asin(surface.radius / distance)) / (camera.fov * (Math.PI / 180));
  if (share < (temporalOn ? TEMPORAL_UNTIL : TEMPORAL_FROM)) return null;
  return { key, spin: surface.planet.spin.quaternion, centre };
}

function useTemporal(on) {
  if (on === temporalOn) return;
  temporalOn = on;
  if (!on) temporal.release();
  resize();
}

/** Pixels actually drawn per CSS pixel, for things sized in pixels. */
function drawRatio() {
  return renderer.getPixelRatio() * (temporalOn ? DRAW_SCALE : 1);
}
const skyPass = new RenderPass(skyScene, skyCamera);
const mainPass = new RenderPass(scene, camera);
mainPass.clear = false;
mainPass.clearDepth = true;
/** Brightness past which something flares. */
const BLOOM_FROM = 0.97;
const bloomPass = new UnrealBloomPass(new Vector2(1, 1), 0.22, 0.28, BLOOM_FROM);
// The target is half float, which overflows to infinity past 65504, and one
// infinite or NaN pixel is enough for the bloom blur to smear into black
// blocks that flicker from frame to frame. Clamped out before the blur sees it.
const sanitizePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 rgb = any(isnan(c.rgb)) ? vec3(0.0) : clamp(c.rgb, 0.0, 6e4);
      gl_FragColor = vec4(rgb, isnan(c.a) ? 1.0 : c.a);
    }`,
});
/*
 * Black holes bend the light of everything behind them, so they are drawn
 * last: the frame so far is copied aside, and each hole's rays read their
 * background from that copy in the direction they escape. Drawn into the
 * same buffer as the main pass, so its depth still hides a hole behind a
 * planet. Both passes idle when no hole is big enough on screen to draw.
 */
const behindTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
const copyMaterial = new ShaderMaterial({
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
  depthTest: false,
  depthWrite: false,
});
const copyQuad = new FullScreenQuad(copyMaterial);
/** Orbit lines move here while a hole is on screen, to be drawn after it. */
const LINES_LAYER = 6;
const holePass = new (class extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
  }
  setSize(width, height) {
    behindTarget.setSize(width, height);
  }
  render(r, writeBuffer, readBuffer) {
    const mask = camera.layers.mask;
    const autoClear = r.autoClear;
    r.autoClear = false;
    // One at a time from the back, so that where two overlap the near one bends
    // the light of the far one as well.
    const holes = [...blackHoles.values()].filter((hole) => hole.group.visible && hole.mesh.visible)
      .sort((a, b) => b.group.position.lengthSq() - a.group.position.lengthSq());
    for (const hole of holes) hole.mesh.visible = false;
    for (const hole of holes) {
      copyMaterial.uniforms.tDiffuse.value = readBuffer.texture;
      r.setRenderTarget(behindTarget);
      copyQuad.render(r);
      hole.mesh.visible = true;
      camera.layers.set(BLACK_HOLE_LAYER);
      r.setRenderTarget(readBuffer);
      r.render(scene, camera);
      camera.layers.mask = mask;
      hole.mesh.visible = false;
    }
    for (const hole of holes) hole.mesh.visible = true;
    // Drawn over the bent light rather than bent with it: an orbit is a mark on
    // the map, and through the lens a plain circle came out in knots. The ship
    // is on this side of the lens, and was being bent round the hole ahead of it.
    if (orbitLines.group.visible || ship.active) {
      camera.layers.set(LINES_LAYER);
      r.setRenderTarget(readBuffer);
      r.render(scene, camera);
      camera.layers.mask = mask;
    }
    r.autoClear = autoClear;
  }
})();
holePass.enabled = false;

const scenePasses = [skyPass, mainPass, holePass];
/** Hands the picture built from several frames to the passes after the scene. */
const pictureMaterial = copyMaterial.clone();
// Its alpha counts frames, and the bloom would take that for brightness.
// Building it up softens fine grain a little, so that is put back, held inside
// the range of the pixels around it so that no edge gains a halo.
pictureMaterial.fragmentShader = `
  uniform sampler2D tDiffuse;
  varying vec2 vUv;
  vec3 at(ivec2 p) {
    vec3 c = texelFetch(tDiffuse, clamp(p, ivec2(0), textureSize(tDiffuse, 0) - 1), 0).rgb;
    return c / (1.0 + max(c.r, max(c.g, c.b)));
  }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    vec3 c = at(p);
    vec3 n = at(p + ivec2(0, 1));
    vec3 s = at(p - ivec2(0, 1));
    vec3 e = at(p + ivec2(1, 0));
    vec3 w = at(p - ivec2(1, 0));
    vec3 low = min(c, min(min(n, s), min(e, w)));
    vec3 high = max(c, max(max(n, s), max(e, w)));
    c = clamp(c + (c - (n + s + e + w) * 0.25) * 0.6, low, high);
    gl_FragColor = vec4(c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4), 1.0);
  }`;
const pictureQuad = new FullScreenQuad(pictureMaterial);
const picturePass = new (class extends Pass {
  render(r, writeBuffer) {
    r.setRenderTarget(writeBuffer);
    pictureQuad.render(r);
  }
})();
picturePass.enabled = false;

composer.addPass(picturePass);
composer.addPass(skyPass);
composer.addPass(mainPass);
composer.addPass(holePass);
composer.addPass(sanitizePass);
const lightMeter = new LightMeter();
composer.addPass(lightMeter);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
const dither = createDitherPass();
composer.addPass(dither.pass);

/**
 * The pixel count the scene is drawn at.
 *
 * Device pixel ratio is capped at 2 and then scaled by the quality level, which
 * is the single largest lever in the renderer: the surface shader is fragment
 * bound, so half the resolution is close to half the frame time. Both the
 * renderer and the composer have to be told, because the composer captured a
 * pixel ratio when it was built and sizes its own targets with it — setting only
 * the renderer's leaves every post-processing target at the old size and saves
 * nothing at all.
 */
function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const ratio = basePixelRatio() * quality.renderScale;
  // A Retina picture is already finer than the eye wants its edges, so two
  // samples do there what four do on a plain monitor, for half the shading.
  const samples = !platform.antialias || !smoothEdges || temporalOn ? 0 : ratio >= 1.25 ? 2 : 4;
  if (composer.renderTarget2.samples !== samples) {
    composer.renderTarget2.samples = samples;
    composer.renderTarget2.dispose();
  }
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
  composer.setPixelRatio(ratio);
  composer.setSize(width, height);
  bloomPass.resolution.set(width * ratio, height * ratio);
  if (temporalOn) temporal.setSize(width * ratio, height * ratio);
  camera.aspect = width / height;
  skyCamera.aspect = width / height;
  camera.updateProjectionMatrix();
  skyCamera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

const sunColour = new Color(1, 0.97, 0.93);
const tmpCameraLocal = new Vector3();
const tmpSunLocal = new Vector3();
const tmpVector = new Vector3();
const tmpViewDir = new Vector3();
const tmpViewLocal = new Vector3();
const tmpProj = new Vector3();
const tmpShine = new Vector3();
const tmpRoamLocal = new Vector3();
let lastFrame = performance.now();
let smoothedFps = 60;
let patchTotal = 0;
let trajectoryBuiltAt = 0;
let trajectoryDate = 0;

/**
 * Writes an override into a uniform without giving away the override's own copy,
 * so the next frame's in-place writes cannot destroy it.
 */
function applyUniformOverride(uniform, value) {
  if (!uniform) return;
  if (uniform.value?.copy && value?.copy) uniform.value.copy(value);
  else uniform.value = value;
}

/**
 * The camera as an exact offset from a body centre, for the body it is anchored
 * to. `key` is null when it is anchored to nothing that helps — mid-flight, or
 * looking at a galaxy.
 *
 * Subtracting two absolute positions loses everything below the spacing of a
 * double at that magnitude: five centimetres at Mars, thirty metres eleven
 * parsecs out. That is the difference between a rover on the ground and a rover
 * under it, so where the camera was built from a known offset to a known object,
 * the offset is carried through instead of the subtraction.
 */
const cameraFrame = {
  key: null,
  offset: new Vector3(),
  /**
   * Where something belonging to body `frameKey`, at `local` from its centre,
   * is relative to the camera, worked out without the absolute positions; or
   * null when that cannot be done exactly.
   *
   * Besides the body the camera is anchored to, this covers every other body
   * of a visited system: each holds its exact offset from the host star, so a
   * moon seen from its planet is the difference of two small vectors as well.
   * Ten megaparsecs out a double is spaced 65,000 kilometres apart, and
   * subtracting there shook the planets back and forth as the camera turned.
   */
  relative(out, frameKey, local = null) {
    if (frameKey === null || this.key === null) return null;
    if (frameKey === this.key) {
      if (local) return out.copy(local).sub(this.offset);
      return out.copy(this.offset).negate();
    }
    let there = exoSystem?.localOf(frameKey);
    let here = there && exoSystem.localOf(this.key);
    if (!here) {
      const pair = pairOf(frameKey);
      there = pair?.localOf(frameKey);
      here = pair?.localOf(this.key);
    }
    if (!here || !there) return null;
    out.copy(there).sub(here).sub(this.offset);
    if (local) out.add(local);
    return out;
  },
};

function updateCameraFrame() {
  const origin = controls.originKey;
  const craftKey = craftKeyOf(origin);
  if (craftKey) {
    const item = craftField.get(craftKey);
    if (item?.present && item.centreKey) {
      cameraFrame.key = item.centreKey;
      cameraFrame.offset.copy(item.local).add(controls.originOffset);
      return;
    }
    cameraFrame.key = null;
    return;
  }
  cameraFrame.key = origin && (bodyFrames.get(origin) || destByKey.get(origin)?.kind==='star' || blackHoles.has(origin) || localOf(origin)) ? origin : null;
  cameraFrame.offset.copy(controls.originOffset);
}

/**
 * Where something at `world` is, relative to the camera, for drawing and picking.
 *
 * `frameKey` names the body it belongs to and `local` its offset from that
 * body's centre, if it has one. Given both, and given that the camera is
 * anchored to the same body, the answer comes from the two small vectors instead
 * of from two large ones, which is the whole difference at interstellar range.
 */
function renderOffset(out, world, frameKey = null, local = null) {
  if (cameraFrame.relative(out, frameKey, local)) return out;
  return out.set(
    world.x - controls.worldPosition.x,
    world.y - controls.worldPosition.y,
    world.z - controls.worldPosition.z,
  );
}

function placeRelative(group, world, key = null, local = null) {
  renderOffset(group.position, world, key, local);
}

/** Starlight reaching an orbit, in Earth-equivalents. */
function exoFlux(luminositySol, au) {
  return (luminositySol || 1) / Math.max(au * au, 1e-9);
}

/**
 * A planet or moon of the loaded system as a point of reflected light, once it
 * is too small to draw: the way a system reads in SpaceEngine, its worlds and
 * their moons strung out as sparks round the star.
 */
const tmpDot = new Vector3();
const tmpEvent = new Vector3();
/** Disc size, in pixels, past which a world needs no glow to be seen. */
const GLOW_GONE_PX = 44;
/** How bright the band of the Milky Way is: as in a long exposure under a dark sky. */
const MILKY_WAY_GAIN = 1.15;

/** The colour each of our own worlds is from far away. */
const GLOW_TINTS = {
  mercury: [0.8, 0.74, 0.68], venus: [1, 0.92, 0.72], earth: [0.42, 0.66, 1], moon: [0.86, 0.85, 0.82],
  mars: [1, 0.52, 0.3], jupiter: [1, 0.83, 0.62], saturn: [1, 0.87, 0.58], uranus: [0.6, 0.93, 0.96],
  neptune: [0.36, 0.55, 1], pluto: [0.92, 0.8, 0.68], io: [1, 0.9, 0.5], titan: [1, 0.72, 0.36],
};

/**
 * The point of light a world is until it is close enough to be a disc. It
 * shines by the light it really reflects, and never less than a findable glow
 * while the camera is anywhere about its system.
 */
function addGlow(at, { spec, distanceKm, apparentPixels, flux, albedo, fromCentreKm, orbitKm, tint }) {
  if (state.showGlow === false) return;
  const near = clamp(2.6 - Math.log10(Math.max(fromCentreKm / Math.max(orbitKm, 1), 1)) * 1.2, 0, 1);
  const size = clamp((Math.log10(Math.max(spec.radiusKm, 1)) - 2) / 2.4, 0, 1);
  // Off the surface towards the camera, so the world does not cover its own glow.
  tmpGlow.copy(at).multiplyScalar(1 - Math.min(1.3 * spec.radiusKm / Math.max(distanceKm, 1), 0.5));
  distantBodies.addReflected(tmpGlow, tint ?? GLOW_TINTS[spec.key] ?? spec.atmosphere?.tint ?? [0.85, 0.82, 0.76], {
    radiusKm: spec.radiusKm,
    distanceKm,
    flux,
    albedo,
    limit: 11.5 + 2.5 * Math.log10(Math.max(58 / Math.max(camera.fov, 1e-4), 1)),
    beacon: size > 0 ? near * (0.5 + 0.5 * size) : 0,
    apparentPixels,
    // A moon is never the equal of the planet it goes round.
    weight: 0.2 + 0.8 * size,
    // Slowly, so a planet zoomed away from hands its light over to its glow
    // and does not go through a stage of being a dim little disc.
    fade: (1 - clamp((apparentPixels - 5) / (GLOW_GONE_PX - 5), 0, 1)) ** 1.6,
  });
}
const tmpGlow = new Vector3();
const tmpGlowAt = new Vector3();

function addExoDot(body, distanceKm, flux, apparentPixels) {
  const palette = body.spec.palette;
  const tint = body.spec.atmosphere?.tint ?? (palette ? palette[0] : [0.8, 0.78, 0.74]);
  renderOffset(tmpDot, body.world, body.spec.key);
  const parent = body.planetItem;
  addGlow(tmpDot, {
    spec: body.spec,
    tint,
    distanceKm,
    apparentPixels,
    flux,
    albedo: body.spec.atmosphere ? 0.45 : 0.25,
    fromCentreKm: tmpGlowAt.copy(controls.worldPosition).distanceTo(parent?.world ?? exoSystem.position),
    orbitKm: parent ? body.spec.orbitKm : Math.max(...exoSystem.planets.map((p) => p.spec.orbitKm)),
  });
}

/**
 * Sunlight for an exoplanet surface, exposed for where the camera actually is.
 *
 * Flux within one system spans orders of magnitude — TRAPPIST-1e takes 0.65
 * Earths, TOI-150.01 at 0.07 AU takes 650 — and multiplying albedo by that
 * literally draws the second one as a featureless white disc, which is exactly
 * what it looked like. Compressing the absolute figure does not help either,
 * because the eye has no absolute reference out here: nothing in frame tells
 * you whether you are seeing a bright planet or an overexposed one.
 *
 * The solar system already answers this by dividing out the flux at the
 * target's own orbit (`exposureScale`), which is why Mercury reads as rock and
 * not as a lamp. This is the same adaptation around other stars. Relative
 * ordering survives — from a given vantage the worlds further in are still
 * brighter — but the level lands where the tone mapper can show detail.
 */
function targetLensTransmission(starPosition, starRadius, cameraPosition) {
  const target = surfaceOf(state.target);
  if (!target) return 1;
  // Behind the world being looked at, or behind a moon of it in its sky.
  return Math.min(target.planet.sunLeft ?? 1, lensTransmission(cameraPosition, starPosition, starRadius, target.position, target.radius));
}

function exoSunIntensity(flux, referenceFlux, exposure) {
  const relative = flux / Math.max(referenceFlux, 1e-9);
  // A knee rather than a clamp above the adapted level, so a world well inside
  // the one you are visiting still looks brighter instead of flattening to the
  // same white as everything else. Continuous at relative = 1.
  const rolled = relative <= 1 ? relative : Math.log2(relative + 1);
  return Math.min(rolled, 2.6) * exposure;
}

/** What is in front of its sun for a world of the visited system, and how wide that sun is. */
function exoShadows(item, sun, unspin) {
  const body = (other) => ({ at: other.local, radius: other.spec.radiusKm, air: Boolean(other.spec.atmosphere) });
  const planet = item.planetItem;
  const others = planet
    ? [planet, ...planet.moons.filter((moon) => moon !== item)]
    : [...item.moons, ...exoSystem.planets.filter((other) => other !== item)];
  const sunRadius = sun.star.radius;
  const { occluder, occluder2, air } = shadowsOn(item.local, item.spec.radiusKm, sun.local, sunRadius,
    others.filter((other) => other.local).map(body), (v) => (unspin ? v.applyQuaternion(unspin) : v));
  return {
    occluder, occluder2,
    umbraLight: air ? UMBRA_REFRACTED_LIGHT : 0,
    sunAngular: Math.min(Math.asin(Math.min(sunRadius / Math.max(sun.local.distanceTo(item.local), 1), 1)), 0.12),
  };
}

/**
 * The orbit the camera's eye is assumed to have adjusted to. The target if it
 * belongs to this system, otherwise whichever world the camera is nearest, so
 * that flying between planets adapts on the way rather than at arrival.
 */
function exoReferenceFlux(system, targetKey, hostLum, cameraWorld) {
  const bodies = [...system.planets, ...system.moons];
  if (!bodies.length) return 1;
  const targeted = bodies.find((item) => item.spec.key === targetKey);
  let chosen = targeted;
  if (!chosen) {
    let best = Infinity;
    for (const item of bodies) {
      if (!item.world) continue;
      const d = cameraWorld.distanceTo(item.world);
      if (d < best) {
        best = d;
        chosen = item;
      }
    }
  }
  if (!chosen) return 1;
  // A moon's own orbit is round its planet, a thousandth of an au: exposing
  // for that much sunlight drew every moon black.
  return chosen.local ? system.lightAt(chosen.local).flux : exoFlux(hostLum, chosen.spec.orbitKm / AU_KM);
}

/**
 * The body a roaming camera measures itself against: how fast thrust moves it,
 * and the frame its position is held in.
 *
 * Measuring against whatever is nearest is what gives roaming the same feel at
 * every scale — metres per second on an approach, parsecs per second between
 * stars — and it is what lets you arrive somewhere by hand, because closing on
 * a body slows you down automatically.
 *
 * An anchor is also a frame, though, and a planet's frame moves: anchored to
 * Earth you are carried along Earth's orbit at thirty kilometres a second.
 * Near a body that is exactly what you want, since you hover over the place
 * you flew to instead of watching it slide out from under you. Far away it is
 * not, so a body only holds the anchor while you are close enough for its
 * motion to be the motion you share; past that the local star takes it, being
 * the nearest thing to still that this scene has.
 */
let roamSurfaceKm = Infinity;
const roamNearest = { key: null, position: null, radius: 0 };
const tmpShipWorld = new Vector3();
const tmpShipUp = new Vector3();
const tmpUnitScale = new Vector3(1, 1, 1);
const tmpBodyInverse = new Quaternion();

/**
 * The ground under the camera, or under the ship when there is one, measured
 * off the terrain as it is drawn.
 *
 * Without this the only floor was the reference sphere: zooming all the way in
 * stopped at radius x 1.000001, which is under every hill, crater rim and
 * octave of procedural relief, and from under the ground the terrain is all
 * back faces and only the skirts along its patch edges show, as a grid. The
 * measured map alone is not enough either, since the shader displaces the
 * ground further. So the height is read back from the terrain shader itself,
 * a few times a second and when the point has moved, and only close in, where
 * the relief can matter.
 */
const cameraGround = { key: null, km: 0, at: 0, dir: new Vector3(), altitudeKm: Infinity };
let groundExposure = 1;
/** Where the brightest ground is put on foot: rock under a black sky, and anything under a lit one. */
const BRIGHT_ROCK = 0.26;
const BRIGHT_DAY = 0.8;
const LEAST_EXPOSURE = 0.22;
/** Sine of the sun's height over the horizon, at the point under the camera. */
function sunHeightOver(key) {
  const u = surfaceOf(key)?.planet.material.uniforms;
  if (!u) return 0;
  const eye = u.uCameraLocal.value;
  return eye.dot(u.uSunDir.value) / Math.max(eye.length(), 1e-6);
}
const groundProbeDirs = [new Vector3()];
const GROUND_CLEARANCE_KM = 0.004;
const SHIP_CLEARANCE_KM = 0.03;
// Orbiting and flying the eye is not on a footpath, and a little more room
// covers the mesh between its vertices sagging over the probed point.
const ORBIT_CLEARANCE_KM = 0.015;

function surfaceOf(key) {
  if (!key) return null;
  const planet = planets.get(key);
  if (planet) {
    const body = universe.get(key);
    return body ? { planet, position: body.position, orientation: body.orientation, radius: planet.radius } : null;
  }
  const exo = exoSystem?.get(key);
  if (exo?.planet) return { planet: exo.planet, position: exo.position, orientation: exo.orientation, radius: exo.spec.radiusKm };
  return null;
}

/**
 * The same question asked without waiting: the answer lands a frame or two
 * later, and until then the last one stands. A blocking read held the CPU for
 * as long as the GPU took to finish the frame, several times a second. Only the
 * first look at a body has to block, since there is nothing to stand on yet.
 *
 * Returns false when the body cannot be asked this way.
 */
function queueGroundProbe(surface, key, local, altitude, settle, now) {
  if (!renderer.readRenderTargetPixelsAsync) return false;
  const { planet, radius } = surface;
  const probes = (planet._floorProbes ??= { exact: {}, smooth: {} });
  if (probes.exact._asyncProbe || probes.smooth._asyncProbe) return true;
  const pixels = planet.material.uniforms.uPixelsPerRadian?.value ?? 1000;
  const dir = local.clone();
  // The answer comes a few frames late, and flying low that is long enough to
  // meet a ridge nobody had measured. So the ground is also asked for where the
  // camera will be by then, and the highest of them is the floor.
  const dirs = [dir];
  const since = (now - (cameraGround.seenAt ?? 0)) / 1000;
  if (cameraGround.key === key && cameraGround.seen && since > 0 && since < 0.5) {
    const drift = dir.clone().sub(cameraGround.seen).multiplyScalar(1 / since);
    const most = 3 / radius;
    for (const ahead of [0.04, 0.08, 0.12, 0.17, 0.23, 0.3, 0.4]) {
      const step = drift.clone().multiplyScalar(ahead);
      if (step.length() > most) step.setLength(most);
      dirs.push(dir.clone().add(step).normalize());
    }
  }
  cameraGround.seen = dir;
  cameraGround.seenAt = now;
  const reads = [planet.groundHeightsKmAsync(renderer, dirs, { owner: probes.exact })];
  if (altitude < 3) {
    // The smoothed relief a coarse patch would draw: see groundUnder.
    const angle = Math.max((Math.max(altitude, 0.05) / radius / pixels) * 16, 0.02 / radius);
    if (probes.smooth._probeMaterial) probes.smooth._probeMaterial.uniforms.uProbePixelAngle.value = angle;
    reads.push(planet.groundHeightsKmAsync(renderer, dirs, { owner: probes.smooth, pixelAngle: angle }));
  }
  cameraGround.at = now;
  cameraGround.dir.copy(dir);
  const asked = cameraGround.asked;
  Promise.all(reads).then((answers) => {
    // The camera may have moved on to another body while this was in flight.
    // And an answer measured on the spot since then is the better one.
    if (cameraGround.key !== key || cameraGround.asked !== asked) return;
    const heights = answers.flatMap((a) => (a ? [...a] : [])).filter((h) => Number.isFinite(h) && Math.abs(h) < radius * 0.25);
    if (!heights.length) return;
    settle(Math.max(...heights));
    cameraGround.checked = dirs;
  }).catch(() => {
    // A lost read leaves the last height standing; ask again next frame.
    cameraGround.at = 0;
  });
  return true;
}

/** Height of the drawn ground under `point`, in km above the body's sphere, or null. */
function groundUnder(key, point, now) {
  const surface = surfaceOf(key);
  if (!surface) return null;
  // Collision uses the same local frame as rendering, even billions of light years out.
  const up = tmpShipUp;
  const here = exoSystem?.localOf(controls.originKey);
  const there = exoSystem?.localOf(key);
  if (controls.originKey === key) up.copy(controls.originOffset);
  else if (here && there) up.copy(controls.originOffset).add(here).sub(there);
  else up.copy(point).sub(surface.position);
  const distance = up.length();
  const uniforms=surface.planet.material.uniforms;
  const axes=uniforms.uAxisScale.value;
  if (distance > surface.radius * Math.max(axes.x,axes.y,axes.z) * 1.25) return null;
  if(distance>1e-9)up.multiplyScalar(1/distance);
  else up.set(0,1,0);
  const local = groundProbeDirs[0].copy(up).applyQuaternion(tmpBodyInverse.copy(surface.orientation).invert());
  uniforms.uCameraLocal.value.copy(local).multiplyScalar(distance);
  local.divide(uniforms.uAxisScale.value);
  const radialScale=1/local.length();local.normalize();
  const figureRadius=surface.radius*radialScale;
  const altitude = distance - surface.radius - cameraGround.km;
  const stale = cameraGround.key !== key
    || now - cameraGround.at > 120
    || cameraGround.dir.angleTo(local) * surface.radius > Math.max(altitude * 0.05, 0.001);
  // How far the camera is, over the ground, from anywhere that has been
  // measured. Land climbs at most about as steeply as this allows, so within
  // that distance the last answer is safe and past it there could be a hillside.
  const unmeasured = cameraGround.key === key && cameraGround.checked
    ? Math.min(...cameraGround.checked.map((d) => d.distanceTo(local))) * surface.radius
    : Infinity;
  const blind = unmeasured > Math.max(altitude * 0.2, 0.006);
  if (stale || blind) {
    const uniforms = surface.planet.material.uniforms;
    const settle = (km) => {
      if (!Number.isFinite(km) || Math.abs(km) > surface.radius * 0.25) km = demGroundKm(key, local) ?? 0;
      // The height function is the seabed; the water drawn over it is the floor.
      if (uniforms.uHasOcean?.value > 0 || surface.planet.spec?.oceanFraction > 0) {
        km = Math.max(km, uniforms.uSeaLevelKm?.value ?? 0);
      }
      cameraGround.key = key;
      cameraGround.km = km;
    };
    // Probe only near a surface, caching stationary answers. A cached height
    // from another direction cannot safely constrain this frame's position.
    if (cameraGround.key === key && !blind && queueGroundProbe(surface, key, local, altitude, settle, now)) {
      return { up, distance, radius: figureRadius, groundKm: cameraGround.km * radialScale };
    }
    let km = surface.planet.groundHeightsKm(renderer, groundProbeDirs)[0];
    // The mesh under the camera may still be a coarse patch the quadtree has
    // not split yet, and a coarse patch bridges valleys above the true ground.
    // Its relief is the smoothed one, so the floor is the higher of the two.
    if (altitude < 3 && Number.isFinite(km)) {
      const probeAngle = surface.planet._probeMaterial?.uniforms.uProbePixelAngle;
      const pixels = uniforms.uPixelsPerRadian?.value ?? 1000;
      if (probeAngle) {
        probeAngle.value = Math.max((Math.max(altitude, 0.05) / surface.radius / pixels) * 16, 0.02 / surface.radius);
        const smoothed = surface.planet.groundHeightsKm(renderer, groundProbeDirs)[0];
        probeAngle.value = 0;
        if (Number.isFinite(smoothed) && Math.abs(smoothed) < surface.radius * 0.25) km = Math.max(km, smoothed);
      }
    }
    settle(km);
    cameraGround.at = now;
    cameraGround.dir.copy(local);
    cameraGround.checked = [local.clone()];
    cameraGround.asked = (cameraGround.asked ?? 0) + 1;
  }
  if (cameraGround.key !== key) return null;
  return { up, distance, radius: figureRadius, groundKm: cameraGround.km*radialScale };
}

/**
 * Orbit and free flight keep their distance from the target as a ratio, so
 * their floor is a ratio too, set before the controls move. Roaming and the
 * ship are pushed back out afterwards instead, since their position is not
 * held as a distance from anything that has a surface.
 */
function floorBeforeControls(resolved, now) {
  cameraGround.altitudeKm = Infinity;
  controls.minDistanceRadii = 1.000001;
  controls.horizon = null;
  controls.groundFloor = false;
  controls.groundHeightAt = null;
  if (controls.mode === 'roam' || state.viewFromEarth || state.riding || !resolved) return;
  // A galaxy has no surface to stop at. Held a radius out, you could look at
  // the Magellanic Clouds but never go into them, among their stars.
  if (resolved.kind === 'galaxy' || resolved.kind === 'galaxy-cluster') {
    controls.minDistanceRadii = resolved.oldest ? 0.02 : 1e-9;
    return;
  }
  if (resolved.kind === 'event') {
    controls.minDistanceRadii = 0.02;
    return;
  }
  if (resolved.kind === 'craft') {
    horizonForCraft(resolved, now);
    return;
  }
  // Kept current in every mode, because starting a walk converts the camera
  // into this frame before the first walking frame has run.
  const surface = surfaceOf(resolved.key);
  useWalkFrame(surface);
  if (controls.mode === 'walk' && surface) {
    walkOnGround(surface, resolved.key, now);
    return;
  }
  const ground = groundUnder(resolved.key, controls.worldPosition, now);
  if (!ground) return;
  const radius = resolved.radius;
  const floor = (ground.radius + ground.groundKm + ORBIT_CLEARANCE_KM) / radius;
  // Below one on a flattened world, whose poles lie inside the sphere.
  controls.minDistanceRadii = floor;
  controls.groundFloor = true;
  if (controls.distanceRadii < controls.minDistanceRadii) controls.distanceRadii = controls.minDistanceRadii;
  cameraGround.altitudeKm = ground.distance - radius - ground.groundKm;
}

/** Points the controls at a world's own frame and its ground. */
function useWalkFrame(surface) {
  controls.walkFrame = surface?.orientation ?? null;
  controls.walkAxisScale.copy(surface?.planet.material.uniforms.uAxisScale?.value ?? tmpUnitScale);
  controls.groundHeightAt = surface ? (dir) => surface.planet.standingHeightKm(renderer, dir) : null;
}

/**
 * Under a full daytime sky nothing beyond the solar system shows. The layers
 * are hidden after their own updates have run, and each is handed back exactly
 * as it was once the sky darkens again.
 */
const veiled = new Set();
/** How much of the night sky shows through the air, as of the last frame. */
let skyClear = 1;
const tmpHoleFront = new Vector3();
/** The planet or moon of the loaded system the camera is closest to. */
function nearestExoBody() {
  let best = null;
  let least = Infinity;
  for (const item of [...exoSystem.planets, ...exoSystem.moons]) {
    const km = item.planet.group.position.length() - item.spec.radiusKm;
    if (km < least) {
      least = km;
      best = item;
    }
  }
  return best;
}

/** The Sun is magnitude -26.7 at 1 AU, and the eye finds things down to -4 in a noon sky. */
const DAY_LIMIT_MAG = -4;

/** Whether a black hole is bright enough, or big enough and glowing, to see in a daytime sky. */
function showsByDay(key, hole) {
  // The hole a world goes round is its sun.
  if (exoSystem?.suns.some((sun) => sun.key === key)) return true;
  if ((hole.spec.brightness ?? 1) < 0.1) return false;
  return apparentMagnitude(hole.luminositySol, hole.group.position.length()) < DAY_LIMIT_MAG;
}

function veilSky(day) {
  if (day) {
    for (const object of [...cosmos.underlay, ...cosmos.objects, ...deepField.objects, deepObjects.group, distantBodies.object,
      ...[...blackHoles].filter(([key, hole]) => !showsByDay(key, hole)).map(([, hole]) => hole.group)]) {
      // The stars themselves fade one by one, the bright ones last.
      if (object === deepField.stars || object === cosmos.starPoints) continue;
      if (object.visible) {
        object.visible = false;
        veiled.add(object);
      }
    }
  } else if (veiled.size) {
    for (const object of veiled) object.visible = true;
    veiled.clear();
  }
}

/**
 * The ground under a walker.
 *
 * The height function at the walker's own point is not enough. The mesh drawn
 * there is triangles between vertices a quad apart, and in a hollow the
 * triangle passes above the true surface, so an eye placed on the true surface
 * ends up under the drawn one, looking at the underside of the terrain. So the
 * ground is the highest of a three-by-three spread at the drawn vertex spacing,
 * which no triangle around the walker can rise above.
 *
 * Read back asynchronously: a walker crosses a metre a frame at a run, and a
 * synchronous read every frame stalls the whole pipeline while it does.
 */
/**
 * On foot the mesh under you only changes detail while you are moving: its
 * vertex spacing sets how high the ground is drawn, and letting quality coarsen
 * it under a walker standing still lifted and lowered them by a metre and more.
 * Held at full detail it never gave the frame rate back, so it follows quality
 * on the move, where a step in the ground is lost in the walking.
 */
const walkDetail = { on: false, detail: 1, patch: 1 };
function walkingDetail(which) {
  if (controls.mode !== 'walk') {
    walkDetail.on = false;
    return null;
  }
  if (!walkDetail.on || controls.walkVelocity > 0 || controls.descending) {
    walkDetail.on = true;
    walkDetail.detail = quality.terrainDetail;
    walkDetail.patch = quality.patchScale;
  }
  return which === 'patch' ? walkDetail.patch : walkDetail.detail;
}

let walkSupport = null;
function walkOnGround(surface, key, now) {
  if (!walkSupport || walkSupport.planet !== surface.planet || walkSupport.epoch !== controls.walkGroundEpoch) {
    walkSupport?.reset();
    walkSupport = new WalkSupport(surface.planet, renderer);
    walkSupport.epoch = controls.walkGroundEpoch;
  }
  if (!controls._descent) explore.field.keepOut(controls.walkLocal);
  controls.walkGroundAt = (dir) => walkSupport.footing(dir);
  controls.walkGroundAround = (dir) => walkSupport.highestAround(dir);
  controls.walkLandAt = (dir) => walkSupport.nearFloor(dir);
  walkSupport.measureNear(controls.walkLocal, controls.walkVelocity);
  let floor = walkSupport.floor(controls.walkLocal, true) ?? walkSupport.nearFloor(controls.walkLocal, true);
  // Just after touching down the relief is still arriving under your feet and
  // the measured patch is a frame or two behind it, so for that moment the
  // spot itself is measured every frame, whatever the wait.
  walkSupport.since ??= now;
  if (now - walkSupport.since < 1500) {
    const exact = controls.groundHeightAt?.(controls.walkLocal);
    if (Number.isFinite(exact)) floor = Math.max(Number.isFinite(floor) ? floor : -Infinity, exact + 0.0006);
  }
  if (Number.isFinite(floor)) {
    const dt = Math.min(Math.max((now - (walkSupport.last ?? now)) / 1000, 0), 0.25);
    // Afloat on a great wave you rise and fall with it, on top of the ground's own height.
    const swell = surface.planet.swellKm?.(controls.walkLocal) ?? 0;
    controls.walkGroundKm -= walkSupport.swell ?? 0;
    const gap = floor - controls.walkGroundKm;
    controls.walkGroundKm += (gap > 0 ? gap : gap * Math.min(1, dt * 5)) + swell;
    walkSupport.swell = swell;
  }
  walkSupport.last = now;
  cameraGround.key = key;
  cameraGround.km = controls.walkGroundKm;
  cameraGround.checked = null;
  cameraGround.altitudeKm = controls.walkEyeKm;
}

/**
 * A craft on the ground, or just above it, is orbited like anything else, but
 * half of that orbit is underground. The floor there is a horizon: the camera
 * stays above the plane of the ground at the craft, and higher still if the
 * terrain under the camera rises above the craft's own footing.
 */
const horizonUp = new Vector3();
function horizonForCraft(resolved, now) {
  const item = craftField.get(craftKeyOf(resolved.key));
  const surface = surfaceOf(item?.centreKey);
  if (!item || !surface || !resolved.position) return;
  horizonUp.copy(resolved.position).sub(surface.position);
  const fromCentre = horizonUp.length();
  if (!(fromCentre > 0)) return;
  horizonUp.multiplyScalar(1 / fromCentre);
  const craftAltKm = fromCentre - surface.radius;
  if (!item.onSurface && craftAltKm > Math.max(3, surface.radius * 0.002)) return;
  const distanceKm = controls.distanceRadii * resolved.radius;
  let minSin = Math.sin((3 * Math.PI) / 180);
  const ground = groundUnder(item.centreKey, controls.worldPosition, now);
  if (ground && distanceKm > 0) {
    // The clearance scales with the orbit: a rover is a couple of metres
    // across and is framed from ten, so a fixed eye height would put the
    // camera straight overhead.
    const clearance = Math.min(GROUND_CLEARANCE_KM, distanceKm * 0.06);
    const need = (ground.groundKm + clearance - craftAltKm) / distanceKm;
    minSin = Math.max(minSin, need);
  }
  controls.horizon = { up: horizonUp, minSin: Math.min(minSin, 0.97) };
}

const collisionStart={key:null,offset:new Vector3(),world:new Vector3()};
function sweepFlightSurfaces(){
  if(!['roam','fly'].includes(controls.mode)&&!controls.flying)return;
  const candidates=[...planets.keys(),...(exoSystem?.planets??[]).map(x=>x.spec.key),...(exoSystem?.moons??[]).map(x=>x.spec.key)];
  let fraction=1,hit=null;
  const start=new Vector3(),end=new Vector3(),shapeStart=new Vector3(),shapeEnd=new Vector3(),inverse=new Quaternion();
  const relative=(out,key,offset,world,surface,bodyKey)=>{
    if(key===bodyKey)return out.copy(offset);
    const a=exoSystem?.localOf(key),b=exoSystem?.localOf(bodyKey);
    return a&&b?out.copy(offset).add(a).sub(b):out.copy(world).sub(surface.position);
  };
  for(const key of candidates){
    const surface=surfaceOf(key);if(!surface)continue;
    relative(start,collisionStart.key,collisionStart.offset,collisionStart.world,surface,key);
    relative(end,controls.originKey,controls.originOffset,controls.worldPosition,surface,key);
    const axis=surface.planet.material.uniforms.uAxisScale.value;
    inverse.copy(surface.orientation).invert();
    shapeStart.copy(start).applyQuaternion(inverse).divide(axis);
    shapeEnd.copy(end).applyQuaternion(inverse).divide(axis);
    const t=sphereEntry(shapeStart,shapeEnd,surface.radius+GROUND_CLEARANCE_KM);
    if(t!==null&&t<fraction){fraction=t;hit={key,surface,point:start.clone().lerp(end,Math.max(0,t-1e-7))};}
  }
  if(!hit)return;
  if(controls.flying){
    // On the way somewhere, a world in between is gone round, not stopped at.
    // Stopping handed the camera to it, and you ended up back where you were.
    const surface=hit.surface;
    relative(end,controls.originKey,controls.originOffset,controls.worldPosition,surface,hit.key);
    const clear=surface.radius*1.02+GROUND_CLEARANCE_KM,from=end.length();
    if(from>=clear)return;
    if(from>1e-6)end.multiplyScalar(clear/from-1);else end.set(0,clear,0);
    controls.originOffset.add(end);controls.worldPosition.add(end);
    return;
  }
  if(controls.mode!=='roam')controls.startRoam();
  controls.setRoamAnchor(hit.key,hit.surface.position);
  controls.roamOffset.copy(hit.point);controls.originOffset.copy(hit.point);controls.originKey=hit.key;
  controls.worldPosition.copy(hit.surface.position).add(hit.point);
  roamNearest.key=hit.key;roamNearest.radius=hit.surface.radius;
  controls._flyVelocity?.set(0,0,0);
  if(ship.active){ship.velocity.set(0,0,0);ship.speed=0;}
}

function guardOtherSurfaces(now){
  if(!['orbit','fly'].includes(controls.mode)||controls.flying||state.viewFromEarth||state.riding)return;
  const keys=[...planets.keys(),...(exoSystem?.planets??[]).map(x=>x.spec.key),...(exoSystem?.moons??[]).map(x=>x.spec.key)];
  for(const key of keys){
    if(key===controls.originKey)continue;
    const ground=groundUnder(key,controls.worldPosition,now);
    if(!ground)continue;
    const floor=ground.radius+ground.groundKm+GROUND_CLEARANCE_KM;
    if(ground.distance>=floor)continue;
    const surface=surfaceOf(key),offset=ground.up.clone().multiplyScalar(floor);
    controls.startRoam();controls.setRoamAnchor(key,surface.position);
    controls.roamOffset.copy(offset);controls.originOffset.copy(offset);controls.originKey=key;
    controls.worldPosition.copy(surface.position).add(offset);controls._flyVelocity?.set(0,0,0);
    break;
  }
}

function floorAfterControls(now, resolved) {
  if (controls.mode === 'orbit' || controls.mode === 'fly') {
    orbitFloorAfterControls(now, resolved);
    return;
  }
  if (controls.mode !== 'roam' || !roamNearest.key) return;
  const point = ship.active ? ship.worldPosition(controls, tmpShipWorld) : tmpShipWorld.copy(controls.worldPosition);
  const ground = groundUnder(roamNearest.key, point, now);
  if (!ground) return;
  const floor = ground.radius + ground.groundKm + (ship.active ? SHIP_CLEARANCE_KM : GROUND_CLEARANCE_KM);
  cameraGround.altitudeKm = ground.distance - ground.radius - ground.groundKm;
  if (ground.distance >= floor) return;
  const push = floor - ground.distance;
  const up = ground.up;
  controls.roamOffset.addScaledVector(up, push);
  controls.originOffset.addScaledVector(up, push);
  controls.worldPosition.addScaledVector(up, push);
  cameraGround.altitudeKm += push;
  if (ship.active) {
    // Whatever was carrying the ship into the ground stops; sliding along it is fine.
    const into = ship.velocity.dot(up);
    if (into < 0) ship.velocity.addScaledVector(up, -into);
    ship.speed = Math.min(ship.speed, ship.velocity.length());
  }
}

/**
 * The floor set before the controls moved is for where the camera was. Orbit
 * a few metres up and a drag carries it sideways into the next rise before
 * that floor catches up, and for a frame the view is from inside the ground:
 * the planet's back faces, the patch skirts as a grid, or nothing at all. So
 * the new position is checked against the ground under it as well, and lifted
 * along the same line of sight if it went in.
 */
function orbitFloorAfterControls(now, resolved) {
  if (!resolved || resolved.kind === 'galaxy' || resolved.kind === 'craft') return;
  if (state.viewFromEarth || state.riding) return;
  const ground = groundUnder(resolved.key, controls.worldPosition, now);
  if (!ground) return;
  const floor = ground.radius + ground.groundKm + ORBIT_CLEARANCE_KM;
  if (ground.distance >= floor) return;
  controls.distanceRadii = floor / Math.max(controls.targetRadius,1e-9);
  controls.originOffset.copy(ground.up).multiplyScalar(floor);
  controls.worldPosition.copy(controls.targetPosition).add(controls.originOffset);
  cameraGround.altitudeKm = ORBIT_CLEARANCE_KM;
}

/** Every solid or stellar body near enough to be drawn, with its distance from the surface. */
function forEachBody(visit) {
  const consider = (key, position, radiusKm) => {
    if (!position) return;
    // Through the camera's own frame rather than by subtracting two absolute
    // positions, for the usual reason: see cameraLocalIn.
    const distance = cameraLocalIn(position, key, tmpRoamLocal).length();
    visit(key, position, radiusKm, Math.max(distance - radiusKm, radiusKm * 1e-4));
  };
  for (const [key, planet] of planets) consider(key, universe.get(key)?.position, planet.radius);
  // The sun is not among the loaded planets, and leaving it out meant that the
  // one body you can see from anywhere in the system did nothing to slow you
  // down as you flew at it.
  const sun = universe.get('sun');
  consider('sun', sun?.position, SUN.radiusKm);
  if (exoSystem) {
    consider(exoSystem.key, exoSystem.position, exoSystem.star?.radius ?? 1);
    for (const other of exoSystem.suns.slice(1)) consider(other.key, other.world, other.star.radius);
    for (const item of exoSystem.planets) consider(item.spec.key, item.world, item.spec.radiusKm);
    for (const moon of exoSystem.moons) consider(moon.spec.key, moon.world, moon.spec.radiusKm);
  }
  for (const [key, hole] of blackHoles) consider(key, hole.world, hole.rs);
  for (const pair of holePairs) if (pair.star) consider(pair.partnerKey, pair.world, pair.radius);
  for (const [key, item] of deepObjects.neutronNear) consider(key, item.world, item.radiusKm);
}

/**
 * What the camera is nearest to: `{ key }`, or `{ star }` for a point of light
 * that has not been made into a destination yet. `solid` keeps it to worlds.
 */
function nearestObject(solid = false) {
  let best = null;
  forEachBody((key, position, radius, surface) => {
    if (solid && resolveWorld(key)?.kind !== 'body') return;
    if (!best || surface < best.surface) best = { key, surface };
  });
  if (solid) return best;
  neighbourhoodAt = -Infinity;
  updateNeighbourhood(performance.now(), true);
  const { star, galaxyKey, galaxyKm, inGalaxy } = neighbourhood;
  // Its own system's bodies are nearer than the star, and those are above.
  if (star && star.distanceKm < (best?.surface ?? Infinity) * 0.98) best = { star, surface: star.distanceKm };
  if (!inGalaxy && galaxyKey && galaxyKm < (best?.surface ?? Infinity)) best = { key: galaxyKey, surface: galaxyKm };
  return best;
}

function updateRoamFrame() {
  if (controls.mode !== 'roam') return;
  const starKey = exoSystem ? exoSystem.key : 'sun';
  const starPos = exoSystem ? exoSystem.position : universe.get('sun').position;
  let bestKey = null;
  let bestPos = null;
  let bestRadius = 1;
  let bestSurface = Infinity;
  forEachBody((key, position, radiusKm, surface) => {
    if (surface >= bestSurface) return;
    bestSurface = surface;
    bestKey = key;
    bestPos = position;
    bestRadius = radiusKm;
  });
  // Speed follows whatever is nearest: a world, the next star, or out between
  // the galaxies the next galaxy. Held to the solar system's scale, as it was,
  // the nearest star was half a year's flight away.
  const starKm = neighbourhood.star?.world.distanceTo(controls.worldPosition) ?? Infinity;
  const eventKm = starEvents.active ? starEvents.active.world.distanceTo(controls.worldPosition) + EVENT_KM * 0.1 : Infinity;
  controls.roamReferenceKm = Math.max(Math.min(bestSurface, neighbourhood.spaceKm, starKm, eventKm), 0.05);
  roamSurfaceKm = bestSurface;
  roamNearest.key = bestKey;
  roamNearest.position = bestPos;
  roamNearest.radius = bestRadius;
  // Flying near a world the horizon levels to it, firmly within a radius of
  // the surface and letting go by six; further out up is left where it is.
  if (bestKey) {
    const weight = clamp((6 - bestSurface / bestRadius) / 5, 0, 1);
    if (weight > 0) controls.levelRoamTo(cameraLocalIn(bestPos, bestKey, tmpRoamLocal), weight);
    else controls.levelRoamTo(controls.roamUp, 0);
  }
  // Holes and pulsars hold still; near one, it is what you are moving round.
  const compact = bestKey && !bodyFrames.get(bestKey) && bestKey !== starKey && bestSurface < bestRadius * 3000;
  // Three hundred radii out a body is a couple of degrees wide and its orbital
  // motion is no longer yours to share.
  const anchorKey=bestKey && (compact || bestSurface<bestRadius*300) ? bestKey : starKey;
  const anchorPos=anchorKey===bestKey ? bestPos : starPos;
  // Rebase in local coordinates before setRoamAnchor's absolute fallback loses
  // precision in distant galaxies.
  const anchorOffset=anchorKey!==controls.roamOriginKey ? cameraLocalIn(anchorPos,anchorKey,tmpRoamLocal).clone() : null;
  controls.setRoamAnchor(anchorKey,anchorPos);
  if(anchorOffset)controls.roamOffset.copy(anchorOffset);
  // Roaming belongs to no one body: whatever you fly down to becomes the
  // selection, so its ground loads in detail and Walk lands on it, without the
  // camera being handed to it.
  if (bestKey && bestKey !== state.target && bestSurface < bestRadius * 1.5 && resolveWorld(bestKey)?.kind === 'body') {
    selectTarget(bestKey, { fly: false });
  }
}

const roamLast = { offset: new Vector3(), key: null, at: 0, speed: 0 };
function roamReadout(now) {
  if (controls.mode !== 'roam') return null;
  const dt = (now - roamLast.at) / 1000;
  if (roamLast.key === controls.roamOriginKey && dt > 0 && dt < 1) {
    const moved = roamLast.offset.distanceTo(controls.roamOffset) / dt;
    roamLast.speed += (moved - roamLast.speed) * Math.min(1, dt * 4);
  }
  roamLast.offset.copy(controls.roamOffset);
  roamLast.key = controls.roamOriginKey;
  roamLast.at = now;
  const name = roamNearest.key ? (resolveWorld(roamNearest.key)?.name ?? roamNearest.key) : null;
  const km = (v) => (v < 1 ? `${Math.round(v * 1000)} m`
    : v < 1e6 ? `${Math.round(v).toLocaleString()} km`
      : v < 1.496e8 * 2000 ? `${(v / 1.496e8).toFixed(v < 1.496e9 ? 2 : 0)} au`
        : `${(v / 9.4607e12).toFixed(2)} ly`);
  const s = roamLast.speed;
  const speed = s < 1 ? `${Math.round(s * 1000)} m/s` : s < 299792 ? `${km(s)}/s` : `${(s / 299792).toFixed(s < 2997920 ? 2 : 0)} c`;
  return { speed, nearest: name ? `${name} \u00b7 ${km(Math.max(roamSurfaceKm, 0))}` : '' };
}

/*
 * The neighbourhood: four times a second, what is near the camera (or the
 * ship) and what that should switch on.
 *
 * A star you come within a few thousand au of becomes a system — the real one
 * where the archive has planets for it, an invented one everywhere else — so
 * every point of light in the sky is somewhere you can arrive. Generated
 * galaxies and the black holes in them become destinations as they come into
 * range, so search and the labels can name them. Only what is near is ever
 * built, and the cost of this pass does not grow with how far you have come.
 */
const ACTIVATE_KM = 4000 * AU_KM;
const liveDests = [];
const liveStarKeys = new Map();
const liveHoles = new Set();
const catalogDests = new Map();
for (const dest of destinations) {
  if (dest.catalogIndex !== undefined) catalogDests.set(dest.catalogIndex, dest);
}
let realSystems = null;
const tmpProbe = new Vector3();
const tmpDesignation = new Vector3();
const ECLIPTIC_TO_EQUATORIAL = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), ECLIPTIC_OBLIQUITY);
let neighbourhoodAt = 0;
const neighbourhood = { star: null, spaceKm: PC_KM, galaxyKey: null, galaxyKm: Infinity, inGalaxy: true };

function addLive(entry) {
  const existing = destByKey.get(entry.key);
  if (existing) return existing;
  addDestination(entry);
  nameStarKind(entry);
  liveDests.push(entry);
  return entry;
}

/** Whether a system came out of the generators rather than a catalogue. */
function invented(system) {
  return Boolean(system && (system.generated || system.galaxy || system.hole));
}

function registerLiveSystem(system, hostGroup) {
  addLive({ key: `star:${system.host}`, name: system.host, kind: 'star', group: hostGroup, system, generated: true });
  for (const planet of system.planets) {
    addLive({
      key: exoKey(planet.name), name: planet.name, kind: 'exo-planet', group: system.host, system, planetName: planet.name,
    });
  }
}

/** The IAU-style coordinate name a survey star goes by: "Gaia DR3 J053214.6+092251". */
function designation(prefix, world) {
  const { ra, dec } = vectorToEquatorial(tmpDesignation.copy(world).applyQuaternion(ECLIPTIC_TO_EQUATORIAL));
  const pad = (n) => String(Math.floor(n)).padStart(2, '0');
  const h = ra / 15;
  const m = (h % 1) * 60;
  const sec = (m % 1) * 60;
  const ad = Math.abs(dec);
  const dm = (ad % 1) * 60;
  return `${prefix} J${pad(h)}${pad(m)}${sec.toFixed(1).padStart(4, '0')}${dec < 0 ? '-' : '+'}${pad(ad)}${pad(dm)}${pad((dm % 1) * 60)}`;
}

function nearestCatalogStar(world, maxKm) {
  const w = deepField.world;
  let best = -1;
  let bestD2 = maxKm * maxKm;
  for (let i = 0, n = deepField.count; i < n; i++) {
    const dx = w[i * 3] - world.x;
    const dy = w[i * 3 + 1] - world.y;
    const dz = w[i * 3 + 2] - world.z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  if (best < 0) return null;
  return {
    kind: 'hyg',
    index: best,
    absMag: deepField.absMag[best],
    bv: data.catalog.colorIndex[best],
    world: new Vector3(w[best * 3], w[best * 3 + 1], w[best * 3 + 2]),
    distanceKm: Math.sqrt(bestD2),
  };
}

function nearestRealSystem(world) {
  if (!realSystems) {
    realSystems = destinations
      .filter((dest) => dest.kind === 'star' && dest.system && !dest.system.generated && dest.key !== 'sun')
      .map((dest) => ({ dest, world: starWorld(dest) }));
  }
  let best = null;
  let bestKm = Infinity;
  for (const item of realSystems) {
    const d = item.world.distanceTo(world);
    if (d < bestKm) {
      bestKm = d;
      best = item;
    }
  }
  if (!best || bestKm > 200 * PC_KM) return null;
  return { kind: 'real', dest: best.dest, world: best.world, distanceKm: bestKm };
}

/**
 * What a star nobody has been to yet is called, and what kind it is: the same
 * as it will be on arrival, since both come out of its seed.
 */
const unmet = new Map();
function unmetStar(c) {
  const id = starIdentity(c);
  let entry = unmet.get(id);
  if (!entry) {
    const system = c.kind === 'gen'
      ? inventStarSystem(c.seed, { absMag: c.absMag, world: c.world, region: c.galaxy?.name })
      : inventForCatalogStar(id, { name: c.name ?? designation(c.kind === 'hyg' ? 'HYG' : 'Gaia DR3', c.world), absMag: c.absMag, world: c.world, bv: c.bv });
    entry = { name: system.host, kind: starClass({ spect: system.spect, cls: system.starClass, massSol: system.massSol, teff: system.teff, radiusSol: system.radiusSol }) };
    if (unmet.size > 300) unmet.clear();
    unmet.set(id, entry);
  }
  return entry;
}

const GALAXY_KINDS = { E: 'Elliptical galaxy', S0: 'Lenticular galaxy', Sb: 'Spiral galaxy', Sc: 'Spiral galaxy', SBb: 'Barred spiral galaxy', SBc: 'Barred spiral galaxy', Irr: 'Irregular galaxy', Sm: 'Irregular galaxy' };

function starName(c) {
  if (c.kind === 'real') return c.dest.name;
  const key = liveStarKeys.get(starIdentity(c));
  if (key) return destByKey.get(key)?.name ?? '';
  if (c.kind === 'hyg') return catalogDests.get(c.index)?.name ?? designation('HYG', c.world);
  if (c.kind === 'gaia') return designation('Gaia DR3', c.world);
  if (c.kind === 'member') return c.name;
  return unmetStar(c).name;
}

function starIdentity(c) {
  return c.kind === 'member' ? `m${c.id}` : c.kind === 'gen' ? `g${c.seed}` : c.kind === 'hyg' ? `h${c.index}` : c.kind === 'gaia' ? `a${c.index}` : c.dest.key;
}

/**
 * Makes a star found near the camera or clicked on a destination, and returns
 * its key. Nothing is loaded, so a star can be named and looked up without
 * taking down the system you are in.
 */
function registerStar(c) {
  if (c.kind === 'real') return c.dest.key;
  const identity = starIdentity(c);
  let key = liveStarKeys.get(identity);
  if (!key) {
    const named = c.kind === 'hyg' ? catalogDests.get(c.index) : null;
    if (named) {
      if (!named.system) {
        named.system = inventForCatalogStar(named.key, { name: named.name, absMag: c.absMag, world: c.world, bv: c.bv });
        if (named.figures) {
          Object.assign(named.system, named.figures);
          named.system.planets = planetsOutside(named.system.planets, named.figures.radiusSol);
        }
        named._profile = null;
        for (const planet of named.system.planets) {
          addLive({ key: exoKey(planet.name), name: planet.name, kind: 'exo-planet', group: named.name, system: named.system, planetName: planet.name });
        }
      }
      key = named.key;
    } else {
      const invent = (suffix) => (c.kind === 'gen'
        ? inventStarSystem(c.seed, { absMag: c.absMag, world: c.world, region: c.galaxy?.name, suffix })
        : inventForCatalogStar(identity, { name: c.name ?? designation(c.kind === 'hyg' ? 'HYG' : 'Gaia DR3', c.world), absMag: c.absMag, world: c.world, bv: c.bv, suffix }));
      // Two invented stars can draw the same name. The second takes a letter:
      // sharing one, a click on it flew you to the first.
      let system = invent('');
      for (let i = 0; i < 24 && nameTaken(system); i++) system = invent(` ${String.fromCharCode(66 + i)}`);
      registerLiveSystem(system, c.kind === 'gen' ? (c.galaxy?.name ?? 'Distant stars') : c.cluster?.spec.name ?? 'Nearby stars');
      key = `star:${system.host}`;
    }
    liveStarKeys.set(identity, key);
    starPoints.set(key, c);
  }
  return key;
}

function nameTaken(system) {
  return destByKey.has(`star:${system.host}`) || system.planets.some((planet) => destByKey.has(exoKey(planet.name)));
}

/** Inverse of deep-field's morphCode. */
function galaxyType(morph) {
  return ['E', 'S0', 'Sb', 'Sc', 'SBb', 'SBc', 'Irr'][Math.round(Math.min(Math.max(morph, 0), 6))];
}

function disposeTree(object) {
  object.traverse((node) => {
    node.geometry?.dispose?.();
    const materials = Array.isArray(node.material) ? node.material : node.material ? [node.material] : [];
    for (const material of materials) material.dispose?.();
  });
}

function updateHoles(probe) {
  const wanted = new Map();
  for (const g of cosmos.nearbyGalaxies(probe, 4)) {
    if (g.center.distanceTo(probe) > g.radiusKm * 3) continue;
    const spec = cosmos.holeSpecFor(g);
    if (spec) wanted.set(`bh:${spec.key}`, spec);
  }
  for (const spec of cosmos.nearbyHoles(probe)) wanted.set(`bh:${spec.key}`, spec);
  for (const [key, spec] of wanted) {
    if (blackHoles.has(key)) continue;
    const hole = new BlackHole({ ...spec, ra: 0, dec: 0, distPc: 0 });
    hole.world.copy(spec.world);
    hole.group.visible = state.showBlackHoles;
    blackHoles.set(key, hole);
    extras.add(hole.group);
    liveHoles.add(key);
    addLive({ key, name: spec.name, kind: 'black-hole', group: 'Black holes', spec });
  }
  for (const key of liveHoles) {
    if (wanted.has(key) || key === state.target) continue;
    const hole = blackHoles.get(key);
    extras.remove(hole.group);
    disposeTree(hole.group);
    blackHoles.delete(key);
    liveHoles.delete(key);
  }
}

function updateNeighbourhood(now, lookOnly = false) {
  if (now - neighbourhoodAt < 250) return;
  neighbourhoodAt = now;
  const probe = ship.active ? ship.worldPosition(controls, tmpProbe) : tmpProbe.copy(controls.worldPosition);
  const fromSun = probe.distanceTo(universe.get('sun').position);

  let best = null;
  const consider = (c, bias = 1) => {
    if (c && (!best || c.distanceKm * bias < best.distanceKm)) best = c;
  };
  const generated = cosmos.nearestStar(probe, 200 * PC_KM);
  if (generated) consider({ kind: 'gen', ...generated });
  const member = deepObjects.nearestStar(probe, 5 * PC_KM);
  if (member) consider({ kind: 'member', ...member });
  if (fromSun < 6000 * PC_KM) {
    consider(nearestCatalogStar(probe, 200 * PC_KM));
    const g = gaia?.nearest(probe, 30 * PC_KM);
    if (g) consider({ kind: 'gaia', ...g });
  }
  // A real planetary system beats a survey star that is the same star.
  consider(nearestRealSystem(probe), 0.5);
  neighbourhood.star = best;

  let galaxyKm = Infinity;
  let galaxyName = '';
  let galaxyKey = null;
  const nearGalaxy = (name, d, radiusKm, key) => {
    const surface = Math.max(d - radiusKm, radiusKm * 0.05);
    if (surface < galaxyKm) {
      galaxyKm = surface;
      galaxyName = name;
      galaxyKey = key;
    }
  };
  // Galaxies passed at warp would otherwise pile up in search and the labels.
  if (liveDests.length > 400) {
    for (let i = liveDests.length - 1; i >= 0; i--) {
      const dest = liveDests[i];
      if (!dest.cosmic || dest.key === state.target) continue;
      if (dest.cosmic.center.distanceTo(probe) < 40 * PC_KM * 1e6) continue;
      removeDestination(dest.key);
      liveDests.splice(i, 1);
    }
  }
  for (const g of cosmos.nearbyGalaxies(probe, 16)) {
    nearGalaxy(g.name, g.center.distanceTo(probe), g.radiusKm, g.key);
    addLive({ key: g.key, name: g.name, kind: 'galaxy', group: 'Distant galaxies', cosmic: g });
  }
  const inGalaxy = cosmos.active && cosmos.active.center.distanceTo(probe) < cosmos.active.radiusKm * 1.5;
  for (let i = 0, n = data.galaxies.galaxies.length; i < n; i++) {
    const g = deepField.galaxyAt(i);
    const d = Math.hypot(g.x - probe.x, g.y - probe.y, g.z - probe.z);
    const record = data.galaxies.galaxies[i];
    nearGalaxy(record.name || record.id, d, g.radiusKm, `gal:${record.id}`);
  }
  const starKm = best ? best.distanceKm : Infinity;
  neighbourhood.spaceKm = Math.max(Math.min(inGalaxy || fromSun < 30000 * PC_KM ? Math.min(starKm, 3 * PC_KM) : Infinity, galaxyKm), 1e5);
  neighbourhood.galaxyKey = galaxyKey;
  neighbourhood.galaxyKm = galaxyKm;
  neighbourhood.inGalaxy = Boolean(inGalaxy) || fromSun < 30000 * PC_KM;
  if (lookOnly) return;

  if (ship.active) {
    const sunKm = fromSun;
    if (sunKm < 2000 * AU_KM) {
      ship.nearestName = 'Sun';
      ship.nearestKm = sunKm;
    } else if (exoSystem && probe.distanceTo(exoSystem.position) < FILM_REACH_KM) {
      // In a system, whichever of its bodies is closest.
      let nearestKm = Infinity;
      const near = (name, world, radius) => {
        const km = Math.max(probe.distanceTo(world) - radius, 0);
        if (km >= nearestKm) return;
        nearestKm = km;
        ship.nearestName = name;
        // This far out a world position is only good to millions of km; close
        // to, the distance the drive goes by is the exact one.
        ship.nearestKm = km < 1e8 ? ship.surfaceKm : km;
      };
      for (const sun of exoSystem.suns) near(sun.name, sun.world, sun.star.radius);
      for (const item of [...exoSystem.planets, ...exoSystem.moons]) if (item.world) near(item.spec.name, item.world, item.spec.radiusKm);
    } else if (best && best.distanceKm < 50 * PC_KM) {
      ship.nearestName = starName(best);
      ship.nearestKm = best.distanceKm;
    } else if (galaxyName) {
      ship.nearestName = galaxyName;
      ship.nearestKm = galaxyKm;
    } else {
      ship.nearestName = '';
    }
  }

  // Never while on the way somewhere: the star just left is still the nearest,
  // and loading it took down the system being flown to, which then resolved to
  // nothing and sent you to somewhere else altogether.
  if (controls.flying) {
    updateHoles(probe);
    return;
  }
  const hostKm = exoSystem ? exoSystem.position.distanceTo(probe) : Infinity;
  const holding = destByKey.get(state.target)?.system === exoSystem?.system || Boolean(exoSystem?.localOf(state.target));
  if (best && best.distanceKm < ACTIVATE_KM) {
    // In a cluster the next star over can be nearer for a moment, and a survey
    // often lists the same star twice a little apart. The loaded one is kept
    // until another is clearly closer, and always while orbiting inside it.
    const free = controls.mode === 'roam';
    if (!exoSystem || (free ? best.distanceKm * 2 < hostKm : !(holding && hostKm < PC_KM))) {
      const key = registerStar(best);
      const inside = exoSystem && holding;
      if (destByKey.get(key)?.system !== exoSystem?.system) {
        maybeLoadExo(key);
        if (free && inside) selectTarget(key, { fly: false });
      }
    }
  } else if (exoSystem && destByKey.get(state.target)?.system !== exoSystem.system) {
    // A system nobody is near or looking at is unloaded, the same as a star
    // cell; arriving again rebuilds it from its seed.
    const host = resolveWorld(`star:${exoSystem.system.host}`);
    if (!host || host.position.distanceTo(probe) > PC_KM) unloadExo();
  }
  updateHoles(probe);
}

/** How far from Gargantua the film's ships are flown, and how low the Endurance goes, km. */
const FILM_REACH_KM = 3000 * AU_KM;
const ENDURANCE_LOW_KM = 4000;

/** Which of the film's ships to be in here: the big one in space, the small one down at a planet. */
function filmShip(cam) {
  if (!exoSystem?.system.film || cam.distanceTo(exoSystem.position) > FILM_REACH_KM) return null;
  return ship.surfaceKm < ENDURANCE_LOW_KM * (ship.worn === 'ranger' ? 1.25 : 1) ? 'ranger' : 'endurance';
}

function setShip(enabled) {
  if (enabled === ship.active) return;
  if (enabled) {
    if (state.viewFromEarth) setViewFromEarth(false);
    if (state.riding) setRiding(null);
    controls.startRoam();
    ship.enter(controls);
    controls.pilot = ship;
  } else {
    controls.pilot = null;
    ship.exit();
  }
}

/** The camera in a body's own frame, exactly where the camera is anchored to it. */
function cameraLocalIn(world, key, out) {
  if (cameraFrame.relative(out, key)) return out.negate();
  return out.copy(controls.worldPosition).sub(world);
}

/** The named thing under the pointer, as a key: what the context menu asks for. */
function pick(clientX, clientY) {
  const hit = pickAt(clientX, clientY);
  return hit ? keyOfPick(hit) : null;
}

/**
 * What is under the pointer: the one answer hover, click and the menu share, so
 * what is marked is what a click takes. `{ key }` or `{ dot }`, with its name.
 *
 * Nearest to the cursor wins. Points (planets, stars, holes, craft) come before
 * the big soft things they sit in front of (galaxies, nebulae, clusters), which
 * are only taken when the cursor is inside them and on nothing else.
 */
function pickAt(clientX, clientY) {
  const named = pickNamed(clientX, clientY);
  const dot = pickDot(clientX, clientY);
  let best = named.point;
  if (dot && (!best || dot.score < best.score)) best = { dot: dot.dot, score: dot.score, off: dot.off, km: dot.km };
  // A galaxy is made of stars, so there is always one near the cursor: a click
  // on it means the galaxy. Only something in front of it, and hit squarely,
  // comes first. Its own stars can be picked once the galaxy is the target.
  const galaxy = galaxyUnder(clientX, clientY, named.area);
  if (galaxy && !(best && best.km < galaxy.km && best.off <= SQUARE_HIT_PX)) best = galaxy;
  // A small thing right under the cursor beats the world behind it; otherwise
  // the world does.
  if (named.solid && (!best || best.score > 5)) best = { key: named.solid, score: 0 };
  if (!best) best = named.area;
  if (!best) return null;
  if (best.key) best.name = resolveWorld(best.key)?.name;
  else Object.assign(best, aboutDot(best.dot));
  return best;
}

/** The smallest galaxy the cursor is inside, charted or not, other than the one selected. */
function galaxyUnder(clientX, clientY, area) {
  let best = null;
  if (area && resolveWorld(area.key)?.kind === 'galaxy') best = { key: area.key, score: 0, px: area.px, km: area.km };
  const height = renderer.domElement.clientHeight;
  for (const frame of cosmos.galaxyList) {
    if (frame.kind !== 'generated' || frame.key === state.target) continue;
    const place = placeOfPick({ dot: { frame } }, renderer.domElement.clientWidth, height);
    if (!place || place.radiusPx < 9 || place.radiusPx > height * 1.2 || (best && place.radiusPx >= best.px)) continue;
    if (Math.hypot(place.x - clientX, place.y - clientY) > place.radiusPx * 0.9) continue;
    best = { dot: { kind: 'galaxy', frame }, score: 0, px: place.radiusPx, km: frame.center.distanceTo(controls.worldPosition) - frame.radiusKm };
  }
  return best;
}

/** The name of something picked that is not a destination yet, and the kind of thing it is. */
function aboutDot(dot) {
  if (dot.kind === 'galaxy') return { name: dot.frame.name, className: GALAXY_KINDS[galaxyType(dot.frame.morph)] };
  if (dot.kind === 'field') {
    const { name, morph } = cosmos.fieldGalaxy(dot.id, dot.level, dot.record);
    return { name, className: GALAXY_KINDS[morph] };
  }
  const real = dot.kind === 'gen' ? null : nearestRealSystem(dot.world);
  if (real && real.distanceKm < 0.05 * PC_KM) return { name: real.dest.name, className: real.dest.subtype };
  const known = dot.kind === 'hyg' ? catalogDests.get(dot.index) : destByKey.get(liveStarKeys.get(starIdentity(dot)));
  return { name: starName(dot), className: known?.subtype ?? unmetStar(dot).kind };
}

/** Where on screen something picked is drawn, and how big, in CSS pixels. */
function placeOfPick(hit, width, height) {
  const resolved = hit.key ? resolveWorld(hit.key) : null;
  const dot = hit.dot;
  if (resolved) renderOffset(tmpVector, resolved.position, bodyFrames.get(hit.key) ? hit.key : null);
  else if (dot?.kind === 'field') tmpVector.set(dot.world.x * MPC_KM, dot.world.y * MPC_KM, dot.world.z * MPC_KM).sub(controls.worldPosition);
  else if (dot) tmpVector.copy(dot.world ?? dot.frame.center).sub(controls.worldPosition);
  else return null;
  const km = Math.max(tmpVector.length(), 1e-9);
  tmpProj.copy(tmpVector).applyMatrix4(camera.matrixWorldInverse);
  if (tmpProj.z >= 0) return null;
  tmpProj.applyMatrix4(camera.projectionMatrix);
  const radius = resolved?.radius ?? dot?.frame?.radiusKm ?? 0;
  return {
    x: (tmpProj.x * 0.5 + 0.5) * width,
    y: (0.5 - tmpProj.y * 0.5) * height,
    radiusPx: (radius / km) * (height / ((camera.fov * Math.PI) / 180)),
  };
}

/** Makes sure what was picked is a destination, and returns its key. */
function keyOfPick(hit) {
  return hit.key ?? destinationForDot(hit.dot);
}

/**
 * The nearest solid body along the pointer's ray, and how far off it is.
 *
 * Points and markers are picked by how near they project to the pointer, which
 * on its own knows nothing of what is in the way: a star directly behind a
 * planet, or a moon on the far side of it, could be clicked straight through
 * the planet. Anything farther than this is hidden and is not offered.
 */
const occludeRay = new Vector3();
const occludeCentre = new Vector3();
function pointerOcclusion(nx, ny) {
  camera.updateMatrixWorld();
  occludeRay.set(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
  let nearest = { key: null, km: Infinity };
  const sphere = (key, world, radius, frameKey = null) => {
    if (!world || !(radius > 0)) return;
    renderOffset(occludeCentre, world, frameKey, null).sub(camera.position);
    const dist = occludeCentre.length();
    // Standing on it, the sphere has to pass under the eye, or the ground
    // below a basin would hide the whole sky.
    const r = Math.min(radius, dist - Math.max(dist * 1e-9, 0.001));
    if (r <= 0) return;
    const along = occludeCentre.dot(occludeRay);
    const miss = dist * dist - along * along;
    if (miss > r * r) return;
    const t = along - Math.sqrt(r * r - miss);
    if (t > 0 && t < nearest.km) nearest = { key, km: t };
  };
  const fromSun = controls.worldPosition.distanceTo(universe.get('sun').position);
  if (fromSun < 1000 * PC_KM) sphere('sun', universe.get('sun').position, SUN.radiusKm);
  if (fromSun < PC_KM) {
    for (const [key, planet] of planets) {
      if (planet.group.visible) sphere(key, universe.get(key).position, planet.radius, key);
    }
  }
  if (exoSystem) {
    sphere(exoSystem.key, exoSystem.position, exoSystem.star.radius, exoSystem.key);
    for (const c of [exoSystem.companion, exoSystem.companion?.twin]) if (c) sphere(c.key, c.world, c.star.radius, c.key);
    for (const item of exoSystem.planets) sphere(item.spec.key, item.world, item.spec.radiusKm, item.spec.key);
    for (const moon of exoSystem.moons) sphere(moon.spec.key, moon.world, moon.spec.radiusKm, moon.spec.key);
  }
  return nearest;
}

const PICKABLE_KINDS = new Set(['star', 'galaxy', 'black-hole', 'neutron-star', 'nebula', 'cluster']);

/** How far from a point the cursor can be and still mean it, in CSS pixels. */
const POINT_REACH = 15;
/** And how near counts as squarely on it, over a galaxy. */
const SQUARE_HIT_PX = 4;

/**
 * The named things under the pointer: the solid body it is on, the nearest
 * point to it, and the smallest extended object it is inside.
 */
function pickNamed(clientX, clientY) {
  const width = renderer.domElement.clientWidth;
  const height = renderer.domElement.clientHeight;
  const nx = (clientX / width) * 2 - 1;
  const ny = -(clientY / height) * 2 + 1;
  camera.updateMatrixWorld();
  const blocker = pointerOcclusion(nx, ny);
  const found = { solid: blocker.key && blocker.key !== state.target ? blocker.key : null, point: null, area: null };
  const perRad = height / (camera.fov * Math.PI / 180);

  /** `rank` parts things that sit on one pixel: a star before its planets, a planet before its moons. */
  const consider = (key, world, radius, rank = 0, frameKey = null, local = null, soft = false) => {
    renderOffset(tmpVector, world, frameKey, local);
    const dist = tmpVector.length();
    if (key !== blocker.key && tmpVector.distanceTo(camera.position) - radius > blocker.km) return;
    if (key === state.target && blocker.key === key) return;
    tmpProj.copy(tmpVector).applyMatrix4(camera.matrixWorldInverse);
    if (tmpProj.z >= 0) return;
    tmpProj.applyMatrix4(camera.projectionMatrix);
    const px = (radius / Math.max(dist, 1e-9)) * perRad;
    const screen = Math.hypot((tmpProj.x - nx) * width, (tmpProj.y - ny) * height) / 2;
    if (soft && px > 9) {
      // Already there: a click inside it is on something else, or on nothing.
      if (key === state.target) return;
      if (screen > px * 0.9 || px > height * 1.2) return;
      const score = px + screen;
      if (!found.area || score < found.area.score) found.area = { key, score, px, km: dist - radius };
      return;
    }
    const score = Math.max(screen - px, 0) + rank + (soft ? 3 : 0);
    if (Math.max(screen - px, 0) > POINT_REACH) return;
    if (!found.point || score < found.point.score) found.point = { key, score, px, km: dist, off: Math.max(screen - px, 0) };
  };

  // Only from where each is drawn. From a megaparsec out the whole solar
  // system and every catalogue star sit on one pixel at the centre of the
  // screen, and a click on the galaxy behind them took you to Voyager.
  const fromSun = controls.worldPosition.distanceTo(universe.get('sun').position);
  const nearHome = fromSun < PC_KM;
  const inGalaxy = fromSun < 8000 * PC_KM;
  if (fromSun < 1000 * PC_KM) consider('sun', universe.get('sun').position, SUN.radiusKm, 0, 'sun');
  for (const [key, planet] of planets) {
    if (!planet.group.visible || !nearHome) continue;
    consider(key, universe.get(key).position, planet.radius, universe.get(key).spec.parent === 'sun' ? 0.7 : 1.5, key);
  }
  if (nearHome) for (const comet of comets.lit) if (!planets.has(comet.key)) consider(comet.key, comet.world, comet.radiusKm, 0.7, comet.key);
  if (exoSystem) {
    consider(exoSystem.key, exoSystem.position, exoSystem.star.radius, 0, exoSystem.key);
    for (const c of [exoSystem.companion, exoSystem.companion?.twin]) {
      if (c) consider(c.key, c.world, c.star.radius, 0, c.key);
    }
    if (state.showOrbits) for (const p of exoSystem.barycentres()) consider(p.key, p.world, 1, 1.5, p.key);
    for (const item of exoSystem.planets) {
      if (item.world) consider(item.spec.key, item.world, item.spec.radiusKm, 0.7, item.spec.key);
    }
    for (const moon of exoSystem.moons) {
      if (moon.world) consider(moon.spec.key, moon.world, moon.spec.radiusKm, 1.5, moon.spec.key);
    }
  }
  const soft = (dest) => dest.kind === 'galaxy' || dest.kind === 'nebula' || dest.kind === 'cluster';
  for (const dest of destinations) {
    if (!PICKABLE_KINDS.has(dest.kind)) continue;
    // The thousands of catalogue galaxies, nebulae and clusters only once they
    // are drawn big enough to aim at; as specks they would catch every click
    // that missed something else.
    if (dest.quiet && dest.key !== state.target) {
      const resolved = resolveWorld(dest.key);
      if (!resolved) continue;
      const px = (resolved.radius / Math.max(resolved.position.distanceTo(controls.worldPosition), 1)) * perRad;
      if (px < 5) continue;
      consider(dest.key, resolved.position, resolved.radius, 0, null, null, soft(dest));
      continue;
    }
    // Invented systems carry no catalogue distance or magnitude, so the test
    // below let every one of them through: the eight stars of a galaxy ten
    // megaparsecs off, drawn nowhere, could be clicked from anywhere they
    // happened to project. What is drawn of them is a point, and pickDot has those.
    if (dest.kind === 'star' && (dest.generated || dest.system?.generated || dest.distPc === undefined) && dest.key !== state.target) continue;
    if (dest.kind === 'star' && dest.distPc > 30 && dest.mag > 1.5) continue;
    if (dest.kind === 'star' && !inGalaxy && dest.key !== state.target) continue;
    const resolved = resolveWorld(dest.key);
    if (!resolved) continue;
    // Seen from another galaxy, a pulsar or a small hole in this one is not
    // drawn at all, and was still catching clicks.
    if (dest.key !== state.target && (dest.kind === 'neutron-star' || dest.kind === 'black-hole') && fromSun > 3e5 * PC_KM
      && resolved.position.distanceTo(universe.get('sun').position) < 1e5 * PC_KM) continue;
    // From outside, the hole at a galaxy's centre is on the same pixel as the
    // galaxy, which is what is seen and so what is meant.
    const buried = dest.kind === 'black-hole' && resolved.position.distanceTo(controls.worldPosition) > 1e5 * PC_KM;
    consider(dest.key, resolved.position, resolved.radius, buried ? 5 : 0, null, null, soft(dest));
  }
  // Only craft the renderer actually drew this frame, and with a pixel floor,
  // because a marker three pixels across has to be clickable at the size it is
  // drawn rather than at the size the spacecraft really is.
  for (const item of craftVisible) {
    if (item.state.position.distanceTo(controls.worldPosition) > PC_KM) continue;
    consider(
      craftDestKey(item.state.key),
      item.state.position,
      Math.max(item.state.spec.sizeM ?? 5, 2) / 2000,
      2,
      item.state.centreKey,
      item.state.local,
    );
  }
  return found;
}

/**
 * How near the pointer a point of light has to be to count as clicked, in
 * CSS pixels. A star is drawn a pixel or two across, and a finger is not that
 * accurate, so this is generous; of two nearby points the closer wins, and the
 * brighter only when there is little in it.
 */
const DOT_PICK_PX = 15;
const tmpViewProjection = new Matrix4();

/**
 * The point of light under the pointer, whatever drew it.
 *
 * `pick` knows the things with names. Most of what is on screen has none:
 * the stars of the galaxy you are flying through, the brightest stars of one
 * seen from outside, the far galaxies of the field. Every one of those is a
 * place in this universe — a star unfolds into a planetary system when you
 * reach it, a far galaxy into a billboard, sprites and stars of its own — so
 * every one can be clicked, and what is clicked becomes a destination.
 *
 * Each source is tested the way it is drawn: a point only counts if its own
 * shader would actually put light on screen, so clicking black space does
 * nothing and a star too faint to see cannot be hit by accident.
 */
function pickDot(clientX, clientY) {
  const width = renderer.domElement.clientWidth;
  const height = renderer.domElement.clientHeight;
  camera.updateMatrixWorld();
  const e = tmpViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  const cam = controls.worldPosition;
  let best = null;
  let bestScore = DOT_PICK_PX;
  let bestOff = 0, bestKm = 0;
  const hidden = pointerOcclusion((clientX / width) * 2 - 1, -(clientY / height) * 2 + 1).km;
  const test = (x, y, z, bonus, reach = DOT_PICK_PX) => {
    const w = e[3] * x + e[7] * y + e[11] * z + e[15];
    if (!(w > 0)) return false;
    if (hidden < Infinity && x * x + y * y + z * z > hidden * hidden) return false;
    const sx = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w * 0.5 + 0.5) * width;
    const sy = (0.5 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w * 0.5) * height;
    const d = Math.hypot(sx - clientX, sy - clientY);
    if (d > reach) return false;
    const score = d - bonus * 0.3;
    if (score >= bestScore) return false;
    bestScore = score;
    bestOff = d;
    bestKm = Math.hypot(x, y, z);
    return true;
  };
  const limit = deepField.starMaterial.uniforms.limitMagnitude.value;
  const starBonus = (absMag, distKm) => {
    const rel = limit - (absMag + 5 * Math.log10(Math.max(distKm / PC_KM, 1e-8)) - 5);
    return rel < -0.8 ? null : clamp(rel, 0, 12);
  };
  // A bright star is drawn as a glow many pixels wide, all of it the star.
  const starReach = (bonus) => DOT_PICK_PX + bonus * 0.7;

  // The stars generated for the galaxy the camera is in.
  if (cosmos.starPoints.visible) {
    const w = cosmos.world;
    for (let q = 0; q < cosmos.count; q++) {
      if (cosmos.absMag[q] > 90) continue;
      const x = w[q * 3] - cam.x;
      const y = w[q * 3 + 1] - cam.y;
      const z = w[q * 3 + 2] - cam.z;
      const bonus = starBonus(cosmos.absMag[q], Math.hypot(x, y, z));
      if (bonus === null || !test(x, y, z, bonus, starReach(bonus))) continue;
      best = {
        kind: 'gen',
        seed: cosmos.seeds[q],
        absMag: cosmos.absMag[q],
        world: new Vector3(w[q * 3], w[q * 3 + 1], w[q * 3 + 2]),
        galaxy: cosmos.active,
      };
    }
  }
  // The catalogue and Gaia, near home.
  if (deepField.stars.visible) {
    const w = deepField.world;
    for (let i = 0; i < deepField.count; i++) {
      const x = w[i * 3] - cam.x;
      const y = w[i * 3 + 1] - cam.y;
      const z = w[i * 3 + 2] - cam.z;
      const bonus = starBonus(deepField.absMag[i], Math.hypot(x, y, z));
      if (bonus === null || !test(x, y, z, bonus, starReach(bonus))) continue;
      best = { kind: 'hyg', index: i, absMag: deepField.absMag[i], bv: data.catalog.colorIndex[i], world: new Vector3(w[i * 3], w[i * 3 + 1], w[i * 3 + 2]) };
    }
  }
  if (gaia?.points.visible) {
    const p = gaia.position;
    for (let i = 0; i < gaia.count; i++) {
      if (gaia.absMag[i] > 90) continue;
      const x = p[i * 3] - cam.x;
      const y = p[i * 3 + 1] - cam.y;
      const z = p[i * 3 + 2] - cam.z;
      const bonus = starBonus(gaia.absMag[i], Math.hypot(x, y, z));
      if (bonus === null || !test(x, y, z, bonus, starReach(bonus))) continue;
      best = { kind: 'gaia', index: i, absMag: gaia.absMag[i], bv: gaia.bv[i], world: new Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) };
    }
  }
  // The members of star clusters, and the young stars inside nebulae.
  let member = null;
  deepObjects.forEachStar(cam, (item, index, x, y, z, lum) => {
    const bonus = starBonus(4.83 - 2.5 * Math.log10(lum) - 1.5, Math.hypot(x, y, z));
    if (bonus === null || !test(x, y, z, bonus + 2, starReach(bonus) + 5)) return;
    member = { item, index };
  });
  if (member) best = { kind: 'member', ...deepObjects.starRecord(member.item, member.index) };
  // The brightest stars of a galaxy seen from outside it.
  cosmos.sprites.forEachStar(cam, (frame, index, x, y, z, shown, lum) => {
    if (!test(x, y, z, shown * 3)) return;
    best = {
      kind: 'gen',
      seed: (Math.imul(frame.seed ^ 0x51a75, 0x9e3779b1) + Math.imul(index + 1, 0x85ebca6b)) >>> 0,
      // Supergiants: these are the stars that show from a galaxy away.
      absMag: clamp(-3.5 - 2.5 * Math.log10(lum / 0.08), -9.5, -3.5),
      world: new Vector3(cam.x + x, cam.y + y, cam.z + z),
      galaxy: frame,
    };
  });
  // Generated galaxies: those near enough to have been made in full.
  const pxPerRad = height / (camera.fov * Math.PI / 180);
  for (const g of cosmos.galaxyList) {
    if (g.kind !== 'generated') continue;
    const x = g.center.x - cam.x;
    const y = g.center.y - cam.y;
    const z = g.center.z - cam.z;
    const px = (g.radiusKm / Math.max(Math.hypot(x, y, z), 1)) * pxPerRad;
    if (px < 0.5) continue;
    if (!test(x, y, z, -6, 9)) continue;
    best = { kind: 'galaxy', frame: g };
  }
  // And the field beyond them, behind any star that was hit.
  if (!best) cosmos.field.forEachPoint(cam, pxPerRad, (id, level, x, y, z, brightness, record) => {
    if (!test(x * MPC_KM, y * MPC_KM, z * MPC_KM, brightness * 2 - 6, 8)) return;
    best = { kind: 'field', id, level, world: { x: cam.x / MPC_KM + x, y: cam.y / MPC_KM + y, z: cam.z / MPC_KM + z }, record };
  });
  return best ? { dot: best, score: bestScore, off: bestOff, km: bestKm } : null;
}

/** Makes a picked point of light a destination, and returns its key. */
/** How each far galaxy visited was picked out, to be able to pick it out again. */
const fieldPoints = new Map();

function destinationForDot(dot) {
  if (dot.kind === 'galaxy' || dot.kind === 'field') {
    const g = dot.kind === 'field' ? cosmos.pinFieldGalaxy(dot.id, dot.level, dot.world, dot.record) : dot.frame;
    addLive({ key: g.key, name: g.name, kind: 'galaxy', group: 'Distant galaxies', cosmic: g });
    if (dot.kind === 'field') fieldPoints.set(g.key, { kind: 'field', id: dot.id, level: dot.level, world: { ...dot.world }, record: { ...dot.record } });
    return g.key;
  }
  // A survey star that is a known planetary system is that system.
  const real = dot.kind === 'gen' ? null : nearestRealSystem(dot.world);
  return registerStar(real && real.distanceKm < 0.05 * PC_KM ? real : dot);
}

/**
 * Candidates for the label layer.
 *
 * Only things actually in the scene are offered: loaded planets and moons, the
 * exoplanet system if one is resident, and the handful of stars, galaxies and
 * black holes bright or close enough to be worth naming. The layer does the
 * ranking and culling; this only has to avoid handing it the whole catalogue,
 * which would mean resolving forty thousand world positions six times a second.
 */
const labelItems = [];
/**
 * Camera-relative vectors for the few label items that need one worked out
 * rather than subtracted. Pooled: this runs every frame.
 */
const labelOffsets = [];
let labelOffsetsUsed = 0;
function labelOffset(world, frameKey, local = null) {
  const out = labelOffsets[labelOffsetsUsed] ?? (labelOffsets[labelOffsetsUsed] = new Vector3());
  if (!cameraFrame.relative(out, frameKey, local)) return null;
  labelOffsetsUsed++;
  return out;
}

/**
 * Keys already given a label this frame.
 *
 * One object can be reachable through two of the passes below. A resident
 * exoplanet system names its host star, and that same host is also an entry in
 * the destination list, so it was named twice at the same position — and both
 * copies were the selection, which is the one case the placement grid lets
 * through regardless of what already occupies the cell. Two identical labels
 * drawn on the same pixel is what the pile-up of names in an invented system
 * was: not many objects crowding, one object repeated.
 */
const labelKeys = new Set();

function pushLabel(item) {
  if (labelKeys.has(item.key)) return;
  labelKeys.add(item.key);
  if (givenNames.size && givenNames.has(item.key)) item.name = givenNames.get(item.key);
  labelItems.push(item);
}

function collectLabelItems() {
  labelItems.length = 0;
  labelKeys.clear();
  labelOffsetsUsed = 0;
  const shown = state.labels;
  // The selection always gets a name whatever its category is switched off to,
  // because the alternative is clicking something and being told nothing.
  const targetKey = state.target;
  const sunState = universe.get('sun');
  if (sunState && (shown.planets || targetKey === 'sun')) {
    pushLabel({ key: 'sun', name: 'Sun', position: sunState.position, radius: SUN.radiusKm, major: true });
  }
  if (shown.planets || planets.has(targetKey)) {
    for (const [key, planet] of planets) {
      if (!planet.group.visible) continue;
      if (!shown.planets && key !== targetKey) continue;
      const body = universe.get(key);
      if (!body) continue;
      pushLabel({
        key,
        name: body.spec.name,
        position: body.position,
        offset: labelOffset(body.position, key),
        radius: planet.radius,
        major: MAJOR.has(key),
      });
    }
  }
  if (exoSystem && shown.exo) {
    pushLabel({
      key: exoSystem.key,
      name: exoSystem.system.host,
      position: exoSystem.position,
      offset: labelOffset(exoSystem.position, exoSystem.key),
      radius: exoSystem.star.radius,
      major: true,
    });
    for (const sun of exoSystem.suns.slice(1)) {
      pushLabel({ key: sun.key, name: sun.name, position: sun.world, offset: labelOffset(sun.world, sun.key), radius: sun.star.radius, major: true });
    }
    if (state.showOrbits) {
      for (const p of exoSystem.barycentres()) {
        pushLabel({ key: p.key, name: p.name, position: p.world, offset: labelOffset(p.world, p.key), radius: 1, major: true });
      }
    }
    for (const item of exoSystem.planets) {
      if (item.world) {
        pushLabel({
          key: item.spec.key,
          name: item.spec.name,
          position: item.world,
          offset: labelOffset(item.world, item.spec.key),
          radius: item.spec.radiusKm,
          major: true,
        });
      }
    }
    for (const moon of exoSystem.moons) {
      if (moon.world) {
        pushLabel({
          key: moon.spec.key,
          name: moon.spec.name,
          position: moon.world,
          offset: labelOffset(moon.world, moon.spec.key),
          radius: moon.spec.radiusKm,
          major: false,
        });
      }
    }
  }
  // Stars, galaxies and holes are named only when their names are switched on,
  // the selection included: out in open space a name hanging in the sky over
  // the thing you flew to is in the way, and the inspector already says what
  // it is.
  for (const dest of destinations) {
    const selected = dest.key === targetKey;
    if (dest.quiet && !selected) {
      // Named once you are among them: a nebula you are inside, a cluster
      // next door, the galaxy you have just flown up to.
      if (dest.kind === 'galaxy' || dest.kind === 'neutron-star' || dest.kind === 'galaxy-cluster' || !shown.galaxies) continue;
      const resolved = resolveWorld(dest.key);
      if (!resolved || resolved.position.distanceTo(controls.worldPosition) > resolved.radius * 40) continue;
      pushLabel({ key: dest.key, name: dest.name, position: resolved.position, radius: resolved.radius });
      continue;
    }
    if (dest.kind === 'star') {
      if (!shown.stars) continue;
      // Naked-eye stars and anything within ten parsecs; the rest are points
      // that a label would only obscure.
      if (!(dest.mag <= 2.2 || dest.distPc <= 10) && !selected) continue;
    } else if (dest.kind === 'galaxy') {
      if (!shown.galaxies) continue;
    } else if (dest.kind === 'black-hole' || dest.kind === 'neutron-star') {
      if (!shown.blackHoles) continue;
    } else if (dest.kind === 'nebula' || dest.kind === 'cluster') {
      if (!shown.galaxies) continue;
    } else {
      continue;
    }
    const resolved = resolveWorld(dest.key);
    if (resolved) {
      pushLabel({
        key: dest.key,
        name: dest.name,
        position: resolved.position,
        radius: resolved.radius,
        major: dest.kind === 'galaxy' && LANDMARK_GALAXIES.has(dest.key.slice(4)),
      });
    }
  }
  // Spacecraft, once near enough that the marker means something. The cut is on
  // apparent size rather than distance so it works at both ends of the scale:
  // the station is named from a few thousand kilometres, Voyager from a few
  // hundred, and neither clutters the sky from anywhere else. This is what makes
  // a craft something you come across while flying rather than something you
  // have to already know is there.
  if (state.showCraft && state.labels.craft) {
    for (const item of craftVisible) {
      const key = craftDestKey(item.state.key);
      if (item.apparent < 0.015 && key !== state.target) continue;
      pushLabel({
        key,
        name: item.state.spec.name,
        position: item.state.position,
        offset: labelOffset(item.state.position, item.state.centreKey, item.state.local),
        radius: Math.max(item.state.spec.sizeM ?? 5, 2) / 2000,
        major: key === state.target,
      });
    }
  }
  return labelItems;
}

let renderFocused = document.hasFocus();
let renderedFrames = 0;
const gpuFrameFences = [];
let inputQuietUntil = 0;
document.addEventListener("input", () => { inputQuietUntil = performance.now() + 250; });
window.addEventListener('blur', () => { renderFocused = false; });
window.addEventListener('focus', () => { renderFocused = true; lastFrame = performance.now(); quality.settle(800); });
document.addEventListener('visibilitychange', () => { lastFrame = performance.now(); quality.settle(800); });

let warp = null;
function startWarp() {
  const made = new Warp([
    { points: deepField.stars, material: deepField.starMaterial },
    { points: cosmos.starPoints, material: cosmos.starMaterial },
  ]);
  scene.add(made.group);
  return made;
}

/** The star beside a catalogued black hole, once the camera is near enough for it to be one. */
function drawPartner(pair, now, pixelsPerRadian, cam) {
  if (pair.kind !== 'star') return;
  const near = pair.world.distanceTo(cam) < pair.sepKm * 4e4 && state.showBlackHoles;
  if (!near && !pair.star) return;
  const fresh = !pair.star;
  const star = pair.build();
  if (fresh) extras.add(star.group);
  star.group.visible = near;
  if (!near) return;
  placeRelative(star.group, pair.world, pair.partnerKey);
  tmpCameraLocal.copy(star.group.position).negate();
  const distance = tmpCameraLocal.length();
  star.update({
    cameraLocal: tmpCameraLocal,
    time: now / 1000,
    distanceKm: distance,
    pixelsPerRadian,
    visibility: pointVisibility(pair.luminositySol, distance),
    magnitude: apparentMagnitude(pair.luminositySol, distance),
    // Exposed for a camera a few times further out than the pair is wide.
    brightness: exoSunIntensity((pair.sepKm * 3 / Math.max(distance, 1)) ** 2, 1, state.exposure),
  });
}

function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { lastFrame = now; return; }
  // A visible background window gets one full-quality frame per second.
  // Foreground renders are capped at 60; this leaves compositor/input headroom.
  const frameBudget = renderFocused ? 1000 / 60 : 1000;
  if (now < inputQuietUntil) return;
  if (now - lastFrame < frameBudget - 1) return;
  // Keep a bounded two-frame pipeline: overlap CPU/GPU work, but never build
  // the long GPU queue that makes typing and the browser compositor stall.
  const frameContext = renderer.getContext();
  while (gpuFrameFences.length) {
    const status = frameContext.clientWaitSync(gpuFrameFences[0], 0, 0);
    if (status === frameContext.TIMEOUT_EXPIRED) break;
    frameContext.deleteSync(gpuFrameFences.shift());
  }
  if (gpuFrameFences.length >= 2) return;
  if (quality.paceMs && now - lastFrame < quality.paceMs - 4) return;
  const interval = now - lastFrame;
  const dt = Math.min(interval / 1000, 0.25);
  lastFrame = now;
  if (renderFocused) quality.sample(interval);

  if (state.playing) {
    state.date = new Date(state.date.getTime() + dt * 1000 * state.timeRate);
  }
  universe.update(state.date);
  // The procedural bodies move to this date before anything is positioned
  // against them; their render offsets are set again below, once the camera for
  // this frame is known. A craft in low orbit notices a body a frame behind.
  if (exoSystem) exoSystem.place(state.date, controls.worldPosition);
  // Before the target is resolved: a craft being flown to is a moving target
  // and reading last frame's position makes the approach lag by a frame.
  craftField.update(state.date, bodyFrames);
  // Then the ground under anything standing on a surface, from the heights the
  // last frame asked for. One frame behind, which a landing site does not notice.
  probeGround();

  const resolved = resolveWorld(state.target);
  testWorldGuide.hidden = state.target !== 'exo:gliese-12-b';
  // Something that has just gone, like a craft of a system left behind, is
  // held where it was. The Earth stood in for it, and the camera jumped there.
  const targetPos = resolved?.position ?? controls.targetPosition;
  const targetRadius = resolved?.radius ?? controls.targetRadius;
  if (resolved) controls.targetKey = resolved.key;
  // The controls drop out of ground view on their own when you zoom in or press
  // a movement key, so the app has to notice rather than being told.
  if (state.viewFromEarth && !controls.earthView) {
    state.viewFromEarth = false;
    document.body.classList.remove('from-earth');
    earthHorizon.visible = false;
    controls.setGroundView(false);
  }
  // Riding ends the same way ground view does: the controls drop it when you
  // thrust, so the app has to notice rather than being told.
  if (state.riding && !controls.riding) setRiding(null);
  const rider = state.riding ? craftField.get(state.riding) : null;
  if (state.riding && !rider?.present) setRiding(null);
  const riderSizeKm = rider ? Math.max((rider.spec.sizeM ?? 5) / 1000, 2e-6) : 0;

  // Orbiting a craft happens in the craft's frame, so the three-quarter view it
  // was framed with survives the craft turning, thrusting and being reoriented
  // as its attitude model changes. Anything else orbits in the world frame.
  controls.bodyFrame = resolved?.kind === 'craft' && !state.viewFromEarth
    ? resolved.craft.orientation
    : null;

  updateRoamFrame();
  floorBeforeControls(resolved, now);

  const earth = universe.get('earth');
  collisionStart.key=controls.originKey;
  collisionStart.offset.copy(controls.originOffset);
  collisionStart.world.copy(controls.worldPosition);
  controls.update(
    dt,
    targetPos,
    targetRadius,
    state.viewFromEarth
      ? {
          key: 'earth',
          position: earth.position,
          radius: earth.spec.radiusKm,
          altitude: 2.4,
          sunPosition: universe.get('sun').position,
          night: state.target !== 'sun',
        }
      : null,
    rider
      ? {
          key: craftDestKey(state.riding),
          position: rider.position,
          orientation: rider.orientation,
          sizeKm: riderSizeKm,
        }
      : null,
  );

  sweepFlightSurfaces();
  floorAfterControls(now, resolved);
  guardOtherSurfaces(now);
  const cam = controls.worldPosition;
  updateCameraFrame();
  // Anything that took the camera out of roam — a flight, a mode button — has
  // also taken it off the ship.
  if (ship.active && controls.mode !== 'roam') {
    setShip(false);
    ui?.syncCamera?.();
  }
  updateNeighbourhood(now);
  ship.surfaceKm = roamSurfaceKm;
  ship.spaceKm = neighbourhood.spaceKm;
  const range = state.viewFromEarth
    ? 0.02
    : Math.max(Math.min(controls.altitudeKm, cameraGround.altitudeKm), 0.0005);
  // From onboard, the nearest thing is the craft's own structure a few metres
  // away, so the near plane has to come off the craft rather than off the
  // distance to a planet that may be an astronomical unit off.
  camera.near = rider
    ? Math.max(riderSizeKm * 0.01, 2e-7)
    : ship.active
      ? ship.view === 'cockpit' ? 3e-5 : 1.5e-3
      : clamp(range * 0.02, 0.0004, 1e8);
  // Out past the furthest catalogued galaxy, about ten gigaparsecs.
  camera.far = 1e24;
  camera.updateProjectionMatrix();

  skyCamera.quaternion.copy(camera.quaternion);
  skyCamera.fov = camera.fov;
  skyCamera.updateProjectionMatrix();

  const targetAu = Math.max(targetPos.distanceTo(universe.get('sun').position) / 149597870.7, 0.05);
  const exposureScale = state.exposure * Math.min(targetAu * targetAu, 1e4);

  const height = renderer.domElement.height / renderer.getPixelRatio();
  const pixelsPerRadian = height / (camera.fov * (Math.PI / 180));
  const halfV = camera.fov * (Math.PI / 360);
  const coneCos = Math.cos(Math.min(Math.atan(Math.hypot(1, camera.aspect) * Math.tan(halfV)) + 0.05, 1.55));
  camera.getWorldDirection(tmpViewDir);

  const sunState = universe.get('sun');
  placeRelative(sun.group, sunState.position);
  sun.group.quaternion.copy(sunState.orientation);
  const sunDistance = cam.distanceTo(sunState.position);
  tmpCameraLocal.copy(cam).sub(sunState.position).applyQuaternion(tmpQuaternionInverse(sunState.orientation));
  const solarLensExposure = state.target === 'sun'
    ? state.exposure * clamp((sunDistance / SUN.radiusKm - 20) / 100, 0, 1) : 0;
  sun.update({
    cameraLocal: tmpCameraLocal,
    time: now / 1000,
    distanceKm: sunDistance,
    pixelsPerRadian,
    // Sunlight where the camera is, at the exposure everything else is being
    // drawn at, which is what decides how a Sun too small to resolve is drawn.
    brightness: Math.max(exposureScale, solarLensExposure) / Math.max((sunDistance / 149597870.7) ** 2, 1e-6),
    lensTransmission: targetLensTransmission(sunState.position, SUN.radiusKm, cam),
    // An ordinary star from far enough away: fifteenth magnitude from a
    // kiloparsec, where it had been a blazing point out to the edge of the
    // universe.
    visibility: pointVisibility(1, sunDistance, 8.7 + 2.5 * Math.log10(Math.max(58 / Math.max(camera.fov, 1e-4), 1))),
    magnitude: apparentMagnitude(1, sunDistance),
  });
  considerUpgrade('sun', (SUN.radiusKm / sunDistance) * pixelsPerRadian * 2);

  const parentKey = (() => {
    const spec = BODY_BY_KEY.get(state.target);
    if (!spec) return null;
    return spec.parent && spec.parent !== 'sun' ? spec.parent : spec.key;
  })();
  if (parentKey) ensurePlanet(parentKey);
  for (const spec of MOONS) {
    const parent = universe.get(spec.parent);
    if (!parent) continue;
    const nearParent = cam.distanceTo(parent.position) < spec.orbitKm * 12 + spec.radiusKm * 200;
    const inSystem = spec.parent === parentKey && spec.radiusKm >= 8;
    if (nearParent || inSystem || spec.key === state.target) ensurePlanet(spec.key);
  }

  if (state.viewFromEarth) {
    placeRelative(earthHorizon, earth.position);
    earthHorizon.scale.setScalar(earth.spec.radiusKm);
    earthHorizon.quaternion.copy(earth.orientation);
  }

  patchTotal = 0;
  distantBodies.begin();
  for (const [key, planet] of planets) {
    const bodyState = universe.get(key);
    placeRelative(planet.group, bodyState.position, key);
    planet.spin.quaternion.copy(bodyState.orientation);

    const distance = cameraLocalIn(bodyState.position, key, tmpCameraLocal).length();
    const apparentPixels = (planet.radius / distance) * pixelsPerRadian * 2;
    considerRelease(key, apparentPixels);
    const isParent = key === parentKey;
    const hideEarth = state.viewFromEarth && key === 'earth';
    const visible = !hideEarth && (apparentPixels > 0.35 || key === state.target || isParent);
    planet.group.visible = visible;
    if (!hideEarth && apparentPixels < GLOW_GONE_PX && key !== 'sun') {
      const au = bodyState.position.distanceTo(sunState.position) / 149597870.7;
      const parentAt = planet.spec.parent && planet.spec.parent !== 'sun' ? universe.get(planet.spec.parent)?.position : null;
      addGlow(planet.group.position, {
        spec: planet.spec,
        distanceKm: distance,
        apparentPixels,
        flux: 1 / Math.max(au * au, 1e-9),
        albedo: Math.min(0.9, 0.35 * (planet.spec.albedoBoost ?? 1)),
        // Neptune's orbit, or a moon's own round its planet.
        fromCentreKm: cam.distanceTo(parentAt ?? sunState.position),
        orbitKm: parentAt ? planet.spec.orbitKm : 4.5e9,
      });
    }
    if (!visible) continue;

    const inverse = tmpQuaternionInverse(bodyState.orientation);
    tmpCameraLocal.applyQuaternion(inverse);
    tmpSunLocal.copy(sunState.position).sub(bodyState.position).applyQuaternion(inverse).normalize();
    tmpViewLocal.copy(tmpViewDir).applyQuaternion(inverse).normalize();
    const sunDistanceAu = bodyState.position.distanceTo(sunState.position) / 149597870.7;
    const irradiance = 1 / Math.max(sunDistanceAu * sunDistanceAu, 1e-6);
    const sunDistKm = bodyState.position.distanceTo(sunState.position);
    const sunAngular = SUN.radiusKm / Math.max(sunDistKm, 1);
    let shineDir;
    let shine = 0;
    let tideDir;
    const host = planet.spec.parent;
    if (host && host !== 'sun') {
      const hostState = universe.get(host);
      if (hostState) {
        tmpVector.copy(hostState.position).sub(bodyState.position).applyQuaternion(inverse);
        tmpShine.copy(tmpVector).normalize();
        shineDir = tmpShine;
        // The tidal bulge points at the primary, so the vertex shader needs that
        // direction in the body's own frame; and a moon close in to a large
        // planet is lit appreciably by light reflected off it, which is a
        // separate source from the sun and has to stay separate.
        tideDir = tmpShine;
        shine = displayedReflectance(reflectedFraction({
          hostRadiusKm: hostState.spec.radiusKm,
          separationKm: tmpVector.length(),
          hostAlbedo: physicalFor(host)?.albedo ?? 0.4,
          phase: illuminatedFraction(tmpSunLocal, tmpShine),
        }));
      }
    }

    // Which other bodies, if any, are between this one and the sun. Shadows run
    // in both directions — a planet eclipses its moons, and a moon drops its
    // shadow onto the planet, which is the spot you can watch cross Jupiter's
    // cloud tops — so the search covers the primary, the siblings and the
    // satellites rather than just the parent.
    const inFront = [];
    for (const [otherKey, other] of planets) {
      if (otherKey === key) continue;
      const otherSpec = other.spec;
      if (otherSpec.parent !== key && otherSpec.key !== host && !(host && host !== 'sun' && otherSpec.parent === host)) continue;
      const otherState = universe.get(otherKey);
      if (otherState) inFront.push({ at: otherState.position, radius: otherSpec.radiusKm, air: Boolean(otherSpec.atmosphere) });
    }
    const { occluder, occluder2, air } = shadowsOn(bodyState.position, planet.radius, sunState.position, SUN.radiusKm, inFront, (v) => v.applyQuaternion(inverse));
    // An occulter with an atmosphere refracts a little reddened sunlight into
    // its own shadow, which is what keeps an eclipsed body visible. An airless
    // one casts a shadow that is simply dark.
    const umbraLight = air ? UMBRA_REFRACTED_LIGHT * (eclipses.active ? 9 : 1) : 0; // exposed for the red Moon, as a photograph is

    patchTotal += planet.update({
      cameraLocal: tmpCameraLocal,
      sunLocal: tmpSunLocal,
      pixelsPerRadian,
      detailScale: walkingDetail() ?? quality.terrainDetail,
      patchScale: walkingDetail('patch') ?? quality.patchScale,
      microDetail: quality.microDetail,
      sunColour,
      sunIntensity: irradiance * exposureScale,
      viewLocal: tmpViewLocal,
      coneCos,
      occluder,
      occluder2,
      umbraLight,
      sunAngular,
      shineDir,
      shine,
      tideDir,
      groundKm: cameraGround.key === key ? cameraGround.km : 0,
    });

    for (const override of state.uniformOverrides) {
      if (override.key !== key) continue;
      applyUniformOverride(planet.material.uniforms[override.name], override.value);
    }

    if (planet.spec.dem) {
      const wanted = capTextureWidth(planet.desiredDemWidth(), 'dem');
      const level = textures.demLevel(key, wanted);
      if (level) planet.setDemMap(level.texture, level.info);
      const normals = textures.level(key, 'norm', capTextureWidth(wanted * 2, 'norm'));
      if (normals) planet.setNormalMap(normals.texture);
    }

    if (ringSystem && key === 'saturn') {
      const u = ringSystem.material.uniforms;
      u.uSunDir.value.copy(tmpSunLocal);
      u.uCameraLocal.value.copy(tmpCameraLocal);
      u.uSunIntensity.value = irradiance * exposureScale;
      u.uPixelsPerRadian.value = pixelsPerRadian;
      u.uSunAngular.value = sunAngular;
    }

    considerUpgrade(key, apparentPixels);
  }

  // The trajectory is absolute world kilometres and is rebuilt rather than
  // re-centred when the date moves, since the centre body has moved with it.
  // Throttled both ways: a running clock must not mean rebuilding a six
  // thousand point Saturn tour every frame.
  const craftShown = state.riding ?? craftKeyOf(state.target) ?? state.craftSelected;
  if (
    craftShown
    && Math.abs(state.date.getTime() - trajectoryDate) > 6 * 3600e3
    && now - trajectoryBuiltAt > 400
  ) {
    craft.invalidateTrajectory();
    trajectoryBuiltAt = now;
    trajectoryDate = state.date.getTime();
  }
  craftVisible = craft.update({
    universe: bodyFrames,
    cameraWorld: cam,
    camera,
    pixelsPerRadian,
    pixelRatio: drawRatio(),
    selectedKey: craftShown,
    showCraft: state.showCraft,
    showTrajectories: state.showTrajectories,
    showVectors: state.showCraftVectors,
    date: state.date,
    frame: cameraFrame,
  });

  if (exoSystem) {
    exoSystem.place(state.date, cam);
    placeRelative(exoSystem.star.group, exoSystem.position, exoSystem.key);
    // Exposure adapts to the orbit being visited, exactly as it does at home,
    // so a world taking hundreds of Earths' flux reads as a lit planet rather
    // than a white disc.
    const hostLum = exoSystem.luminositySol ?? 1;
    const exoReference = exoReferenceFlux(exoSystem, state.target, hostLum, cam);
    const deepest = 8.7 + 2.5 * Math.log10(Math.max(58 / Math.max(camera.fov, 1e-4), 1));
    // Always drawn, every star of the system the same way. A host star seen from
    // one of its own planets is the one thing in that sky you cannot be without,
    // and it is a point past a few au, where a size threshold would drop it.
    for (const sun of exoSystem.suns) {
      const { world } = sun;
      renderOffset(sun.star.group.position, world, sun.key);
      tmpCameraLocal.copy(sun.star.group.position).negate();
      const distance = tmpCameraLocal.length();
      sun.star.update({
        lensTransmission: targetLensTransmission(world, sun.star.radius, cam),
        cameraLocal: tmpCameraLocal,
        time: now / 1000,
        distanceKm: distance,
        pixelsPerRadian,
        visibility: pointVisibility(sun.luminositySol, distance, deepest),
        magnitude: apparentMagnitude(sun.luminositySol, distance),
        cameraQuaternion: camera.quaternion,
        brightness: exoSunIntensity(exoFlux(sun.luminositySol, distance / 149597870.7), exoReference, state.exposure),
      });
      sun.star.group.visible = true;
    }
    for (const item of exoSystem.planets) {
      const distance = cameraLocalIn(item.world, item.spec.key, tmpCameraLocal).length();
      const apparentPixels = (item.spec.radiusKm / distance) * pixelsPerRadian * 2;
      item.planet.group.visible = apparentPixels > 0.7;
      const light = exoSystem.lightAt(item.local);
      if (apparentPixels < GLOW_GONE_PX) addExoDot(item, distance, light.flux, apparentPixels);
      if (!item.planet.group.visible) continue;
      // Once, and only for a world close enough to be worth it: the waterline
      // has to be measured against this planet's own relief.
      if (item.spec.oceanFraction > 0 && !item.spec.fixedSeaLevel && !item.seaCalibrated && apparentPixels > 12) {
        item.seaCalibrated = true;
        item.planet.calibrateSeaLevel(renderer, item.spec.oceanFraction);
      }
      placeRelative(item.planet.group, item.world, item.spec.key);
      // Into the planet's own tilted frame, which the surface and rings are drawn in.
      const unspin = tmpBodyInverse.copy(item.planet.spin.quaternion).invert();
      tmpCameraLocal.applyQuaternion(unspin);
      tmpSunLocal.copy(light.sun.local).sub(item.local);
      const sunKm = tmpSunLocal.length();
      tmpSunLocal.normalize().applyQuaternion(unspin);
      tmpViewLocal.copy(tmpViewDir).normalize().applyQuaternion(unspin);
      patchTotal += item.planet.update({
        cameraLocal: tmpCameraLocal,
        sunLocal: tmpSunLocal.copy(tmpSunLocal),
        pixelsPerRadian,
        detailScale: walkingDetail() ?? quality.terrainDetail,
        patchScale: walkingDetail('patch') ?? quality.patchScale,
        microDetail: quality.microDetail,
        sunColour: exoSunColour(light.sun),
        sunIntensity: exoSunIntensity(light.flux, exoReference, state.exposure),
        viewLocal: tmpViewLocal,
        coneCos,
        groundKm: cameraGround.key === item.spec.key ? cameraGround.km : 0,
        ...exoShadows(item, light.sun, unspin),
      });
      if (item.rings) {
        const u = item.rings.material.uniforms;
        u.uSunDir.value.copy(tmpSunLocal);
        u.uCameraLocal.value.copy(tmpCameraLocal);
        u.uSunIntensity.value = item.planet.material.uniforms.uSunIntensity.value;
        u.uSunColour.value.copy(exoSunColour(light.sun));
        u.uSunAngular.value=Math.asin(Math.min(1,light.sun.star.radius/Math.max(sunKm,1)));
        u.uPixelsPerRadian.value = pixelsPerRadian;
        item.rings.mesh.visible = state.showRings;
      }
    }
    for (const moon of exoSystem.moons) {
      if (!moon.world) continue;
      const distance = cameraLocalIn(moon.world, moon.spec.key, tmpCameraLocal).length();
      const apparentPixels = (moon.spec.radiusKm / distance) * pixelsPerRadian * 2;
      moon.planet.group.visible = apparentPixels > 0.7;
      const light = exoSystem.lightAt(moon.local);
      if (apparentPixels < GLOW_GONE_PX) addExoDot(moon, distance, light.flux, apparentPixels);
      if (!moon.planet.group.visible) continue;
      placeRelative(moon.planet.group, moon.world, moon.spec.key);
      exoSunDirection(tmpSunLocal, moon.local);
      patchTotal += moon.planet.update({
        cameraLocal: tmpCameraLocal,
        sunLocal: tmpSunLocal,
        pixelsPerRadian,
        detailScale: walkingDetail() ?? quality.terrainDetail,
        patchScale: walkingDetail('patch') ?? quality.patchScale,
        microDetail: quality.microDetail,
        sunColour: exoSunColour(light.sun),
        sunIntensity: exoSunIntensity(light.flux, exoReference, state.exposure),
        viewLocal: moon.spec.radiusKm / distance > 0.04 ? null : tmpViewDir,
        coneCos: moon.spec.radiusKm / distance > 0.04 ? -1 : coneCos,
        groundKm: cameraGround.key === moon.spec.key ? cameraGround.km : 0,
        ...exoShadows(moon, light.sun, null),
      });
    }
  }
  {
    const jd = dateToJulianDay(state.date);
    const near = cam.length() < 2000 * AU_KM;
    comets.update({ jd, target: state.target, place: placeRelative, camera, pixelsPerRadian, time: now / 1000, show: near && skyClear > 0.3 });
    belt?.update({ jd, camera: cam, ratio: drawRatio(), clear: skyClear, show: near && state.showDistantMarkers });
  }
  distantBodies.end(drawRatio(), skyClear);
  if (!state.showDistantMarkers) distantBodies.object.visible = false;
  orbitLines.update({
    selected: state.target,
    visible: state.showOrbits,
    universe,
    date: state.date,
    exoSystem,
    place: placeRelative,
    holePairs: holePairs.filter((pair) => pair.home.distanceTo(cam) < pair.sepKm * 400),
    pixelsPerRadian,
    facing: camera.quaternion,
    whereIs: (key) => resolveWorld(key).position,
    nearHome: cam.distanceTo(sunState.position) < 3e10,
  });

  /*
   * Only the star being looked at is drawn as a sphere; every other star in
   * the sky is the deep field's business.
   *
   * This has to be reasserted every frame rather than on a change of target.
   * Group positions here are offsets from a floating origin that moves with
   * the camera, so a mesh that simply stops being updated keeps the offset it
   * last had — which means it stops sitting at a fixed point in space and
   * starts following the camera around. Visit Betelgeuse, then fly to Mars,
   * and a 712-solar-radius sphere comes along and hangs in the sky behind it.
   *
   * The meshes are kept rather than disposed: they are cached per star because
   * building one is not free, and hiding is enough.
   */
  //
  // A star whose system has loaded is drawn by the system, and the system's
  // star is the one that gets placed below. The cached sphere — built on the
  // way in, before the system existed — has to go dark then, or it is left
  // visible at its last offset and rides along with the camera.
  for (const [key, mesh] of starMeshes) {
    mesh.group.visible = key === resolved?.key && exoSystem?.key !== key;
  }

  if (resolved?.kind === 'star' && resolved.key !== 'sun') {
    const mesh = ensureStarMesh(resolved);
    if (mesh && exoSystem?.key !== resolved.key && !exoSystem?.get(resolved.key)?.star && !pairOf(resolved.key)) {
      placeRelative(mesh.group, resolved.position,resolved.key);
      cameraLocalIn(resolved.position,resolved.key,tmpCameraLocal);
      mesh.update({
        cameraLocal: tmpCameraLocal,
        time: now / 1000,
        distanceKm: tmpCameraLocal.length(),
        pixelsPerRadian,
        magnitude: apparentMagnitude((resolved.profile ?? starProfile(resolved.dest)).luminositySol, tmpCameraLocal.length()),
        brightness: (resolved.profile ?? starProfile(resolved.dest)).luminositySol * (149597870.7 / Math.max(tmpCameraLocal.length(), 1)) ** 2,
      });
    }
  }

  // Seconds from J2000 on the simulation's clock, for what orbits the holes.
  const simSeconds = (state.date.getTime() - 946728000000) / 1000;
  for (const pair of holePairs) {
    pair.place(simSeconds);
    drawPartner(pair, now, pixelsPerRadian, cam);
  }
  for (const [key, hole] of blackHoles) {
    placeRelative(hole.group, hole.world, key);
    tmpCameraLocal.copy(hole.group.position).negate().applyQuaternion(tmpQuaternionInverse(hole.group.quaternion));
    hole.update({
      cameraLocal: tmpCameraLocal,
      time: now / 1000,
      simSeconds,
      visible: state.showBlackHoles,
      pixelsPerRadian,
      pixelRatio: drawRatio(),
      exposure: state.exposure,
    });
    if (exoSystem && (exoSystem.key === key || showsByDay(key, hole))) {
      const front = nearestExoBody();
      const at = front && tmpHoleFront.copy(front.planet.group.position);
      const away = at?.length() ?? 0;
      hole.setFront(
        at?.divideScalar(away).applyQuaternion(tmpQuaternionInverse(hole.group.quaternion)),
        front ? Math.asin(Math.min(1, (front.spec.radiusKm * 1.012) / Math.max(away, 1))) : 0,
        front ? Math.asin(Math.min(1, (front.spec.radiusKm * 0.999) / Math.max(away, 1))) : 0,
        controls.mode === 'walk' || front && away < front.spec.radiusKm * 1.02 ? 1 - skyClear : 0,
      );
    }
  }

  deepObjects.update({
    cameraWorld: cam,
    cameraQuaternion: camera.quaternion,
    place: placeRelative,
    time: now / 1000,
    pixelsPerRadian,
    pixelRatio: drawRatio(),
    exposure: state.exposure,
    steps: platform.mobile ? 28 : 44,
    // What a supernova left is not there yet while it is still going off.
    visible: state.showNebulae !== false && !atEvent(cam),
    sky: skyClear,
  });
  if (starEvents.active) {
    const { key, world } = starEvents.active;
    placeRelative(starEvents.group, world, key);
    starEvents.update({
      // Held at the start until you are there to see it.
      dt: controls.flying ? 0 : dt, cameraLocal: tmpEvent.copy(starEvents.group.position).negate(), cameraQuaternion: camera.quaternion,
      pixelsPerRadian, steps: platform.mobile ? 34 : 56,
    });
  }
  skyTint.set(skyLookFrom(cam));

  const viewingGalaxy = resolved?.kind === 'galaxy';
  const fromSun = sunDistance;
  const panoramaFade = 1 / (1 + (fromSun / PC_KM) * 6);
  // Under a lit sky the stars are there but drowned: the eye sets itself for
  // the daylight and they fall below it. Faded by the air the camera is in.
  const daylight = surfaceOf(resolved?.key)?.planet.daylight || 0;
  let starsLeft = clamp(1 - 2 * daylight, 0, 1);
  // Planet framing must not erase the astronomical background. Atmospheric
  // daylight still dims stars when the observer is actually under a lit sky.
  // Under a closed deck the sun's disc is gone too; its light still arrives,
  // diffused, through the sky shader.
  const groundPlanet = surfaceOf(resolved?.key)?.planet ?? null;
  const decked = !!groundPlanet?.sky?.visible && (groundPlanet.skyUniforms?.uOvercast.value ?? 0) > 0.5
    && groundPlanet.material.uniforms.uOvercastSeen.value < 0.5;
  sun.group.visible = !decked;
  if (exoSystem) exoSystem.star.group.visible = !decked;
  milkyWay.mesh.visible = state.showMilkyWay !== false && panoramaFade > 0.03 && starsLeft > 0.02;
  milkyWay.update({ exposure: 0.55, intensity: MILKY_WAY_GAIN * panoramaFade * starsLeft * (state.skyGain ?? 1), atmosphere: null });

  // A narrower field is a bigger telescope. The same starlight falls across more
  // pixels, so fainter stars lift out of the background the further you zoom —
  // without this, magnifying only pushes the same naked-eye handful apart and
  // the sky empties out. The catalogue reaches magnitude 21, so there is
  // something new arriving the whole way down.
  const magnification = Math.max(58 / Math.max(camera.fov, 1e-4), 1);
  deepField.update({
    cameraWorld: cam,
    pixelRatio: drawRatio(),
    sunDistanceKm: fromSun,
    // A bright sky takes the faint ones first: by noon only what outshines it
    // is left, which is how a neighbouring sun is seen by day.
    limitMagnitude: DAY_LIMIT_MAG + (Math.min(7.2 + 2.5 * Math.log10(magnification), 21) - DAY_LIMIT_MAG) * starsLeft,
    gain: (viewingGalaxy
      ? 0.1
      : 0.05 / (1 + (targetRadius / Math.max(controls.distanceKm, 1)) * 10)) * (1 + 3 * (1 - starsLeft)),
    focusGalaxyIndex: viewingGalaxy ? destByKey.get(state.target)?.galaxyIndex ?? -1 : -1,
    veil: starsLeft,
    viewPxPerRad: renderer.domElement.clientHeight
      / (2 * Math.tan((camera.fov * Math.PI) / 360)),
  });

  if (state.showMilkyWay === false) deepField.milkyWay.points.visible = false;

  oldestLight.update(cam, Boolean(resolved?.oldest));
  cosmos.update({
    cameraWorld: cam,
    pixelRatio: drawRatio(),
    pxPerRad: renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360)),
    sunDistanceKm: fromSun,
    cameraDistanceToSunKm: fromSun,
    // The invented field thins out at a third of this; it is filler, and the
    // catalogue's own galaxies are what should reach further.
    farKm: 1e22,
  });
  skyClear = starsLeft;
  warp ??= startWarp();
  warp.update({
    camera: cam,
    dt,
    travelling: controls.flying || controls.mode === 'roam' || controls.mode === 'pilot',
    clear: starsLeft,
    width: renderer.domElement.width,
    height: renderer.domElement.height,
    pixelRatio: drawRatio(),
    enabled: state.showStreaks !== false,
  });
  veilSky(starsLeft < 0.06);
  if (gaia) {
    gaia.points.visible = deepField.showStars && fromSun < 8000 * PC_KM && starsLeft > 0.3;
    // Brightest first, so a frame under strain sheds the faint tail, which is
    // most of the vertices and very little of the picture.
    gaia.points.geometry.setDrawRange(0, Math.round(gaia.count * clamp(quality.level ** 1.5, 0.3, 1)));
    gaia.update(cam);
  }
  if (ship.active) {
    const sunPos = universe.get('sun').position;
    const useExo = exoSystem && cam.distanceTo(exoSystem.position) < cam.distanceTo(sunPos);
    const lightPos = useExo ? exoSystem.position : sunPos;
    const lightKm = Math.max(cam.distanceTo(lightPos), 1);
    const lum = useExo ? exoSystem.luminositySol ?? 1 : 1;
    if (useExo) shipLightColour.setRGB(...colorIndexToLinearRgb(teffToBv(exoSystem.system.teff ?? SOLAR_TEFF), 1));
    else shipLightColour.setRGB(1, 0.98, 0.95);
    const peak = Math.max(shipLightColour.r, shipLightColour.g, shipLightColour.b, 1e-6);
    shipLightColour.multiplyScalar(1 / peak);
    ship.wear(filmShip(cam));
    ship.frame({
      starRel: tmpShipLight.copy(lightPos).sub(cam),
      starColour: shipLightColour,
      starFlux: Math.min(lum * (AU_KM / lightKm) ** 2 * 4, 1),
      time: now / 1000,
    });
  }

  ambient.updateScene(
    sceneWeights({
      viewFromEarth: state.viewFromEarth,
      kind: resolved?.kind ?? 'body',
      key: state.target,
      distanceRadii: controls.distanceRadii,
      fromSunKm: fromSun,
      earthDistanceKm: cam.distanceTo(universe.get('earth').position),
    }),
  );

  // Standing on an airless world the ground is lit by a low sun and nothing
  // else, and a fixed exposure leaves it a murk. Open up, as a surface camera
  // does: the Apollo frames are exposed for the regolith, not for space.
  const standing = controls.mode === 'walk' || cameraGround.altitudeKm < 3;
  const airless = !surfaceOf(state.target)?.planet.atmosphereMaterial;
  // With the sun high the same ground is bright, and is stopped down instead.
  const sunHigh = standing && airless ? sunHeightOver(state.target) : 0;
  let wanted = standing && airless ? 1.8 - 1.15 * Math.min(Math.max((sunHigh - 0.05) / 0.5, 0), 1) : 1;
  // And however bright it turns out to be, it is not let burn out to white.
  lightMeter.enabled = standing;
  if (standing && lightMeter.bright > 0) wanted = Math.min(wanted, Math.max((airless ? BRIGHT_ROCK : BRIGHT_DAY) / lightMeter.bright, LEAST_EXPOSURE));
  groundExposure += (wanted - groundExposure) * Math.min(1, dt * 2);
  renderer.toneMappingExposure = groundExposure;
  // Stopped down, it takes more light to flare.
  bloomPass.threshold = BLOOM_FROM / Math.min(groundExposure, 1);
  dither.advance();
  let holeDrawn = false;
  for (const hole of blackHoles.values()) {
    if (hole.group.visible && hole.mesh.visible) holeDrawn = true;
    hole.setBehind(behindTarget.texture);
  }
  holePass.enabled = holeDrawn;
  if (orbitLines.group.visible) {
    const layer = holeDrawn ? LINES_LAYER : 0;
    orbitLines.group.traverse((line) => line.layers.set(layer));
  }
  const shipLayer = holeDrawn ? LINES_LAYER : 0;
  if (ship.active && (ship.layer !== shipLayer || ship.layerFor !== ship.worn)) {
    ship.layer = shipLayer;
    ship.layerFor = ship.worn;
    ship.group.traverse((part) => part.layers.set(shipLayer));
  }
  if (exoSystem) for (const item of exoSystem.planets) {
    if (item.planet.group.visible) {
      item.planet.skyRadianceCache?.update(renderer);
      const u=item.planet.material.uniforms;
      if (controls.mode === 'walk' && state.target === item.spec.key)
        item.planet.surfaceScatter?.update(renderer,u.uCameraLocal.value,controls.walkGroundKm);
      else if (item.planet.surfaceScatter) item.planet.surfaceScatter.group.visible=false;
    }
  }
  explore.frame(dt, now, resolved);
  renderFrame();
  explore.drawn();
  studio.tick(now);
  renderedFrames++;
  const frameGL = renderer.getContext();
  gpuFrameFences.push(frameGL.fenceSync(frameGL.SYNC_GPU_COMMANDS_COMPLETE, 0));
  frameGL.flush();

  smoothedFps = smoothedFps * 0.92 + (1 / Math.max(dt, 1e-4)) * 0.08;

  eventBar.frame();
  ui.frame({
    dt,
    resolved,
    fps: smoothedFps,
    patches: patchTotal,
    sunDistanceKm: fromSun,
    width: renderer.domElement.clientWidth,
    height: renderer.domElement.clientHeight,
  });

  if (window.cosminova) window.cosminova.ready = true;
}

/** A star as it was found, in a form that can be written down, and back again. */
function writePoint(c) {
  if (!c) return null;
  return { kind: c.kind, seed: c.seed, absMag: c.absMag, bv: c.bv, index: c.index, id: c.id, name: c.name, world: c.world.toArray(), galaxy: c.galaxy?.name, cluster: c.cluster?.spec.name };
}
const readPoint = (p) => ({ ...p, world: new Vector3().fromArray(p.world), galaxy: p.galaxy && { name: p.galaxy }, cluster: p.cluster && { spec: { name: p.cluster } } });

const explore = createExplore({
  state, controls, camera, renderer, destinations, destByKey, surfaceOf, resolveWorld, walkable, selectTarget, beginWalk, registerStar,
  notice: (message) => ui.notice(message),
  isReal: (key) => BODY_BY_KEY.has(key) || minor.has(key),
  isInvented: (key) => {
    const dest = destByKey.get(key), system = dest?.system ?? (exoSystem?.get(key) ? exoSystem.system : null);
    const item = exoSystem?.planets.find((p) => p.spec.key === key);
    return Boolean(invented(system) || item?.modeled || exoSystem?.moons.some((m) => m.spec.key === key) || dest?.cosmic?.kind === 'generated' || (dest?.kind === 'black-hole' && liveHoles.has(key)));
  },
  nearKey: () => cameraFrame.key,
  heightOver: (key, eye, radius) => (cameraGround.key === key && Number.isFinite(cameraGround.altitudeKm) ? cameraGround.altitudeKm : eye.length() - radius),
  loggable: (resolved) => Boolean(resolved && resolved.kind !== 'barycenter'),
  kindOf: (key, resolved) => ui.kindOf(key, resolved),
  homeOf(key) {
    if (fieldPoints.has(key)) return { point: fieldPoints.get(key) };
    const home = exoSystem && (key === exoSystem.key || exoSystem.get(key)) ? exoSystem.key : destByKey.get(key)?.system ? `star:${destByKey.get(key).system.host}` : null;
    if (home) return { key: home, name: destByKey.get(home)?.name ?? exoSystem?.system.host, point: writePoint(starPoints.get(home)) };
    const parent = resolveWorld(key)?.spec?.parent;
    return parent && parent !== 'sun' ? { key: null, name: bodyName(parent) } : null;
  },
  /** Makes sure a place in the log can be flown to, which after a reload it may not be yet. */
  reach({ key, host, point }) {
    if (!resolveWorld(key)) {
      if (point?.kind === 'field') destinationForDot(point);
      else if (point) registerStar(readPoint(point));
      if (host && !resolveWorld(key)) maybeLoadExo(host);
    }
    return Boolean(resolveWorld(key));
  },
  nameChanged(key, name) {
    const dest = destByKey.get(key);
    if (dest) dest.name = name;
  },
  /** Moves the worlds, and not yet the clock, to where they are at a time. */
  placeAt(ms) {
    const at = new Date(ms);
    universe.update(at);
    exoSystem?.place(at, controls.worldPosition);
  },
  setDate(ms) {
    setSimulationDate(ms);
    exoSystem?.place(state.date, controls.worldPosition);
  },
  sunDirection(out, key) {
    const local = exoSystem?.localOf(key);
    return local ? exoSunDirection(out, local) : out.copy(universe.get('sun').position).sub(resolveWorld(key).position).normalize();
  },
  dayMs: (key, spec) => (exoSystem?.localOf(key) || !spec.rotationHours ? (spec.orbitDays ?? 1) * 86400000 : Math.abs(spec.rotationHours) * 3600000),
  /** A star of the charts picked blindly, with the system it would have. */
  sampleStar() {
    const index = Math.floor(Math.random() * deepField.count);
    if (catalogDests.has(index)) return null;
    const world = new Vector3().fromArray(deepField.world, index * 3);
    if (world.length() > 2500 * PC_KM) return null;
    const point = { kind: 'hyg', index, absMag: deepField.absMag[index], bv: data.catalog.colorIndex[index], world };
    if (liveStarKeys.has(starIdentity(point)) || (nearestRealSystem(world)?.distanceKm ?? Infinity) < 0.05 * PC_KM) return null;
    return { point, system: inventForCatalogStar(starIdentity(point), { name: designation('HYG', world), absMag: point.absMag, world, bv: point.bv }) };
  },
});
explore.view = createDiscoveryUI({
  ui,
  explore,
  app: {
    camera,
    touch: platform.touch,
    cameraTurn: () => tmpCameraTurn.copy(camera.quaternion).invert(),
    placeOf: (key) => placeOfPick({ key }, renderer.domElement.clientWidth, renderer.domElement.clientHeight),
    isHere: (key) => state.target === key && !controls.flying,
  },
});
explore.log.ready.then(() => {
  for (const [key, name] of givenNames) if (destByKey.has(key)) destByKey.get(key).name = name;
});

const shipLightColour = new Color();
const tmpShipLight = new Vector3();
const tmpCameraTurn = new Quaternion();

const _inverse = { x: 0, y: 0, z: 0, w: 1 };
function tmpQuaternionInverse(q) {
  _inverse.x = -q.x;
  _inverse.y = -q.y;
  _inverse.z = -q.z;
  _inverse.w = q.w;
  return _inverse;
}

function setTestLighting(mode = 'day') {
  const item = exoSystem?.planets.find(p => p.spec.testWorld);
  if (!item) return false;
  const start = state.date.getTime(), period = item.spec.orbitDays * 86400000;
  let best = -Infinity, chosen = start;
  for (let i = 0; i < 96; i++) {
    const time = start + period * i / 96;
    exoSystem.place(new Date(time), controls.worldPosition);
    const sun = exoSunDirection(new Vector3(), item.local);
    const score = sun.dot(controls.walkLocal) * (mode === 'night' ? -1 : 1);
    if (score > best) { best = score; chosen = time; }
  }
  state.date = new Date(chosen); state.playing = false;
  exoSystem.place(state.date, controls.worldPosition);
  quality.settle(1200);
  return true;
}
function visitTestBiome(id) {
  const site = TEST_SITES.find(s => s.id === id);
  if (!site) return false;
  selectTarget('exo:gliese-12-b', { fly: false });
  controls.stopFlight();
  exoSystem.place(state.date, controls.worldPosition);
  const surface = surfaceOf('exo:gliese-12-b');
  controls.walkFrame = surface.orientation;
  if (controls.mode !== 'walk') controls.startWalk();
  controls._descent = null;
  controls.walkLocal.fromArray(siteDirection(site));
  controls.walkHeadingLocal.crossVectors(new Vector3(0,1,0), controls.walkLocal).normalize();
  if (id === 'coast') controls.walkHeadingLocal.negate();
  if (id === 'volcano') {
    controls.walkLocal.addScaledVector(controls.walkHeadingLocal, 2.5 / surface.radius).normalize();
    controls.walkHeadingLocal.negate();
  }
  if (id === 'alpine') {
    const centre = controls.walkLocal.clone(), east = controls.walkHeadingLocal.clone();
    const north = new Vector3().crossVectors(centre,east), candidates=[];
    for(let y=-3;y<=3;y++) for(let x=-3;x<=3;x++)
      candidates.push(centre.clone().addScaledVector(east,x*.004).addScaledVector(north,y*.004).normalize());
    const h=surface.planet.groundHeightsKm(renderer,candidates);
    let best=0;for(let i=1;i<h.length;i++)if(h[i]<h[best])best=i;
    controls.walkLocal.copy(candidates[best]);
    controls.walkHeadingLocal.copy(centre).addScaledVector(controls.walkLocal,-centre.dot(controls.walkLocal)).normalize();
  }

  controls.walkPitch = id === 'volcano' ? -0.22 : -0.06; controls.walkEyeKm = 0.0017;
  controls.walkVelocity = 0; controls._walkBoost = 0;
  controls.walkGroundEpoch = (controls.walkGroundEpoch ?? 0) + 1;
  walkSupport?.reset(); walkSupport = null;
  surface.planet.material.uniforms.uCameraLocal.value.copy(controls.walkLocal).multiplyScalar(surface.radius + 2);
  controls.walkGroundKm = surface.planet.groundHeightsKm(renderer, [controls.walkLocal])[0] + 0.008;
  setTestLighting('day');
  return true;
}
const testWorldGuide = createTestWorldGuide(visitTestBiome, setTestLighting);

window.cosminova = {
  studio,
  explore,
  ready: false,
  testSites: TEST_SITES,
  visitTestBiome,
  setTestLighting,
  cosmos,
  ship,
  setShip,
  neighbourhood,
  liveDests,
  get gaia() {
    return gaia;
  },
  state,
  controls,
  camera,
  get ui() {
    return ui;
  },
  scene,
  planets,
  renderer,
  universe,
  sun,
  /** Getter: the resident system is swapped out whenever you visit another one. */
  get exoSystem() {
    return exoSystem;
  },
  setDate(value) { setSimulationDate(value); },
  starEvents,
  eclipses,
  // Exposed like the renderer and the controls are, so a check can ask whether
  // the music actually stopped rather than only whether the preference that
  // ought to stop it changed.
  ambient,
  craftField,
  craftRecord,
  craftDetail: (key) => craft.detailFor(craftKeyOf(key) ?? key),
  destinations,
  /** Frames a spacecraft the way lookFromSun frames a body. */
  lookAtCraft(key, distanceRadii = 5, tiltDeg = 0) {
    const craftKey = craftKeyOf(key) ?? key;
    const item = craftField.get(craftKey);
    if (!item) return null;
    setViewFromEarth(false);
    setRiding(null);
    craftField.update(state.date, bodyFrames);
    if (!item.present) return { present: false, phase: item.phase };
    if (item.centreKey && item.centreKey !== 'sun') ensurePlanet(item.centreKey);
    selectTarget(craftDestKey(craftKey), { fly: false });
    // Any approach still in progress would keep driving yaw and pitch and undo
    // the framing a frame later.
    controls.stopFlight();
    // Body-frame angles, so this does not depend on the craft's attitude having
    // settled yet: the frame loop rotates them by whatever it turns out to be.
    const dir = craftViewLocal(item, new Vector3());
    if (tiltDeg) dir.applyAxisAngle(new Vector3(0, 1, 0), (tiltDeg * Math.PI) / 180);
    controls.distanceRadii = distanceRadii;
    controls.pitch = Math.asin(clamp(dir.y, -1, 1));
    controls.yaw = Math.atan2(dir.x, dir.z);
    controls.lookYaw = 0;
    controls.lookPitch = 0;
    controls.yawVelocity = 0;
    controls.pitchVelocity = 0;
    controls.zoomVelocity = 0;
    controls.mode = 'orbit';
    return {
      present: true,
      phase: item.phase,
      centre: item.centreKey,
      speedKms: item.speedKms,
      onSurface: item.onSurface,
    };
  },
  /**
   * Frames an exoplanet with its host star behind the camera, which is the only
   * way to see anything: an arbitrary approach direction has even odds of
   * arriving over the night side, and a rocky planet lit by nothing is black.
   */
  lookAtExo(key, distanceRadii = 2.6, phaseDeg = 35, tiltDeg = 14) {
    if (!exoSystem) return null;
    selectTarget(key, { fly: false });
    controls.stopFlight();
    const item = exoSystem.get(key);
    if (!item) return null;
    const toStar = (exoSystem.localOf(key) ? exoSunDirection(new Vector3(), exoSystem.localOf(key)) : null) ?? new Vector3().subVectors(exoSystem.position, item.position).normalize();
    const axis = new Vector3(0, 1, 0);
    const direction = toStar
      .clone()
      .applyAxisAngle(axis, (phaseDeg * Math.PI) / 180)
      .applyAxisAngle(new Vector3().crossVectors(axis, toStar).normalize(), (tiltDeg * Math.PI) / 180)
      .normalize();
    controls.distanceRadii = distanceRadii;
    controls.pitch = Math.asin(clamp(direction.y, -1, 1));
    controls.yaw = Math.atan2(direction.x, direction.z);
    controls.lookYaw = 0;
    controls.lookPitch = 0;
    controls.yawVelocity = 0;
    controls.pitchVelocity = 0;
    controls.zoomVelocity = 0;
    controls.mode = 'orbit';
    return { key, radiusKm: item.spec.radiusKm };
  },
  /**
   * Builds the invented system of star `seed` as if found that far out, for
   * checking what the generator makes. Returns the star's key and its planets.
   */
  visitInvented(seed, distancePc = 50) {
    const world = new Vector3(1, 0.3, 0.2).normalize().multiplyScalar(distancePc * PC_KM);
    const key = registerStar({ kind: 'gen', seed, absMag: 4 + (seed % 7), world });
    maybeLoadExo(key);
    return key;
  },
  /** Hangs over a body's pole, slightly off it so the view is not edge-on to the pinch. */
  lookAtPole(key, distanceRadii = 1.03, south = false, offDeg = 2) {
    selectTarget(key, { fly: false });
    controls.stopFlight();
    const orientation = surfaceOf(key)?.orientation;
    if (!orientation) return null;
    const dir = new Vector3(Math.sin((offDeg * Math.PI) / 180), south ? -1 : 1, 0).normalize().applyQuaternion(orientation);
    controls.distanceRadii = distanceRadii;
    controls.pitch = Math.asin(clamp(dir.y, -1, 1));
    controls.yaw = Math.atan2(dir.x, dir.z);
    controls.lookYaw = 0;
    controls.lookPitch = 0;
    controls.mode = 'orbit';
    return key;
  },
  /** Frames a galaxy on the face of its disc rather than edge-on to it. */
  lookAtGalaxy(key, distanceRadii = 3, tiltDeg = 0) {
    const resolved = resolveWorld(key);
    if (!resolved || resolved.kind !== 'galaxy') return null;
    selectTarget(key, { fly: false });
    controls.stopFlight();
    const n = new Vector3(resolved.normal.x, resolved.normal.y, resolved.normal.z);
    const tilt = new Vector3(0, 1, 0).cross(n);
    if (tilt.lengthSq() < 1e-12) tilt.set(1, 0, 0);
    n.applyAxisAngle(tilt.normalize(), (tiltDeg * Math.PI) / 180).normalize();
    controls.distanceRadii = distanceRadii;
    controls.pitch = Math.asin(clamp(n.y, -1, 1));
    controls.yaw = Math.atan2(n.x, n.z);
    controls.lookYaw = 0;
    controls.lookPitch = 0;
    controls.yawVelocity = 0;
    controls.pitchVelocity = 0;
    controls.zoomVelocity = 0;
    controls.mode = 'orbit';
    return { key, radiusKm: resolved.radius };
  },
  /** Frames a hole the way lookAtCraft frames a spacecraft: near its disk plane. */
  lookAtBlackHole(key, distanceRadii = 95) {
    const hole = blackHoles.get(key.startsWith('bh:') ? key : `bh:${key}`);
    if (!hole) return null;
    selectTarget(key.startsWith('bh:') ? key : `bh:${key}`, { fly: false });
    controls.stopFlight();
    const dir = hole.viewDirection(new Vector3());
    controls.distanceRadii = distanceRadii;
    controls.pitch = Math.asin(clamp(dir.y, -1, 1));
    controls.yaw = Math.atan2(dir.x, dir.z);
    controls.lookYaw = 0;
    controls.lookPitch = 0;
    controls.yawVelocity = 0;
    controls.pitchVelocity = 0;
    controls.zoomVelocity = 0;
    controls.mode = 'orbit';
    return { rsKm: hole.rs, distanceKm: hole.rs * distanceRadii };
  },
  rideCraft(key) {
    if (key === null || key === false) {
      setRiding(null);
      return false;
    }
    return setRiding(craftKeyOf(key) ?? key);
  },
  setRate(rate) {
    state.timeRate = rate;
    state.playing = rate !== 0;
  },
  /** A click at canvas CSS coordinates, as the pointer gives it; returns the new target. */
  click(x, y) {
    controls.onClick(x, y);
    return state.target;
  },
  /** Goes there the way pressing a destination does, framing and all. */
  travel(key, { duration = 3200 } = {}) {
    selectTarget(key, { fly: true, duration });
    return state.target;
  },
  target(key, distanceRadii = 3.2, { yaw, pitch, lookYaw, lookPitch } = {}) {
    selectTarget(key);
    controls.distanceRadii = distanceRadii;
    if (yaw !== undefined) controls.yaw = yaw;
    if (pitch !== undefined) controls.pitch = pitch;
    controls.lookYaw = lookYaw ?? 0;
    controls.lookPitch = lookPitch ?? 0;
    controls.yawVelocity = 0;
    controls.pitchVelocity = 0;
    controls.zoomVelocity = 0;
  },
  viewFromEarth(enabled) {
    if (enabled === false) {
      setViewFromEarth(false);
      return false;
    }
    setViewFromEarth(true);
    return true;
  },
  /**
   * Stands just above a world at a chosen sun elevation, looking where the
   * light is.
   *
   * Framing a sunrise by orbit angle is guesswork: the phase angle that puts the
   * sun on the horizon depends on how high you are, and the heading that faces
   * it depends on where round the body you ended up. Both are asked for here in
   * the terms that actually matter — how far the sun is above the horizon, and
   * how far off the sun the camera is looking — and worked out from the geometry
   * for whatever world and star are involved. That makes the same call frame the
   * same moment of sunset on Earth, on Titan, or on a planet orbiting another
   * star.
   *
   * @param {string} key body to stand on
   * @param {object} [options]
   * @param {number} [options.sunElevationDeg] sun's height above the horizon; 0
   *   is sunset, negative is twilight
   * @param {number} [options.altitudeKm] height above the reference surface
   * @param {number} [options.azimuthDeg] heading away from the sun's bearing
   * @param {number} [options.viewElevationDeg] where the view sits relative to
   *   the horizon, so the horizon can be placed up or down the frame
   * @param {number} [options.rollDeg] which of the two level-horizon standing
   *   points to use: 0 or 180
   * @param {number} [options.fov]
   */
  standAt(key, options = {}) {
    const {
      sunElevationDeg = 0,
      altitudeKm = 2,
      azimuthDeg = 0,
      viewElevationDeg = 0,
      rollDeg = 0,
      fov,
    } = options;

    setViewFromEarth(false);
    setRiding(null);
    selectTarget(key, { fly: false });
    controls.stopFlight();
    universe.update(state.date);

    // A world in this solar system is placed by the ephemeris and lit by the
    // sun; one in another system is placed by its own model and lit by its own
    // host. Everything after this only needs the three vectors.
    const exo = exoSystem?.get(key);
    let body;
    let star;
    let radiusKm;
    let starKey;
    if (exo) {
      exoSystem.place(state.date, controls.worldPosition);
      body = exo.position ?? exo.world;
      star = exoSystem.position;
      radiusKm = exo.spec.radiusKm;
      starKey = exoSystem.key;
    } else {
      const entry = universe.get(key);
      if (!entry) return null;
      body = entry.position;
      star = universe.get('sun').position;
      radiusKm = resolveWorld(key)?.radiusKm ?? entry.spec?.radiusKm;
      starKey = 'sun';
    }
    if (!radiusKm) return null;

    const toStar = new Vector3().subVectors(star, body).normalize();
    // Turning the sub-stellar point along a great circle towards a reference
    // pole puts the camera exactly this far round from noon, so the sun really
    // does end up at the elevation asked for rather than near it.
    const pole = new Vector3(0, 1, 0);
    if (Math.abs(pole.dot(toStar)) > 0.98) pole.set(1, 0, 0);
    const swing = new Vector3().crossVectors(toStar, pole).normalize();
    const standingPoint = (roll) =>
      toStar
        .clone()
        .applyAxisAngle(swing, ((90 - sunElevationDeg) * Math.PI) / 180)
        .applyAxisAngle(toStar, (roll * Math.PI) / 180)
        .normalize();

    // Every point on this circle sees the sun at the same height, but only the
    // two where the star, the standing point and the reference pole line up put
    // the sun's bearing along the frame's vertical: the controls take their
    // horizon from the orbit yaw, so anywhere else the horizon comes out tilted
    // by however far the view has to turn. Which of the two, and what the ground
    // under it looks like, is left to the caller — the time of day moves the
    // terrain beneath the terminator without disturbing the framing.
    const surface = exo ? exo.planet : planets.get(key);
    const orientation = exo ? null : universe.get(key)?.orientation;
    const heightAt = (dirs) => {
      if (!surface) return dirs.map(() => 0);
      const probes = dirs.map((d) => {
        const p = d.clone();
        if (orientation) p.applyQuaternion(tmpQuaternionInverse(orientation));
        return p;
      });
      const out = surface.groundHeightsKm(renderer, probes);
      return dirs.map((_, i) =>
        Number.isFinite(out[i]) && Math.abs(out[i]) < radiusKm * 0.25 ? out[i] : 0,
      );
    };

    const roll = rollDeg;
    const dir = standingPoint(roll);

    // Reported, not acted on. The height function describes the seabed rather
    // than the surface that gets drawn over it, so on a world whose relief is
    // procedural it is not the number to raise a camera by — but it is still
    // worth knowing when a site turns out to be a summit.
    const seaLevelKm = surface?.material?.uniforms?.uSeaLevelKm?.value ?? 0;
    const groundKm = heightAt([dir])[0];

    controls.targetKey = key;
    controls.distanceRadii = 1 + altitudeKm / radiusKm;
    controls.pitch = Math.asin(clamp(dir.y, -1, 1));
    controls.yaw = Math.atan2(dir.x, dir.z);
    controls.autoCenter = false;
    controls.mode = 'orbit';
    controls.yawVelocity = 0;
    controls.pitchVelocity = 0;
    controls.zoomVelocity = 0;
    if (fov !== undefined) controls.fov = fov;

    // Rebuild the basis the controls will use, so the look offsets can be
    // solved for rather than guessed at. Looking at the body centre from just
    // above it is looking straight down, and both offsets are measured from
    // there.
    const eye = new Vector3()
      .copy(body)
      .addScaledVector(dir, controls.distanceRadii * radiusKm);
    const forward = dir.clone().negate();
    const right = new Vector3(-Math.cos(controls.yaw), 0, Math.sin(controls.yaw));
    right.addScaledVector(forward, -right.dot(forward));
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    right.normalize();
    const up = new Vector3().crossVectors(forward, right).normalize();

    const toStarLocal = new Vector3().subVectors(star, eye).normalize();
    const bearing = toStarLocal.clone().addScaledVector(dir, -toStarLocal.dot(dir));
    if (bearing.lengthSq() < 1e-8) bearing.copy(right);
    bearing.normalize().applyAxisAngle(dir, (azimuthDeg * Math.PI) / 180);
    const elev = (viewElevationDeg * Math.PI) / 180;
    const want = bearing.multiplyScalar(Math.cos(elev)).addScaledVector(dir, Math.sin(elev));

    // The controls yaw about their up axis and then pitch about the yawed right
    // axis, so in the basis above the wanted direction is
    // (sin y cos p, -sin p, cos y cos p) and both angles read straight off.
    controls.lookYaw = Math.atan2(want.dot(right), want.dot(forward));
    controls.lookPitch = Math.asin(clamp(-want.dot(up), -1, 1));

    return {
      altitudeKm,
      groundKm,
      seaLevelKm,
      rollDeg: roll,
      sunElevationDeg,
      radiusKm,
      star: starKey,
      lookYaw: controls.lookYaw,
      lookPitch: controls.lookPitch,
    };
  },
  lookFromSun(key, distanceRadii = 3, phaseDeg = 40, tiltDeg = 18) {
    setViewFromEarth(false);
    while (state.uniformOverrides.length) {
      const { key: body, name, previous } = state.uniformOverrides.pop();
      applyUniformOverride(planets.get(body)?.material.uniforms[name], previous);
    }
    selectTarget(key);
    universe.update(state.date);
    const home = universe.get(key);
    const body = home ? home.position : resolveWorld(key).position;
    const star = home ? universe.get('sun').position : exoSunWorld(key);
    const local=home?null:exoSystem?.localOf(key);
    const toSun = local ? exoSunDirection(new Vector3(), local) : new Vector3().subVectors(star, body).normalize();
    if(toSun.lengthSq()<.001)toSun.set(0,0,1);
    const axis = new Vector3(0, 1, 0);
    const direction = toSun
      .clone()
      .applyAxisAngle(axis, (phaseDeg * Math.PI) / 180)
      .applyAxisAngle(new Vector3().crossVectors(axis, toSun).normalize(), (tiltDeg * Math.PI) / 180)
      .normalize();

    controls.targetKey = key;
    controls.distanceRadii = distanceRadii;
    controls.pitch = Math.asin(clamp(direction.y, -1, 1));
    controls.yaw = Math.atan2(direction.x, direction.z);
    controls.lookYaw = 0;
    controls.lookPitch = 0;
    controls.yawVelocity = 0;
    controls.pitchVelocity = 0;
    return { yaw: controls.yaw, pitch: controls.pitch };
  },
  async loadDetail(key) {
    upgraded.add(key);
    await textures.ensureNear(key);
    const planet = planets.get(key);
    const colour = textures.best(key, 'colour');
    if (key === 'sun') {
      if (colour) sun.setMap(colour.texture);
    } else if (planet) {
      if (colour) planet.setColourMap(colour.texture);
      const dem = textures.best(key, 'dem');
      if (dem) planet.setDemMap(dem.texture, dem.info);
      const night = textures.best(key, 'night');
      if (night) planet.setNightMap(night.texture);
    }
    return true;
  },
  setExposure(value) {
    state.exposure = value;
  },
  setBloom(enabled) {
    state.bloom = enabled;
    bloomPass.enabled = enabled;
  },
  /** For checks that compare renders of the same surface tessellated differently. */
  setAntialias(enabled) {
    smoothEdges = enabled;
    temporalAllowed = enabled;
    useTemporal(false);
    resize();
  },
  /** For checks that compare building the picture over frames with drawing it whole. */
  setTemporal(enabled) {
    temporalAllowed = enabled;
  },
  get temporal() { return temporalOn; },
  /** Screenshot scripts hide the interface rather than crop around it. */
  setUiVisible(visible) {
    testWorldGuide.style.display = visible ? "" : "none";
    ui.setImmersive(!visible, true);
    return true;
  },
  /**
   * Toggle one layer, by the same keys the Display panel uses.
   *
   * Here so a test can isolate what it is measuring. Asking how large a galaxy
   * renders is unanswerable against a full star field: stars are scattered over
   * the whole frame and above any threshold that would catch the disc, so the
   * bounding box of everything lit is always the entire viewport.
   */
  setView,
  /**
   * The size, colour and brightness derived for a star, or null if the key is
   * not one.
   *
   * A star's disc can come out the wrong colour either because the colour was
   * derived wrongly or because something downstream washed it out, and on
   * screen those look the same. This reports what the shader was handed, so the
   * two can be told apart.
   */
  starProfileFor(key) {
    const resolved = resolveWorld(key);
    if (resolved?.kind !== 'star') return null;
    const profile = resolved.profile ?? starProfile(resolved.dest);
    return {
      teff: profile.teff,
      radiusSol: profile.radiusSol,
      colour: [...profile.colour],
      intensity: profile.intensity,
    };
  },
  /**
   * Current value of a surface uniform, or null if the body does not have one.
   *
   * The distinction matters when a terrain term appears to do nothing: a uniform
   * that is zero, a uniform being swamped by another term, and a uniform whose
   * name never existed on the material all look the same on screen.
   */
  probeUniform(key, name) {
    const uniform = surfaceOf(key)?.planet?.material.uniforms[name];
    if (!uniform) return null;
    return uniform.value;
  },
  setUniform(key, name, value) {
    const uniform = surfaceOf(key)?.planet?.material.uniforms[name];
    if (!uniform) return false;
    // Vector and colour uniforms are written in place by the frame loop, which
    // holds no reference to this override and cannot know to leave it alone. An
    // override that handed over its own object would therefore be quietly
    // overwritten a frame later — the sun direction rewritten, an occulter's
    // radius zeroed — and appear to have had no effect at all. So the override
    // keeps a private copy and the loop below writes that copy back in.
    const snapshot = value?.clone?.() ?? value;
    state.uniformOverrides.push({
      key,
      name,
      value: snapshot,
      previous: uniform.value?.clone?.() ?? uniform.value,
    });
    applyUniformOverride(uniform, snapshot);
    return true;
  },
  /** GPU milliseconds one frame costs, free of the display's own ticks. */
  renderCost(frames = 8) {
    const gl = renderer.getContext();
    const pixel = new Uint8Array(4);
    const flush = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    renderFrame();
    flush();
    const begun = performance.now();
    for (let i = 0; i < frames; i++) renderFrame();
    flush();
    return (performance.now() - begun) / frames;
  },
  setPass(name, enabled) {
    const pass = { sky: skyPass, bloom: bloomPass, dither: dither.pass }[name];
    if (!pass) return false;
    pass.enabled = enabled;
    return true;
  },
  quality,
  setQuality(preset) {
    quality.setPreset(preset);
    ui?.syncDisplay?.();
    return quality.settings.preset;
  },
  pick,
  pickAt,
  selectTarget,
  resolveWorld,
  beginWalk,
  orbitNearest,
  /**
   * What the system panel would be given at `key`.
   *
   * On the surface because the panel's contents are now worked out for stars,
   * galaxies and black holes as well as for moons, and a check that reads the
   * rendered panel can only see the forty rows it draws and none of the keys
   * behind them — which is exactly where a system of names that resolve to
   * nothing would hide. See membersOf.
   */
  systemMembers(key) {
    return satellitesOf(key).map((member) => ({
      key: member.key,
      name: member.name,
      radiusKm: member.radiusKm,
      note: member.note ?? null,
    }));
  },
  stats() {
    return {
      target: state.target,
      altitudeKm: controls.altitudeKm,
      distanceRadii: controls.distanceRadii,
      groundKm: cameraGround.key === state.target ? cameraGround.km : null,
      patches: patchTotal,
      craterOctaves: planets.get(state.target)?.material.uniforms.uCraterOctaves.value ?? 0,
      demWidth: planets.get(state.target)?.demWidth ?? 0,
      hasDem: planets.get(state.target)?.material.uniforms.uHasDem.value ?? 0,
      hasNormal: planets.get(state.target)?.material.uniforms.uHasNormal.value ?? 0,
      reliefKm: planets.get(state.target)?.material.uniforms.uDemMap.value?.userData?.reliefKm ?? null,
      fps: smoothedFps,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      quality: quality.level,
      renderScale: quality.renderScale,
      preset: quality.settings.preset,
      // The device profile is reported because it is otherwise invisible: it
      // decides shader loop bounds and buffer sizes before the first frame, so
      // by the time anything is measurable the evidence of it is gone.
      renderedFrames, renderFocused,
      collisionBlockedSteps: walkSupport?.blockedSteps ?? 0,
      deviceClass: platform.deviceClass,
      shell: platform.shell,
      targetFps: quality.settings.targetFps,
      maxRenderScale: quality.settings.maxRenderScale,
    };
  },
};

selectTarget(state.target);
ui.applyViewPrefs();
resize();
ui.syncCamera();
// Faded rather than removed, so the first frame is not a hard cut from the
// loading cover to the scene.
$('loading').classList.add('is-done');
setTimeout(() => {
  $('loading').hidden = true;
  // There is somewhere to go now, so the start screen can offer to take them.
  // Handed the app's own surface so it can frame a subject and turn round it
  // instead of showing a still of one.
  home.ready(window.cosminova);
  /*
   * Only after the cover has gone, and only on a first visit — and on the web,
   * not until the start screen has been dismissed. Raising the card behind it
   * meant a first-time visitor tapped to start and arrived to find a dialog
   * already open over the view they had just asked to see. Without a start
   * screen this resolves immediately and the timing is what it always was.
   */
  home.whenStarted.then(() => { ui.showIntroIfNew?.(); explore.start(); });
}, 400);
requestAnimationFrame(frame);

// The million Gaia stars are nine megabytes and a few hundred milliseconds of
// decoding, which the first view does not need: from Earth they are all past
// the naked-eye limit. So they come in once the scene is up. A phone keeps the
// brightest half; the file is sorted brightest first.
setTimeout(async () => {
  const catalog = await loadGaiaCatalog(`${(import.meta.env.BASE_URL ?? '/').replace(/\/$/, '')}/data`);
  if (!catalog) return;
  const t0 = performance.now();
  gaia = new GaiaField(catalog, {
    colorLookup,
    starMaterial: deepField.starMaterial,
    limit: platform.deviceClass === 'phone' ? 500000 : platform.deviceClass === 'tablet' ? 800000 : undefined,
  });
  gaia.points.visible = deepField.showStars;
  scene.add(gaia.points);
  window.cosminova.gaiaDecodeMs = performance.now() - t0;
}, 2500);
