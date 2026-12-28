import { DataTexture, LinearFilter, Quaternion, RGBAFormat, SRGBColorSpace, Vector3 } from 'three';
import { describePlanet, hashName, rng as seeded } from './classify.js';
import { worldLook } from './surface-patterns.js';
import { exoAppearance, exoCharacter, naturalPalette } from './exo-appearance.js';
import { inventGeology } from './geology.js';
import { createRings } from './rings.js';
import { proceduralCraft } from './craft-missions.js';
import { Planet } from './planet.js';
import { fillOut } from './fuller-systems.js';
import { exoOrbit, moonOrbit, orbitOffset } from './kepler.js';
import { bodyFor, describeSun, starBody } from './compact.js';
import { AU_KM, equatorialToEcliptic, SOLAR_RADIUS_KM } from './units.js';
import { equatorialToVector } from '../astro.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const IDENTITY = new Quaternion();
const TILT_AXIS = new Vector3();
const tmpMiddle = new Vector3();

/**
 * The key a planet or moon of another star is known by, everywhere.
 *
 * Exported because space.js registers the same bodies as destinations and used
 * to spell this out again inline. Two copies of a key format is one copy too
 * many: a row in the destination list whose key does not match the spec key the
 * scene builds resolves to nothing, and the failure is a search result that
 * cannot be travelled to rather than an error.
 */
export function exoKey(name) {
  return `exo:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

function teffToBv(teff) {
  if (!teff) return 0.65;
  return Math.max(-0.3, Math.min(2.0, (5601 / teff) - 0.47));
}

function paletteArrays(described) {
  const p = described.palette;
  if (!p) return null;
  if (Array.isArray(p)) return p;
  return [p.desert ?? p.upland, p.lowland ?? p.rock, p.beach ?? p.shelf, p.snow ?? [0.9, 0.9, 0.92]];
}

/**
 * The relief a rocky world without a measured elevation map is given, as a
 * fraction of its radius. Mirrors the default in Planet's uMacroRelief, and is
 * here because the waterline has to be placed inside that range: a sea level
 * set independently of the terrain is either a puddle or a drowned planet.
 */
const MACRO_RELIEF = 0.004;

/** What the inspector shows of an invented or catalogue world beyond its orbit. */
function detailsOf(described) {
  return {
    temperatureK: described.temperatureK,
    life: described.life,
    lifeNote: described.lifeNote,
    air: described.air,
    oceanKind: described.oceanKind,
    volatiles: described.volatiles,
    bulk: described.bulk,
  };
}

/**
 * How thick the drawn air is, from the surface pressure: a Martian wisp, an
 * Earth, or a Venusian ocean of gas that hides the ground.
 */
function airDensity(pressureBar) {
  if (!pressureBar) return 1;
  return clamp(0.95 + Math.log10(pressureBar) * 0.75, 0.35, 3.2);
}

/** How much of the land living things cover, and the colour they give it. */
function lifeOnLand({ life, palette }) {
  const amount = { multicellular: 1, exotic: 1, unicellular: 0.3 }[life];
  if (!amount) return undefined;
  return { amount, tint: amount === 1 && palette?.lowland ? palette.lowland : [0.17, 0.19, 0.09] };
}

export function specFromPlanet(entry, described, hostKey) {
  const gaseous = described.gaseous;
  const character = exoCharacter(entry.name, described);
  const look = worldLook(entry.name, character.kind, described);
  const palette = naturalPalette(character.palette)
    .map((c) => (gaseous ? c : c.map((v) => v * look.scorch)));
  if (look.ice && !gaseous) palette[3] = look.ice;
  const appearance = exoAppearance(entry.name, described);
  // An artistic surface preset, not a claim about this uncharted planet.
  const gliese12b = exoKey(entry.name) === 'exo:gliese-12-b';
  const airless = described.volatiles === 'airless';
  const random = seeded(hashName(`${entry.name}:geo`));
  // A starting guess only. The waterline that actually floods the fraction the
  // volatile class asked for depends on the shape of this world's own height
  // distribution, which is measured off the GPU on first sight: see
  // Planet.calibrateSeaLevel.
  const oceanFraction = gaseous ? 0 : gliese12b ? 0.45 : character.oceanFraction ?? 0;
  const seaLevelKm = oceanFraction
    ? (0.30 + 0.52 * oceanFraction) * MACRO_RELIEF * described.radiusKm
    : 0;
  const stops = described.palette;
  // Gullies are cut a few to each range, whatever size the ranges are.
  // Never fewer than a few ranges round a small moon: rounded to none, the
  // gullies between them were infinitely wide and the ground had no height.
  const erosionFreq = gaseous ? 400 : Math.max(Math.round(described.radiusKm / 32 * appearance.rangeScale), 5);
  const gullies = character.gullies && (() => {
    const [perRange, depth, , sediment] = character.gullies;
    const spacingKm = described.radiusKm / (erosionFreq * perRange);
    return [erosionFreq * perRange, depth, clamp(Math.log2(spacingKm / 0.025), 0, 8), sediment];
  })();
  return {
    key: exoKey(entry.name),
    name: entry.name,
    parent: hostKey,
    radiusKm: described.radiusKm,
    rotationHours: described.rotationHours,
    tiltDeg: described.tiltDeg,
    craterFreq: gaseous ? 80 : Math.round(260 * described.craterScale),
    craterOctaves: gaseous ? 0 : Math.min(described.craterOctaves,character.kind==='cratered'?4:2),
    craterDepth: described.craterDepth,
    craterDensity: described.craterDensity * (character.craterFactor ?? 1),
    roughness: described.roughness,
    // Continents, ranges and hills, relatively taller on a small world the way
    // Mars stands higher for its size than Earth. The ridged swell under them
    // is turned down: flooded on its own it filled into round pools.
    terrain: gaseous ? 0 : clamp(0.0008 * Math.sqrt(6371 / described.radiusKm), 0.0004, 0.002) * appearance.relief,
    continentScale: appearance.continentScale,
    naturalSurface: true,
    landscapeKind: character.kind,
    exoMountains: gliese12b ? [0,1,0] : character.mountains,
    exoWeather: character.weather,
    surfacePattern: gaseous || gliese12b ? undefined : look.surfacePattern,
    molten: gaseous || gliese12b ? undefined : look.molten,
    snow: look.snow,
    // The cloud deck is a round shell, and a squashed world pokes through it.
    flattening: gliese12b || (!gaseous && character.cloudCover > 0) ? undefined : look.flattening,
    axes: gaseous || gliese12b || !airless ? undefined : look.axes,
    irregular: gaseous || gliese12b || !airless ? undefined : look.irregular,
    gullies: gliese12b ? undefined : gullies,
    dunes: gliese12b ? undefined : character.dunes,
    rivers: gliese12b ? undefined : character.rivers,
    macroRelief: gaseous ? 0 : 0.0012 * appearance.relief,
    // Worn, sharp-crested mountain ranges on top, peaks a few kilometres high
    // and ranges tens of kilometres apart, so there are valleys between them.
    erosion: gaseous ? 0 : 1.7 * (character.ruggedness ?? .2)
      * Math.min(clamp(described.radiusKm * 0.0003, 0.8, 3), described.radiusKm * 0.02),
    erosionFreq,
    rockDensity: gaseous ? 0 : gliese12b ? 0.85 : 0.5,
    groundRelief: gaseous ? 0 : 1,
    // Plants, in the colour their star would give them, or no more than a stain
    // of microbes; the same land is green from orbit and grass underfoot.
    gaseous: gaseous || undefined,
    groundLife: gaseous || airless || gliese12b ? undefined : lifeOnLand(described),
    testWorld: gliese12b,
    fixedSeaLevel: gliese12b,
    slopeRock: gliese12b ? 0.28 : undefined,
    // Mesas and stepped cliffs, strongest on dry worlds where nothing fills
    // the steps back in; benches a few hundred metres high.
    // Benched mesa country is a local landform, not a world's whole surface:
    // laid over everything it turned the land into contour lines.
    terrace: gaseous ? 0 : character.terrace ?? clamp((described.terrace ?? 0) * (oceanFraction > 0.6 ? 0.4 : 1) * 1.3 - 0.8, 0, 0.45),
    terraceKm: 0.12 + ((described.terrace ?? 0) * 13.7 % 1) * 0.5,
    // How large the surface provinces are: a world of a few continents or one
    // of many islands.
    paletteFreq: gaseous ? 1.1 + appearance.bandScale * 1.3 : described.provinceScale * appearance.continentScale,
    // Bare dust throws light straight back and looks flat; weathered ground under
    // air shades like plaster, which is what gives its hills their form.
    photometry: gaseous ? 0.1 : gliese12b ? 0.25 : airless ? 0.45 : 0.12,
    albedoBoost: 1.05,
    iceLatitude: gaseous || gliese12b ? 0 : look.caps ? Math.min(character.iceLatitude ?? 1, look.caps) : 0,
    // Warm grey basalt, weathered ochre and pale mineral dust; no violet tint.
    palette: gliese12b ? [
      [0.36, 0.31, 0.25], [0.20, 0.18, 0.155],
      [0.48, 0.42, 0.34], [0.74, 0.73, 0.69],
    ] : palette,
    // Zonal cloud instead of continents. Without it a giant is drawn with the
    // blotchy field meant for rock and reads as a mottled ball.
    banding: gaseous ? character.banding : 0,
    heatGlow: described.heatGlow,
    heatColour: described.heatColour,
    polarSmooth: gaseous ? 1 : 0,
    seaLevelKm: gliese12b ? 1.1 : seaLevelKm,
    oceanFraction,
    seaDeep: gliese12b ? [0.012,0.065,0.11] : character.sea?.deep ?? look.sea?.[0] ?? [0.065,.05,.025],
    seaShallow: gliese12b ? [0.035,0.15,0.17] : character.sea?.shallow ?? look.sea?.[1] ?? [.18,.13,.07],
    // Sun glint is what tells you at a glance that the blue is liquid.
    specular: seaLevelKm > 0 ? 0.9 : 0,
    // Gas giants carry their weather in their own palette already; this is the
    // deck over a solid surface.
    cloudCover: gaseous ? 0 : gliese12b ? 0.52 : character.cloudCover * look.cloudShare,
    // Storm cells, not continents: a handful of cycles over the whole sphere
    // gives half a dozen blobs and reads as marbling rather than weather.
    cloudFreq: gliese12b ? appearance.cloudScale : character.cloudScale ?? appearance.cloudScale,
    maxPatches: gaseous ? 1200 : 1800,
    maxLevel: gaseous ? 13 : 19,
    pixelsPerQuad: 10,
    atmosphere: gliese12b ? { height: 0.018, density: 1.0, tint: [0.35,0.55,1], skyBrightness: 2.0 } : gaseous
      ? { height: 0.012, density: .65, tint: palette[0] }
      : airless
        ? null
        // Thicker and bluer than it was. From low altitude the band of air over
        // the horizon is most of what makes a world look like somewhere you
        // could stand, and a thin one leaves the ground meeting black sky.
        : {
            height: 0.028 * clamp(0.7 + Math.log10((described.air?.pressureBar ?? 1) + 0.1) * 0.25, 0.5, 1.4),
            density: airDensity(described.air?.pressureBar),
            tint: described.hazeTint,
            // Past about ten bar the air is a Venus: one unbroken deck.
            overcast: look.shrouded ? clamp((Math.log10(described.air?.pressureBar ?? 1) - 0.8) / 0.8, 0, 1) : 0,
          },
    cloudTint: gliese12b ? undefined : look.cloudTint,
    geology: gaseous ? null : { ...inventGeology({ radiusKm: described.radiusKm, bulk: described.bulk === 'aquaria' ? 'ice' : 'rock' }, random), ...character.geology },
    details: detailsOf(described),
    classLabel: gliese12b ? "Artistic biome test world" : described.label,
    aAu: entry.aAu,
    periodDays: entry.periodDays,
    eccentricity: entry.eccentricity ?? 0,
  };
}

export function specFromMoon(entry, described, parentKey) {
  const radiusKm = Math.max(described.radiusKm, 2);
  const spec = specFromPlanet(entry, {...described, gaseous:false, radiusKm,
    oceanLevel:0, volatiles:'airless'}, parentKey);
  return {...spec, parent:parentKey, atmosphere:null, cloudCover:0,
    seaLevelKm:0, oceanFraction:0, inclinationDeg:entry.inclinationDeg,
    craterFreq:clamp(radiusKm*.12*described.craterScale,8,260),
    // Four octaves of craters at most: each is a full cell walk per pixel.
    craterOctaves:spec.landscapeKind==='cratered'?4:2,
    // Some moons are captured or shattered rubble rather than round worlds.
    irregular:radiusKm<1500&&hashAngle(`${entry.name}:shape`)<Math.PI*.5?.12+hashAngle(`${entry.name}:lumps`)/36:spec.irregular,
    maxPatches:1000,maxLevel:18,patchResolution:16,pixelsPerQuad:11};
}

function hostPosition(system) {
  if (system.world) return system.world.clone();
  const dir = equatorialToVector(system.ra, system.dec);
  equatorialToEcliptic(dir);
  dir.multiplyScalar(system.distPc * 3.0856775814913673e13);
  return dir;
}

function ringedWorld(spec, name) {
  if (spec.ringSet) return true;
  if (spec.rings === false) return false;
  const roll = hashAngle(`${name}:rings`);
  return (spec.banding && spec.aAu > 0.6 && roll < Math.PI * 1.1)
    || (!spec.banding && spec.aAu > 0.3 && roll < Math.PI * 0.16);
}

/** Gives a planet its rings. */
export function dressRings(planet, spec, name) {
  const rings = ringSystemFor(spec, hashName(`${name}:rings`));
  planet.spin.add(rings.mesh);
  planet.setRings(rings.texture, rings.innerKm, rings.outerKm);
  return rings;
}

function moonSpecOf(system, entry, planet) {
  const described = describePlanet(
    { name: entry.name, radiusEarth: entry.radiusEarth ?? 0.2, massEarth: entry.massEarth },
    { starTeff: system.teff, aAu: planet.aAu },
  );
  return specFromMoon(entry, described, planet.key);
}

/** What one world of a system looks like, without building the system. */
export function previewSpec(system, key) {
  for (const entry of system.planets ?? []) {
    const own = exoKey(entry.name) === key;
    const moon = own ? null : entry.moons?.find((m) => exoKey(m.name) === key);
    if (!own && !moon) continue;
    const aAu = entry.aAu ?? (entry.periodDays ? Math.cbrt((entry.periodDays / 365.25) ** 2 * (system.massSol || 1)) : 0.5);
    const described = describePlanet(entry, { starTeff: system.teff, aAu: entry.aAu });
    const spec = { ...specFromPlanet(entry, described, `star:${system.host}`), ...PORTRAITS[entry.name], ...entry.portrait, aAu };
    if (moon) return { spec: moonSpecOf(system, moon, spec), ringName: null };
    return { spec, ringName: ringedWorld(spec, entry.name) ? entry.name : null };
  }
  return null;
}

/**
 * Instantiates one planetary system around its host. Only one of these is
 * kept alive at a time: there are thousands of systems and each planet is a
 * full terrain renderer.
 */
export class ExoSystem {
  constructor(system) {
    this.system = system;
    this.key = `star:${system.host}`;
    /** Where the catalogue puts it. A close pair circles this point; see placeSuns. */
    this.centre = hostPosition(system);
    this.host = { local: new Vector3(), world: this.centre.clone() };
    const teff = system.teff ?? 5500;
    // Stefan-Boltzmann, in solar units, so a planet's irradiance can be quoted
    // in Earth-equivalents: an M dwarf's habitable zone sits far closer in than
    // a Sun's, and lighting the planets as if every host were the Sun blows
    // every close orbit to white.
    this.luminositySol = system.luminositySol ?? ((system.radiusSol || 1) ** 2) * ((teff / 5772) ** 4);
    this.star = bodyFor({ cls: system.starClass, teff, radiusSol: system.radiusSol || 1, massSol: system.massSol || 1, close: true, look: system.holeLook, nature: system.nature }, system.host ?? '');
    this.star.group.name = this.key;
    this.companion = companionFor(system, teff);
    if(this.companion){
      this.companion.key=`${this.key}:B`;this.companion.name=this.companion.name??(system.generated?`${system.host} B`:`${system.host} companion${this.companion.modeled ? " (modeled)" : " B"}`);
      if(this.companion.twin){this.companion.twin.key=`${this.key}:C`;this.companion.twin.name=this.companion.twin.name??(system.generated?`${system.host} C`:`${system.host} companion C`);}
    }
    const twin = this.companion?.twin;
    /** Every star of the system: the host first, `local` its offset from the host. */
    this.suns = [
      { key: this.key, name: system.host, star: this.star, teff, luminositySol: this.luminositySol, massSol: system.massSol || 1, cls: system.starClass, radiusSol: system.radiusSol || 1, local: this.host.local, world: this.host.world },
      ...[this.companion, twin].filter(Boolean),
    ];
    const [a, b, c] = this.suns;
    // What a planet can circle: one star, the middle of a pair, or the middle
    // of everything. Each entry's `local` is refilled by `place`.
    const centre = (key, stars) => ({ key, stars, local: new Vector3() });
    this.centres = {
      A: centre(this.key, [a]),
      B: b && centre(b.key, [b]),
      C: c && centre(c.key, [c]),
      AB: b && centre(this.key, [a, b]),
      BC: c && centre(b.key, [b, c]),
      all: centre(this.key, this.suns),
    };
    fillOut(system, this.companion);
    this.planets = [];
    this.moons = [];
    for (const entry of system.planets) {
      if (!entry.aAu && !entry.periodDays) continue;
      const described = describePlanet(entry, { starTeff: system.teff, aAu: entry.aAu });
      const centre = this.centres[entry.orbits] ?? (this.companion?.close ? this.centres.AB : this.centres.A);
      const spec = { ...specFromPlanet(entry, described, centre.key), ...PORTRAITS[entry.name], ...entry.portrait };
      if (!spec.aAu) {
        spec.aAu = entry.periodDays ? Math.cbrt((entry.periodDays / 365.25) ** 2 * (system.massSol || 1)) : 0.5;
      }
      spec.orbitKm = spec.aAu * AU_KM;
      spec.orbitDays = entry.periodDays || 365 * Math.pow(spec.aAu, 1.5);
      // Round a close pair, a planet can only survive well outside the pair
      // itself, the way Kepler-16b circles both its suns.
      if (!entry.orbits && this.companion?.close && spec.orbitKm < this.companion.separationKm * 3.5) {
        spec.orbitKm = this.companion.separationKm * (3.5 + hashAngle(`${entry.name}:cb`) * 0.3);
        spec.aAu = spec.orbitKm / AU_KM;
        spec.orbitDays = 365.25 * Math.sqrt(spec.aAu ** 3 / Math.max((system.massSol || 1) + this.companion.massSol, 0.1));
      }
      const planet = new Planet(spec);
      const item = { spec, planet, centre, angle0: hashAngle(entry.name), moons: [], modeled: Boolean(entry.modeled) };
      // Giants out past where ice survives; a hot Jupiter's would have boiled off.
      // A rocky world keeps one now and then too, from a moon torn apart.
      const ringed = ringedWorld(spec, entry.name);
      // An axial tilt, so the star climbs above the equator through the year.
      // Untilted, rings in the equator would be lit edge-on forever, and black.
      const tilt = (ringed ? 0.22 + hashAngle(`${entry.name}:tilt`) / 14 : hashAngle(`${entry.name}:tilt`) / 18)
        * (hashAngle(`${entry.name}:tilt-sign`) < Math.PI ? 1 : -1);
      planet.spin.quaternion.setFromAxisAngle(TILT_AXIS.set(Math.cos(item.angle0), 0, Math.sin(item.angle0)), tilt);
      if (ringed) {
        item.rings = dressRings(planet, spec, entry.name);
      }
      this.planets.push(item);
      for (const moonEntry of entry.moons ?? []) {
        const moonSpec = moonSpecOf(system, moonEntry, spec);
        moonSpec.orbitKm = (moonEntry.aAu || 0.002) * AU_KM;
        moonSpec.orbitDays = moonEntry.periodDays || 3 + hashAngle(moonEntry.name);
        const moon = new Planet(moonSpec);
        item.moons.push({ spec: moonSpec, planet: moon, planetItem: item, share: massShare(moonSpec.radiusKm, spec.radiusKm), angle0: hashAngle(moonEntry.name) });
        this.moons.push(item.moons[item.moons.length - 1]);
      }
    }
  }

  /**
   * Positions every body for a date.
   *
   * Each body keeps `local`, its offset from the host star, as well as `world`.
   * The world position is the host's plus that offset, and ten megaparsecs out
   * a double is spaced 65,000 kilometres apart, so the sum rounds a planet's
   * orbit to that grid and anything drawn from it shakes as the camera moves.
   * The local offsets stay exact; see `localOf`.
   */
  place(date, cameraWorld) {
    const days = date.getTime() / 86400000;
    const host = this.centre;
    this.placeSuns(days);
    for (const sun of this.suns) sun.world.copy(host).add(sun.local);
    this.star.group.position.copy(this.host.world).sub(cameraWorld);
    for (const item of this.planets) {
      const angle = item.angle0 + (days / item.spec.orbitDays) * Math.PI * 2;
      item.local = item.local || new Vector3();
      orbitOffset(item.local, exoOrbit(item.spec), angle).add(item.centre.local);
      item.world = item.world || new Vector3();
      for (const moon of item.moons) {
        const ma = moon.angle0 + (days / moon.spec.orbitDays) * Math.PI * 2;
        moon.local = moon.local || new Vector3();
        orbitOffset(moon.local, moonOrbit(moon.spec), ma);
        // A moon of any size swings its planet about the point between them.
        if (moon.share > 0.002) item.local.addScaledVector(moon.local, -moon.share);
      }
      item.world.copy(host).add(item.local);
      item.planet.group.position.copy(item.world).sub(cameraWorld);
      for (const moon of item.moons) {
        moon.local.add(item.local);
        moon.world = moon.world || new Vector3();
        moon.world.copy(host).add(moon.local);
        moon.planet.group.position.copy(moon.world).sub(cameraWorld);
      }
    }
  }

  /**
   * Every star about the point they share, and the point each set of planets
   * circles. Worked out round the host first and then moved over, so that what
   * stays still is the barycentre of the stars that are close enough together
   * for it to matter; a companion thousands of AU off leaves the host be.
   */
  placeSuns(days) {
    const b = this.companion;
    if (!b) return;
    this.host.local.set(0, 0, 0);
    const c = b.twin;
    const ring = (out, star, km = star.separationKm) => {
      const angle = star.phase + (days / star.periodDays) * Math.PI * 2;
      return out.set(km * Math.cos(angle), km * Math.sin(angle) * Math.sin(star.incl), km * Math.sin(angle) * Math.cos(star.incl));
    };
    ring(b.local, b);
    if (c?.about === 'B') {
      // The far pair round its own middle, which is what circles the host.
      const share = c.massSol / (b.massSol + c.massSol);
      const middle = tmpMiddle.copy(b.local);
      ring(c.local, c);
      b.local.addScaledVector(c.local, -share);
      c.local.multiplyScalar(1 - share).add(middle);
    } else if (c) {
      const share = b.massSol / ((this.system.massSol || 1) + b.massSol);
      ring(c.local, c).addScaledVector(b.local, share);
    }
    for (const at of Object.values(this.centres)) {
      if (!at) continue;
      const mass = at.stars.reduce((t, s) => t + s.massSol, 0);
      at.local.set(0, 0, 0);
      for (const sun of at.stars) at.local.addScaledVector(sun.local, sun.massSol / mass);
    }
    const widest = Math.max(b.separationKm, c?.separationKm ?? 0);
    const still = widest < 500 * AU_KM ? this.centres.all : b.separationKm < 500 * AU_KM ? this.centres.AB : null;
    if (!still) return;
    const shift = tmpMiddle.copy(still.local);
    for (const sun of this.suns) sun.local.sub(shift);
    for (const at of Object.values(this.centres)) at?.local.sub(shift);
  }

  /** Where the host star is now, km. */
  get position() { return this.host.world; }

  /**
   * The points two or more bodies circle that lie in open space, outside all of
   * them: between the suns, and between a world and a moon that is nearly its
   * equal. `reachKm` is how far apart the bodies are.
   */
  barycentres() {
    if (!this.points) {
      const { AB, BC, all } = this.centres;
      const [, b, c] = this.suns;
      const between = [];
      if (b && c) {
        between.push(b.separationKm < c.separationKm || c.about === 'AB' ? [AB, b.separationKm] : [BC, c.separationKm]);
        between.push([all, Math.max(b.separationKm, c.separationKm)]);
      } else if (b) between.push([all, b.separationKm]);
      this.points = between.map(([at, reachKm], i) => ({
        key: `${this.key}:bary${i || ''}`, name: 'Barycenter', local: at.local, world: new Vector3(), reachKm, stars: at.stars,
      }));
      for (const item of this.planets) {
        for (const moon of item.moons) {
          if (moon.share * moon.spec.orbitKm < item.spec.radiusKm) continue;
          this.points.push({
            key: `${this.key}:bary:${moon.spec.key}`, name: 'Barycenter', local: new Vector3(), world: new Vector3(),
            reachKm: moon.spec.orbitKm, stars: [], item, moon,
          });
        }
      }
    }
    for (const point of this.points) {
      if (point.moon) point.local.copy(point.item.local).lerp(point.moon.local, point.moon.share);
      point.world.copy(this.centre).add(point.local);
    }
    return this.points;
  }

  /** The star that lights a place most, and all the starlight there in Earths' sunlight. */
  lightAt(local) {
    let best = this.suns[0];
    let most = -1;
    let flux = 0;
    for (const sun of this.suns) {
      const f = sun.luminositySol * AU_KM ** 2 / Math.max(local.distanceToSquared(sun.local), 1);
      flux += f;
      if (f > most) {
        most = f;
        best = sun;
      }
    }
    return { sun: best, flux };
  }

  /** A body's exact offset from the host star, or null if it is not one of this system's. */
  localOf(key) {
    for (const sun of this.suns) if (sun.key === key) return sun.local;
    if (key.startsWith(`${this.key}:bary`)) return this.barycentres().find((b) => b.key === key)?.local ?? null;
    for (const item of this.planets) if (item.spec.key === key) return item.local ?? null;
    for (const moon of this.moons) if (moon.spec.key === key) return moon.local ?? null;
    return null;
  }

  /**
   * The same body lookup the Universe offers, so anything that positions itself
   * against a body — spacecraft, for one — works here without knowing whether
   * it is in the Solar System or eleven parsecs away.
   *
   * Only valid once `place` has run for the current date.
   */
  get(key) {
    for (const c of [this.companion, this.companion?.twin]) {
      if (c?.key !== key) continue;
      return { key, position: c.world, orientation: IDENTITY, star: c.star, spec: { ...c.star.spec, key, name: c.name, parent: this.key, radiusKm: c.star.radius } };
    }
    if (key === this.key) {
      return {
        key,
        position: this.position,
        orientation: IDENTITY,
        spec: { name: this.system.host, radiusKm: this.star.radius },
      };
    }
    for (const item of this.planets) {
      if (item.spec.key === key && item.world) {
        return { key, position: item.world, orientation: item.planet.spin.quaternion, spec: item.spec, planet: item.planet };
      }
    }
    for (const moon of this.moons) {
      if (moon.spec.key === key && moon.world) {
        return { key, position: moon.world, orientation: moon.planet.spin.quaternion, spec: moon.spec, planet: moon.planet };
      }
    }
    return undefined;
  }

  /** The invented hardware around this system. See proceduralCraft. */
  craftSpecs() {
    if (this.system.film) return [];
    return proceduralCraft({
      host: this.system.host,
      bodies: [
        ...this.planets.map((item) => ({
          key: item.spec.key,
          name: item.spec.name,
          radiusKm: item.spec.radiusKm,
          gaseous: !!item.spec.atmosphere && item.spec.craterOctaves === 0,
        })),
        ...this.moons.map((moon) => ({
          key: moon.spec.key,
          name: moon.spec.name,
          radiusKm: moon.spec.radiusKm,
          gaseous: false,
        })),
      ],
    });
  }

  dispose() {
    for (const sun of this.suns) sun.star.group.removeFromParent();
    for (const item of this.planets) {
      item.planet.skyRadianceCache?.dispose();
      item.planet.patchHeights?.dispose();
      item.planet.surfaceScatter?.dispose();
      item.planet.cloudVolume?.geometry.dispose();
      item.planet.cloudVolume?.material.dispose();
      item.planet.group.removeFromParent();
      for (const moon of item.moons) moon.planet.group.removeFromParent();
      if (item.rings) {
        item.rings.mesh.geometry.dispose();
        item.rings.material.dispose();
        item.rings.texture.dispose();
      }
    }
  }
}

/**
 * The other stars of a system. Invented ones were planned together with their
 * planets; catalogue systems keep the stars they are known to have, and one
 * only recorded as double gets a modelled partner far beyond its planets.
 */
function companionFor(system, teff) {
  const known=knownCompanion(system);
  if(known)return known;
  if (system.generated) return plannedCompanion(system);
  if(!(system.starCount>1))return null;
  const random = seeded(hashName(`${system.host}:companion`));
  const close = false;
  const whiteDwarf = random() < 0.12;
  const radiusA = system.radiusSol || 1;
  const teffB = whiteDwarf ? 9000 + random() * 16000 : clamp(teff * (0.5 + random() * 0.6), 2700, 32000);
  const radiusSol = whiteDwarf ? 0.012 : clamp(Math.min(radiusA, 2) * (0.35 + random() * 0.75), 0.12, 6);
  const massSol = whiteDwarf ? 0.6 : radiusSol ** 1.25;
  const widest = Math.max(0, ...system.planets.map((p) => p.aAu ?? 0));
  const separationAu = close
    ? Math.max(0.04 + random() * 0.18, (radiusA + radiusSol) * 0.00465047 * 4)
    : Math.max(25 + random() * 250, widest * 4);
  const separationKm = separationAu * AU_KM;
  const star = starBody(teffB, radiusSol, `${system.host}:B`);
  star.group.name = `star:${system.host}:B`;
  const luminositySol = radiusSol ** 2 * (teffB / 5772) ** 4;
  const info = {
    close,
    modeled: true,
    whiteDwarf,
    teff: teffB,
    radiusSol,
    massSol,
    separationAu,
    periodDays: 365.25 * Math.sqrt(separationAu ** 3 / Math.max((system.massSol || 1) + massSol, 0.1)),
  };
  // For the inspector, which only sees the system's data.
  system.companionInfo = info;
  return {
    ...info,
    star,
    separationKm,
    luminositySol,
    phase: random() * Math.PI * 2,
    incl: (random() - 0.5) * (close ? 0.1 : 0.8),
    local: new Vector3(),
    world: new Vector3(),
  };
}

/** The stars an invented system was given along with its planets; see `multiplicity`. */
function plannedCompanion(system) {
  const plan = system.multiple;
  if (!plan) return null;
  const random = seeded(hashName(`${system.host}:companion`));
  const massA = system.massSol || 1;
  const build = (star, tag, aroundSol) => ({
    close: Boolean(star.close),
    whiteDwarf: star.cls === 'white-dwarf',
    cls: star.cls,
    teff: star.teff,
    radiusSol: star.radiusSol,
    massSol: star.massSol,
    separationAu: star.separationAu,
    separationKm: star.separationAu * AU_KM,
    periodDays: 365.25 * Math.sqrt(star.separationAu ** 3 / Math.max(aroundSol + star.massSol, 0.1)),
    luminositySol: star.lumSol,
    star: bodyFor(star, `${system.host}:${tag}`),
    phase: random() * Math.PI * 2,
    // Near the plane the planets keep, so none of them is stirred up.
    incl: (random() - 0.5) * 0.12,
    about: star.about,
    local: new Vector3(),
    world: new Vector3(),
  });
  const { companion: b, twin: c } = plan;
  const companion = build(b, 'B', massA + (c?.about === 'B' ? c.massSol : 0));
  companion.star.group.name = `star:${system.host}:B`;
  if (c) companion.twin = build(c, 'C', c.about === 'B' ? b.massSol : massA + b.massSol);
  system.companionInfo = companion;
  return companion;
}

/**
 * Stars a catalogue system is known to have beyond the one its planets
 * circle. The archive lists planets by host, so a host that is one star of a
 * triple comes without the other two; these are put back from the literature.
 * `twin` is the second star of a distant pair, drawn beside the first.
 */
const KNOWN_COMPANIONS = {
  // The two nearest white dwarfs, each round a star bright enough to hide it.
  Sirius: { name: 'Sirius B', cls: 'white-dwarf', teff: 25000, radiusSol: 0.0084, massSol: 1.018, separationAu: 19.8 },
  Procyon: { name: 'Procyon B', cls: 'white-dwarf', teff: 7740, radiusSol: 0.0123, massSol: 0.59, separationAu: 15 },
  // The only double pulsar known, and the pair that first showed orbits shrinking.
  'PSR J0737\u22123039 A': { name: 'PSR J0737\u22123039 B', cls: 'neutron-star', teff: 3e4, radiusSol: 1.7e-5, massSol: 1.249, separationAu: 0.00587 },
  'PSR B1913+16 A': { name: 'PSR B1913+16 B', cls: 'neutron-star', teff: 3e4, radiusSol: 1.7e-5, massSol: 1.387, separationAu: 0.013 },
  // NASA: https://imagine.gsfc.nasa.gov/features/cosmic/nearest_star_info.html
  // ESO: https://www.eso.org/public/announcements/ann16089/
  // Approximate visual stellar parameters; orbital phase is illustrative.
  'Proxima Cen': { name:'Alpha Centauri A', teff:5800, radiusSol:1.2, massSol:1.1, separationAu:13000,
    twin:{name:'Alpha Centauri B',teff:5200,radiusSol:.86,offsetAu:23} },
  // GJ 667 A and B, a K3 and K5 pair 12 AU apart, some 230 AU from C.
  'GJ 667 C': { teff: 4600, radiusSol: 0.76, massSol: 0.73, separationAu: 230, twin: { teff: 4400, radiusSol: 0.7, offsetAu: 12 } },
};

/** How much of a planet and its moon together the moon is, from their sizes. */
function massShare(moonKm, planetKm) {
  const ratio = (moonKm / planetKm) ** 3;
  return ratio / (1 + ratio);
}

function knownCompanion(system) {
  const peer=system.companionRecords?.[0];
  const known = KNOWN_COMPANIONS[system.host] ?? system.companionStar ?? (peer ? {
    name:peer.host,teff:peer.teff??5000,radiusSol:peer.radiusSol??.8,massSol:peer.massSol??.8,
    separationAu:Math.max(1,hostPosition(system).distanceTo(hostPosition(peer))/AU_KM),
  }:null);
  if (!known) return null;
  const random = seeded(hashName(`${system.host}:companion`));
  const star = bodyFor(known, `${system.host}:A`);
  star.group.name = `star:${system.host}:B`;
  const info = {
    close: known.separationAu < 1,
    whiteDwarf: known.cls === 'white-dwarf',
    cls: known.cls,
    teff: known.teff,
    radiusSol: known.radiusSol,
    massSol: known.massSol,
    separationAu: known.separationAu,
    periodDays: known.periodDays ?? 365.25 * Math.sqrt(known.separationAu ** 3 / Math.max((system.massSol || 0.3) + known.massSol, 0.1)),
  };
  system.companionInfo = info;
  const twin = known.twin && {
    name:known.twin.name,
    teff: known.twin.teff,
    star: starBody(known.twin.teff, known.twin.radiusSol, `${system.host}:twin`),
    about: 'B',
    massSol: known.twin.massSol ?? known.massSol * 0.85,
    separationAu: known.twin.offsetAu,
    separationKm: known.twin.offsetAu * AU_KM,
    periodDays: 365.25 * Math.sqrt(known.twin.offsetAu ** 3 / (known.massSol * 1.85)),
    phase: random() * Math.PI * 2,
    incl: 0.2,
    luminositySol: known.twin.radiusSol ** 2 * (known.twin.teff / 5772) ** 4,
    local: new Vector3(),
    world: new Vector3(),
  };
  return {
    ...info,
    name:known.name,
    star,
    twin,
    separationKm: known.separationAu * AU_KM,
    luminositySol: known.radiusSol ** 2 * (known.teff / 5772) ** 4,
    phase: known.phase ?? random() * Math.PI * 2,
    incl: known.incl ?? (random() - 0.5) * 0.8,
    local: new Vector3(),
    world: new Vector3(),
  };
}

/**
 * Planets drawn to a reference picture rather than left to the generator:
 * whatever is set here replaces what classification invented for them.
 */
const PORTRAITS = {
  // A dry, rust-red desert under thin air: near-black teal sky overhead,
  // warm dust low down, and worn, sharp ranges standing out of the plains.
  'GJ 667 C c': {
    palette: [[0.6, 0.29, 0.17], [0.47, 0.23, 0.15], [0.66, 0.4, 0.27], [0.86, 0.8, 0.74]],
    iceLatitude: 0,
    oceanFraction: 0,
    seaLevelKm: 0,
    specular: 0,
    cloudCover: 0,
    terrace: 0,
    rockDensity: 0.12,
    craterOctaves: 2,
    erosion: 2.6,
    atmosphere: {
      height: 0.02,
      density: 0.25,
      tint: [0.22, 0.6, 0.66],
      aerosol: 0.035,
      aerosolHeight: 1,
      dustTint: [1, 0.62, 0.4],
      dustBroad: 0.6,
    },
  },
};

/**
 * An invented ring system: a radial profile of bands and gaps, icy, dusty or
 * dark, from as narrow as Uranus's to wider than Saturn's.
 */
function ringSystemFor(spec, seed) {
  if (spec.ringSet) return knownRings(spec, seed);
  let s = seed >>> 0 || 1;
  const random = () => ((s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9 >>> 0) / 4294967296);
  const tint = [
    [232, 226, 214], [214, 186, 146], [150, 136, 122], [200, 205, 214],
    [180, 200, 226], [206, 160, 128], [120, 110, 104], [226, 214, 190],
  ][Math.floor(random() * 8)];
  const width = 512;
  const data = new Uint8Array(width * 4);
  const f1 = 18 + random() * 40;
  const f2 = 60 + random() * 120;
  const p1 = random() * 6.28;
  const p2 = random() * 6.28;
  const gaps = Array.from({ length: 1 + Math.floor(random() * 4) }, () => [0.15 + random() * 0.75, 0.006 + random() * 0.03]);
  const narrow = random() < 0.25;
  for (let i = 0; i < width; i++) {
    const t = i / (width - 1);
    let density = 0.55 + 0.25 * Math.sin(t * f1 + p1) + 0.15 * Math.sin(t * f2 + p2);
    if (narrow) density *= Math.max(Math.sin(t * f1 * 0.5 + p1), 0) ** 6;
    for (const [at, w] of gaps) density *= 1 - 0.92 * Math.exp(-(((t - at) / w) ** 2));
    density *= Math.min(t / 0.06, 1) * Math.min((1 - t) / 0.1, 1);
    const shade = 0.78 + 0.22 * Math.sin(t * f2 * 0.37 + p2);
    data[i * 4] = tint[0] * shade;
    data[i * 4 + 1] = tint[1] * shade;
    data[i * 4 + 2] = tint[2] * shade;
    data[i * 4 + 3] = Math.max(0, Math.min(1, density)) * 255;
  }
  const texture = new DataTexture(data, width, 1, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  const innerKm = spec.radiusKm * (1.2 + random() * 0.3);
  const outerKm = spec.radiusKm * (narrow ? 1.7 + random() * 0.4 : 2 + random() * 0.9);
  const rings = createRings({
    innerKm,
    outerKm,
    planetRadiusKm: spec.radiusKm,
    texture,
    opticalDepth: narrow ? 0.8 : 1.2 + random() * 1.5,
    albedo: tint[0] > 200 ? 0.6 : 0.3,
  });
  return { ...rings, texture, innerKm, outerKm };
}

/** A ring system whose size is known: so many rings, out to so far, with a gap a moon keeps. */
function knownRings(spec, seed) {
  const { innerKm, outerKm, count, gapKm, gapWidthKm } = spec.ringSet;
  const random = seeded(seed);
  const width = 4096;
  const data = new Uint8Array(width * 4);
  // Each ring its own width, thickness and shade: dusty brown, some with ice.
  const edges = Array.from({ length: count }, () => 0.35 + random() ** 2 * 1.9);
  const total = edges.reduce((a, b) => a + b, 0);
  let at = 0;
  const rings = edges.map((w, k) => {
    const from = at / total;
    at += w;
    const ice = random() ** 2;
    return {
      from, to: at / total, gap: 0.04 + random() * 0.16,
      density: (0.18 + 0.82 * random() ** 0.8) * (k < 4 ? 0.35 + 0.15 * k : 1),
      tint: [196 + 48 * ice, 152 + 82 * ice, 112 + 108 * ice],
      grain: 3 + random() * 14, phase: random() * 6.28,
    };
  });
  for (let i = 0; i < width; i++) {
    const t = i / (width - 1);
    const ring = rings.find((r) => t <= r.to) ?? rings[rings.length - 1];
    const u = (t - ring.from) / (ring.to - ring.from);
    let density = ring.density * Math.min(u / 0.05, 1) * Math.min(Math.max((1 - ring.gap - u) / 0.05, 0.03), 1);
    density *= 0.82 + 0.18 * Math.sin(u * ring.grain * 6.28 + ring.phase);
    const km = innerKm + t * (outerKm - innerKm);
    if (gapKm) density *= Math.min(Math.max((Math.abs(km - gapKm) - gapWidthKm / 2) / 4e5, 0), 1);
    density *= Math.min(t / 0.03, 1) * Math.min((1 - t) / 0.03, 1);
    const shade = 0.85 + 0.15 * Math.sin(t * 160 + ring.phase);
    for (let c = 0; c < 3; c++) data[i * 4 + c] = ring.tint[c] * shade;
    data[i * 4 + 3] = Math.max(0, Math.min(1, density)) * 255;
  }
  const texture = new DataTexture(data, width, 1, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  const drawn = createRings({
    innerKm, outerKm, planetRadiusKm: spec.radiusKm, texture, opticalDepth: 2.2, albedo: 0.55, ringletKm: (outerKm - innerKm) / 25,
  });
  return { ...drawn, texture, innerKm, outerKm };
}

function hashAngle(name) {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

export function findSystem(systems, host) {
  const want = host.toLowerCase();
  return systems.find((s) => s.host.toLowerCase() === want);
}

export { describeSun, hostPosition, teffToBv };
