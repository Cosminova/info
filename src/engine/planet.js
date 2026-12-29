import { WAVES_GLSL, LAVA_GLSL } from './fluids-glsl.js';
import { SURFACE_PATTERN_GLSL } from './surface-patterns.js';
import { CLOUD_SHADOW_GLSL, createVolumeClouds } from './volume-clouds.js';
import { GROUND_LIFE_GLSL, GROUND_PHOTO_GLSL, groundPhotoUniforms } from './ground-photos.js';
import { SurfaceScatter } from './surface-scatter.js';
import { SkyRadianceCache, SKY_WEATHER_GLSL } from './sky-radiance-cache.js';
import { TEST_WORLD_GLSL } from './test-world.js';
import { MOUNTAINS_GLSL } from './mountains-glsl.js';
import {
  AddEquation,
  AdditiveBlending,
  AlwaysStencilFunc,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Camera,
  Color,
  CustomBlending,
  DstAlphaFactor,
  EqualStencilFunc,
  FloatType,
  FrontSide,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  NearestFilter,
  KeepStencilOp,
  NotEqualStencilFunc,
  OneFactor,
  OneMinusDstAlphaFactor,
  Points,
  ReplaceStencilOp,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  Sphere,
  SphereGeometry,
  SRGBColorSpace,
  SrcColorFactor,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  ZeroFactor,
  Vector2,
} from 'three';
import { CubeSphere } from './cubesphere.js';
import { hydrostaticAxes, isLocked, rotationalAxes } from './figures.js';
import { bodyGeology } from './geology.js';
import { ECLIPSE_GLSL, SHADOW_GLSL } from './shadow-glsl.js';
import { sunLeftAt } from './eclipse-light.js';
import { GROUND_DETAIL_GLSL, groundTextureUniforms } from './ground-detail-glsl.js';
import { CRATER_DETAIL_MARGIN, CRATER_LACUNARITY, TERRAIN_GLSL } from './terrain-glsl.js';
import { CACHE_GLSL, TerrainCache } from './terrain-cache.js';
import { HIDDEN_GROUND_GLSL, HiddenGround } from './hidden-ground.js';
import { PatchHeights } from './patch-heights.js';
import { platform } from './platform.js';

/** Patch budget for a body that does not ask for its own. */
const DEFAULT_MAX_PATCHES = 2400;
// Height, in radii, under which ground hidden behind ground is looked for first.
const HIDDEN_GROUND_RADII = 0.03;

/** Height above the ground under which the land's own distance sets its haze. */
const LOW_HAZE_KM = 8;

/** How far the ground textures' plane is carried before it is laid again. */
const GROUND_MAP_REACH_KM = 150;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * A single solid body: adaptive cube-sphere terrain, real imagery, real
 * elevation where we have it, procedural relief below the data's resolution,
 * and an optional atmosphere shell.
 *
 * Positions are in kilometres, in the body's own frame. The caller is
 * responsible for placing the group relative to the camera each frame — see
 * Scene, which keeps the camera at the origin so that float32 vertex positions
 * stay precise no matter how far from the Sun we are.
 */

/**
 * Ground colours for bodies with no imagery, by what the body is made of.
 *
 * A named surface class is easier to be right about than four hand-picked
 * colours per body, and there are close to two hundred moons to cover. The
 * classes are the ones that actually recur in the solar system, and the colours
 * come from the mapped members of each: 'ice' from Rhea and Dione, 'dirtyIce'
 * from Ganymede's dark terrain, 'carbon' from Phoebe and the Jovian retrograde
 * groups, which are among the darkest surfaces known, 'rock' from the Moon's
 * highlands and maria.
 *
 * Each class gives the two province colours, an accent that appears in patches
 * within them, and the colour of frost.
 */
const SURFACE_CLASSES = {
  rock: [[0.42, 0.40, 0.37], [0.28, 0.26, 0.25], [0.52, 0.49, 0.45], [0.8, 0.8, 0.82]],
  ice: [[0.82, 0.84, 0.87], [0.66, 0.70, 0.75], [0.92, 0.94, 0.96], [0.96, 0.97, 1.0]],
  dirtyIce: [[0.55, 0.53, 0.50], [0.38, 0.36, 0.35], [0.72, 0.72, 0.71], [0.88, 0.9, 0.93]],
  // Carbonaceous: reflects a few per cent of the light falling on it, and what it
  // does reflect is slightly red.
  carbon: [[0.13, 0.11, 0.10], [0.09, 0.08, 0.075], [0.2, 0.17, 0.14], [0.5, 0.5, 0.52]],
  metal: [[0.45, 0.42, 0.38], [0.33, 0.31, 0.29], [0.58, 0.54, 0.48], [0.8, 0.8, 0.8]],
  // Iron-oxide dust, as on Mars and the redder asteroids.
  rust: [[0.55, 0.36, 0.24], [0.40, 0.25, 0.17], [0.68, 0.48, 0.33], [0.9, 0.9, 0.92]],
  // Tholins: organic haze products, which are what make Titan, Triton's poles and
  // parts of Pluto orange.
  tholin: [[0.62, 0.42, 0.26], [0.45, 0.30, 0.20], [0.76, 0.58, 0.38], [0.92, 0.9, 0.86]],
  sulphur: [[0.82, 0.72, 0.36], [0.62, 0.52, 0.24], [0.9, 0.85, 0.55], [0.95, 0.95, 0.9]],
};

/**
 * A stable pseudo-random offset per body, so that two moons sharing a surface
 * class do not come out with identical markings. Derived from the key rather
 * than drawn at random, so a given body looks the same on every visit.
 */
function seedFromKey(key = '') {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 100000) / 100;
}

/**
 * What shape a body ended up in, from the physics that decides it.
 *
 * Self gravity pulls a body towards hydrostatic equilibrium and the strength of
 * its material resists. Which one wins is a question of size, and the crossover
 * for rock and ice sits a few hundred kilometres across: Ceres is round, Vesta
 * is nearly round with one enormous basin flattening its south, Hyperion and
 * Phobos never relaxed at all. Ice is the weaker material, so icy bodies round
 * off smaller — Mimas is a sphere at 198 km where a rocky body that size would
 * not be.
 *
 * Above the crossover only the equilibrium figure matters, and that is solved
 * from the body's own mass in figures.js. Below it the body keeps whatever
 * triaxial shape its last large collision left, which is why a random ellipsoid
 * and low-frequency relief both scale with how far below the crossover it sits.
 * The randomness is seeded from the body's key, so a given moon has one shape
 * rather than a new one per visit.
 */
function bodyShape(spec) {
  const r = spec.radiusKm ?? 1000;
  const seed = spec.surfaceSeed ?? seedFromKey(spec.key);
  const rnd = (n) => {
    const x = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
    return x - Math.floor(x);
  };

  // Icy and rubble-pile bodies relax at smaller sizes than competent rock, and
  // a body we know to be geologically active has had heat to help it along.
  const weak = spec.surfaceClass === 'ice' || spec.surfaceClass === 'enceladus';
  const strength = (weak ? 0.62 : 1) * (spec.resurfaced ? 0.75 : 1);

  // Triaxiality survives to larger sizes than sharp relief does: gravity
  // smooths topography long before it pulls the whole body round.
  const triaxial = 1 - smoothstep(150 * strength, 520 * strength, r);
  const unrelaxed = 1 - smoothstep(60 * strength, 400 * strength, r);

  const flatten = spec.flattening ?? 0;
  // Published figure first, then the equilibrium one its mass implies, then a
  // collision shape. Which of the two equilibrium forms applies is a question of
  // whether the body keeps one face to its primary: a locked moon is stretched
  // along that line and the tidal term dominates, and anything else only has its
  // own spin.
  let [sx, sy, sz] = spec.axes
    ?? (triaxial < 0.5 && !flatten
      ? (isLocked(spec) ? hydrostaticAxes(spec) : rotationalAxes(spec)) ?? [1, 1, 1]
      : [1, 1, 1]);
  if (!spec.axes && triaxial >= 0.5) {
    // A collision leaves an ordered set of axes, not three independent ones, and
    // which axis ends up where is not free either: a body spinning about its
    // longest axis is not in its lowest rotational energy state for its angular
    // momentum, and internal friction rounds it into spinning about the shortest
    // one long before we see it. So the shortest axis is the spin axis, which is
    // y here. Drawing the three independently instead lets the long axis land on
    // the pole, which is a configuration nothing in the sky is actually in.
    const e = 0.3 * triaxial;
    const bOverA = 1 - e * (0.35 + 0.5 * rnd(1));
    const cOverB = 1 - e * (0.2 + 0.45 * rnd(2));
    const a = 1;
    const b = a * bOverA;
    const c = b * cOverB;
    const mean = Math.cbrt(a * b * c);
    sx = a / mean;
    sy = c / mean;
    sz = b / mean;
  }
  sy *= 1 - flatten;

  const irregular = spec.irregular ?? 0.17 * unrelaxed * unrelaxed;

  // A close-in moon is stretched along the line to its primary by the tidal
  // quadrupole, and only a body too small for its own gravity to pull that bulge
  // back in keeps it. Phobos and Amalthea are the cases this is drawn for.
  let tidal = spec.tidal ?? 0;
  if (spec.tidal === undefined && spec.parent && spec.parent !== 'sun' && spec.orbitKm) {
    tidal = 0.05 * triaxial * (1 - smoothstep(30000, 300000, spec.orbitKm));
  }
  return { irregular, axis: [sx, sy, sz], tidal: clamp(tidal, 0, 0.12) };
}

/**
 * The giant-impact-basin scale.
 *
 * Only for small airless bodies. A body with measured elevation already carries
 * its real basins, and inventing more on top would fight the data; a body with
 * an atmosphere or active resurfacing has erased its own. What is left is the
 * moons and asteroids, where the largest impacts are a substantial fraction of
 * the body and are what gives each one its recognisable outline.
 *
 * Frequency is in cells per radius, so roughly one basin per cell puts three or
 * four of them across a hemisphere, which is the observed count. Depth is small
 * because basins are shallow for their width — a hundred-kilometre basin is a
 * few kilometres deep, where a hundred-metre crater is twenty metres deep — and
 * because the body cannot support relief much deeper than that.
 */
function basinUniforms(spec) {
  const r = spec.radiusKm ?? 1000;
  const eligible = (spec.craterOctaves ?? 6) > 0 && !spec.dem && !spec.atmosphere && r < 1400;
  // Crater density is already this catalogue's record of how saturated a surface
  // is, so it doubles as the test for whether basins survived: Enceladus is
  // resurfaced and sits at 0.14, where the battered moons sit near 0.65. Larger
  // bodies keep basins too, but relative to their size they are shallower and
  // fewer, and their ordinary crater field is doing more of the work already.
  const saturation = smoothstep(0.15, 0.5, spec.craterDensity ?? 0.55);
  const scale = (1 - smoothstep(300, 1400, r)) * saturation;
  return {
    uBasinFreq: { value: spec.basinFreq ?? 2.6 },
    uBasinDepth: { value: spec.basinDepth ?? (eligible ? 0.22 * scale : 0) },
  };
}

/** What the settings change on every world at once. */
export const worldOptions = {
  /** Light added to what the sun does not reach, for seeing rather than for realism. */
  fill: { value: 0 },
  clouds: true,
};

/**
 * The colours of worlds whose best maps are black and white, dark ground to
 * bright, from the spacecraft photographs that are in colour. Only the hue is
 * taken; how light each place is stays the map's.
 */
const MAP_TONES = {
  io: [[0.4, 0.2, 0.1], [0.88, 0.7, 0.36], [0.98, 0.94, 0.78]],
  europa: [[0.5, 0.31, 0.2], [0.8, 0.71, 0.58], [0.93, 0.93, 0.92]],
  ganymede: [[0.36, 0.3, 0.24], [0.6, 0.53, 0.45], [0.88, 0.87, 0.85]],
  callisto: [[0.26, 0.21, 0.16], [0.45, 0.38, 0.31], [0.82, 0.78, 0.72]],
  titan: [[0.5, 0.3, 0.12], [0.76, 0.52, 0.24], [0.9, 0.7, 0.42]],
  pluto: [[0.3, 0.15, 0.08], [0.72, 0.55, 0.42], [0.95, 0.89, 0.81]],
  charon: [[0.42, 0.25, 0.19], [0.6, 0.56, 0.52], [0.78, 0.76, 0.74]],
  iapetus: [[0.28, 0.18, 0.11], [0.62, 0.54, 0.46], [0.93, 0.91, 0.87]],
  enceladus: [[0.6, 0.7, 0.78], [0.86, 0.9, 0.94], [1, 1, 1]],
  dione: [[0.52, 0.49, 0.46], [0.75, 0.73, 0.7], [0.95, 0.95, 0.95]],
  rhea: [[0.5, 0.46, 0.42], [0.73, 0.7, 0.66], [0.95, 0.94, 0.92]],
};

function toneUniforms(key) {
  const tones = MAP_TONES[key];
  const [dark, mid, light] = tones ?? [[1, 1, 1], [1, 1, 1], [1, 1, 1]];
  return {
    uToned: { value: tones ? 1 : 0 },
    uToneDark: { value: new Color().setRGB(...dark, SRGBColorSpace) },
    uToneMid: { value: new Color().setRGB(...mid, SRGBColorSpace) },
    uToneLight: { value: new Color().setRGB(...light, SRGBColorSpace) },
  };
}

function paletteUniforms(spec) {
  const classed = SURFACE_CLASSES[spec.surfaceClass ?? 'rock'] ?? SURFACE_CLASSES.rock;
  const palette = spec.palette ?? classed;
  const [a, b, c, d] = palette;
  return {
    uPaletteA: { value: new Color(...a) },
    uPaletteB: { value: new Color(...b) },
    uPaletteC: { value: new Color(...c) },
    uPaletteD: { value: new Color(...d) },
    // Provinces scale with the body: the same number of them across a 10 km
    // moonlet and a 2,000 km one, which is roughly what impact and resurfacing
    // history produces.
    uPaletteFreq: { value: spec.paletteFreq ?? 2.6 },
    uIceLatitude: { value: spec.iceLatitude ?? 0 },
    uSurfaceSeed: { value: spec.surfaceSeed ?? seedFromKey(spec.key) },
  };
}

/**
 * Fracture relief, shared by both shader stages so the geometry the vertex
 * shader builds and the normals the fragment shader shades it with cannot
 * disagree.
 */
const FRACTURE_GLSL = /* glsl */ `
  uniform float uFractureFreq;
  uniform float uFractureOctaves;
  uniform float uFractureDepth;
  uniform float uFractureWidth;

  vec4 fractureHeight(vec3 d, float pixelAngle) {
    if (uFractureDepth < 0.001) return vec4(0.0);

    // Same reasoning as the crater limit: an octave whose features land inside a
    // couple of pixels can only shimmer, so it is faded out instead.
    float limit =
      log2(1.0 / max(uFractureFreq * pixelAngle * CRATER_DETAIL_MARGIN * 2.0, 1e-9)) / log2(2.3);
    float octaves = clamp(min(uFractureOctaves, limit), 0.0, 5.0);
    if (octaves <= 0.05) return vec4(0.0);

    float cellKm = uRadius / uFractureFreq;
    return fractureTerrain(d, uFractureFreq, octaves, uFractureWidth) * cellKm * uFractureDepth;
  }
`;

// A custom ShaderMaterial does not get the logarithmic depth buffer for free:
// the renderer only defines USE_LOGDEPTHBUF, and the shader has to include the
// chunks that actually write gl_FragDepth. Without them the terrain falls back
// to hardware depth across a range of 1 metre to 1e11 km, and z-fighting eats
// the surface at grazing angles.
/**
 * Procedural relief, shared by both shader stages for the same reason the
 * fractures are: the vertex stage displaces the geometry with the height and the
 * fragment stage shades it with the gradient, and if the two are separate copies
 * of the arithmetic they drift. They had drifted — the two lists of terms had to
 * be kept in step by hand, and a body lit from slightly the wrong direction is
 * what that looks like when it goes wrong.
 *
 * It also has to be one function rather than two because volcanic flooding is an
 * operator on the terrain rather than a contribution to it, and taking a maximum
 * against a datum needs the height and the gradient at the same time.
 */
const RELIEF_GLSL = /* glsl */ `
  ${TEST_WORLD_GLSL}
  ${MOUNTAINS_GLSL}

  // One uniform per knob rather than packed vectors, so that every process can be
  // switched off by itself from a test or a diagnostic view. Telling a procedural
  // artefact apart from a measured one means being able to render the same frame
  // with one term missing, and that is worth more than nine saved uniforms.
  uniform float uCrustRelief;      // km, highland against lowland
  uniform float uFloodCoverage;    // fraction of the body the lava reached
  uniform float uFloodLevel;       // km, where the fill sits
  uniform float uFloodWrinkle;     // km, compressional ridges on the plains
  uniform float uFloodSoftness;    // km, how sharp the shoreline is
  uniform float uRiftCoverage;
  uniform float uRiftFreq;
  uniform float uRiftDepth;        // km
  uniform float uRiftWidth;
  uniform float uVolcanoCoverage;
  uniform float uVolcanoFreq;
  uniform float uVolcanoHeight;    // km
  uniform float uVolcanoDensity;
  uniform float uDebugGeology;
  uniform vec3 uExoMountains;
  uniform vec4 uGully;             // per radius, depth over spacing, octaves, sediment brightness
  uniform vec3 uDunes;             // per radius, height km, sand seas per radius
  uniform vec2 uRiver;             // per radius, half width km
  float gExoHeightDelta=0.0;
  uniform float uErosion;          // km
  uniform float uErosionFreq;      // per radius
  uniform float uErosionOctaves;   // finest kept, from the precision of a direction
  // Where the relief goes on a mapped world: the measured albedo, read blurred,
  // above uHighlandSplit (linear). Dark lava plains stay smooth that way, as
  // the maria are. Zero puts it everywhere.
  uniform sampler2D uHighlandMap;
  uniform float uHighlandSplit;

  // Written by proceduralTerrain purely so a diagnostic can draw them.
  float gFloodMask;
  float gTerrainHeight;
  vec4 proceduralTerrain(
    vec3 d, float pixelAngle, vec3 sunDir, float wantShadow,
    out float shade, out vec2 marks, out float fracture, out float fill
  ) {
    shade = 0.0;
    marks = vec2(0.0);
    fracture = 0.0;
    fill = 0.0;
    if (uTestWorld > 0.5) return testTerrain(d, pixelAngle);
    if (uCraterOctaves < 0.05 && uRoughness < 0.001 && uFractureDepth < 0.001 &&
        uIrregular < 0.001 && uMacroRelief < 0.001 && uBasinDepth < 0.001 && uTerrain < 0.00001 &&
        uCrustRelief < 0.001 && uFloodCoverage < 0.001 && uRiftCoverage < 0.001 &&
        uVolcanoCoverage < 0.001 && uOceanRelief < 0.001 && uErosion < 0.0001) return vec4(0.0);

    float cellKm = uRadius / uCraterFreq;
    // Where this body's craters fell. Kept small so the lattice coordinate does
    // not lose precision at the finest octave, and coprime-ish per axis so two
    // bodies with nearby seeds do not land on the same shift.
    vec3 craterSeed = vec3(
      mod(uSurfaceSeed * 1.37, 91.0),
      mod(uSurfaceSeed * 2.71, 87.0),
      mod(uSurfaceSeed * 3.53, 83.0)
    );
    float octaves = clamp(
      min(uCraterOctaves, craterOctaveLimit(uCraterFreq, pixelAngle * CRATER_DETAIL_MARGIN)), 0.0, 7.0);

    vec4 t = vec4(0.0);

    // The crust comes first, because everything regional is positioned by it: it
    // is both the largest relief on the body and the field that decides where the
    // lava goes, where the rift opens and where the volcanoes stand.
    vec4 crust = vec4(0.0);
    bool regional = uCrustRelief > 0.001 || uFloodCoverage > 0.001 ||
                    uRiftCoverage > 0.001 || uVolcanoCoverage > 0.001;
    if (regional) {
      crust = crustField(d, uSurfaceSeed);
      t += crust * uCrustRelief;
    }
    // Slope of the broad land alone, which is what the gullies run down.
    vec3 broad = t.yzw;
    // Giant impact basins. The crater octaves below start at a cell of a
    // kilometre or two and only get finer, which is the right range for the
    // craters that cover a surface but leaves out the few impacts large enough
    // to have reshaped the whole body: Herschel across a third of Mimas,
    // Rheasilvia taking the south of Vesta, Stickney on Phobos. Those have their
    // own statistics — a handful of them, far shallower for their width than a
    // small crater, and complex without exception — so they get a coarse pass of
    // their own rather than more octaves on the same one.
    if (uBasinDepth > 0.001) {
      // A basin is wide enough to be resolved from any distance the body itself
      // is, so this pass never fades out.
      float basinShade;
      vec2 basinMarks;
      float basinCellKm = uRadius / uBasinFreq;
      t += craterTerrain(
        d, uBasinFreq, 1.0, 0.3, basinCellKm, 0.0,
        sunDir, wantShadow * uBasinDepth, craterSeed * 0.37, 0.0, basinShade, basinMarks
      ) * (basinCellKm * uBasinDepth);
      shade = basinShade;
      marks = basinMarks;
    }
    if (octaves > 0.05) {
      // Heights are exaggerated relative to the horizontal scale, so shadow
      // geometry uses the same factor or the shadows will not match the relief
      // casting them.
      float craterShade;
      vec2 craterMarks;
      float craterScale = uCraterDepth * CRATER_DEPTH_NORM;
      t += craterTerrain(
        d, uCraterFreq, octaves, uCraterDensity, cellKm, uComplexKm,
        sunDir, wantShadow * craterScale, craterSeed, gCraterPrecise, craterShade, craterMarks
      ) * (cellKm * craterScale);
      // Shadows from every scale compound: a boulder field inside a shadowed
      // crater floor is not lit twice.
      shade = shade + craterShade * (1.0 - shade);
      marks = max(marks, craterMarks);
    }
    float roughFade = smoothstep(2.0, 6.0, 1.0 / max(uCraterFreq * 0.6 * pixelAngle, 1e-9));
    if (uRoughness > 0.001 && roughFade > 0.001) {
      vec4 rough = fbmd(d * uCraterFreq * 0.6, 5, 2.03, 0.5);
      float scale = cellKm * uRoughness * roughFade;
      t.x += rough.x * scale;
      t.yzw += rough.yzw * uCraterFreq * 0.6 * scale;
    }
    // Bare mountain against drift; nothing is cut into the drift.
    float bare = 1.0;
    // Worlds nobody has mapped get whole mountain ranges; measured ones only
    // the worn relief their maps are too coarse to show.
    bool invented = uTerrain > 0.00001;
    // No taller than rock stands for the width of its range.
    float peakKm = min(uErosion * 1.7 + uExoMountains.x * 0.3, 0.24 * uRadius / (uErosionFreq * 1.5));
    if (invented && peakKm > 0.0001) {
      float freq = uErosionFreq * 1.5;
      // The mesh is as fine across the view as along it, so ranges are kept by
      // distance alone; thinned for the low angle as well, they sank into the
      // plain a few dozen kilometres out and the horizon was empty.
      float away = length(uCameraLocal - d * uRadius) / uRadius / uPixelsPerRadian;
      float carried = min(pixelAngle, away * 12.0);
      float octaves = min(log2(0.3 / max(carried * freq, 1e-12)), uErosionOctaves - 0.6);
      if (octaves > 0.0) {
        // Belts of ranges a few hundred kilometres wide, lower hills between.
        vec4 belt = fbmd(d * 5.0 + vec3(mod(uSurfaceSeed * 0.171, 37.0), 3.1, 5.3), 3, 2.0, 0.5);
        float b = clamp((belt.x + 0.2) / 0.45, 0.0, 1.0);
        float highland = 0.3 + 0.7 * b * b * (3.0 - 2.0 * b);
        vec3 highlandSlope = belt.yzw * 5.0 * (0.7 * 6.0 * b * (1.0 - b) / 0.45);
        vec3 q = d * freq + vec3(mod(uSurfaceSeed * 0.613, 53.0), 7.7, mod(uSurfaceSeed * 0.287, 47.0));
        vec4 peaks = mountaind(q, octaves, 0.34, bare);
        t.x += peaks.x * peakKm * highland;
        t.yzw += (peaks.yzw * freq * highland + peaks.x * highlandSlope) * peakKm;
        broad += gMountainLead * freq * highland * peakKm;
      }
    }
    if (!invented && uErosion > 0.0001) {
      float octaves = min(log2(0.5 / max(pixelAngle * uErosionFreq, 1e-12)), uErosionOctaves);
      if (octaves > 0.0) {
        float highland = 1.0;
        if (uHighlandSplit > 0.0) {
          float lon = atan(d.z, -d.x);
          float lat = asin(clamp(d.y, -1.0, 1.0));
          vec3 albedo = textureLod(uHighlandMap, vec2(0.5 + lon / 6.2831853, 0.5 + lat / 3.14159265), 5.0).rgb;
          float luma = dot(albedo, vec3(0.2126, 0.7152, 0.0722));
          highland = mix(0.12, 1.0, smoothstep(uHighlandSplit * 0.8, uHighlandSplit * 1.25, luma));
        }
        vec3 q = d * uErosionFreq + vec3(mod(uSurfaceSeed * 0.613, 53.0), 7.7, mod(uSurfaceSeed * 0.287, 47.0));
        // Damped only lightly: fully, every flank was one smooth sheet of
        // debris and the mountains read as sand dunes.
        // Where gullies are cut afterwards they supply the fine relief, so the
        // ranges under them fall off faster. At a half every octave is as steep
        // as the last and the land broke up into even black specks.
        bool gullied = uGully.y > 0.0;
        // Four octaves of range and the rest is cut by water: gullies only join
        // into branches when the slope they run down is smooth at their own size.
        if (gullied) octaves = min(octaves, 4.0);
        vec4 worn = erodedd(q, octaves, gullied ? 0.45 : 0.5, gullied ? 0.3 : 0.15);
        float scale = uErosion * highland;
        t.x += worn.x * scale;
        t.yzw += worn.yzw * uErosionFreq * scale;
        broad += gErodedLead * uErosionFreq * scale;
      }
    }
    // How deep into a fracture the point sits is handed back for colouring: fresh
    // ice exposed in a trough is brighter than the surrounding surface on
    // Enceladus and darker on Europa, and either way the lines are as much a
    // colour feature as a shape one.
    vec4 fractures = fractureHeight(d, pixelAngle);
    t += fractures;
    fracture = clamp(-fractures.x / max(uRadius / uFractureFreq * uFractureDepth, 1e-6), 0.0, 1.0);
    if (uMacroRelief > 0.001) {
      vec4 ridges = ridgedd(d * 2.2 + uSurfaceSeed * 0.01, 5);
      float scale = uRadius * uMacroRelief;
      // Ridged noise is never negative; its mean is taken off so the swell
      // rises and falls about the datum instead of lifting the whole body,
      // which on Earth stood every walker in the stratosphere.
      t.x += (ridges.x - 0.62) * scale;
      t.yzw += ridges.yzw * 2.2 * scale;
    }
    if (uTerrain > 0.00001) {
      // A world's own geography, for the ones nobody has mapped: continents
      // from warped noise, so coastlines are ragged rather than round; ridged
      // ranges standing on the high ground, the way mountains sit on
      // continents rather than anywhere; and hills underfoot that only appear
      // once you are low enough to see them. Each layer stops adding octaves
      // at the pixel, which is what keeps it from shimmering at the limb.
      float scale = uRadius * uTerrain;
      vec3 q = d * uContinentScale + vec3(mod(uSurfaceSeed * 0.731, 37.0), mod(uSurfaceSeed * 0.419, 41.0), 3.0);
      vec4 warp = fbmd(q * 1.25 + 11.3, 3, 2.0, 0.5);
      vec3 qw = q + vec3(warp.x, -warp.x * 0.8, warp.x * 0.6) * 0.6;
      int lands = int(clamp(log2(0.5 / max(pixelAngle * uContinentScale, 1e-12)), 2.0, 8.0));
      vec4 land = fbmd(qw, lands, 2.05, 0.5);
      t.x += land.x * scale;
      t.yzw += land.yzw * uContinentScale * scale;

      float high = smoothstep(-0.05, 0.3, land.x);
      float rangeOct = log2(0.5 / max(pixelAngle * uContinentScale * 13.0, 1e-12));
      if (high > 0.001 && rangeOct > 0.5) {
        vec4 ridges = ridgedd(qw * 13.0 + 5.7, int(clamp(rangeOct, 1.0, 2.0)));
        float r = scale * 0.95 * high * smoothstep(0.5, 1.5, rangeOct);
        t.x += (ridges.x - 0.35) * r;
        t.yzw += ridges.yzw * 13.0 * uContinentScale * r;
      }
      float hillOct = log2(0.5 / max(pixelAngle * 260.0, 1e-12));
      if (hillOct > 0.5) {
        // Gain well under a half, so each finer octave is gentler than the one
        // before; at a half every octave adds the same slope and the finest
        // cells shade as separate facets.
        vec4 hills = fbmd(d * 260.0 + 2.9, int(clamp(hillOct, 1.0, 5.0)), 2.07, 0.36);
        float r = scale * 0.035 * (0.35 + high) * smoothstep(0.5, 1.5, hillOct);
        t.x += hills.x * r;
        t.yzw += hills.yzw * 260.0 * r;
      }
      // Crags: broken rock wherever the land is steep, from a dozen kilometres
      // down to a couple of hundred metres, and none on the flats where debris
      // fills in. Without it the finest relief on a mountain is the range's
      // own last octave, and up close every slope is one smooth sweep. Six
      // octaves at most: past that the direction's own precision shows.
      float cragOct = log2(0.5 / max(pixelAngle * 3000.0, 1e-12));
      float slope = length(t.yzw - d * dot(t.yzw, d)) / uRadius;
      float rugged = uGully.y > 0.0 ? 0.0 : (0.3 + 0.7 * high) * smoothstep(0.04, 0.22, slope);
      if (cragOct > 0.5 && rugged > 0.01) {
        vec4 crag = ridgedd(d * 3000.0 + 9.1, int(clamp(cragOct, 1.0, 6.0)));
        float c = scale * 0.035 * rugged * smoothstep(0.5, 1.5, cragOct);
        t.x += (crag.x - 0.5) * c;
        t.yzw += crag.yzw * 3000.0 * c;
      }
    }
    if(!invented&&uExoMountains.x>0.0){
      // Real displacement, shared by terrain vertices, normals and collision
      // probes. The same range field used on Gliese now reaches other worlds.
      float frequency=uExoMountains.y;
      vec3 seed=vec3(mod(uSurfaceSeed*.73,47.0),mod(uSurfaceSeed*.39,53.0),19.2);
      vec4 range=testLandform(d*frequency+seed,pixelAngle*frequency);
      gExoHeightDelta=(gLandFiltered*gLandFiltered-range.x*range.x)*uExoMountains.x;
      t+=vec4(range.x*range.x*uExoMountains.x,
        range.yzw*(2.0*range.x*uExoMountains.x*frequency));
    }
    if (uOceanRelief > 0.001 && uHasOcean > 0.5) {
      // Land and sea from the measured ocean mask: the seabed falls away from
      // the coast, and inland the ground climbs from coastal plain into hills
      // and, well away from the sea, ridged ranges. The mask is read blurred,
      // so its gradient is the shape of the continental shelf and slope.
      float lon = atan(d.z, -d.x);
      float lat = asin(clamp(d.y, -1.0, 1.0));
      vec2 ouv = vec2(0.5 + lon / 6.2831853, 0.5 + lat / 3.14159265);
      float sea = textureLod(uOceanMap, ouv, 4.0).r;
      float coast = textureLod(uOceanMap, ouv, 6.5).r;
      float land = 1.0 - sea;
      float inland = smoothstep(0.55, 0.05, coast) * land;
      int lands = int(clamp(log2(0.5 / max(pixelAngle * 14.0, 1e-12)), 1.0, 7.0));
      vec4 hills = fbmd(d * 14.0 + uSurfaceSeed * 0.013, lands, 2.07, 0.47);
      int ranges = int(clamp(log2(0.5 / max(pixelAngle * 9.0, 1e-12)), 1.0, 8.0));
      vec4 belts = fbmd(d * 2.3 + 7.1, 3, 2.0, 0.5);
      vec4 ridges = ridgedd(d * 9.0 + belts.xyz * 0.6 + 3.3, ranges);
      float belt = smoothstep(0.05, 0.35, belts.x) * inland;
      float mountains = pow(max(ridges.x - 0.35, 0.0), 1.6) * uLandRelief * 2.6 * belt;
      float rolling = (hills.x * 0.5 + 0.5) * uLandRelief * (0.08 + 0.3 * inland) * land;
      float base = mix(-uOceanRelief * smoothstep(0.5, 1.0, coast), 0.02 + 0.25 * inland * uLandRelief * 0.2, land);
      t.x += base + rolling + mountains;
      t.yzw += hills.yzw * 14.0 * uLandRelief * (0.08 + 0.3 * inland) * 0.5 * land
             + ridges.yzw * 9.0 * uLandRelief * 2.6 * belt * 1.6 * pow(max(ridges.x - 0.35, 0.0), 0.6) * step(0.35, ridges.x);
    }
    if (uIrregular > 0.001) {
      vec4 n1 = noised(d * 1.55 + uSurfaceSeed);
      vec4 n2 = noised(d * vec3(2.7, 2.1, 3.4) + 5.2);
      vec4 n3 = noised(d * vec3(4.8, 3.3, 2.4) + 11.0);
      float scale = uRadius * uIrregular;
      t.x += (n1.x * 0.52 + n2.x * 0.33 + n3.x * 0.15) * scale;
      // Each octave is stretched along different axes, so the chain rule brings
      // back its own frequency vector rather than one shared scalar.
      t.yzw += (n1.yzw * 1.55 * 0.52
              + n2.yzw * vec3(2.7, 2.1, 3.4) * 0.33
              + n3.yzw * vec3(4.8, 3.3, 2.4) * 0.15) * scale;
      // Two bodies that settled against each other, and the neck between.
      if (uWaist > 0.001) {
        float across = d.x + 0.08;
        float neck = exp(-across * across * 11.0) * uRadius * uWaist;
        t.x -= neck;
        t.y += neck * 22.0 * across;
      }
    }

    if (uTerrace > 0.001 && uTerraceKm > 0.0) {
      // Flat-lying strata eroded back into benches: each layer a near-level
      // tread ending at a cliff. Only over some provinces, so a world has its
      // mesa country and its rolling country rather than steps everywhere.
      float province = smoothstep(0.3, 0.55, fbmd(d * 3.1 + uSurfaceSeed * 0.021 + 17.0, 3, 2.0, 0.5).x);
      // A bench steepens the slope it is cut from several times over, so it is
      // for gentle country; on a mountainside it made sheer walls.
      float lie = length(t.yzw - d * dot(t.yzw, d)) / uRadius;
      float amt = uTerrace * province * (1.0 - smoothstep(0.1, 0.3, lie));
      if (amt > 0.001) {
        float s = t.x / uTerraceKm;
        float f = fract(s);
        float riser = smoothstep(0.6, 1.0, f);
        float stepped = (floor(s) + riser) * uTerraceKm;
        // Slope scaled with the height map: nearly flat on a tread, steep on a
        // riser, which is what the lighting needs to draw the cliff.
        float slope = 6.0 * ((f - 0.6) / 0.4) * (1.0 - (f - 0.6) / 0.4) / 0.4 * step(0.6, f);
        t.x = mix(t.x, stepped, amt);
        t.yzw *= mix(1.0, max(slope, 0.08), amt);
      }
    }

    if (regional) {
      // Lava first, because it buries what came before it: the craters above are
      // older than the plains, and the ones near the shoreline should be standing
      // in it up to their rims.
      if (uFloodCoverage > 0.001) {
        float before = t.x;
        vec4 lavaMask = provinceMask(crust, uFloodCoverage, 0.05);
        t = floodPlains(
          t, d, lavaMask, uFloodLevel, uFloodWrinkle, max(uFloodSoftness, 1e-4)
        );
        fill = t.x - before;
        gFloodMask = lavaMask.x;
        gTerrainHeight = before;
      }
      // Then the rift, which is younger than the plains it cuts through, and the
      // volcanoes, which stand on top of them.
      if (uRiftCoverage > 0.001) {
        vec3 course = d;
        float width = uRiftWidth;
        if (uGully.y > 0.0) {
          // Rock breaks along the weaknesses it already has: walls that jog and
          // flare, not a ribbon of one width.
          vec4 jog = fbmd(d * 11.0 + 4.7, 3, 2.13, 0.42);
          vec4 flare = noised(d * 6.3 + 29.0);
          course = normalize(d + jog.yzw * 0.007 + flare.yzw * 0.012);
          width *= clamp(1.0 + flare.x * 1.1 + jog.x * 0.9, 0.35, 2.2);
        }
        t += riftTerrain(
          course, provinceMask(crust, uRiftCoverage, 0.04),
          uRiftFreq, uRiftDepth, max(width, 1e-4), uRadius
        );
      }
      if (uVolcanoCoverage > 0.001) {
        // On high ground, unlike the lava and the rift. A volcanic province is
        // built up by its own output and sits on a rise — Tharsis stands several
        // kilometres above the datum it erupted onto — so the mask is taken
        // against the inverted crust field.
        t += shieldVolcanoes(
          d, provinceMask(vec4(-crust.x, -crust.yzw), uVolcanoCoverage, 0.05),
          uVolcanoFreq, uVolcanoHeight, uVolcanoDensity
        );
      }
    }

    // Water and wind come last: they work on the land everything else built.
    vec3 weatherSeed = vec3(mod(uSurfaceSeed * 0.57, 43.0), mod(uSurfaceSeed * 0.91, 39.0), mod(uSurfaceSeed * 0.23, 51.0));
    if (uRiver.x > 0.0 && uSeaLevelKm > 0.0) {
      t = riverValleys(t, d, uRiver.x, uSeaLevelKm, max(uRiver.y / uRadius, pixelAngle * 0.7), weatherSeed);
    }
    // Not into whole ranges: their crests turn the slope about at once, and a
    // channel that follows the slope swung round with it and left a sheer wall,
    // which the mesh drew as a row of spikes. They branch into spurs themselves.
    if (uGully.y > 0.0 && !(invented && peakKm > 0.0001)) {
      float cuts = min(uGully.z, log2(0.35 / max(pixelAngle * uGully.x, 1e-12)));
      // The seabed is not weathered by rain.
      float dry = uSeaLevelKm > 0.0 ? smoothstep(-0.05, 0.15, t.x - uSeaLevelKm) : 1.0;
      if (cuts > 0.0 && dry > 0.0) {
        float bed;
        t = carveGullies(t, broad, d, uGully.x, cuts, uGully.y * dry * bare, uRadius, weatherSeed, bed);
        marks.x = max(marks.x, bed * uGully.w);
      }
    }
    if (uDunes.y > 0.0) {
      float sand = smoothstep(-0.05, 0.22, noised(d * uDunes.z + weatherSeed).x);
      float slope = length(t.yzw - d * dot(t.yzw, d)) / uRadius;
      sand *= 1.0 - smoothstep(0.05, 0.16, slope);
      if (uSeaLevelKm > 0.0) sand *= smoothstep(0.02, 0.2, t.x - uSeaLevelKm);
      if (sand > 0.002) {
        vec3 wind = normalize(vec3(sin(uSurfaceSeed), 0.35 * cos(uSurfaceSeed * 1.7), cos(uSurfaceSeed)));
        t += duneField(d, uDunes.x, uDunes.y, wind, weatherSeed.x, pixelAngle) * sand;
      }
    }

    return t;
  }

  float proceduralHeight(vec3 d, float pixelAngle) {
    // Shadows and albedo marks are shading terms and belong per pixel, not per
    // vertex, so no sun direction is supplied here.
    float ignoredShade;
    vec2 ignoredMarks;
    float ignoredFracture;
    float ignoredFill;
    return proceduralTerrain(
      d, pixelAngle, vec3(0.0, 1.0, 0.0), 0.0,
      ignoredShade, ignoredMarks, ignoredFracture, ignoredFill
    ).x;
  }
`;

/**
 * Everything the height of the surface is built from, in one place because two
 * programs need it: the terrain's own vertex stage, and the ground probe that
 * reads heights back for anything which has to stand on that terrain.
 *
 * The sharing is the whole point. A lander positioned from a second copy of this
 * arithmetic sits wherever the two copies disagree, and they disagree by
 * kilometres: the Apollo landers were placed on the reference sphere plus the
 * measured map, while the surface being drawn was that plus procedural relief,
 * which put them underground.
 */
const SURFACE_UNIFORMS_GLSL = /* glsl */ `
  uniform float uRadius;
  uniform float uDemStrength;
  uniform vec4 uDem;              // scaleKm, offsetKm, texelU, texelV
  uniform sampler2D uDemMap;
  uniform float uHasDem;
  uniform float uDemLodBias;
  uniform vec3 uCameraLocal;      // body frame, km
  uniform vec3 uAxisScale;        // the figure: the sphere scaled by this
  uniform float uPixelsPerRadian;
  uniform float uCraterFreq;
  uniform float uCraterOctaves;
  uniform float uCraterDepth;
  uniform float uCraterDensity;
  uniform float uComplexKm;
  uniform float uBasinFreq;
  uniform float uBasinDepth;
  uniform float uRoughness;
  uniform float uMacroRelief;
  uniform float uTerrain;
  uniform float uContinentScale;
  uniform float uIrregular;
  uniform float uWaist;
  uniform float uSurfaceSeed;
  uniform float uSeaLevelKm;      // 0 for a dry world
  uniform sampler2D uOceanMap;
  uniform float uHasOcean;
  uniform float uOceanRelief;
  uniform float uLandRelief;
  uniform float uTerrace;
  uniform float uTerraceKm;
`;

/**
 * Bilinear filtering done in the shader, for maps seen far past their own
 * resolution. The hardware interpolates with eight bits of sub-texel weight, so
 * a texel magnified a thousand times comes back as 256 flat steps: on the Moon,
 * whose elevation texel is 2.7 km, the ground stood in terraces ten metres wide,
 * and the normal map shaded it in slabs. Longitude wraps; latitude clamps.
 */
const FILTER_GLSL = /* glsl */ `
  vec4 texelAt(sampler2D map, ivec2 c, ivec2 size) {
    c.x = ((c.x % size.x) + size.x) % size.x;
    c.y = clamp(c.y, 0, size.y - 1);
    return texelFetch(map, c, 0);
  }

  vec4 bilinearExact(sampler2D map, vec2 uv) {
    ivec2 size = textureSize(map, 0);
    vec2 s = uv * vec2(size) - 0.5;
    vec2 i0 = floor(s);
    vec2 f = s - i0;
    ivec2 c = ivec2(i0);
    return mix(
      mix(texelAt(map, c, size), texelAt(map, c + ivec2(1, 0), size), f.x),
      mix(texelAt(map, c + ivec2(0, 1), size), texelAt(map, c + ivec2(1, 1), size), f.x),
      f.y
    );
  }
`;

/**
 * The ground is built smooth below this scale, in km. Legs meet hills and
 * hollows; pits and lumps a stride across only jolt the view, so those are left
 * to the ground's photographs, which show them without anyone tripping on them.
 */
const SMOOTH_GROUND_KM = 0.007;
// Finer than any relief that is drawn, in radians of the sphere.
const STANDING_PIXEL_ANGLE = 1e-9;
/** The same for the shading, or it would draw dips that are not there. */
const SMOOTH_SHADE_KM = 0.003;
/** Smallest quad worth drawing on ground that smooth. */
const FINEST_QUAD_KM = 0.0025;

const HEIGHT_GLSL = /* glsl */ `
  ${FILTER_GLSL}

  vec2 dirToUv(vec3 d) {
    // Equirectangular, matching the source maps: u from longitude measured off
    // the -X axis, v from latitude. Bodies are built so that +Y is north.
    float lon = atan(d.z, -d.x);
    float lat = asin(clamp(d.y, -1.0, 1.0));
    return vec2(0.5 + lon / 6.2831853, 0.5 + lat / 3.14159265);
  }

  /**
   * Measured elevation in kilometres, read at the resolution this vertex spacing
   * can actually carry. A vertex shader gets no automatic mip selection, so the
   * level is computed here; asking for the full-resolution map where quads span
   * kilometres corrugates the surface, because each row of vertices lands on a
   * different phase of terrain it is too coarse to represent.
   */
  float demHeight(vec3 d, float pixelAngle) {
    if (uHasDem < 0.5) return 0.0;
    float texelAngle = 6.2831853 * uDem.z;
    // Vertices are several pixels apart by design, so the level follows the quad
    // spacing rather than the pixel spacing.
    float lod = max(log2(max(pixelAngle * 5.0, 1e-9) / texelAngle), 0.0) + uDemLodBias;
    // Near a pole the columns converge; see wrapTexture.
    float polar = smoothstep(0.976, 0.999, abs(d.y));
    lod = max(lod, polar * log2(max(0.35 / max(sqrt(1.0 - d.y * d.y), 1e-4), 1.0)));
    vec2 uv = dirToUv(d);
    float filtered = textureLod(uDemMap, uv, lod).r;
    if (lod >= 1.0) return filtered;
    return mix(bilinearExact(uDemMap, uv).r, filtered, lod);
  }

  /**
   * Angular size of a screen pixel at a point on the sphere. This is a smooth
   * field over the surface, which is the whole point: it decides how much relief
   * gets built, and if that decision came from the patch's own subdivision level
   * instead, two patches meeting at a seam would build different terrain and
   * leave a cliff along every LOD boundary.
   */
  float pixelAngleAt(vec3 d) {
    vec3 toCamera = uCameraLocal - d * uRadius * uAxisScale;
    float dist = max(length(toCamera), 1e-4);
    // Foreshortening: seen edge on, a quad covers far more ground along the view
    // direction than across it, and relief has to be filtered to the larger of
    // the two. Without this the ground towards the horizon is sampled far finer
    // than it can carry and corrugates into streaks along the view direction.
    // Taken either way up: standing in a basin the eye is under the reference
    // sphere, looking at it from below.
    float grazing = max(abs(dot(d, toCamera / dist)), 0.03);
    return (dist / uRadius) / uPixelsPerRadian * min(1.0 / grazing, 32.0);
  }

  /** Height of the drawn surface above the reference radius, in kilometres. */
  float surfaceHeightKm(vec3 d, float pixelAngle) {
    // Relief finer than the vertex spacing cannot be carried by the mesh, only
    // aliased by it: each vertex would land on a different phase of a crater too
    // small to draw, and as the camera moved and the detail faded in and out the
    // ground would visibly reshape itself underfoot. That relief is left to the
    // fragment stage, which shades it per pixel.
    float h = demHeight(d, pixelAngle) * uDemStrength + proceduralHeight(d, max(pixelAngle * 5.0, ${SMOOTH_GROUND_KM.toFixed(5)} / uRadius));
    // A sea is drawn by flooding the terrain rather than by laying a second
    // sphere over it: below the waterline the drawn surface is the waterline.
    // Doing it here rather than only in the fragment stage is what makes the
    // horizon of an ocean world straight, and what stops a seabed trench from
    // showing through the water as a dent in the silhouette.
    return uSeaLevelKm > 0.0 ? max(h, uSeaLevelKm) : h;
  }
`;

const VERTEX = /* glsl */ `
  precision highp float;

  #include <common>
  #include <logdepthbuf_pars_vertex>

  attribute vec2 grid;
  attribute float skirt;
  attribute vec3 iOrigin;
  attribute vec3 iRight;
  attribute vec3 iUp;
  attribute float iLevel;
  attribute float iMorph;
  attribute float iSlot;

  // Heights already worked out for this patch, one texel per grid vertex.
  uniform sampler2D uPatchHeights;
  uniform float uPatchCache;
  uniform float uPatchColumns;

  uniform float uFlattening;
  uniform float uPatchResolution;
  // Negative to use each patch's own morph, which is what rendering does. Pinning
  // it instead is how the terrain continuity check measures the size of the pop
  // the morph removes, by holding the camera still and comparing a tessellation
  // against the same one with a level added.
  //
  // uMorphLevel picks which level the pinned value applies to; every other level
  // is unmorphed. That targeting is the whole point. Pinning all levels at once
  // would collapse each of them onto its own parent, so the deep patches would be
  // measured against a coarsened version of the thing they are supposed to match
  // rather than against the thing itself. Negative applies it to every level.
  uniform float uMorphOverride;
  uniform float uMorphLevel;
  uniform float uSkirtScale;
  uniform vec3 uTideDir;
  uniform float uTidal;

  varying vec3 vDir;
  varying float vLevel;
  varying float vSkirt;
  varying float vHeight;
  varying vec3 vLocal;
  varying vec3 vRel;

  attribute vec3 iBase;
  // From the camera to the point iBase is measured from.
  uniform vec3 uBaseShift;
  uniform mat3 uViewRotation;
  uniform float uWaveTime;
  uniform vec3 uCameraRel;
  uniform float uWaves;
  ${WAVES_GLSL}

  ${SURFACE_UNIFORMS_GLSL}
  ${TERRAIN_GLSL}
  ${FRACTURE_GLSL}
  ${RELIEF_GLSL}
  ${HEIGHT_GLSL}

  float storedHeight(vec2 at) {
    ivec2 tile = ivec2(mod(iSlot, uPatchColumns), floor(iSlot / uPatchColumns));
    int size = int(uPatchResolution) + 1;
    return texelFetch(uPatchHeights, tile * size + ivec2(floor(at * uPatchResolution + 0.5)), 0).r;
  }

  void main() {
    // Slide this vertex onto the parent patch's lattice, by iMorph.
    //
    // A child patch has the same vertex count as its parent over half the span,
    // so every other one of its vertices sits exactly on a parent vertex and the
    // ones between do not. Rounding each index to the nearest even one therefore
    // collapses the in-between vertices onto their neighbours, and the surface
    // that survives passes only through points the parent also has: at iMorph = 1
    // the child is the parent, triangle for triangle, and the moment the quadtree
    // swaps one for the other nothing on screen moves.
    //
    // Rounding rather than averaging is the point. Averaging would put the vertex
    // halfway along the parent's edge in cube space, which is not where the
    // parent's surface is — the parent interpolates its own two vertices linearly,
    // and the sphere and its relief both curve away from that line.
    float morph = iMorph;
    if (uMorphOverride >= 0.0) {
      morph = (uMorphLevel < 0.0 || abs(iLevel - uMorphLevel) < 0.5) ? uMorphOverride : 0.0;
    }
    vec2 lattice = floor(grid * uPatchResolution * 0.5 + 0.5) * 2.0 / uPatchResolution;
    vec2 warped = mix(grid, lattice, morph);

    vec3 cube = iOrigin + warped.x * iRight + warped.y * iUp;
    vec3 dir = normalize(cube);

    // Part way through a morph the vertex lies on the line between two grid
    // points, so its height does too.
    float height = uPatchCache > 0.5 && iSlot >= 0.0
      ? mix(storedHeight(grid), storedHeight(lattice), morph)
      : surfaceHeightKm(dir, pixelAngleAt(dir));

    // Skirt vertices drop below the surface so the curtain fills any crack
    // against a coarser neighbour. The gap it has to cover is the relief across
    // one quad, not across the whole patch, so the depth is scaled by the quad
    // spacing; sizing it off the patch made curtains deep enough to show through
    // the limb as a hatched band.
    float quadArc = length(iRight) / uPatchResolution;
    if (skirt > 0.5) height -= (quadArc * uRadius * 0.25 + 0.004) * uSkirtScale;

    vec3 local = dir * (uRadius + height);
    local *= uAxisScale;
    if (uTidal > 0.001) {
      float c = dot(dir, uTideDir);
      local += dir * (uRadius * uTidal * (3.0 * c * c - 1.0));
    }

    vDir = dir;
    vLevel = iLevel;
    vSkirt = skirt;
    vHeight = height;
    vLocal = local;

    // Relative to the eye by way of the patch's own corner. A position a
    // planet's radius long has about half a metre of precision in single float,
    // which as a vertex height is a pit or a bump at every step. So the corner
    // arrives already measured from near the camera, and only the way from the
    // corner to this vertex is worked out here: the difference of the two unit
    // vectors, written so that nothing large is ever subtracted.
    vec3 along = warped.x * iRight + warped.y * iUp;
    float l0 = length(iOrigin);
    float l1 = length(cube);
    vec3 turn = along / l1 - iOrigin * ((2.0 * dot(iOrigin, along) + dot(along, along)) / (l0 * l1 * (l0 + l1)));
    vec3 rel = iBase + uBaseShift + (uRadius * turn + dir * height) * uAxisScale;
    if (uTidal > 0.001) {
      float c = dot(dir, uTideDir);
      rel += dir * (uRadius * uTidal * (3.0 * c * c - 1.0));
    }
    // The sea heaves where the mesh is fine enough to carry it. Half the height
    // the shading draws, so that a crest never reaches a walker's eyes.
    float quadM = quadArc * uRadius * 1000.0;
    float wetHere = uSeaLevelKm > 0.0 ? 1.0 - smoothstep(0.00002, 0.0004, height - uSeaLevelKm) : 0.0;
    if (uWaves > 0.0 && wetHere > 0.0 && quadM < 24.0 && skirt < 0.5) {
      vec3 m = (uCameraRel + rel) * 1000.0;
      float lift = (seaWaves(vec2(dot(m, uSeaEast), dot(m, uSeaNorth)), uWaveTime, quadM * 1.5).x - 0.8) * 0.3;
      rel += dir * lift * 0.001 * wetHere * uWaves * (1.0 - smoothstep(300.0, 900.0, length(rel) * 1000.0));
    }
    if (uSwell.x > 0.0) rel += dir * greatSwell(uCameraRel + rel, length(rel)).x * wetHere;
    vRel = rel;
    gl_Position = projectionMatrix * vec4(uViewRotation * rel, 1.0);

    #include <logdepthbuf_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;

  #include <common>
  #include <logdepthbuf_pars_fragment>

  uniform float uRadius;
  uniform sampler2D uColourMap;
  uniform float uToned;
  uniform vec3 uToneDark;
  uniform vec3 uToneMid;
  uniform vec3 uToneLight;
  uniform float uFill;
  uniform sampler2D uCloudMap;
  uniform float uHasClouds;
  uniform sampler2D uNightMap;
  uniform sampler2D uOceanMap;
  uniform sampler2D uDemMap;
  uniform sampler2D uNormalMap;
  uniform vec4 uDem;
  uniform float uHasDem;
  uniform float uHasNormal;
  uniform float uHasColourMap;
  uniform float uOwnTexture;
  uniform float uHasNight;
  uniform float uHasOcean;
  uniform vec3 uPaletteA;         // base ground
  uniform vec3 uPaletteB;         // the other province
  uniform vec3 uPaletteC;         // patchy accent within both
  uniform vec3 uPaletteD;         // frost
  uniform float uPaletteFreq;
  uniform float uIceLatitude;     // |sin(latitude)| where frost begins, 0 for none
  uniform float uSurfaceSeed;
  uniform float uDemStrength;
  uniform float uCraterFreq;
  uniform float uCraterOctaves;
  uniform float uCraterDepth;
  uniform float uCraterDensity;
  uniform float uComplexKm;
  uniform float uMarkContrast;
  uniform float uFractureTint;
  uniform float uRoughness;
  uniform vec3 uSunDir;           // body frame, unit
  uniform vec3 uSunColour;
  uniform float uSunIntensity;
  uniform vec3 uCameraLocal;      // body frame, km
  uniform vec3 uAlbedoBoost;
  uniform float uPhotometry;      // 0 = lambert, 1 = Lommel-Seeliger regolith
  uniform vec3 uAtmosphereTint;
  uniform float uAtmosphereDensity;
  uniform float uHazeK;           // air extinction per km at the camera, 0 = off
  uniform float uSpecular;
  uniform float uPixelsPerRadian;
  uniform float uPolarSmooth;
  uniform float uBanding;         // 0 for a solid surface; otherwise zonal cloud, at this belt scale
  uniform float uHeatGlow;        // thermal emission of a world hot enough to glow
  uniform vec3 uHeatColour;
  uniform float uMacroRelief;
  uniform float uTerrain;
  uniform float uContinentScale;
  uniform float uOceanRelief;
  uniform float uLandRelief;
  uniform float uTerrace;
  uniform float uTerraceKm;
  uniform float uIrregular;
  uniform float uWaist;
  uniform vec3 uAxisScale;
  uniform vec3 uTideDir;
  uniform float uTidal;
  uniform float uBasinFreq;
  uniform float uBasinDepth;
  uniform float uMicroDetail;
  uniform float uTerrainShadows;
  uniform float uSeaLevelKm;
  uniform vec3 uSeaDeep;
  uniform vec3 uSeaShallow;
  uniform float uVolumeClouds;
  uniform float uCloudCover;
uniform float uOvercast;
uniform float uOvercastSeen;
// Runs only while the camera is down near the ground, so from space lava holds still.
uniform float uLavaTime;
uniform float uWaveTime;
  uniform float uCloudFreq;
  uniform float uCloudHeight;
  uniform float uCloudSeed;
  uniform vec3 uCloudTint;
  uniform float uSlopeRock;
  uniform float uHasRings;
  uniform float uRingInner;
  uniform float uRingOuter;
  uniform sampler2D uRingMap;
  uniform float uHasRingMap;
  uniform float uSunAngular;
  uniform vec4 uOcculter;
  uniform vec4 uOcculter2;
  uniform vec3 uUmbraColour;
  uniform float uUmbraLight;
  uniform float uRingTau;
  uniform vec3 uShineDir;
  uniform vec3 uShineColour;
  uniform float uShine;

  varying vec3 vDir;
  varying float vLevel;
  varying float vSkirt;
  varying float vHeight;
  varying vec3 vLocal;
  // From the eye, at full precision; see the vertex stage.
  varying vec3 vRel;
  uniform vec3 uCameraRel;
  uniform float uSkyFill;

  ${SHADOW_GLSL}
  ${TERRAIN_GLSL}
  ${FRACTURE_GLSL}
  ${RELIEF_GLSL}
  ${GROUND_DETAIL_GLSL}
  ${CACHE_GLSL}
  ${FILTER_GLSL}

  vec2 dirToUv(vec3 d) {
    float lon = atan(d.z, -d.x);
    float lat = asin(clamp(d.y, -1.0, 1.0));
    return vec2(0.5 + lon / 6.2831853, 0.5 + lat / 3.14159265);
  }

  // Where longitude wraps, u jumps from 1 to 0 between neighbouring pixels and
  // the hardware reads that as the whole map in one pixel: the coarsest mip,
  // drawn as a dashed line down the globe. The gradient taken the short way
  // round the wrap is the true one.
  //
  // Towards a pole a texel column is 1/cos(latitude) times narrower on the
  // ground than it is tall, and the source maps fill those columns by
  // stretching the last good rows: seen close, they converge as radial
  // streaks. The footprint is widened to span that stretch, so the columns
  // are averaged into the ground they all came from.
  vec4 wrapTexture(sampler2D map, vec2 uv) {
    vec2 gx = dFdx(uv);
    vec2 gy = dFdy(uv);
    gx.x -= floor(gx.x + 0.5);
    gy.x -= floor(gy.x + 0.5);
    //
    // Magnified past a texel, a compressed map shows its own blocks and the
    // texel grid, so no map is read finer than two of its texels: the
    // procedural detail is what carries the ground below that.
    float width = float(textureSize(map, 0).x);
    float across = max(cos((uv.y - 0.5) * 3.14159265), 1e-4);
    float polar = smoothstep(0.86, 0.97, abs(uv.y - 0.5) * 2.0);
    float need = max(mix(0.0, 0.35 / across, polar), 2.0) / width;
    float have = max(max(length(gx), length(gy)), 1e-9);
    float grow = max(need / have, 1.0);
    return textureGrad(map, uv, gx * grow, gy * grow);
  }

  /** Gives a black and white map its world's colours, against its own average brightness. */
  vec3 toned(vec3 grey) {
    if (uToned < 0.5) return grey;
    const vec3 weigh = vec3(0.2126, 0.7152, 0.0722);
    float l = dot(grey, weigh);
    float x = l / max(dot(textureLod(uColourMap, vec2(0.5), 20.0).rgb, weigh), 0.01);
    vec3 hue = x < 1.0 ? mix(uToneDark, uToneMid, smoothstep(0.15, 1.0, x)) : mix(uToneMid, uToneLight, smoothstep(1.0, 2.6, x));
    return hue * (l / max(dot(hue, weigh), 0.02));
  }

  /**
   * Colour-map sample that does not pinch at the poles.
   *
   * Equirectangular maps put the whole pole on one row of texels. Sampling
   * that row as longitude winds around it draws a swirl — the circular blotch
   * on Saturn's north pole. Near the pole we average around the parallel, and we
   * never read the last percent of the image, where the source maps themselves
   * are stretched into noise.
   */
  vec3 sampleColourMap(vec3 dir, vec2 uv) {
    // Do not stretch the 79-degree parallel over the polar cap. Measured
    // maps already contain the poles; clamp only to their texel centres.
    float halfTexel = 0.5 / float(textureSize(uColourMap, 0).y);
    vec2 clamped = vec2(uv.x, clamp(uv.y, halfTexel, 1.0-halfTexel));
    vec3 albedo = wrapTexture(uColourMap, clamped).rgb;
    if (uPolarSmooth < 0.01) return toned(albedo);
    float pole = smoothstep(0.55, 0.80, abs(dir.y));
    if (pole < 0.01) return toned(albedo);
    vec3 ring = vec3(0.0);
    for (int i = 0; i < 8; i++) {
      float u = (float(i) + 0.5) / 8.0;
      ring += texture2D(uColourMap, vec2(u, clamped.y)).rgb;
    }
    ring *= 0.125;
    return toned(mix(albedo, ring, pole * uPolarSmooth));
  }

  /**
   * Albedo for a body we have never photographed.
   *
   * Almost everything this renderer can reach falls into that category. Nineteen
   * moons have been mapped; there are getting on for two hundred named ones, and
   * beyond them several thousand known planets around other stars and an
   * unbounded number of invented ones. Refusing to draw a body without imagery
   * would leave the great majority of the sky empty, so the colour comes from the
   * same noise the relief does.
   *
   * The structure is deliberately the one real bodies have: broad provinces of
   * differing material — lunar maria against highlands, Iapetus' two hemispheres,
   * Pluto's nitrogen plains — rather than uniform tinting. Latitude decides where
   * frost sits, since that is a temperature boundary and follows lines of
   * latitude on any body with an atmosphere or an ice budget.
   */
  /**
   * Cloud-top colour for a world with no surface.
   *
   * A giant's markings follow its rotation rather than any geography: zonal
   * jets shear cloud into belts that run the whole way round, so colour is
   * very nearly a function of latitude alone. The isotropic field that gives a
   * rocky world its continents is exactly the wrong structure here, and using
   * it was half of why these planets did not read as planets — blotches where
   * there should be bands, and nothing at all once the exposure clipped.
   *
   * Belt widths come from noise in latitude rather than a periodic function,
   * so they vary instead of repeating; the latitude fed in is displaced by a
   * broad field so the boundaries meander instead of ruling straight lines;
   * and the eddies inside a belt are sampled from a field squashed across
   * latitude, which stretches them along the flow the way shear does.
   */
  uniform vec4 uExoWeather;
  vec3 zonalAlbedo(vec3 dir, float pixelAngle) {
    float latitude = clamp(dir.y, -1.0, 1.0);

    // Boundaries waver. Perfect rings read as a machined object, not weather.
    float meander = fbmd(dir * 1.9 + uSurfaceSeed, 3, 2.1, 0.5).x;
    float zone = latitude + meander * 0.045;

    // Sampled along the axis only, so each parallel is one colour. Two scales
    // give broad belts with narrower ones inside them.
    // uBanding scales the belts too: a fast rotator has more, narrower jets.
    float wide = fbmd(vec3(0.0, zone * 3.6 * uBanding, 0.0) + uSurfaceSeed, 3, 2.0, 0.5).x;
    float fine = fbmd(vec3(0.0, zone * 12.0 * uBanding, 0.0) + uSurfaceSeed * 1.7, 2, 2.0, 0.5).x;
    float belt = clamp(0.5 + 0.60 * wide + 0.24 * fine, 0.0, 1.0);

    if(uExoWeather.x>0.0)belt=clamp(.5+(belt-.5)*uExoWeather.y,0.0,1.0);
    vec3 colour = mix(uPaletteA, uPaletteB, smoothstep(0.30, 0.70, belt));

    // Eddies, stretched along the flow: squashing the sample across latitude
    // makes each feature many times longer in longitude than it is deep.
    vec3 sheared = vec3(dir.x, dir.y * 4.5, dir.z) * (uPaletteFreq * 2.4) + uSurfaceSeed;
    float storm = fbmd(sheared, 4, 2.17, 0.5).x * 0.5 + 0.5;
    colour = mix(colour, uPaletteC, smoothstep(0.60, 0.94, storm) * 0.6);

    // Smaller eddies ride on the large belts, filtered at the pixel footprint.
    int eddyOct=int(clamp(log2(.35/max(pixelAngle*uPaletteFreq*14.4,1e-8)),1.0,5.0));
    float eddies=fbmd(sheared*6.0+29.1,eddyOct,2.09,.5).x;
    colour*=.94+eddies*.3;

    if(uExoWeather.x>1.5){
      // Local spherical vortices: a dark eye and warped spiral cloud filaments,
      // not another set of latitude stripes. Locations persist with the seed.
      int count=uExoWeather.x>3.5?3:uExoWeather.x>2.5?1:2;
      for(int i=0;i<3;i++){
        if(i>=count)break;
        float lon=uExoWeather.w+float(i)*2.39996;
        float lat=-.35+float(i)*.42+.12*sin(uSurfaceSeed);
        vec3 centre=vec3(cos(lat)*cos(lon),sin(lat),cos(lat)*sin(lon));
        vec3 east=vec3(-sin(lon),0.0,cos(lon)),north=cross(centre,east);
        vec3 delta=dir-centre;float facing=dot(dir,centre);
        vec2 uv=vec2(dot(delta,east),dot(delta,north))/uExoWeather.z;
        float r=length(uv),mask=exp(-r*r*2.0)*smoothstep(.5,.9,facing);
        if(mask>.002){
          float angle=atan(uv.y,uv.x)+1.6*exp(-r*r);
          vec3 spiral=vec3(cos(angle)*r,sin(angle)*r,float(i)*7.1+uSurfaceSeed);
          int vortexOct=int(clamp(log2(.35*uExoWeather.z/max(pixelAngle*24.0,1e-8)),1.0,3.0));
          float threads=fbmd(spiral*3.5,vortexOct,2.07,.5).x;
          vec3 stormColour=mix(uPaletteB*.55,uPaletteC,smoothstep(-.25,.25,threads));
          stormColour*=.55+.45*smoothstep(.04,.28,r);
          colour=mix(colour,stormColour,mask*.95);
        }
      }
      if(uExoWeather.x>3.5)colour=mix(colour,mix(uPaletteB,uPaletteC,smoothstep(.25,.7,storm)),.5);
    }

    // The poles run out of zonal structure and go flat and a little darker,
    // which is what the polar hoods of both solar-system giants do.
    float hood = smoothstep(0.70, 0.99, abs(latitude));
    colour = mix(colour, mix(uPaletteA, uPaletteB, 0.5) * 0.86, hood * 0.7);

    return colour;
  }

  uniform float uNaturalSurface;
  uniform float uSnow;
  ${GROUND_LIFE_GLSL}
  ${SURFACE_PATTERN_GLSL}
  // How deep in a crack of the photographed ground this point is.
  float gFissure = 0.0;
  uniform float uWaves;
  ${WAVES_GLSL}
  ${LAVA_GLSL}
  vec3 proceduralAlbedo(vec3 dir, float pixelAngle) {
    if (uBanding > 0.001) return zonalAlbedo(dir, pixelAngle);

    // Turned off the axes, where the noise lattice would otherwise show as a
    // straight edge down the middle of a continent.
    const mat3 TURN = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);
    vec3 p = (uNaturalSurface > 0.5 ? TURN * dir : dir) * uPaletteFreq + uSurfaceSeed;

    // Two independent fields: one broad enough to make continents, one finer for
    // the patchiness within them. Using one field for both would tie the size of
    // a province to the size of the mottling inside it.
    vec4 patches = fbmd(p * 4.3 + 17.0, 3, 2.31, 0.5);
    float mottle = patches.x * 0.5 + 0.5;
    // An invented world's provinces are drawn out along the finer field, so
    // their edges run in tongues and streaks rather than round blotches.
    float province = fbmd(p + patches.yzw * 0.1 * uNaturalSurface, 4, 2.11, 0.5).x * 0.5 + 0.5;

    vec3 colour = mix(uPaletteA, uPaletteB, smoothstep(0.28, 0.72, province));
    colour = mix(colour, uPaletteC, smoothstep(0.58, 0.95, mottle) * 0.75);

    if (uIceLatitude > 0.0 && uIceLatitude < 1.0) {
      // Caps are ragged, not drawn with a compass: the noise that breaks up the
      // surface also breaks up where frost survives, which is what gives real
      // polar caps their fingers reaching down towards the equator.
      float latitude = abs(dir.y);
      float edge = latitude + (mottle - 0.5) * 0.18;
      colour = mix(colour, uPaletteD, smoothstep(uIceLatitude - 0.1, uIceLatitude + 0.06, edge));
    }

    float strata=0.0;
    if(uNaturalSurface>.5){
      int octaves=int(clamp(log2(.35/max(pixelAngle*uPaletteFreq*9.0,1e-8)),1.0,6.0));
      strata=fbmd(p*9.0+37.2,octaves,2.09,.55).x;
      colour*=.88+strata*.95;
      colour=mix(colour,uPaletteC*.8,smoothstep(.03,.28,strata)*.25);
    }
    if(uExoMountains.z>0.5){
      // Each geology has its own material pattern, not the same mottling
      // recoloured. Sample in spherical coordinates so there are no UV poles.
      float kind=uExoMountains.z;
      // Reuse the seeded province fields instead of evaluating six additional
      // noise octaves per pixel. Their frequency already varies per world.
      // The finest field frays the edges of the broad ones, so that provinces
      // meet in detail down to the pixel instead of in a blur.
      float broad=province*2.0-1.0+strata*.75;
      float veins=mottle*2.0-1.0+strata*.5;
      // Keep the planet's unique mineral palette. Hard-coded family colours
      // here used to erase all the variation supplied by the catalogue seed.
      float weathering=smoothstep(-.5,.5,broad);
      if(kind<1.5)weathering=smoothstep(-.4,.4,broad+.35*veins);
      else if(kind<2.5)weathering=smoothstep(-.35,.45,broad-.2*veins);
      else if(kind<3.5){
        // Broken sedimentary provinces, not latitude stripes like a gas giant.
        weathering=smoothstep(-.45,.5,broad+veins*.65);
      }else if(kind<4.5)weathering=smoothstep(-.4,.55,veins+broad*.4);
      else if(kind>5.5)weathering=smoothstep(-.45,.25,broad);
      vec3 minerals=mix(uPaletteB,uPaletteA,weathering);
      minerals=mix(minerals,uPaletteC,smoothstep(-.05,.6,veins)*.45);
      colour=mix(colour,minerals,.75)*(.92+.12*veins);
      colour=surfacePattern(dir,colour,patches,province,strata);
    }
    if (uMolten.w > 0.5) {
      // Never lit: everything that can freeze has ended up on the far side.
      float far = dot(dir, uSunDir) + (province - 0.5) * 0.35;
      colour = mix(uPaletteD, colour, smoothstep(-0.1, 0.12, far));
    }
    if (uGroundLife > 0.0) {
      // Things grow over the richer half of the land and thin out toward the
      // poles, leaving the rest bare.
      float rich = 1.0 - smoothstep(0.42, 0.62, province + (mottle - 0.5) * 0.35 + strata * 0.3);
      gGrown = uGroundLife * rich * (1.0 - smoothstep(0.7, 0.92, abs(dir.y)));
      colour = mix(colour, uLifeTint * (0.8 + 0.5 * mottle + strata * 0.5), gGrown * 0.85);
    }
    return colour;
  }

  /**
   * Surface normal. The procedural terms contribute their analytic gradients and
   * the measured elevation contributes a baked normal, both faded to what this
   * fragment can resolve. Also returns how much of the sun the local relief
   * blocks, which is computed here because it falls out of the same crater walk.
   */
  float gFloodFill;
  // Under open lava.
  bool gDrowned = false;
  // How far this point stands proud of the ground round it, as a slope.
  float gStanding = 0.0;
  vec2 gSwell = vec2(0.0);
  ${CLOUD_SHADOW_GLSL}

  /**
   * The procedural relief read from the terrain cache, at the level whose texel
   * matches this fragment's footprint. Returns how much of the answer the cache
   * could give: none outside it, part where its last level fades out.
   */
  float cachedTerrain(vec3 dir, float footprint, out vec4 terrain, out vec2 marks, out float shadow) {
    terrain = vec4(0.0);
    marks = vec2(0.0);
    shadow = 0.0;
    vec2 g = cachePlane(vRel);
    // Coarse enough for the footprint, and far enough down the stack that both
    // this level and the next one blended towards still cover the point.
    float lf = max(max(
      log2(max(cacheReach(g, 0), 1e-6) / 0.45),
      log2(max(footprint, 1e-12) / uCacheT0) - 0.35 * uNaturalSurface), 0.0);
    int level = int(lf);
    if (!cacheUsable(level)) return 0.0;
    float blend = smoothstep(0.5, 1.0, fract(lf));
    float h;
    vec4 relief = cacheRelief(g, level, h);
    float weight = 1.0;
    if (blend > 0.0) {
      if (cacheUsable(level + 1)) {
        float h1;
        vec4 relief1 = cacheRelief(g, level + 1, h1);
        relief = mix(relief, relief1, blend);
        h = mix(h, h1, blend);
      } else {
        weight = 1.0 - blend;
      }
    }
    terrain = vec4(h, relief.x * uCacheE + relief.y * uCacheN);
    marks = relief.zw;
    if (uTerrainShadows > 0.5 && !gDrowned) shadow = cacheShadow(g, dir, h, relief.xy, level);
    gStanding = cacheStanding(g, level) * weight;
    return weight;
  }

  vec3 surfaceNormal(
    vec3 dir, float pixelAngle, float footprint, out float shadow, out vec2 marks,
    out float fracture, out float groundKm
  ) {
    // Accumulated as a dimensionless slope, kilometres of rise per kilometre of
    // run. The procedural terms differentiate with respect to direction, so they
    // arrive as km per radian and have to be divided by the radius to become a
    // slope; the baked normal is already a slope.
    float perRadian = 1.0 / uRadius;

    // The same arithmetic the vertex stage displaced with, so the shading agrees
    // with the silhouette. Getting these out of step reads as a body lit from
    // slightly the wrong direction.
    //
    // Octave count comes from this fragment's own distance, not the body's. At
    // low altitude the ground underfoot and the horizon differ by orders of
    // magnitude, so a single figure for the whole body either aliases in the
    // distance or throws away detail nearby.
    vec4 cached;
    vec2 cachedMarks;
    float cachedShadow;
    float analytic = 1.0;
    if (uCacheOn > 0.5) {
      analytic = 1.0 - cachedTerrain(dir, footprint, cached, cachedMarks, cachedShadow);
    }
    vec4 terrain = vec4(0.0);
    shadow = 0.0;
    marks = vec2(0.0);
    fracture = 0.0;
    gFloodFill = 0.0;
    if (analytic > 0.0) {
      terrain = proceduralTerrain(
        dir, pixelAngle, uSunDir, uTerrainShadows, shadow, marks, fracture, gFloodFill);
    }
    if (analytic < 1.0) {
      terrain = mix(cached, terrain, analytic);
      marks = mix(cachedMarks, marks, analytic);
      shadow = mix(cachedShadow, shadow, analytic);
    }
    // The seabed, before any flooding: the caller needs the depth of the water
    // over this point, and reading it back from the flooded height would give
    // zero everywhere under the sea. Procedural relief only, which is all a
    // flooded world has — the bodies with a measured elevation map are the ones
    // with a measured ocean mask, and they take the other path.
    groundKm = terrain.x;
    vec3 slope = terrain.yzw * perRadian;

    if (uTidal > 0.001) {
      slope += 6.0 * uTidal * dot(dir, uTideDir) * uTideDir;
    }
    float microFade = smoothstep(3.5e-4, 6e-5, pixelAngle);
    if (uMicroDetail > 0.001 && microFade > 0.001) {
      vec4 pebbles = fbmd(dir * 280.0 + uSurfaceSeed, 4, 2.07, 0.48);
      slope += pebbles.yzw * 280.0 * uMicroDetail * microFade;
    }

    if (uHasNormal > 0.5 && uDemStrength > 0.001) {
      // Measured slopes come from a baked normal map rather than differences of
      // the packed elevation. That map is an ordinary 8-bit texture, so the
      // hardware mipmaps and anisotropically filters it: shading stays sharp
      // underfoot and quiet at the limb, whereas differencing the elevation
      // needed a stencil wide enough to smear the surface into streaks.
      vec2 normalUv = dirToUv(dir);
      vec4 sampled = wrapTexture(uNormalMap, normalUv);
      float normalTexel = 6.2831853 / float(textureSize(uNormalMap, 0).x);
      float magnified = (1.0 - smoothstep(0.5, 1.0, pixelAngle / normalTexel))
        * (1.0 - smoothstep(0.976, 0.999, abs(dir.y)));
      if (magnified > 0.0) sampled = mix(sampled, bilinearExact(uNormalMap, normalUv), magnified);
      vec3 packed = normalize(sampled.xyz * 2.0 - 1.0);
      vec3 north = normalize(vec3(0.0, 1.0, 0.0) - dir * dir.y);
      vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), dir));
      // The floor on the vertical component bounds the slope this can produce.
      // Filtering shortens a normal and JPEG softens it, either of which drives
      // the vertical component towards zero; dividing by it unguarded turned
      // ordinary hillsides into slopes of hundreds, drawn as hard bright ridges
      // wherever the mip level changed.
      float z = max(packed.z, 0.25);
      slope += (east * (-packed.x / z) + north * (packed.y / z)) * uDemStrength;
    }

    if (uNaturalSurface > 0.5 && uTestWorld < 0.5) {
      // From orbit a true slope is under a pixel's worth of shading. Drawn
      // steeper with distance, the way a relief map is, ranges and basins still
      // show; at walking height nothing is added.
      slope *= 1.0 + 2.6 * smoothstep(0.00004, 0.0008, pixelAngle);
    }

    // Tangential slope tilts the sphere normal away from the radial direction.
    vec3 tangential = slope - dot(slope, dir) * dir;
    // The vertex stage squashes the sphere onto a triaxial ellipsoid, so the
    // normal has to be carried through the same map. Normals transform by the
    // inverse transpose, which for a diagonal scale is the reciprocal.
    return normalize((dir - tangential) / uAxisScale);
  }

  uniform float uGroundNear;
  ${GROUND_PHOTO_GLSL}
  ${HIDDEN_GROUND_GLSL}

  void main() {
    #include <logdepthbuf_fragment>
    if (hiddenGround(vRel)) {
      gl_FragColor = vec4(0.0);
      return;
    }

    vec3 dir = normalize(vDir);
    vec2 uv = dirToUv(dir);
    vec3 view = normalize(-vRel);

    // A pixel near the limb covers far more ground than one at the sub-camera
    // point, by roughly one over the cosine of the incidence angle. Procedural
    // detail is faded out over that wider footprint rather than sampled through
    // it, which is what stops the foreshortened part of the disc from aliasing.
    float grazing = max(dot(dir, view), 0.02);
    float footprintScale = min(1.0 / grazing, 24.0);
    // Angular size of one pixel projected onto this fragment's own surface.
    float pixelAngle = (length(vRel) / uRadius) / uPixelsPerRadian * footprintScale;
    float craterShadow;
    vec2 craterMarks;
    float fractureDepth;
    float groundKm;
    // The cache is isotropic, so it is read at the mean of the footprint's two
    // sides: the long one alone blurs the ground, the short one aliases it.
    float footprint = (length(vRel) / uRadius) / uPixelsPerRadian * sqrt(footprintScale);
    float smoothest = ${SMOOTH_SHADE_KM.toFixed(5)} / uRadius * uPhotoReady * min(dot(uGroundKind, vec4(4.0)), 1.0);
    // Lava covers whatever lies under it, so where a melt sea is wide open the
    // ground beneath is not worked out at all, nor the shadows on it.
    float crust = 0.0;
    float openMelt = 0.0;
    if (uMolten.x > 0.001 && uBanding < 0.001) {
      vec3 hp = dir * uPaletteFreq * 5.0 + uSurfaceSeed;
      int fineness = int(clamp(log2(0.35 / max(pixelAngle * uPaletteFreq * 5.0, 1e-8)), 2.0, 5.0));
      // The whole field stirs: slow enough that a pool stays where it was.
      vec3 stir = fbmd(dir * uPaletteFreq * 2.0 + vec3(0.0, uLavaTime * 0.02, uSurfaceSeed), 2, 2.1, 0.5).yzw;
      crust = fbmd(hp + stir * 0.05, fineness, 2.2, 0.55).x;
      if (uMolten.z > 0.5) {
        // Rafts of dark crust, breaking up and thinning out toward the point
        // where the star stands overhead.
        float under = smoothstep(0.35, 0.98, dot(dir, uSunDir));
        float open = smoothstep(0.0, 0.16, crust - 0.3 + under * 0.62);
        float leads = under * (1.0 - smoothstep(0.0, 0.045, abs(crust)));
        openMelt = max(open * (0.35 + 0.65 * under), leads * 0.8);
      }
    }
    gDrowned = openMelt > 0.5 && uMolten.x > 0.46 && uSeaLevelKm <= 0.0;
    vec3 normal = surfaceNormal(
      dir, max(pixelAngle, smoothest), max(footprint, smoothest), craterShadow, craterMarks, fractureDepth, groundKm);
    if (uTestWorld > 0.5 && uCacheOn < 0.5) {
      // At orbital footprints use the band-limited elevation for coverage as
      // well as colour: subpixel islands must not alternate land/water pixels.
      float distant = smoothstep(.00008,.0008,pixelAngle);
      groundKm = mix(groundKm,gTestFilteredHeight,distant);
      normal = normalize(mix(normal,dir,smoothstep(.0002,.003,pixelAngle)));
    }

    if(uExoMountains.x>0.0){
      groundKm+=gExoHeightDelta*smoothstep(.00008,.0008,pixelAngle);
      normal=normalize(mix(normal,dir,smoothstep(.0002,.003,pixelAngle)));
    }
    // How far under water this point is, and how much of the sea's own character
    // it should take on. Shallow water keeps the colour of what is below it,
    // which is what draws the shelf around a coastline; deep water does not.
    float depthKm = uSeaLevelKm > 0.0 ? uSeaLevelKm - groundKm : -1.0;
    // Integrate the coastline over the screen pixel instead of thresholding
    // unresolved relief into a field of single-pixel islands.
    // Close to, the edge of the water is an edge.
    float shoreWidth = max(mix(0.0006, max(uSeaLevelKm * 0.012, 0.02), smoothstep(0.002, 0.4, pixelAngle * uRadius)), fwidth(depthKm));
    float wet = uSeaLevelKm > 0.0
      ? smoothstep(-shoreWidth*.5, shoreWidth, depthKm)
      : 0.0;
    if (wet > 0.0) {
      // Water is flat. Taking the sphere normal back over the seabed's is what
      // makes a sea read as a sea rather than as blue-painted hills, and it is
      // also what lets the sun glint hold together across it.
      normal = normalize(mix(normal, dir, wet));
      craterShadow *= 1.0 - wet;
      if (uSwell.x > 0.0) {
        gSwell = greatSwell(uCameraRel + vRel, length(vRel));
        normal = normalize(normal - uSeaEast * gSwell.y * wet);
      }
    }

    // Stones and soil underfoot, on dry ground and only where a pixel is small
    // enough to show them.
    vec3 terrainNormal = normal;
    float terrainSteep = 1.0 - max(dot(normal, dir), 0.0);
    float detailShade = 1.0;
    // The mean of the footprint's two sides rather than its long one: fading
    // on the long side clears the stones off the ground twenty metres out.
    float footprintM = length(vRel) * 1000.0 / uPixelsPerRadian * sqrt(footprintScale);
    // Close to, the ground is photographs; the older layers carry on from where
    // those blur out, so no pixel pays for both.
    float photo = 0.0;
    if (uRockDensity > 0.001 && footprintM < mix(200.0, 1200.0, uGroundRelief)) {
      float dry = (1.0 - (uHasOcean > 0.5 ? wrapTexture(uOceanMap, uv).r : wet)) * (1.0 - vSkirt);
      photo = photoCover(footprintM, dry);
      // The shadow walk is stepped too coarsely for hollows a stride across and
      // draws them as ink blots. The photographs have their own shading there.
      // What a hill throws from further off falls on the stones all the same.
      craterShadow = max(craterShadow * (1.0 - 0.8 * photo), gFarShadow * (1.0 - wet));
      if (photo < 0.99) {
        detailShade = groundDetail(dir, (uCameraRel + vRel) * 1000.0, vHeight * 1000.0, footprintM, dry * (1.0 - photo), view, normal);
      }
    }

    if (uTestWorld > 0.5) {
      float softer = max(testRegion(dir,3)*0.25,max(testRegion(dir,2)*0.78, max(testRegion(dir,4)*0.65,testRegion(dir,1)*0.35)));
      softer=max(softer,.9*(1.0-smoothstep(.04,.18,terrainSteep)));
      detailShade = mix(detailShade,1.0,softer);
      normal = normalize(mix(normal,terrainNormal,softer));
    }

    // The colour map runs out of resolution long before the geometry does: on a
    // moon mapped at a kilometre per pixel, everything below a kilometre is a
    // blur. Procedural craters already carry the relief below that scale, and
    // these marks carry its albedo — bright ejecta from fresh impacts, dark
    // crater floors — so the surface keeps contrast at scales the spacecraft
    // never resolved instead of dissolving into a smooth grey wash.
    // The test-world biome replaces this colour below; avoid evaluating two
    // complete planetary materials for every ground pixel.
    vec3 albedo = (uTestWorld > .5 || gDrowned ? vec3(0.03) : uHasColourMap > 0.5 ? sampleColourMap(dir, uv) : proceduralAlbedo(dir, pixelAngle))
      * uAlbedoBoost;
    if (uOwnTexture > 0.0 && uHasColourMap > 0.5) {
      // Magnified past its texels a photograph is smudges, so close in only
      // its broadest tone is kept — mare against highland — and the texture
      // is the ground's own: mottling down to the pixel, and steep faces
      // brighter, where slumping keeps exposing fresh, unweathered rock.
      float mapTexel = 6.2831853 / float(textureSize(uColourMap, 0).x);
      float own = uOwnTexture * smoothstep(1.5, 0.3, pixelAngle / mapTexel);
      if (own > 0.0) {
        vec3 broad = toned(textureLod(uColourMap, vec2(uv.x, clamp(uv.y, 0.0001, 0.9999)), 6.0).rgb) * uAlbedoBoost;
        float freq = uErosionFreq * 0.7;
        int octaves = int(clamp(log2(0.5 / max(pixelAngle * freq, 1e-12)), 1.0, 9.0));
        float mottle = fbmd(dir * freq + 31.0, octaves, 2.03, 0.6).x;
        float steep = 1.0 - max(dot(normal, dir), 0.0);
        // Flats are fine dust, low in contrast; steep faces are bedrock the dust
        // cannot cling to — fresher, a touch bluer, and cracked into crags.
        vec3 own3 = broad * (1.0 + mottle * 0.35);
        float bare = smoothstep(0.05, 0.3, steep);
        if (bare > 0.0) {
          float crag = ridgedd(dir * freq * 2.3 + 11.0, min(octaves, 5)).x;
          vec3 bedrock = broad * vec3(0.96, 0.98, 1.03) * (1.15 + 0.9 * (crag - 0.5) + mottle * 0.3);
          own3 = mix(own3, bedrock * 1.35, bare);
        }
        albedo = mix(albedo, own3, own);
      }
    }
    // Kept deliberately gentle. Relief and its shadows are what make a crater
    // read as a crater; colour marks are a supporting cue, and pushed any harder
    // they turn a cratered plain into a field of painted spots.
    albedo *= 1.0 + craterMarks.x * uMarkContrast * 0.3;
    albedo *= 1.0 - craterMarks.y * uMarkContrast * 0.12;
    albedo *= 1.0 + fractureDepth * uFractureTint;
    albedo *= mix(detailShade, 1.0, uGroundRelief);
    // Enhanced materials use geological slope rather than individual grains.
    float steep = mix(1.0 - max(dot(normal, dir), 0.0), terrainSteep, uGroundRelief);
    if (uTerrain > 0.00001 && uHasColourMap < 0.5) {
      // Height above the shore, in units of the world's relief: bare rock on
      // the high ground and, on a world cold enough to keep ice caps, snow on
      // the peaks, thinning off the steepest faces where it cannot lie.
      float relief = uRadius * uTerrain;
      float above = (groundKm - max(uSeaLevelKm, 0.0)) / relief + (uSeaLevelKm > 0.0 ? 0.0 : 0.15);
      // Basins hold dark fines and high country is bleached, by height alone, so
      // the shape of the land can be read even with the sun behind you.
      if (uNaturalSurface > 0.5) albedo *= mix(0.62, 1.22, smoothstep(-0.5, 0.7, above));
      vec3 rock = mix(uPaletteC, uPaletteB, 0.45) * 0.85;
      albedo = mix(albedo, rock, smoothstep(0.22, 0.6, above) * 0.55);
      float snowline = mix(0.75, 0.42, clamp(abs(dir.y) * 1.2, 0.0, 1.0));
      float snow = smoothstep(snowline, snowline + 0.12, above) * (1.0 - smoothstep(0.25, 0.6, steep));
      albedo = mix(albedo, uPaletteD, snow * step(0.01, uIceLatitude) * uSnow);
    }
    if (uNaturalSurface > 0.5 && uTestWorld < 0.5 && uBanding < 0.001) {
      // Beds of rock laid down one on another, showing wherever a wall cuts
      // across them. Gently folded, so they are not contour lines.
      float bedKm = 0.09 + 0.16 * fract(uSurfaceSeed * 0.317);
      float widthKm = pixelAngle * uRadius;
      float cliff = smoothstep(0.03, 0.16, terrainSteep) * (1.0 - smoothstep(0.12, 0.5, widthKm / bedKm));
      if (cliff > 0.01) {
        float fold = noised(dir * uRadius / 9.0).x * 0.35 + noised(dir * uRadius / 1.7).x * 0.06;
        float s = (groundKm + fold) / bedKm;
        float layer = cwNoise(vec3(s, 3.7, uSurfaceSeed)) * 0.6 + cwNoise(vec3(s * 3.1, 9.1, uSurfaceSeed)) * 0.4;
        vec3 bed = mix(uPaletteB * 0.85, uPaletteC * 1.1, smoothstep(0.25, 0.75, layer));
        albedo = mix(albedo, bed, cliff * 0.28);
      }
      if (uTerrain > 0.00001 && uHasColourMap < 0.5) {
        // Bare broken rock where the ground is too steep to hold anything, pale
        // drift where it is not, and a ragged edge between them.
        float grain = uRadius / 0.35;
        int fine = int(clamp(log2(0.4 / max(pixelAngle * grain, 1e-12)), 0.0, 6.0));
        float broken = fine > 0 ? fbmd(dir * grain + 23.0, fine, 2.07, 0.55).x : 0.0;
        float exposed = smoothstep(0.03, 0.13, terrainSteep + broken * 0.022);
        vec3 stone = mix(uPaletteB, uPaletteC, 0.3) * (0.7 + 0.3 * broken);
        albedo = mix(albedo * 1.1, stone, exposed * 0.6);
      }
      // Fines wash off the crests and settle in the hollows.
      float proud = clamp(gStanding * 5.0, -1.0, 1.0);
      albedo = mix(albedo, albedo * mix(vec3(1.0), uPaletteB / max(max(uPaletteB.r, uPaletteB.g), max(uPaletteB.b, 0.02)), 0.6) * 0.72, max(-proud, 0.0));
      albedo *= 1.0 + 0.28 * max(proud, 0.0);
    }
    if (uSlopeRock > 0.001) {
      vec3 rock = mix(uPaletteC, uPaletteB, 0.35);
      albedo = mix(albedo, rock, smoothstep(0.08, 0.42, steep) * uSlopeRock);
    }
    if (uIceLatitude > 0.01 && uHasColourMap < 0.5) {
      albedo = mix(albedo, uPaletteD, smoothstep(uIceLatitude - 0.08, uIceLatitude + 0.04, abs(dir.y)) * (1.0 - steep * 0.7));
    }
    if (uNaturalSurface > 0.5) {
      // Even fresh snow gives back less than this once it lies on real ground;
      // past it the lit side clips to paper.
      float brightest = max(max(albedo.r, albedo.g), albedo.b);
      albedo *= min(1.0, 0.66 / max(brightest, 1e-3));
    }
    if (uTestWorld > 0.5) albedo = testBiomeColour(dir, groundKm, terrainSteep, pixelAngle);
    if (wet > 0.0 && uHasColourMap < 0.5) {
      // Deep ocean and continental shelf. The shelf colour is mixed with what is
      // under it so a sandy coast shows through the shallows and a dark one
      // does not, which is most of what makes a coastline look like one.
      float deep = smoothstep(0.0, max(uSeaLevelKm * 0.35, 0.2), depthKm);
      vec3 shelf = mix(albedo * 0.55 + uSeaShallow * 0.6, uSeaShallow, 0.55);
      albedo = mix(albedo, mix(shelf, uSeaDeep, deep), wet);
      if (uSwell.x > 0.0) {
        // Spray torn off the crest, and foam drawn down the face in streaks.
        vec3 on = uCameraRel + vRel;
        float share = gSwell.x / uSwell.x;
        vec2 streak = vec2(dot(on, uSeaNorth) * 9.0, dot(on, uSeaEast) * 1.6);
        float torn = fbmd(vec3(streak, uWaveTime * 0.05), 5, 2.2, 0.6).x;
        float white = smoothstep(0.62, 0.95, share + torn * 0.35) * 0.85
          + smoothstep(0.1, 0.5, share) * smoothstep(0.1, 0.55, torn) * 0.3;
        albedo = mix(albedo, vec3(0.62, 0.66, 0.67), clamp(white, 0.0, 0.9) * wet);
      }
    }

    // Out to the horizon the land carries on in the colours it has underfoot.
    if (uGroundLife > 0.0 && uHasColourMap > 0.5 && uGroundNear > 0.0) {
      float green = smoothstep(1.0, 1.25, albedo.g / max(albedo.b, 1e-4)) * smoothstep(0.86, 1.0, albedo.g / max(albedo.r, 1e-4));
      albedo = mix(albedo, vec3(0.092, 0.106, 0.046), 0.75 * green * uGroundNear);
    }
    if (photo > 0.01 && !gDrowned) {
      if (uTestWorld > 0.5) gGrown = max(testRegion(dir, 1), testRegion(dir, 6));
      else if (uHasColourMap > 0.5) {
        // On a mapped world, where the map is green.
        gGrown = uGroundLife * smoothstep(1.0, 1.25, albedo.g / max(albedo.b, 1e-4)) * smoothstep(0.86, 1.0, albedo.g / max(albedo.r, 1e-4));
      }
      // A cliff as it is drawn can be steeper than its smoothed normal says.
      // Only a cliff: on gentler ground the mesh's own triangles would show.
      vec3 facet = normalize(cross(dFdx(vRel), dFdy(vRel)));
      facet *= sign(dot(facet, dir));
      // Where the relief is cached its slope is known to the pixel, and going by
      // the triangles there laid rock and sand down in blocks.
      float cliffy = smoothstep(0.3, 0.5, 1.0 - dot(facet, dir)) * (1.0 - uCacheOn);
      float lie = max(terrainSteep, cliffy);
      facet = normalize(mix(normal, facet, cliffy));
      groundPhotos(dir, (uCameraRel + vRel) * 1000.0, vHeight * 1000.0, lie, -depthKm, facet, photo, albedo, normal);
    }

    // The colour someone standing there sees, out to the horizon.
    albedo *= mix(vec3(1.0), uGroundTint, uGroundNear);

    if (uHasOcean > 0.5) {
      // The map's sea has the air's own blue in it, which the sky pass adds
      // again. Open water by itself is nearly black; shallows keep their green.
      float open = wrapTexture(uOceanMap, uv).r;
      float shallow = smoothstep(0.02, 0.12, albedo.g - albedo.b * 0.55);
      albedo = mix(albedo, vec3(0.006, 0.020, 0.046), open * mix(0.82, 0.35, shallow));
    }

    // Apply grain and crevice contrast AFTER broad geological colour mixing.
    albedo *= mix(1.0, detailShade, uGroundRelief);

    float mu0 = dot(normal, uSunDir);
    float mu = max(dot(normal, view), 0.02);

    // Shadow geometry works off the body's smooth figure rather than vLocal.
    // Relief is metres to kilometres against a terminator set by the sun's
    // half-degree disc and against occulters tens of thousands of kilometres
    // away, so it cannot honestly move either edge — but vLocal carries it
    // faceted at the patch grid's resolution, and both transitions are narrow
    // enough that those facets showed up as a staircase along the edge. Relief
    // that genuinely shadows itself is the crater walk's job, and that works per
    // pixel.
    vec3 figure = dir * uAxisScale * uRadius;

    // Geometric night: the body's own bulk blocks the Sun. Perturbed crater
    // walls on the far side can still face the sun vector; they must not be lit.
    // The soft edge is the Sun's disc rising across the local horizon, so the
    // width of the terminator is the Sun's angular size and nothing else.
    float sunAng = max(uSunAngular, 4e-4);
    // Up is square to the figure and not away from its middle, which on a body
    // twice as long as it is wide put night where the sun still shone. A lumpy
    // one has no single horizon, so there its own slopes decide.
    float horizon = sunAboveHorizon(dot(normalize(dir / uAxisScale), uSunDir), max(sunAng, uIrregular * 1.2 + uWaist * 1.6));

    // Eclipses. Each occulter is a sphere in this body's frame — for a moon that
    // is its planet, for a planet one of its moons — and what it removes is a
    // fraction of the Sun's disc, so umbra, penumbra and the annular case are all
    // the same calculation. Two slots, because a moon can be eclipsed by its
    // planet while sitting in another moon's shadow.
    //
    // Worked out per surface point rather than for the body as a whole, which is
    // what gives the shadow's edge its curve as it crosses the disc.
    float eclipse = 1.0;
    if (uOcculter.w > 1.0) {
      eclipse *= 1.0 - sunCoveredBySphere(uOcculter.xyz - figure, uOcculter.w, uSunDir, sunAng);
    }
    if (uOcculter2.w > 1.0) {
      eclipse *= 1.0 - sunCoveredBySphere(uOcculter2.xyz - figure, uOcculter2.w, uSunDir, sunAng);
    }

    float sunVis = horizon * eclipse;

    float NdotL = max(mu0, 0.0);
    // Light skimming a slope catches only the tops of its stones, which stand
    // in one another's way: the ground dims into its shaded side as a whole
    // rather than in a glitter of single stones.
    NdotL *= mix(1.0, smoothstep(-0.03, 0.22, dot(terrainNormal, uSunDir)), photo);
    float lit = NdotL * sunVis;

    float lambert = lit;
    // Lunar-Lambert radiance: do not multiply by the viewing cosine again.
    // That extra factor incorrectly darkened rocky limbs into shaded spheres.
    // Apply eclipse visibility after reflectance so occultation remains linear.
    float lommel = 2.0 * NdotL / max(NdotL + mu, 0.03) * sunVis;
    float shade = mix(lambert, lommel, uPhotometry);
    // Without air nothing scatters light into a shadow, so on an airless world
    // it is black but for what the sky fill and planetshine add back.
    shade *= 1.0 - craterShadow * 0.97 * sunVis;

    // Ring shadow. Sunlight reaching this point has crossed the ring plane, so
    // what survives is Beer-Lambert transmission through the rings' optical depth
    // along a slanted path. That is why the shadow is a narrow dark line when the
    // Sun is near the ring plane and a broad soft band when it is high: the same
    // optical depth, crossed at a different angle. A stencil with a fixed floor
    // cannot do either, and can never let the B ring go properly dark.
    float ringShade = 1.0;
    if (uHasRings > 0.5 && abs(uSunDir.y) > 0.004) {
      float tHit = -vLocal.y / uSunDir.y;
      if (tHit > 1.0) {
        vec3 onPlane = vLocal + uSunDir * tHit;
        float rr = length(onPlane.xz);
        float tt = (rr - uRingInner) / max(uRingOuter - uRingInner, 1.0);
        if (tt > 0.0 && tt < 1.0) {
          float optical = uHasRingMap > 0.5
            ? texture2D(uRingMap, vec2(tt, 0.5)).a * 0.85
            : smoothstep(0.02, 0.12, tt) * smoothstep(0.98, 0.82, tt) * 0.7;
          ringShade = slabTransmission(optical * uRingTau, uSunDir.y);
        }
      }
    }
    shade *= ringShade;

    // What the open sky and the sun can reach, from how sunken the point is.
    float open = clamp(1.0 + min(gStanding, 0.0) * 3.2, 0.25, 1.0);
    // Sunlight goes straight into a hollow; it is the sky's that is cut off.
    shade *= mix(1.0, open, 0.08);
    vec3 sunlight = uSunColour;
    if (uNaturalSurface > 0.5 && uAtmosphereDensity > 0.0) {
      // A low sun shines through far more air, which takes out the colour the
      // sky is made of. Relative to overhead, so noon stays as it was.
      float up = dot(dir, uSunDir);
      float airMass = min(1.0 / (max(up, 0.0) + 0.03), 14.0) - 1.0;
      float peak = max(max(uAtmosphereTint.r, uAtmosphereTint.g), max(uAtmosphereTint.b, 0.01));
      sunlight *= exp(-0.11 * min(uAtmosphereDensity, 2.0) * uAtmosphereTint / peak * airMass);
      if (uVolumeClouds > 0.5 && uCloudCover > 0.001 && lit > 0.001) {
        // Where the sunbeam to this point crosses the cloud layer.
        vec3 through = normalize(dir + uSunDir * min(0.0012 / max(up, 0.06), 0.02));
        shade *= 1.0 - 0.62 * cloudShade(through, uCloudCover, uCloudFreq, uCloudSeed);
      }
    }
    vec3 colour = albedo * sunlight * uSunIntensity * shade;
    // Fill for what the sun does not reach directly: skylight under an
    // atmosphere, and on an airless world the much fainter light thrown back
    // off the sunlit ground around. Without it every shadow is a hole.
    // In the middle of an eclipse there is still the light of the sky beyond it.
    float dayside = smoothstep(-0.08, 0.15, dot(dir, uSunDir)) * max(eclipse, uAtmosphereDensity > 0.0 ? 0.04 : 0.0);
    // Shade is lit from above by the sky, in the sky's colour, and from below
    // by the sunlit ground in front of it, in the ground's.
    float facesUp = 0.5 + 0.5 * dot(normal, dir);
    vec3 skylight = vec3(1.0);
    if (uAtmosphereDensity > 0.0) {
      float bluest = max(max(uAtmosphereTint.r, uAtmosphereTint.g), max(uAtmosphereTint.b, 0.01));
      skylight = mix(skylight, uAtmosphereTint / bluest, 0.4 * min(uAtmosphereDensity, 1.0));
    }
    float sunUp = max(dot(dir, uSunDir), 0.0);
    vec3 around = uSkyFill * facesUp * open * skylight
      + min(albedo, vec3(0.6)) * (1.0 - facesUp) * sunUp * step(0.0001, uSkyFill);
    colour += albedo * uSunColour * uSunIntensity * dayside * around;

    // Reflected light from the host planet — earthshine, and its equivalent on
    // the moons of the giants. Scaled by the same exposure as direct sunlight, so
    // that changing the exposure moves both together instead of leaving this
    // floating at a fixed screen brightness.
    //
    // Restricted to the night side. On the day side it is four orders of
    // magnitude below the sunlight already there, so it would only add a wash.
    // Light refracted into the umbra through the occulting body's atmosphere.
    //
    // This is why a totally eclipsed Moon is a dim copper disc rather than
    // nothing at all: the Earth blocks the Sun, but its atmosphere bends a little
    // sunlight around the limb into the shadow, and the same scattering that
    // reddens a sunset reddens that light on the way through. It arrives from the
    // Sun's direction, because it comes from around the occulter that stands in
    // front of the Sun, so it uses the same illumination geometry as sunlight and
    // differs only in colour and in being confined to the shadow.
    //
    // Without it a total eclipse simply switches the body off, which is both the
    // wrong colour and, for the most-watched event in the sky, the wrong picture.
    if (uUmbraLight > 0.0) {
      float refracted = NdotL * horizon * (1.0 - eclipse) * uUmbraLight;
      colour += albedo * uUmbraColour * uSunIntensity * refracted;
    }

    float night = 1.0 - sunVis;
    float bounce = max(dot(normal, uShineDir), 0.0) * uShine * night;
    colour += albedo * uShineColour * uSunIntensity * bounce;
    // Bright lighting: a lamp at the camera for what the sun does not reach.
    if (uFill > 0.0) colour += albedo * uFill * (1.0 - 0.75 * sunVis) * (0.3 + 0.7 * max(dot(normal, view), 0.0));

    // Sun glint off water. The mask comes from a measured ocean map where there
    // is one and from the flooded terrain where there is not, so an invented
    // world gets the same highlight as Earth does.
    float water = uHasOcean > 0.5 ? wrapTexture(uOceanMap, uv).r : wet;
    // The real clouds of a world photographed from orbit, laid over the ground
    // and gone by the time the camera is down among where they would be.
    float overcast = 0.0;
    if (uHasClouds > 0.5) {
      float high = smoothstep(105.0, 160.0, length(uCameraLocal) - uRadius);
      vec3 toSun = uSunDir - dir * dot(uSunDir, dir);
      vec2 thrown = vec2(dot(toSun, normalize(cross(vec3(0.0, 1.0, 0.0), dir))), toSun.y) * 0.0016;
      colour *= 1.0 - 0.5 * smoothstep(0.15, 0.85, wrapTexture(uCloudMap, uv + thrown).r) * sunVis;
      if (high > 0.0) {
        // Seen a few kilometres above the ground they are over, and their
        // shadow falls a little further from the sun.
        vec2 lift = vec2(dot(view, normalize(cross(vec3(0.0, 1.0, 0.0), dir))), view.y) * 0.0009;
        float map = wrapTexture(uCloudMap, vec2(uv.x + lift.x, uv.y + lift.y)).r;
        // Torn finer than the photograph goes, once its texels are wide.
        float texel = 6.2831853 / float(textureSize(uCloudMap, 0).x);
        float torn = smoothstep(1.2, 0.2, pixelAngle / texel);
        if (torn > 0.0) map *= 1.0 + torn * (fbmd(dir * 900.0, 5, 2.1, 0.6).x * 1.1 - 0.05);
        overcast = smoothstep(0.05, 0.56, map) * high;
      }
    }
    if (water > 0.001 && uSpecular > 0.0) {
      // Waves: a long swell and a short chop, drifting in different directions,
      // drawn into the normal where a pixel is small enough to show them. Past
      // that they are below a pixel and only widen the glint into glitter.
      float footprintW = length(vRel) * 1000.0 / uPixelsPerRadian;
      float waveVis = (1.0 - smoothstep(8.0, 40.0, footprintW)) * water * uWaves;
      vec3 waveNormal = normal;
      float crestFoam = 0.0;
      vec3 still = normal;
      if (waveVis > 0.001) {
        vec3 m = (uCameraRel + vRel) * 1000.0;
        vec2 at = vec2(dot(m, uSeaEast), dot(m, uSeaNorth));
        // Gusts: patches a few hundred metres across where the sea is rougher.
        float gust = fbmd(vec3(at / 340.0, uWaveTime * 0.02), 3, 2.1, 0.5).x;
        float footprintLong = footprintW * sqrt(footprintScale);
        vec3 sea = seaWaves(at, uWaveTime, max(footprintLong * 1.2, 0.05));
        // Under the last wave, ripples: noise, since no one of them can be picked out.
        float ripples = 1.0 - smoothstep(0.05, 0.3, footprintLong);
        if (ripples > 0.0) {
          sea.yz += fbmd(vec3(at * 3.1 + vec2(uWaveTime * 0.9, -uWaveTime * 0.5), uWaveTime * 0.7), 3, 2.13, 0.6).yz * 0.13 * ripples;
          // Cat's paws, turned against the ones above so no grid shows in the glitter.
          vec2 turnedAt = mat2(0.8, 0.6, -0.6, 0.8) * at;
          vec2 paws = fbmd(vec3(turnedAt * 13.0 + uWaveTime * 1.1, uWaveTime * 1.6), 3, 2.27, 0.62).yz;
          sea.yz += (paws * mat2(0.8, 0.6, -0.6, 0.8)) * 0.085 * ripples * (1.0 - smoothstep(0.012, 0.08, footprintLong));
        }
        float rough = 0.62 + gust * 0.55;
        vec3 g = (uSeaEast * sea.y + uSeaNorth * sea.z) * rough;
        waveNormal = normalize(still - (g - dir * dot(g, dir)) * waveVis);
        float day = dayside * open;
        vec3 sunIn = uSunColour * uSunIntensity;
        float facing = clamp(dot(waveNormal, view), 0.0, 1.0);
        // Far off, the waves are below a pixel but still there: only the sides
        // turned this way are seen, which mirror less, and from higher in the sky.
        float unseen = smoothstep(0.05, 2.5, footprintLong);
        float mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0) / (1.0 + 1.7 * unseen);
        // The sky it mirrors is deep overhead and pale low down.
        vec3 bounceDir = reflect(-view, waveNormal);
        float high = clamp(dot(bounceDir, dir) + 0.16 * unseen, 0.0, 1.0);
        vec3 zenith = uAtmosphereTint * 0.5;
        vec3 skyHere = mix(mix(uAtmosphereTint, vec3(0.9), 0.6), zenith, pow(high, 0.45))
          * sunIn * 0.42 * day * step(0.0001, uAtmosphereDensity);
        // Light through the thin top of a wave comes out green.
        float thin = smoothstep(0.9, 3.4, sea.x) * (0.35 + 0.65 * pow(clamp(dot(view, -uSunDir) * 0.5 + 0.5, 0.0, 1.0), 2.0));
        vec3 seen = uHasOcean > 0.5
          ? mix(colour, vec3(0.010, 0.032, 0.046) * sunIn * day, uGroundNear * 0.85) : colour;
        vec3 body = seen * (0.8 + 0.35 * clamp(dot(waveNormal, uSunDir) - dot(dir, uSunDir), -0.6, 0.8))
          + uSeaShallow * sunIn * thin * 0.16 * day;
        colour = mix(colour, mix(body, skyHere, clamp(mirror, 0.0, 0.92)), waveVis);
        // White water where the crests are steepest and the wind is up.
        float broken = fbmd(vec3(at / 1.7 - uWaveTime * 0.2, uWaveTime * 0.15), 5, 2.4, 0.68).x;
        crestFoam = smoothstep(3.35, 4.1, sea.x + gust * 1.3 + broken * 0.8) * smoothstep(0.12, 0.45, broken) * 0.75;
        if (uSeaLevelKm > 0.0) {
          // Breakers: lines of foam running up the shallows and spreading thin.
          float deepM = max(depthKm * 1000.0, 0.0);
          float wander = fbmd(vec3(at / 26.0, 3.0), 2, 2.1, 0.5).x;
          float run = sin(deepM * 1.9 + uWaveTime * 0.75 + wander * 5.0);
          float shoal = 1.0 - smoothstep(0.4, 5.0, deepM);
          crestFoam = max(crestFoam, shoal * smoothstep(0.35, 0.95, run + broken * 0.6));
          crestFoam = max(crestFoam, (1.0 - smoothstep(0.02, 0.5, deepM)) * smoothstep(-0.3, 0.3, broken + 0.2));
        }
        crestFoam *= waveVis * (1.0 - smoothstep(1.0, 8.0, footprintW));
        colour = mix(colour, vec3(0.86, 0.9, 0.92) * sunIn * (0.16 + 0.34 * lit) * max(day, 0.0), clamp(crestFoam, 0.0, 0.9));
      } else if (uNaturalSurface > 0.5 && uAtmosphereDensity > 0.0) {
        // Seen at a slant water is a mirror, and what it mirrors is the sky.
        float facing = max(dot(waveNormal, view), 0.0);
        float mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0) / 2.7;
        vec3 sky = mix(uAtmosphereTint, vec3(0.75), 0.35) * sunlight * uSunIntensity * 0.32 * dayside;
        colour = mix(colour, sky, clamp(mirror, 0.0, 0.7) * water);
      }
      vec3 halfway = normalize(uSunDir + view);
      float turned = max(dot(waveNormal, halfway), 0.0);
      // Each facet close by throws one hard spark; far off they blur together.
      float spark = waveVis * (1.0 - smoothstep(0.02, 0.6, footprintW));
      float spec = pow(turned, mix(260.0, 1500.0, spark)) * (1.0 + 1.4 * waveVis + 2.0 * spark);
      // From orbit it is a broad sheen, brightest where the wind is slack, with
      // no edge to it: the waves under a pixel face every way.
      float sheen = 0.0;
      if (waveVis < 0.99) {
        float slack = fbmd(dir * 26.0 + 5.0, 4, 2.2, 0.6).x;
        sheen = pow(turned, 26.0) * 0.1 + pow(turned, 90.0) * 0.16 * (1.0 + 0.7 * slack) + pow(turned, 420.0) * 0.16;
      }
      vec3 glint = mix(uSunColour * vec3(1.0, 0.93, 0.8) * sheen * 1.5, uSunColour * spec, clamp(waveVis * 1.5, 0.0, 1.0));
      colour += glint * water * uSpecular * step(0.001, lit) * (1.0 - clamp(crestFoam, 0.0, 1.0));
    }

    if (overcast > 0.001) {
      float shade = max(dot(dir, uSunDir), 0.0);
      vec3 cloudLit = uSunColour * uSunIntensity * (pow(shade, 0.85) * 0.95 * eclipse + 0.012);
      colour = mix(colour, cloudLit, overcast * 0.94);
    }

    if (uTestWorld > 0.5) {
      float volcanicDistance = length(dir - testSites[5]) * uRadius;
      float lava = (1.0 - smoothstep(1.3, 2.3, volcanicDistance)) * (1.0 - water);
      colour += vec3(2.5, 0.29, 0.025) * lava * (0.85 + 0.15 * sin(uWaveTime * 0.6 + volcanicDistance * 5.0));
      float shore = (1.0 - smoothstep(0.003, 0.035, max(depthKm, 0.0))) * water;
      float foam = smoothstep(0.3, 0.9, sin(depthKm * 1100.0 - uWaveTime * 1.7));
      colour = mix(colour, vec3(0.68,0.78,0.77) * uSunColour * uSunIntensity * (0.2 + lit), shore * foam * 0.65 * (1.0-smoothstep(.000002,.00002,pixelAngle)));
    }

    // Cloud deck.
    //
    // Drawn into the surface rather than onto a shell of its own. A second
    // sphere would give real parallax and a limb you can see the deck edge-on
    // through, and it would also double the draw and the fragment cost of every
    // world that has weather. The offset below buys most of the parallax for
    // none of that: the cloud field is sampled along the view direction at the
    // deck's altitude, so it slides against the ground as you move, which is the
    // part the eye actually reads.
    if (uVolumeClouds < 0.5 && uCloudCover > 0.001 && (uTestWorld < 0.5 || length(uCameraLocal) - uRadius > 14.0)) {
      vec3 look = normalize(dir * (1.0 + uCloudHeight) - view * uCloudHeight * 1.4);
      // Sampled faster in latitude than in longitude, so systems come out drawn
      // out east-west the way rotation actually shears weather, instead of as
      // isotropic blobs.
      vec3 q = look * uCloudFreq * vec3(1.0, 2.4, 1.0) + uCloudSeed;
      // Warped by a broader field, so systems curl into fronts and cyclones
      // instead of sitting as isolated round flecks.
      vec3 warp = vec3(
        fbmd(q * 0.45 + 3.1, 3, 2.1, 0.5).x,
        fbmd(q * 0.45 + 7.7, 3, 2.1, 0.5).x,
        fbmd(q * 0.45 + 12.9, 3, 2.1, 0.5).x
      );
      q += warp * 1.1;
      // Few octaves for the systems themselves, so the threshold below cuts
      // whole weather systems rather than the peaks of fine noise, which came
      // out as scattered flecks; the finer field only frays their edges.
      float f = fbmd(q, 3, 2.1, 0.5).x * 0.5 + 0.5;
      float wisp = fbmd(q * 3.7 + 41.0, 3, 2.4, 0.5).x * 0.5 + 0.5;
      float deck = clamp(f * 0.86 + wisp * 0.14, 0.0, 1.0);
      // Detail added on approach, at the rate the deck's own cells outgrow a
      // pixel. Without it the field keeps the size it had from orbit and low
      // altitude flies under a single smear that covers the sky; with it, the
      // pattern seen from orbit is unchanged and closing on it resolves cloud
      // into cloud. Costs nothing until the fragments are actually close.
      float near = clamp(log2(max(2.0e-3 / max(pixelAngle, 1e-7), 1.0)) * 0.22, 0.0, 1.0);
      if (near > 0.004) {
        float fine = fbmd(q * 8.5 + 137.0, 4, 2.31, 0.55).x * 0.5 + 0.5;
        deck = mix(deck, deck * 0.6 + fine * 0.4, near);
      }
      // An fbm's values crowd around the middle, so a threshold placed there
      // flips almost the whole field at once and the planet goes overcast in one
      // step. Spread the distribution first, then take the threshold from the
      // upper tail: at low cover only the peaks survive, which is what makes
      // weather read as separate storms with clear sky between them.
      deck = clamp((deck - 0.5) * 1.9 + 0.5, 0.0, 1.0);
      float edge = mix(0.93, 0.28, uCloudCover);
      float cover = smoothstep(edge, edge + 0.21, deck);
      // Clouds thin out at the poles and pile up along the tropics, which is the
      // banding that stops a planet from looking speckled.
      // Where the circulation puts it: the rising air of the tropics and the
      // storm tracks of the mid-latitudes are cloudy, the subtropical deserts
      // in between are clear. That banding is what stops a planet from looking
      // speckled.
      float lat = abs(dir.y);
      float belts = 0.5 + 0.5 * exp(-pow(lat / 0.16, 2.0)) + 0.45 * exp(-pow((lat - 0.78) / 0.16, 2.0))
        - 0.35 * exp(-pow((lat - 0.45) / 0.12, 2.0));
      cover *= clamp(belts, 0.15, 1.0);
      if (cover > 0.002) {
        float shade = max(dot(dir, uSunDir), 0.0);
        vec3 cloudLit = uCloudTint * uSunColour * uSunIntensity
          * (shade * horizon * sunVis + 0.035 * uAtmosphereDensity);
        colour = mix(colour, cloudLit, cover * 0.88);
      }
    }

    if (uOvercast > 0.001 && uOvercastSeen > 0.001) {
      // A deck that never breaks: from above the ground is simply not there,
      // only the cloud tops, streaked east-west by winds far faster than the
      // planet turns, with the chevrons those winds fold into at low latitude.
      vec3 sp = dir * vec3(2.2, 7.5, 2.2) + uCloudSeed;
      sp.x += abs(dir.y) * 1.8;
      float streak = fbmd(sp + fbmd(sp * 0.6 + 5.0, 3, 2.1, 0.5).x * 0.9, 4, 2.2, 0.5).x * 0.5 + 0.5;
      float shadeO = max(dot(dir, uSunDir), 0.0);
      vec3 tops = uCloudTint * (0.82 + 0.3 * streak) * uSunColour * uSunIntensity
        * (pow(shadeO, 0.7) * horizon * eclipse + 0.02);
      colour = mix(colour, tops, uOvercast * uOvercastSeen);
    }

    if (uHasNight > 0.5) {
      // City lights, strongest where the sun is well below the horizon.
      float night = 1.0 - smoothstep(-0.12, 0.10, mu0);
      colour += wrapTexture(uNightMap, uv).rgb * night * 0.9;
    }

    // Thermal emission. A rocky world past a thousand kelvin glows from cracks
    // in its crust and from open magma seas; a giant that hot glows from its
    // whole night side, the dayside heat carried round by its winds. Scaled by
    // the exposure like sunlight, so it holds against the day side.
    if (uHeatGlow > 0.001) {
      float dark = 1.0 - smoothstep(-0.15, 0.25, mu0);
      float heat;
      if (uBanding > 0.001) {
        float flow = fbmd(vec3(dir.x, dir.y * 4.0, dir.z) * 3.0 + uSurfaceSeed, 4, 2.1, 0.5).x;
        heat = (0.65 + 0.35 * flow) * mix(0.25, 1.0, dark);
      } else {
        vec3 hp = dir * uPaletteFreq * 2.2 + uSurfaceSeed * 1.3;
        float vein = 1.0 - smoothstep(0.0, 0.05, abs(fbmd(hp, 4, 2.2, 0.5).x));
        float pool = smoothstep(0.18, 0.42, fbmd(hp * 0.35 + 21.0, 3, 2.1, 0.5).x);
        heat = (vein * 0.7 + pool) * mix(0.35, 1.0, dark);
      }
      colour += uHeatColour * uHeatGlow * heat * uSunIntensity * 0.6;
    }

    if (uMolten.x > 0.001 && uBanding < 0.001) {
      // Lava standing in the seams, crusted over in places, and on a world that
      // never turns a sea of it under the star.
      float hot = gSeam * clamp(0.75 + crust * 0.9, 0.0, 1.0);
      if (uMolten.z > 0.5) hot = max(hot * smoothstep(-0.3, 0.4, dot(dir, uSunDir)), openMelt);
      hot = clamp(hot, 0.0, 1.0);
      float melt = smoothstep(0.16, 0.5, hot) * (1.0 - wet);
      // Round the edge of a flow the ground has skinned over and shows its heat
      // only down the cracks.
      float cracked = hot * mix(1.0, 0.05 + 1.1 * gFissure, photo) * (1.0 - melt) * (1.0 - wet);
      float power = uMolten.x * uSunIntensity;
      colour *= 1.0 - 0.75 * cracked * min(uMolten.x * 1.5, 1.0);
      colour += lavaColour(cracked) * cracked * power * 1.4;
      if (melt > 0.002) {
        float ropes;
        float bare = lavaSurface(dir, uDetailFrac + (uCameraRel + vRel) * 1000.0, footprintM * pow(footprintScale, 0.4), uLavaTime, ropes);
        bare = clamp(bare * (0.5 + 0.55 * hot) * (0.8 + 0.8 * ropes), 0.0, 1.0);
        // Cooled crust: near black, with a sheen where it has wrinkled.
        vec3 skin = vec3(0.028, 0.024, 0.024) * (0.7 + 0.9 * ropes) * (sunlight * lit + 0.12) * uSunIntensity;
        vec3 flowing = skin + lavaColour(bare) * (0.03 + bare * bare * 1.35) * max(power, uSunIntensity * 0.45) * 1.5;
        colour = mix(colour, flowing, melt * min(uMolten.x * 2.2, 1.0));
      }
    }

    if (uAtmosphereDensity > 0.0 && uOvercast > 0.0) {
      // Haze over a cloud deck's disc, which the sky passes leave alone from
      // outside. A term that peaks at the silhouette reads as a bright outline
      // against space, so keep this interior and dim.
      float grazing = max(dot(dir, view), 0.0);
      float haze = pow(1.0 - grazing, 1.8) * smoothstep(0.0, 0.22, grazing);
      colour += uAtmosphereTint * uAtmosphereDensity * haze * lit * 0.12;
    }

    if (uDebugGeology > 0.5) {
      // Fill depth as a map, so the question of whether the lava is reaching the
      // ground can be answered by looking rather than inferred from shading that
      // the albedo marks may be masking. Blue where the fill is deep, black where
      // there is none.
      // Red is how much of the province reaches this point, blue is how deep the
      // lava actually ended up. Red without blue means the operator is failing
      // where it is being asked to act; black everywhere means the camera is
      // simply not over a province.
      float depth = clamp(gFloodFill / 3.0, 0.0, 1.0);
      gl_FragColor = vec4(gFloodMask, clamp(gTerrainHeight / 6.0 + 0.5, 0.0, 1.0) * 0.35, depth, 1.0);
      return;
    }

    // Alpha carries how much air lies between the camera and this point, for
    // the haze pass to mix by. Only the land knows how far off it really is.
    gl_FragColor = vec4(colour, uHazeK > 0.0 ? 1.0 - exp(-uHazeK * length(vRel)) : 1.0);
  }
`;

const ATMOSPHERE_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>

  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);

    #include <logdepthbuf_vertex>
  }
`;

/**
 * Atmospheric shell. Drawn from inside a slightly larger sphere. Additive
 * haze stays on the disc; rays that miss the planet are discarded so the
 * silhouette never gets a bright outline.
 */
const ATMOSPHERE_FRAGMENT = /* glsl */ `
  precision highp float;

  #include <common>
  #include <logdepthbuf_pars_fragment>

  uniform vec3 uSunDir;
  uniform vec3 uCameraLocal;
  uniform float uRadius;
  uniform float uShellRadius;
  uniform vec3 uTint;
  uniform float uDensity;
  uniform vec3 uSunColour;
  uniform float uSunIntensity;
  uniform float uFlattening;

  varying vec3 vLocal;

  void main() {
    #include <logdepthbuf_fragment>

    float flatten = max(1.0 - uFlattening, 0.5);
    vec3 stretch = vec3(1.0, 1.0 / flatten, 1.0);
    vec3 worldPos = vec3(vLocal.x, vLocal.y * flatten, vLocal.z);
    vec3 origin = uCameraLocal * stretch;
    vec3 ray = normalize((worldPos - uCameraLocal) * stretch);

    float b = dot(origin, ray);
    float c = dot(origin, origin) - uShellRadius * uShellRadius;
    float disc = b * b - c;
    if (disc < 0.0) discard;
    float sq = sqrt(disc);
    float near = -b - sq;
    float far = -b + sq;
    near = max(near, 0.0);

    float thickness = max(uShellRadius - uRadius, 1e-4);
    float cSurface = dot(origin, origin) - uRadius * uRadius;
    float discSurface = b * b - cSurface;
    bool hitsGround = false;
    if (discSurface > 0.0) {
      float hit = -b - sqrt(discSurface);
      if (hit > 0.0) {
        far = min(far, hit);
        hitsGround = true;
      }
    }
    float path = max(far - near, 0.0);
    if (path < 1e-6) discard;

    if (!hitsGround) discard;
    float chord = 1.0 - exp(-min(path / thickness, 4.0) * 0.4);

    vec3 mid = origin + ray * (near + path * 0.5);
    float altitude = (length(mid) - uRadius) / thickness;
    float density = exp(-altitude * 4.0);

    float mu = dot(normalize(mid / stretch), uSunDir);
    float daylight = smoothstep(0.0, 0.16, mu);
    float cosSun = dot(normalize(worldPos - uCameraLocal), uSunDir);
    float phase = 0.65 + 0.35 * cosSun * cosSun;

    vec3 colour = uTint * uSunColour * min(uSunIntensity, 1.8) * uDensity
      * density * daylight * phase * chord * 0.028;
    float peak = max(max(colour.r, colour.g), colour.b);
    if (peak > 0.35) colour *= 0.35 / peak;

    gl_FragColor = vec4(colour, 1.0);
  }
`;

// ----------------------------------------------------------------------- sky

/**
 * The same shell, seen from inside it.
 *
 * The shader above is a haze that only draws where the ray hits the ground, so
 * from a surface — looking up, or out at the horizon — it drew nothing at all
 * and the sky was black with the stars still in it. There was no sunset
 * anywhere in the solar system, because a sunset is not a property of the Sun:
 * it is what a long path through air does to the light coming down it.
 *
 * So this is the single-scattering integral, which is the cheapest form of the
 * thing that is actually happening. Along the view ray, at each step, take the
 * air density, ask how much sunlight reaches that point after its own trip in
 * through the atmosphere, scatter a fraction of it towards the camera, and
 * attenuate the result on the way back. Two scatterers with different phase
 * functions and different scale heights:
 *
 *   Rayleigh, off the molecules themselves, which goes as the inverse fourth
 *   power of wavelength. This is why the daytime sky is blue and why the light
 *   left over after a long path through it is red.
 *
 *   Mie, off aerosol, which is grey and strongly forward-scattering. This is
 *   the white glare around the sun and the pale band along the horizon.
 *
 * The part that makes it a sunset rather than a tinted dome is the shadow test:
 * a sample whose path to the sun passes through the planet contributes nothing.
 * As the sun goes down the lit part of the sky climbs, the surviving light has
 * come through more and more air, and the colour falls down the spectrum on its
 * own. Nothing here is keyed to elevation angle or told to turn orange.
 *
 * Two passes, because extinction is multiplicative and in-scattering is
 * additive, and doing both in one blend would mean picking one. The first
 * multiplies whatever is behind the air — stars, another planet — by the
 * transmittance, which is what reddens the low sun's disc itself. The second
 * adds the light scattered into the ray.
 */
const SKY_COMMON = /* glsl */ `
  precision highp float;

  uniform vec3 uSunDir;
  uniform vec3 uCameraLocal;
  uniform float uRadius;
  uniform float uShellRadius;
  // Height of the ground under the camera above uRadius. The air is drawn
  // without the terrain's depth, so this is where a ray is taken to end.
  uniform float uGroundKm;
  uniform float uFlattening;
  uniform vec3 uRayleigh;
  // What the gas swallows rather than scatters: ozone, on Earth.
  uniform vec3 uAbsorb;
  uniform float uMie;
  uniform float uMieG;
  uniform float uScaleHeight;
  uniform float uMieHeight;
  // A cloud deck that closes over the whole sky (Venus, Titan): above it the
  // stars and sun are gone and the dome is one diffuse glow.
  uniform float uOvercast;
  uniform vec3 uDeckTint;
  // 1 in the pass drawn over this body's own ground, 0 over everything else.
  uniform float uOnGround;
  // Down among the land, the pass over the ground draws the haze a whole ray
  // would reach and the land's own alpha says how much of it to lay on.
  uniform float uFogMix;
  // How far the land rises above the ground under the camera.
  uniform float uReliefKm;

  // Height of the camera above uRadius, worked out in doubles.
  uniform float uEyeKm;

  varying vec3 vLocal;
  bool gSkyward;

  /** Both roots of a ray against a sphere at the origin; x > y means a miss. */
  vec2 sphereSpan(vec3 o, vec3 d, float r) {
    float b = dot(o, d);
    float c = dot(o, o) - r * r;
    float disc = b * b - c;
    if (disc < 0.0) return vec2(1.0, -1.0);
    float s = sqrt(disc);
    return vec2(-b - s, -b + s);
  }

  /**
   * The same for a ray from the camera, against the sphere rise above uRadius.
   * From two metres up, squaring a planet's radius in single float loses the
   * two metres: the ray missed the ground at your feet, and its whole length
   * of haze was drawn over it. Heights are kept as heights here, and the
   * nearer root is taken by division rather than as a difference.
   */
  vec2 eyeSpan(vec3 o, vec3 d, float rise) {
    float b = dot(o, d);
    float over = uEyeKm - rise;
    float c = over * (over + 2.0 * (uRadius + rise));
    float disc = b * b - c;
    if (disc < 0.0) return vec2(1.0, -1.0);
    float s = sqrt(disc);
    if (b < 0.0) return vec2(c / (s - b), s - b);
    return vec2(-b - s, b + s > 0.0 ? -c / (b + s) : 0.0);
  }

  /**
   * Rayleigh and Mie column densities along a segment.
   *
   * The samples are bunched towards the start because that is where the air is
   * densest: a grazing path leaving the ground is a thousand kilometres long,
   * and spacing the samples evenly along it puts the first one so far out that
   * the whole dense near end goes uncounted.
   */
  vec2 columnAlong(vec3 o, vec3 d, float len) {
    const int N = ${platform.skyColumnSamples};
    vec2 sum = vec2(0.0);
    float prev = 0.0;
    for (int i = 0; i < N; i++) {
      float f = float(i + 1) / float(N);
      float edge = len * f * f;
      float dt = edge - prev;
      float h = max(length(o + d * (prev + dt * 0.5)) - uRadius, 0.0);
      sum += vec2(exp(-h / uScaleHeight), exp(-h / uMieHeight)) * dt;
      prev = edge;
    }
    return sum;
  }

  /**
   * The same column taken from o right out to space, without a march: Chapman's
   * function for a curved exponential atmosphere, in Schuler's closed form. One
   * of these stands in for a whole inner loop at every step of the view ray.
   */
  vec2 columnToSpace(vec3 o, vec3 d) {
    float r = length(o);
    float mu = dot(o, d) / r;
    vec2 heights = vec2(uScaleHeight, uMieHeight);
    vec2 c = sqrt(1.5707963 * r / heights);
    vec2 here = exp(-vec2(max(r - uRadius, 0.0)) / heights);
    vec2 slant = c / ((c - 1.0) * abs(mu) + 1.0);
    if (mu >= 0.0) return heights * here * slant;
    // Pointing down: through the lowest point and out the other side.
    float low = r * sqrt(max(1.0 - mu * mu, 0.0));
    vec2 deepest = exp(-vec2(max(low - uRadius, 0.0)) / heights);
    return heights * max(2.0 * sqrt(1.5707963 * low / heights) * deepest - slant * here, vec2(0.0));
  }

  /**
   * The stretch undoes the shell's oblateness so everything downstream can work
   * against a sphere, which is what the haze pass does too.
   */
  bool viewSegment(out vec3 origin, out vec3 ray, out float near, out float len) {
    float flatten = max(1.0 - uFlattening, 0.5);
    vec3 stretch = vec3(1.0, 1.0 / flatten, 1.0);
    vec3 surface = vec3(vLocal.x, vLocal.y * flatten, vLocal.z);
    origin = uCameraLocal * stretch;
    ray = normalize((surface - uCameraLocal) * stretch);

    if (uOnGround < 0.5 && uFogMix < 0.5) {
      // No land was drawn on this pixel, so nothing stops the ray. Where the
      // country beyond lies lower than the ground here, there is a strip below
      // the smooth horizon with no land in it, and ending the ray on a sphere
      // that is not there left it black. It takes the sky at the horizon.
      float r = length(origin);
      float over = uEyeKm - uGroundKm;
      if (over < 20.0) {
        vec3 up = origin / r;
        float dip = sqrt(max(over, 0.0) * (2.0 * uRadius + uEyeKm + uGroundKm)) / r;
        float sink = -dip + 1e-4;
        float rise = dot(ray, up);
        if (rise < sink) {
          vec3 level = ray - up * rise;
          ray = normalize(normalize(level + vec3(1e-9)) * sqrt(1.0 - sink * sink) + up * sink);
        }
      }
    }
    vec2 shell = sphereSpan(origin, ray, uShellRadius);
    if (shell.y <= 0.0) return false;
    near = max(shell.x, 0.0);
    float far = shell.y;
    gSkyward = true;
    // Stop at the ground: air beyond it is not on this ray.
    vec2 ground = eyeSpan(origin, ray, uGroundKm);
    if (ground.x > 0.0 && ground.y > ground.x) {
      far = min(far, ground.x);
      gSkyward = false;
      if (uOnGround > 0.5) {
        // Land seen a small angle below level is roughly its relief over that
        // angle away, far beyond the smooth ground's horizon a few km off. Going
        // by the angle grows the haze smoothly up to the ridge line instead of
        // jumping within a pixel of the tangent.
        vec2 top = eyeSpan(origin, ray, max(uGroundKm, 0.0) + uReliefKm);
        float below = max(-dot(ray, normalize(origin)), 1e-4);
        float reach = min(uReliefKm * 0.06 / below, top.y);
        if (top.x <= 0.0) far = min(shell.y, max(ground.x, reach));
      }
    } else if (uGroundKm > 0.0) {
      // Over the local horizon but still into the lower ground: that is the
      // distant terrain, and ending at the tangent point joins it to the near
      // ground with no seam where the ray stops hitting the sphere above.
      vec2 base = eyeSpan(origin, ray, 0.0);
      if (base.x > 0.0 && base.y > base.x) far = min(far, max(-dot(origin, ray), near));
    }
    if (uOnGround > 0.5 && gSkyward) {
      // Ground seen above the horizon is a ridge further off, and the ray has
      // met it by the time it climbs above the highest land. Run on to the top
      // of the air instead and the ridge takes the whole sky's colour, a flat
      // pale wall standing on the horizon.
      vec2 top = eyeSpan(origin, ray, max(uGroundKm, 0.0) + uReliefKm);
      if (top.x <= 0.0 && top.y > near) {
        far = min(far, top.y);
        gSkyward = false;
      }
    }
    if (uFogMix > 0.5) {
      vec2 top = eyeSpan(origin, ray, max(uGroundKm, 0.0) + uReliefKm);
      if (top.x <= 0.0) far = min(shell.y, top.y);
      gSkyward = false;
    }
    len = far - near;
    return len > 1e-6;
  }
`;

const SKY_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>

  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);

    #include <logdepthbuf_vertex>
  }
`;

const SKY_EXTINCTION_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>

  ${SKY_COMMON}

  void main() {
    #include <logdepthbuf_fragment>

    vec3 origin, ray;
    float near, len;
    if (!viewSegment(origin, ray, near, len)) discard;

    vec2 column = columnAlong(origin + ray * near, ray, len);
    vec3 tau = uRayleigh * column.x + vec3(uMie * column.y);
    if (uOvercast > 0.0) {
      tau += gSkyward ? vec3(12.0 * uOvercast) : vec3(len / (uScaleHeight * 2.0) * uOvercast);
    }
    // Multiplied into the framebuffer, so the colour *is* the transmittance.
    gl_FragColor = vec4(exp(-tau), 1.0);
  }
`;

const SKY_INSCATTER_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>

  ${SKY_COMMON}

  uniform vec3 uSunColour;
  uniform float uSunIntensity;
  uniform float uBrightness;
  // Aerosol colour. Earth's haze is grey; Mars's dust grains are the size that
  // throws blue light forward, which is why its sunsets are blue.
  uniform vec3 uMieTint;
  uniform vec3 uDustTint;
  uniform float uDustBroad;
  uniform float uManyBounces;
  // 0 under the air, 1 well above it. Seen from space the path radiance sits
  // over a lit surface instead of a black sky, and at uBrightness it drowns it.
  uniform float uFromSpace;

  ${ECLIPSE_GLSL}
  ${SKY_WEATHER_GLSL}

  void main() {
    #include <logdepthbuf_fragment>

    vec3 origin, ray;
    float near, len;
    if (!viewSegment(origin, ray, near, len)) discard;

    if (uUseSkyLut > 0.5) {
      vec3 localRay = transpose(uSkyBasis) * ray;
      float latitude = asin(clamp(localRay.z,-1.0,1.0)) / 1.5707963;
      vec2 uv = vec2(fract(atan(localRay.y,localRay.x)/6.2831853), 0.5+0.5*sign(latitude)*sqrt(abs(latitude)));
      gl_FragColor = vec4(skyWeather(texture2D(uSkyRadianceLut,uv).rgb,origin,ray),1.0);
      return;
    }

    const int STEPS = ${platform.skyInscatterSteps};

    float mu = dot(ray, uSunDir);
    // Rayleigh: 3/(16 pi) (1 + cos^2). Mie: Henyey-Greenstein.
    float phaseR = 0.0596831 * (1.0 + mu * mu);
    float g = uMieG;
    float hg = 1.0 + g * g - 2.0 * g * mu;
    float phaseM = (1.0 - g * g) / (12.5663706 * pow(max(hg, 1e-4), 1.5));
    // Dust grains also throw a broad lobe sideways in their own colour, which
    // is most of what a dusty sky and disc are lit by away from the sun.
    const float gBroad = 0.3;
    float hb = 1.0 + gBroad * gBroad - 2.0 * gBroad * mu;
    float phaseB = (1.0 - gBroad * gBroad) / (12.5663706 * pow(hb, 1.5));
    vec3 mieColour = mix(phaseM * uMieTint, phaseB * uDustTint, uDustBroad);

    vec2 viewColumn = vec2(0.0);
    vec3 sumR = vec3(0.0);
    vec3 sumM = vec3(0.0);
    // Light on its second bounce or later, which gets round what stops a beam.
    vec3 sumMany = vec3(0.0);

    float prev = 0.0;
    for (int i = 0; i < STEPS; i++) {
      // Same bunching as columnAlong, and for the same reason.
      float f = float(i + 1) / float(STEPS);
      float edge = len * f * f;
      float dt = edge - prev;
      vec3 p = origin + ray * (near + prev + dt * 0.5);
      prev = edge;

      float h = max(length(p) - uRadius, 0.0);
      vec2 density = vec2(exp(-h / uScaleHeight), exp(-h / uMieHeight));
      viewColumn += density * dt;

      // In the planet's own shadow: the sun is below this sample's horizon.
      vec2 blocked = sphereSpan(p, uSunDir, uRadius);
      if (blocked.x > 0.0 && blocked.y > blocked.x) continue;

      vec2 lightColumn = columnToSpace(p, uSunDir);
      vec3 tau = uRayleigh * (viewColumn.x + lightColumn.x)
        + vec3(uMie * (viewColumn.y + lightColumn.y)) + uAbsorb * (viewColumn.x + lightColumn.x);
      vec3 transmittance = exp(-tau);
      // In the shadow of a moon the air overhead goes dark, while beyond the
      // edge of that shadow it is still day: an eclipse has a sunset all the
      // way round its horizon. Light that has bounced gets in a little.
      float left = sunLeft(p);
      transmittance *= left;
      sumMany += density.x * exp(-tau * 0.42) * dt * mix(0.025, 1.0, left);
      // Under a low sun the air over the ground is lit by little but the
      // single-scattered beam, which leaves a hard edge along the terminator
      // from space; the ground's own light fades gradually there, so this does too.
      float sunUp = dot(p, uSunDir) / max(length(p), 1e-6);
      transmittance *= mix(1.0, smoothstep(-0.04, 0.3, sunUp), uFromSpace);
      sumR += density.x * transmittance * dt;
      sumM += density.y * transmittance * dt;
    }

    // Single scattering leaves out the light that has bounced more than once,
    // which under a noon sky is most of it: it is why the whole dome is bright
    // and evenly blue rather than a dim tint. Isotropic, and weighted the same
    // as the single-scattered Rayleigh light it came from.
    vec3 multiple = mix(sumR * 0.16, sumMany * 0.12, uManyBounces * (1.0 - uFromSpace)) * uRayleigh;
    // The gas is what washes a lit disc out; dust is meant to.
    vec3 colour = ((sumR * uRayleigh * phaseR + multiple) * mix(1.0, 0.4, uFromSpace) + sumM * uMie * mieColour)
      * uSunColour * min(uSunIntensity, 2.4) * uBrightness;
    if (uOvercast > 0.0) {
      // Light diffused through the deck: brightest under the hidden sun, dimming
      // towards the horizon and gone once the sun has set behind the planet.
      float sunUp = dot(normalize(origin), uSunDir);
      float day = smoothstep(-0.18, 0.35, sunUp);
      float lift = max(dot(ray, normalize(origin)), 0.0);
      vec3 deck = uDeckTint * uSunColour * min(uSunIntensity, 2.4) * mix(0.03, 1.0, sunLeft(origin))
        * day * (0.16 + 0.1 * lift + 0.12 * pow(max(mu, 0.0), 6.0));
      float fog = gSkyward ? 1.0 : 1.0 - exp(-len / (uScaleHeight * 2.0));
      colour = mix(colour, deck, uOvercast * fog);
    }
    if (uFogMix > 0.5) {
      vec2 column = columnAlong(origin + ray * near, ray, len);
      vec3 opacity = 1.0 - exp(-(uRayleigh * column.x + vec3(uMie * column.y)));
      colour /= max(opacity, vec3(1e-4));
    }
    gl_FragColor = vec4(skyWeather(colour,origin,ray), 1.0);
  }
`;

// --------------------------------------------------------------- ground probe

// One pixel per query, and the strip is read back whole, so this is also the
// batch size. Sixty-four covers every landing site in the solar system with room
// to spare, and a body with more of them simply takes a second pass.
const PROBE_SLOTS = 64;

/**
 * Reads surface heights back out of the terrain shader.
 *
 * Anything that stands on a surface — a lander, a rover, a camera in ground
 * view — has to know where the ground is, and the only authority on that is the
 * shader that displaces the geometry. Measured elevation can be sampled on the
 * CPU, but the procedural relief laid over it cannot: it is a hundred lines of
 * noise, crater and province arithmetic that would have to be maintained twice
 * and would drift, and the drift is not small. On the Moon it was a kilometre.
 *
 * So the height is evaluated by the same GLSL, one point per query into a
 * one-pixel-tall float target, and read back. It is a query rather than a
 * constant because the relief itself is not constant: octaves fade in as the
 * camera approaches, so the ground rises to meet it, and whatever is standing
 * there has to rise with it.
 */
const PROBE_VERTEX = /* glsl */ `
  precision highp float;

  attribute float aSlot;
  uniform float uProbePixelAngle;

  varying float vGround;

  ${SURFACE_UNIFORMS_GLSL}
  ${TERRAIN_GLSL}
  ${FRACTURE_GLSL}
  ${RELIEF_GLSL}
  ${HEIGHT_GLSL}

  void main() {
    vec3 d = normalize(position);
    vGround = surfaceHeightKm(d, uProbePixelAngle > 0.0 ? uProbePixelAngle : pixelAngleAt(d));
    // Slot i lands dead centre of pixel i of the strip.
    gl_Position = vec4((aSlot + 0.5) / float(${PROBE_SLOTS}) * 2.0 - 1.0, 0.0, 0.0, 1.0);
    gl_PointSize = 1.0;
  }
`;

const PROBE_FRAGMENT = /* glsl */ `
  precision highp float;
  varying float vGround;
  void main() {
    gl_FragColor = vec4(vGround, 0.0, 0.0, 1.0);
  }
`;

let probeState = null;

function groundProbe() {
  if (probeState) return probeState;
  const geometry = new BufferGeometry();
  const dirs = new Float32Array(PROBE_SLOTS * 3);
  const slots = new Float32Array(PROBE_SLOTS);
  for (let i = 0; i < PROBE_SLOTS; i++) {
    slots[i] = i;
    dirs[i * 3 + 1] = 1;
  }
  geometry.setAttribute('position', new BufferAttribute(dirs, 3));
  geometry.setAttribute('aSlot', new BufferAttribute(slots, 1));
  const points = new Points(geometry, null);
  points.frustumCulled = false;
  const scene = new Scene();
  scene.add(points);
  probeState = {
    geometry,
    dirs,
    points,
    scene,
    camera: new Camera(),
    pixels: new Float32Array(PROBE_SLOTS * 4),
    target: new WebGLRenderTarget(PROBE_SLOTS, 1, {
      type: FloatType,
      format: RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      generateMipmaps: false,
    }),
  };
  return probeState;
}

let nextStencilRef = 0;

/** Height over which lava is seen to flow. Above it the flow is too slow for its size to show. */
const LAVA_STILL_KM = 6;

/** How far along a great wave its crest takes to repeat, km: 2π over the shader's slowest bend. */
const SWELL_BEND_KM = 2 * Math.PI / 0.20268;

export class Planet {
  /**
   * @param {object} spec see BODIES in bodies-data.js
   */
  constructor(spec) {
    this.spec = spec;
    this.radius = spec.radiusKm;
    this.group = new Group();
    this.group.name = spec.key;
    // The body's own spin axis and rotation live on this inner group, so the
    // outer group can stay aligned with the camera-relative world.
    this.spin = new Group();
    this.group.add(this.spin);
    // A stencil value of its own, so a sky only treats its own planet's ground
    // as ground and still hazes a moon or a neighbour seen through it.
    // Seven bits: the eighth marks what stands on the ground. See find-material.js.
    this.stencilRef = (nextStencilRef++ % 127) + 1;

    this.sphere = new CubeSphere({
      resolution: spec.patchResolution ?? 24,
      // As deep as it takes for quads of a couple of metres and no deeper. The
      // land is smooth below that (see SMOOTH_GROUND_KM), so finer ones would
      // only cost time.
      maxLevel: Math.min(spec.maxLevel ?? 19, Math.max(Math.ceil(Math.log2(
        (this.radius * Math.PI * 0.5) / ((spec.patchResolution ?? 24) * FINEST_QUAD_KM))), 3)),
      maxPatches: spec.maxPatches ?? DEFAULT_MAX_PATCHES,
      pixelsPerQuad: spec.pixelsPerQuad ?? 10,
    });

    const dem = spec.dem ?? null;
    const shape = bodyShape(spec);
    const geology = bodyGeology(spec);
    this.material = new ShaderMaterial({
      uniforms: {
        uRadius: { value: this.radius },
        uFlattening: { value: spec.flattening ?? 0 },
        uColourMap: { value: null },
        uNightMap: { value: null },
        uOceanMap: { value: null },
        uCloudMap: { value: null },
        uHasClouds: { value: 0 },
        uDemMap: { value: null },
        uNormalMap: { value: null },
        uDem: { value: [0, 0, 1 / 2048, 1 / 1024] },
        uHasDem: { value: 0 },
        uHasNormal: { value: 0 },
        uHasColourMap: { value: 0 },
        uOwnTexture: { value: spec.ownTexture ?? 0 },
        uHasNight: { value: 0 },
        uHasOcean: { value: 0 },
        ...paletteUniforms(spec),
        ...toneUniforms(spec.key),
        uFill: worldOptions.fill,
        uDemStrength: { value: spec.demStrength ?? 1 },
        uCraterFreq: { value: spec.craterFreq ?? 400 },
        uCraterOctaves: { value: 0 },
        uCraterDepth: { value: spec.craterDepth ?? 0.22 },
        uCraterDensity: { value: spec.craterDensity ?? 0.55 },
        // Diameter at which craters stop being simple bowls and start
        // collapsing into terraced, flat-floored, central-peaked ones. The
        // transition is set by gravity, which for bodies of similar density
        // goes with radius, so it scales off the Moon's 18 km: a few kilometres
        // on Mercury, tens on a mid-sized icy moon.
        uComplexKm: { value: spec.complexKm ?? 18 * (1737.4 / (spec.radiusKm ?? 1737.4)) },
        ...basinUniforms(spec),
        // How strongly procedural craters mark the surface colour. Airless
        // bodies with dry regolith show this plainly; anything with an
        // atmosphere or active resurfacing scrubs it away, so the default
        // follows the same photometry figure that says how regolith-like the
        // surface is.
        uMarkContrast: { value: spec.markContrast ?? spec.photometry ?? 0.6 },
        // Fractures, in cells per radius, how many scales of them, how deep
        // relative to one cell, and how wide relative to one cell. Off unless a
        // body asks for them.
        uFractureFreq: { value: spec.fractureFreq ?? 80 },
        uFractureOctaves: { value: spec.fractureOctaves ?? 0 },
        uFractureDepth: { value: spec.fractureDepth ?? 0 },
        uFractureWidth: { value: spec.fractureWidth ?? 0.12 },
        // Positive brightens the trough, negative darkens it: Enceladus exposes
        // fresh bright ice, Europa's lineae are stained with salts and are
        // darker and redder than the plains around them.
        uFractureTint: { value: spec.fractureTint ?? 0 },
        uRoughness: { value: spec.roughness ?? 0.05 },
        // Read back off the sphere rather than from the spec: it rounds the
        // resolution to even, and the morph in the vertex shader needs the value
        // the geometry was actually built with.
        uPatchResolution: { value: this.sphere.resolution },
        uMorphOverride: { value: -1 },
        uMorphLevel: { value: -1 },
        uSkirtScale: { value: 1 },
        uGroundNear: { value: 0 },
        uDemLodBias: { value: 0 },
        uPixelsPerRadian: { value: 1000 },
        uSunDir: { value: new Vector3(1, 0, 0) },
        uSunColour: { value: new Color(1, 0.97, 0.92) },
        uSunIntensity: { value: 1 },
        uCameraLocal: { value: new Vector3() },
        uAlbedoBoost: { value: new Vector3(...(spec.albedoTint ?? [1, 1, 1])).multiplyScalar(spec.albedoBoost ?? 1) },
        uPhotometry: { value: spec.photometry ?? 1 },
        uAtmosphereTint: { value: new Color(...(spec.atmosphere?.tint ?? [0.35, 0.55, 1])) },
        uAtmosphereDensity: { value: spec.atmosphere ? spec.atmosphere.density : 0 },
        uHazeK: { value: 0 },
        uSpecular: { value: spec.specular ?? 0 },
        uPolarSmooth: { value: spec.polarSmooth ?? 0 },
        uBanding: { value: spec.banding ?? 0 },
        uHeatGlow: { value: spec.heatGlow ?? 0 },
        uHeatColour: { value: new Color(...(spec.heatColour ?? [1, 0.35, 0.1])) },
        // Ridged noise over the whole body, which is the crude stand-in for
        // regional relief that the crust field replaces. A body with real geology
        // does not get both: the ridged term is a few thousandths of the radius
        // and always positive, so on Mars it lifts the entire surface some seven
        // kilometres above where the crust field puts it — far above any lava
        // level — and no basin ever floods. That is what kept the plains from
        // appearing at all.
        //
        // A measured elevation map is regional relief, so it rules the stand-in
        // out for the same reason, and more strongly: the map is the body's real
        // topography, and adding seven kilometres of invented swell to it both
        // wastes the data and moves the ground away from every position derived
        // from it. On the Moon it lifted the surface above the Apollo landers.
        uTerrain: { value: spec.terrain ?? 0 },
        uContinentScale: { value: spec.continentScale ?? 1.7 },
        uNaturalSurface: { value: spec.naturalSurface ? 1 : 0 },
        uExoMountains: { value: new Vector3(...(spec.exoMountains ?? [0,1,0])) },
        uSurfacePattern: { value: new Vector4(...(spec.surfacePattern ?? [0, 1, 0, 0])) },
        uMolten: { value: new Vector4(...(spec.molten ?? [0, 0.1, 0, 0])) },
        uSnow: { value: spec.snow ?? 0.9 },
        uExoWeather: { value: new Vector4(...(spec.exoWeather ?? [0,0,0,0])) },
        uGully: { value: new Vector4(...(spec.gullies ?? [100, 0, 0, 0])) },
        uDunes: { value: new Vector3(...(spec.dunes ?? [4000, 0, 4])) },
        uRiver: { value: new Vector2(...(spec.rivers ?? [0, 0])) },
        uOceanRelief: { value: spec.oceanReliefKm ?? 0 },
        uLandRelief: { value: spec.landReliefKm ?? 0 },
        uErosion: { value: spec.erosion ?? 0 },
        uErosionFreq: { value: spec.erosionFreq ?? 400 },
        // Down to wavelengths of about two metres: a unit direction in single
        // float only places a point to a tenth of a metre on a moon, and the
        // ground detail layer, which counts metres exactly, carries on below.
        uErosionOctaves: {
          // Capped at nine: past that each octave costs as much as the first
          // and adds detail the stones and soil layer already draws.
          value: clamp(Math.log2(this.radius / (spec.erosionFreq ?? 400) / 0.002), 0, 9),
        },
        uHighlandMap: { value: null },
        uHighlandSplit: { value: 0 },
        uTerrace: { value: spec.terrace ?? 0 },
        uTerraceKm: { value: spec.terraceKm ?? 0.3 },
        uMacroRelief: {
          value:
            spec.macroRelief ??
            (geology.crustRelief > 0 || dem
              ? 0
              : spec.craterOctaves > 0 && spec.radiusKm < 8000
                ? 0.004
                : 0),
        },
        uIrregular: { value: shape.irregular },
        uWaist: { value: (spec.waist ?? 0) * Math.min(...shape.axis) },
        uCrustRelief: { value: geology.crustRelief },
        uFloodCoverage: { value: geology.flood[0] },
        uFloodLevel: { value: geology.flood[1] },
        uFloodWrinkle: { value: geology.flood[2] },
        uFloodSoftness: { value: geology.flood[3] },
        uRiftCoverage: { value: geology.rift[0] },
        uRiftFreq: { value: geology.rift[1] },
        uRiftDepth: { value: geology.rift[2] },
        uRiftWidth: { value: geology.rift[3] },
        uVolcanoCoverage: { value: geology.volcano[0] },
        uVolcanoFreq: { value: geology.volcano[1] },
        uVolcanoHeight: { value: geology.volcano[2] },
        uVolcanoDensity: { value: geology.volcano[3] },
        uDebugGeology: { value: 0 },
        uMicroDetail: { value: spec.microDetail ?? (spec.photometry > 0.4 ? 0.00035 : 0) },
        uTerrainShadows: { value: 1 },
        // Sea level is in kilometres above the reference radius, so it is set by
        // whoever knows how much relief the body has. See seaLevelKm below.
        uSeaLevelKm: { value: spec.seaLevelKm ?? 0 },
        uSeaDeep: { value: new Color(...(spec.seaDeep ?? [0.012, 0.045, 0.11])) },
        uSeaShallow: { value: new Color(...(spec.seaShallow ?? [0.06, 0.22, 0.30])) },
        uVolumeClouds: { value: spec.cloudCover > 0 && !spec.overcast && !spec.banding ? 1 : 0 },
        uCloudCover: { value: spec.cloudCover ?? 0 },
        uOvercast: { value: spec.atmosphere?.overcast ?? 0 },
        uOvercastSeen: { value: 1 },
        uWaveTime: { value: 0 },
        uLavaTime: { value: 0 },
        uWaves: { value: 1 },
        uSeaEast: { value: new Vector3(1, 0, 0) },
        uSeaNorth: { value: new Vector3(0, 1, 0) },
        uSwell: { value: new Vector4() },
        uSwellAt: { value: new Vector3(0, 1, 0) },
        uCloudFreq: { value: spec.cloudFreq ?? 3.1 },
        uCloudHeight: { value: spec.cloudHeight ?? 0.0022 },
        uCloudSeed: { value: spec.cloudSeed ?? seedFromKey(`${spec.key}-cloud`) },
        uCloudTint: { value: new Color(...(spec.cloudTint ?? [1, 0.99, 0.97])) },
        uSlopeRock: { value: spec.slopeRock ?? (spec.photometry > 0.5 ? 0.45 : 0.15) },
        uHasRings: { value: spec.rings ? 1 : 0 },
        uRingInner: { value: spec.rings?.innerKm ?? 0 },
        uRingOuter: { value: spec.rings?.outerKm ?? 1 },
        uRingMap: { value: null },
        uHasRingMap: { value: 0 },
        uAxisScale: { value: new Vector3(...shape.axis) },
        uTideDir: { value: new Vector3(1, 0, 0) },
        uTidal: { value: shape.tidal },
        uSunAngular: { value: 0.00465 },
        uOcculter: { value: new Vector4(0, 0, 0, 0) },
        uOcculter2: { value: new Vector4(0, 0, 0, 0) },
        // The colour of sunlight that has passed twice through the length of an
        // atmosphere, which is the colour of every sunset and of the umbra.
        uUmbraColour: { value: new Color(1.0, 0.34, 0.16) },
        uUmbraLight: { value: 0 },
        // Normal optical depth the ring profile's opacity stands for. Saturn's B
        // ring reaches about 2.5, which is opaque enough to cast a genuinely dark
        // shadow; the profile's alpha scales this.
        // Normal optical depth as the shadow sees it. The rings' own default of
        // 2.5 is for how bright they look; through the slant path that is so
        // opaque the whole shadow goes to one black band, where the real one
        // shows the A ring translucent and the Cassini Division as a bright gap.
        uRingTau: { value: spec.rings?.opticalDepth ? Math.min(spec.rings.opticalDepth, 1.6) : 1.1 },
        uShineDir: { value: new Vector3(0, 1, 0) },
        uShineColour: { value: new Color(1.0, 0.88, 0.72) },
        uShine: { value: 0 },
        uAnchor: { value: new Vector3() },
        uBaseShift: { value: new Vector3() },
        uCameraRel: { value: new Vector3() },
        uViewRotation: { value: new Matrix3() },
        uDetailCell: { value: new Int32Array(3) },
        uDetailFrac: { value: new Vector3() },
        uMapBasis: { value: new Matrix3() },
        uMapFrac: { value: new Vector3() },
        uSkyFill: { value: 0 },
        // Stones on the ground: thickest on airless worlds, where nothing
        // weathers them away; none on a world with no ground to stand on.
        uRockDensity: {
          value: spec.rockDensity
            ?? ((spec.banding ?? 0) > 0 || this.radius > 20000 ? 0 : spec.atmosphere ? 0.3 : 0.6),
        },
        uStones: { value: spec.stones ?? 1 },
        uTestWorld: { value: spec.testWorld ? 1 : 0 },
        uGroundRelief: { value: spec.groundRelief ?? 0 },
        ...groundTextureUniforms(),
        ...groundPhotoUniforms(spec),
        // Replaced where the world has a terrain cache. Every world shares one
        // shader, and a sampler nobody sets is skipped when texture slots are
        // handed out, which would put the photograph arrays where the last
        // world had an ordinary texture, and nothing would be drawn.
        uCacheOn: { value: 0 },
        uCacheHeight: { value: null },
        uCacheSlope: { value: null },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: FrontSide,
      // Marks the pixels that are this body's ground, so its sky can tell a
      // ridge standing above the horizon from open sky: see the sky's ground pass.
      stencilWrite: true,
      stencilRef: this.stencilRef,
      stencilFunc: AlwaysStencilFunc,
      stencilZPass: ReplaceStencilOp,
    });

    this.patchHeights = new PatchHeights({
      sphere: this.sphere,
      uniforms: this.material.uniforms,
      chunks: SURFACE_UNIFORMS_GLSL + TERRAIN_GLSL + FRACTURE_GLSL + RELIEF_GLSL + HEIGHT_GLSL,
    });
    this.mesh = new Mesh(this.sphere.geometry, this.material);
    this.mesh.frustumCulled = false;
    // The camera in this mesh's own frame, taken from the matrices actually
    // being drawn with (doubles on this side), and split into a single-float
    // anchor and a small remainder: see the vertex stage.
    const anchor = this.material.uniforms.uAnchor.value;
    const cameraRel = this.material.uniforms.uCameraRel.value;
    const viewRotation = this.material.uniforms.uViewRotation.value;
    const detailCell = this.material.uniforms.uDetailCell.value;
    const detailFrac = this.material.uniforms.uDetailFrac.value;
    const inverse = new Matrix4();
    const modelView = new Matrix4();
    const eye = new Vector3();
    let anchored = false;
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => {
      inverse.copy(this.mesh.matrixWorld).invert();
      eye.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(inverse);
      if (!anchored || eye.distanceToSquared(anchor) > 400) {
        anchor.set(Math.fround(eye.x), Math.fround(eye.y), Math.fround(eye.z));
        anchored = true;
        // The same point in whole metres and a remainder. Offset by 2^24 so
        // the cell is never negative, which keeps the shader's shifts exact.
        for (const [i, axis] of ['x', 'y', 'z'].entries()) {
          const metres = anchor[axis] * 1000;
          const cell = Math.floor(metres);
          detailCell[i] = cell + 16777216;
          detailFrac.setComponent(i, metres - cell);
        }
        // The plane the waves are counted on.
        const up = eye.clone().normalize();
        const { uSeaEast, uSeaNorth } = this.material.uniforms;
        uSeaEast.value.set(-up.z, 0, up.x);
        if (uSeaEast.value.lengthSq() < 1e-6) uSeaEast.value.set(1, 0, 0);
        uSeaEast.value.normalize();
        uSeaNorth.value.crossVectors(uSeaEast.value, up);
        this._placeGroundMap(anchor);
      }
      this._placeSwell(anchor, eye);
      cameraRel.subVectors(eye, anchor);
      this.material.uniforms.uBaseShift.value.subVectors(this.sphere.base, eye);
      modelView.multiplyMatrices(camera.matrixWorldInverse, this.mesh.matrixWorld);
      viewRotation.setFromMatrix4(modelView);
      this.terrainCache?.update(_renderer, eye, this.groundUnderKm ?? 0);
      this.patchHeights.flush(_renderer);
      // Seen from low down, two neighbouring patches can miss each other by a
      // whole quad's height and leave a slit of sky, so the curtains hang deeper.
      const low = clamp((HIDDEN_GROUND_RADII - (eye.length() / this.radius - 1)) / (HIDDEN_GROUND_RADII * 0.6), 0, 1);
      this.material.uniforms.uSkirtScale.value = 1 + low * 3;
      const above = eye.length() - this.radius - (this.groundUnderKm ?? 0);
      this.material.uniforms.uGroundNear.value = 1 - clamp((above - 2) / 60, 0, 1);
      // Only near the ground does land stand in front of land.
      this.hiddenGround.update(_renderer, camera, this.mesh.matrixWorld,
        eye.length() - this.radius < this.radius * HIDDEN_GROUND_RADII);
    };
    this.hiddenGround = new HiddenGround({
      geometry: this.sphere.geometry, uniforms: this.material.uniforms, vertexShader: VERTEX,
    });
    if (TerrainCache.suits(spec, this.material.uniforms)) {
      this.terrainCache = new TerrainCache({
        uniforms: this.material.uniforms,
        chunks: SURFACE_UNIFORMS_GLSL + TERRAIN_GLSL + FRACTURE_GLSL + RELIEF_GLSL + HEIGHT_GLSL,
        radiusKm: this.radius,
        // An invented world's land is placed by a single-float direction, good
        // to half a metre on an Earth. Texels finer than that would only store
        // its rounding, so the stack starts coarser and reaches far further.
        ...(spec.naturalSurface && !spec.testWorld
          ? { finestKm: Math.max(0.00003, this.radius * 3e-7), ceilingKm: this.radius * 0.06, anchorAngle: 0.05 }
          : {}),
      });
    }
    this.mesh.name = `${spec.key}-surface`;
    this.spin.add(this.mesh);
    if (this.material.uniforms.uVolumeClouds.value) {
      const baseKm = spec.testWorld ? 14 : Math.max(2, Math.min(10, this.radius * (spec.cloudHeight ?? .0022)));
      this.cloudVolume = createVolumeClouds(this.material, this.radius, baseKm, spec.testWorld ? 5 : 4);
      this.spin.add(this.cloudVolume);
    } else if (spec.cloudMap && !spec.atmosphere?.overcast) {
      this.cloudVolume = createVolumeClouds(this.material, this.radius, 1.6, 3.6, { flattening: spec.flattening, photographed: true });
      this.cloudVolume.visible = false;
      this.photographedClouds = true;
      this.spin.add(this.cloudVolume);
    }

    if (spec.atmosphere) {
      const shellRadius = this.radius * (1 + spec.atmosphere.height);
      this.atmosphereMaterial = new ShaderMaterial({
        uniforms: {
          uSunDir: { value: new Vector3(1, 0, 0) },
          uCameraLocal: { value: new Vector3() },
          uRadius: { value: this.radius },
          uShellRadius: { value: shellRadius },
          uTint: { value: new Color(...spec.atmosphere.tint) },
          uDensity: { value: spec.atmosphere.density },
          uSunColour: { value: new Color(1, 0.97, 0.92) },
          uSunIntensity: { value: 1 },
          uFlattening: { value: spec.flattening ?? 0 },
        },
        vertexShader: ATMOSPHERE_VERTEX,
        fragmentShader: ATMOSPHERE_FRAGMENT,
        side: BackSide,
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      });
      const geometry = new SphereGeometry(shellRadius, 96, 48);
      geometry.boundingSphere = new Sphere(new Vector3(), shellRadius);
      this.atmosphere = new Mesh(geometry, this.atmosphereMaterial);
      this.atmosphere.scale.set(1, 1 - (spec.flattening ?? 0), 1);
      this.atmosphere.frustumCulled = false;
      this.atmosphere.renderOrder = 5;
      this.atmosphere.name = `${spec.key}-atmosphere`;
      this.spin.add(this.atmosphere);
      this._buildSky(spec, shellRadius, geometry);
    }

    if (spec.testWorld) this.surfaceScatter = new SurfaceScatter(this);
    this._cameraLocal = new Vector3();
    this._sunLocal = new Vector3();
  }

  /**
   * The sky, as two shells sharing the haze shell's geometry.
   *
   * Scattering coefficients are derived from the two numbers the body tables
   * already carry, rather than added as a third set to keep in step. `tint` is
   * the colour the air scatters, so normalised it is the Rayleigh coefficient's
   * shape; `density` scales the whole column. The constant is set by Earth,
   * whose Rayleigh optical depth straight up is about 0.23 in the blue and
   * whose density figure here is 1.6 — so 0.14 per unit of density puts Earth's
   * sky at the right depth, and every other body then follows from its own two
   * numbers. Mars comes out thin and dusty, Titan deep and orange, without any
   * of them being described twice.
   *
   * The aerosol sits in the bottom quarter of the air, as it does on Earth,
   * which is what keeps the Mie glare along the horizon instead of spreading it
   * over the whole dome.
   */
  _buildSky(spec, shellRadius, geometry) {
    const air = spec.atmosphere;
    const thicknessKm = Math.max(shellRadius - this.radius, 1e-3);
    // Earth's shell is set at 102 km and its air has a scale height of 8.5, so
    // an eighth of the modelled thickness is about right and puts the top of the
    // shell twelve scale heights up, where there is nothing left to scatter.
    const scaleHeightKm = thicknessKm / 8;
    // Aerosol sits far lower than the gas — on Earth about 1.2 km against 8.5.
    // Keeping it low is what holds the white glare down onto the horizon rather
    // than letting it wash the whole dome grey.
    // Dust lofted by wind is mixed through the whole column instead, so a dusty
    // world says how deep its aerosol is and how high it reaches.
    const mieHeightKm = scaleHeightKm * (air.aerosolHeight ?? 1 / 7);
    const tint = air.tint ?? [0.35, 0.55, 1];
    const peak = Math.max(tint[0], tint[1], tint[2]) || 1;
    const zenith = 0.14 * air.density;
    const uniforms = {
      uSunDir: { value: new Vector3(1, 0, 0) },
      uOcculter: this.material.uniforms.uOcculter,
      uOcculter2: this.material.uniforms.uOcculter2,
      uSunAngular: this.material.uniforms.uSunAngular,
      uCameraLocal: { value: new Vector3() },
      uRadius: { value: this.radius },
      uShellRadius: { value: shellRadius },
      uGroundKm: { value: 0 },
      uEyeKm: { value: 0 },
      uFlattening: { value: spec.flattening ?? 0 },
      uRayleigh: {
        value: air.rayleigh ? new Vector3(...air.rayleigh).divideScalar(scaleHeightKm) : new Vector3(
          (zenith * tint[0]) / peak / scaleHeightKm,
          (zenith * tint[1]) / peak / scaleHeightKm,
          (zenith * tint[2]) / peak / scaleHeightKm,
        ),
      },
      uAbsorb: { value: new Vector3(...(air.absorb ?? [0, 0, 0])).divideScalar(scaleHeightKm) },
      // Clear-air aerosol: an optical depth of a few hundredths straight up.
      uMie: { value: (air.aerosol ?? 0.02 * air.density) / mieHeightKm },
      uMieG: { value: air.mieG ?? 0.76 },
      uScaleHeight: { value: scaleHeightKm },
      uMieHeight: { value: mieHeightKm },
      uOvercast: { value: air.overcast ?? 0 },
      uDeckTint: { value: new Color(...tint.map((c) => c / peak)) },
      uOnGround: { value: 0 },
      uFogMix: { value: 0 },
      uReliefKm: { value: Math.min(1.5, this.radius * 0.01) },
    };

    this.skyUniforms = uniforms;
    this.skyExtinctionMaterial = new ShaderMaterial({
      uniforms,
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_EXTINCTION_FRAGMENT,
      side: BackSide,
      // dst *= src. The pass carries transmittance as its colour, so this is
      // per-channel extinction of everything already drawn behind the air.
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: ZeroFactor,
      blendDst: SrcColorFactor,
      transparent: true,
      depthWrite: false,
      // Not depth tested. The air is in front of the ground as much as it is in
      // front of the stars, so both belong behind it — which is what makes the
      // ground go hazy with distance instead of staying crisp to the horizon.
      // Depth testing it against the terrain also produced a wireframe of the
      // patch grid: the skirts that hide the cracks between LOD levels are
      // radial walls, and seen at a grazing angle from low down they win the
      // depth test along every patch edge while the ground between them loses.
      depthTest: false,
    });
    this.skyInscatterMaterial = new ShaderMaterial({
      uniforms: {
        ...uniforms,
        uSunColour: { value: new Color(1, 0.97, 0.92) },
        uSunIntensity: { value: 1 },
        // Radiance relative to the sun's own irradiance, which is what the
        // terrain shader is scaled against too. A saturated path can only reach
        // the phase function's value, about 0.12, so this puts the brightest
        // part of a sunset horizon just under clipping and leaves the rest of
        // the sky in range beneath it.
        uBrightness: { value: air.skyBrightness ?? 5 },
        uMieTint: { value: new Color(...(air.mieTint ?? [1, 1, 1])) },
        uDustTint: { value: new Color(...(air.dustTint ?? [1, 1, 1])) },
        uDustBroad: { value: air.dustBroad ?? 0 },
        uManyBounces: { value: air.aerosol === undefined && !air.overcast ? 1 : 0 },
        uFromSpace: { value: 0 },
        uSkyWeather: { value: spec.testWorld ? 1 : 0 },
        uWeatherTime: { value: 0 },
        uUseSkyLut: { value: 0 },
        uSkyRadianceLut: { value: null },
        uSkyBasis: { value: new Matrix3() },
      },
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_INSCATTER_FRAGMENT,
      side: BackSide,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });

    // Each pass twice: once over open sky and everything else, once over this
    // body's own ground, which ends its rays at the land instead of the top of
    // the air. The ground's stencil mark is what tells the two apart.
    const overGround = (material) => {
      const copy = material.clone();
      copy.uniforms = { ...material.uniforms, uOnGround: { value: 1 }, uFogMix: { value: 0 } };
      copy.stencilFunc = EqualStencilFunc;
      return copy;
    };
    this.skyExtinctionGround = overGround(this.skyExtinctionMaterial);
    this.skyInscatterGround = overGround(this.skyInscatterMaterial);
    for (const material of [this.skyExtinctionMaterial, this.skyInscatterMaterial]) {
      material.stencilFunc = NotEqualStencilFunc;
    }
    this.skyMaterials = [
      this.skyExtinctionMaterial, this.skyExtinctionGround,
      this.skyInscatterMaterial, this.skyInscatterGround,
    ];
    for (const material of this.skyMaterials) {
      material.stencilWrite = true;
      material.stencilRef = this.stencilRef;
      material.stencilFuncMask = 0x7f;
      material.stencilZPass = KeepStencilOp;
    }

    this.sky = new Group();
    for (const [material, order] of [
      [this.skyExtinctionMaterial, 6],
      [this.skyExtinctionGround, 6],
      [this.skyInscatterMaterial, 7],
      [this.skyInscatterGround, 7],
    ]) {
      const mesh = new Mesh(geometry, material);
      mesh.scale.set(1, 1 - (spec.flattening ?? 0), 1);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      this.sky.add(mesh);
    }
    if (spec.testWorld) this.skyRadianceCache = new SkyRadianceCache(
      [this.skyInscatterMaterial, this.skyInscatterGround], SKY_INSCATTER_FRAGMENT);
    this.sky.name = `${spec.key}-sky`;
    this.sky.visible = false;
    this.spin.add(this.sky);
  }

  setColourMap(texture) {
    const u = this.material.uniforms;
    u.uColourMap.value = texture;
    u.uHasColourMap.value = texture ? 1 : 0;
    // Until the map arrives the relief is spread evenly rather than read off a
    // blank texture as all lowland.
    u.uHighlandMap.value = texture;
    u.uHighlandSplit.value = texture ? this.spec.highlandSplit ?? 0 : 0;
  }

  setNightMap(texture) {
    this._nightMap = texture ?? null;
    this.material.uniforms.uNightMap.value = this._nightLights === false ? null : texture;
    this.material.uniforms.uHasNight.value = texture && this._nightLights !== false ? 1 : 0;
  }

  /** City lights on the unlit side. Kept so the map can be reinstated later. */
  setNightLights(enabled) {
    this._nightLights = enabled;
    this.setNightMap(this._nightMap ?? null);
  }

  /**
   * Shadows cast by the procedural relief onto itself.
   *
   * This is the one appearance switch that buys real frame time: the crater walk
   * computes the shadow term alongside the height, and turning it off skips that
   * half of the walk for every fragment of ground.
   */
  setTerrainShadows(enabled) {
    this.material.uniforms.uTerrainShadows.value = enabled ? 1 : 0;
  }

  setCloudMap(texture) {
    this.material.uniforms.uCloudMap.value = texture;
  }

  setOceanMap(texture) {
    this.material.uniforms.uOceanMap.value = texture;
    this.material.uniforms.uHasOcean.value = texture ? 1 : 0;
  }

  setDemMap(texture, info) {
    const u = this.material.uniforms;
    if (texture === u.uDemMap.value) return;
    u.uDemMap.value = texture;
    u.uHasDem.value = texture ? 1 : 0;
    if (info) {
      // Heights arrive already in kilometres, so only the texel size is needed.
      u.uDem.value = [0, 0, 1 / info.width, 1 / info.height];
      this.demWidth = info.width;
    }
  }

  setNormalMap(texture) {
    const u = this.material.uniforms;
    if (texture === u.uNormalMap.value) return;
    u.uNormalMap.value = texture;
    u.uHasNormal.value = texture ? 1 : 0;
  }

  setRings(texture, innerKm, outerKm) {
    const u = this.material.uniforms;
    u.uHasRings.value = 1;
    u.uRingInner.value = innerKm;
    u.uRingOuter.value = outerKm;
    if (texture) {
      u.uRingMap.value = texture;
      u.uHasRingMap.value = 1;
    }
  }

  /**
   * Heights of the drawn surface above the reference radius, in kilometres, at
   * the given directions in this body's own frame.
   *
   * One draw and one readback per call, and a readback stalls the pipeline, so
   * callers batch their queries and cache the answers rather than asking per
   * frame. The heights follow the relief the camera is currently being shown, so
   * they do move: see the probe shader above.
   *
   * @param {import('three').WebGLRenderer} renderer
   * @param {Vector3[]} dirs unit vectors in the body frame
   * @param {Float32Array} [out]
   */
  groundHeightsKm(renderer, dirs, out = new Float32Array(dirs.length)) {
    const probe = groundProbe();
    this._ensureProbeMaterial();

    const previous = renderer.getRenderTarget();
    for (let base = 0; base < dirs.length; base += PROBE_SLOTS) {
      const count = Math.min(PROBE_SLOTS, dirs.length - base);
      for (let i = 0; i < count; i++) {
        const dir = dirs[base + i];
        probe.dirs[i * 3] = dir.x;
        probe.dirs[i * 3 + 1] = dir.y;
        probe.dirs[i * 3 + 2] = dir.z;
      }
      probe.geometry.getAttribute('position').needsUpdate = true;
      probe.geometry.setDrawRange(0, count);
      probe.points.material = this._probeMaterial;
      renderer.setRenderTarget(probe.target);
      renderer.render(probe.scene, probe.camera);
      renderer.readRenderTargetPixels(probe.target, 0, 0, count, 1, probe.pixels);
      for (let i = 0; i < count; i++) out[base + i] = probe.pixels[i * 4];
    }
    renderer.setRenderTarget(previous);
    return out;
  }

  /**
   * Height at one spot as it will be drawn for someone standing there.
   *
   * groundHeightsKm answers for the detail seen from where the camera is now,
   * which from orbit leaves out every small crater, so it cannot say where to
   * land. How much is drawn underfoot follows from the eye's distance to the
   * reference sphere, as in pixelAngleAt, so it takes a first height to find it.
   */
  standingHeightKm(renderer, dir) {
    const angle = this._ensureProbeMaterial().uniforms.uProbePixelAngle;
    const before = angle.value;
    const pixels = this.material.uniforms.uPixelsPerRadian.value || 1000;
    angle.value = STANDING_PIXEL_ANGLE;
    const finest = this.groundHeightsKm(renderer, [dir])[0];
    angle.value = Math.max(Math.abs(finest) / this.radius / pixels, STANDING_PIXEL_ANGLE);
    const height = this.groundHeightsKm(renderer, [dir])[0];
    angle.value = before;
    return height;
  }

  /** standingHeightKm for many spots at once. */
  standingHeightsKm(renderer, dirs) {
    const angle = this._ensureProbeMaterial().uniforms.uProbePixelAngle;
    const before = angle.value;
    angle.value = STANDING_PIXEL_ANGLE;
    const heights = this.groundHeightsKm(renderer, dirs);
    angle.value = before;
    return heights;
  }

  _ensureProbeMaterial() {
    this._probeMaterial ??= new ShaderMaterial({
      // The same uniform objects, not copies: the probe has to answer for the
      // surface as it is being drawn this frame, not as it was when it was set up.
      uniforms: { ...this.material.uniforms, uProbePixelAngle: { value: 0 } },
      vertexShader: PROBE_VERTEX,
      fragmentShader: PROBE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    return this._probeMaterial;
  }

  /**
   * groundHeightsKm without the stall: the read is queued behind the draw and
   * resolves a frame or two later, which is what a walker probing the ground
   * every few steps can afford and a synchronous read every frame cannot.
   *
   * @returns {Promise<Float32Array> | null} null while a read is still pending
   */
  groundHeightsKmAsync(renderer, dirs, { owner = this, pixelAngle = 0 } = {}) {
    if (owner._asyncProbe || !renderer.readRenderTargetPixelsAsync) return null;
    const probe = owner._probeTargetAsync ??= {
      target: groundProbe().target.clone(),
      pixels: new Float32Array(PROBE_SLOTS * 4),
    };
    const shared = groundProbe();
    // Scatter owns a separate, bounded readback channel so loading never waits
    // behind collision queries, or delays the next safe walking step.
    this._ensureProbeMaterial();
    if (owner !== this && !owner._probeMaterial) {
      owner._probeMaterial = new ShaderMaterial({
        uniforms: { ...this.material.uniforms, uProbePixelAngle: { value: pixelAngle } },
        vertexShader: PROBE_VERTEX, fragmentShader: PROBE_FRAGMENT,
        depthTest: false, depthWrite: false,
      });
    }
    const count = Math.min(PROBE_SLOTS, dirs.length);
    for (let i = 0; i < count; i++) {
      shared.dirs[i * 3] = dirs[i].x;
      shared.dirs[i * 3 + 1] = dirs[i].y;
      shared.dirs[i * 3 + 2] = dirs[i].z;
    }
    shared.geometry.getAttribute('position').needsUpdate = true;
    shared.geometry.setDrawRange(0, count);
    shared.points.material = owner._probeMaterial;
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(probe.target);
    renderer.render(shared.scene, shared.camera);
    renderer.setRenderTarget(previous);
    const read = renderer.readRenderTargetPixelsAsync(probe.target, 0, 0, count, 1, probe.pixels);
    // Three keeps the pack buffer bound while its fence is pending. A synchronous
    // landing query in that interval otherwise fails and silently returns zeros.
    // The async reader rebinds its own buffer before getBufferSubData.
    const gl = renderer.getContext();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    owner._asyncProbe = read.then(() => {
        const out = new Float32Array(count);
        for (let i = 0; i < count; i++) out[i] = probe.pixels[i * 4];
        return out;
      })
      .finally(() => { owner._asyncProbe = null; });
    return owner._asyncProbe;
  }

  /** Spacing of the finest vertices drawn, in radians of the sphere. */
  finestSpacingRadians() {
    return Math.PI / 2 / (2 ** this.sphere.deepestLevel * this.sphere.resolution);
  }

  /**
   * Puts the waterline where the asked-for fraction of the surface ends up
   * under it.
   *
   * Choosing it as a fraction of the height range instead does not work: the
   * relief field is a sum of ridged and billowed noise whose height
   * distribution is lopsided, and lopsided differently on every world, so the
   * same fraction of the range floods a fifth of one planet and four fifths of
   * the next. Sampling elevations and taking the quantile asks the question the
   * right way round.
   *
   * One shot per planet, eight small draws. Fine octaves shift slightly with
   * viewing detail, but they average out; the macro relief this is measuring
   * does not move.
   *
   * @param {import('three').WebGLRenderer} renderer
   * @param {number} fraction 0-1 of the surface to place under water
   * @returns {number} the waterline, km above the reference sphere
   */
  calibrateSeaLevel(renderer, fraction, samples = 512) {
    const uniform = this.material.uniforms.uSeaLevelKm;
    if (!uniform || !(fraction > 0)) return 0;
    // Probe the seabed, not the flooded surface: the height function clamps to
    // whatever waterline is currently set, which would hide what we are asking.
    const held = uniform.value;
    uniform.value = 0;

    // Fibonacci sphere, so each sample stands for the same area and the
    // quantile is a fraction of the surface rather than of the sample list.
    const dirs = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < samples; i++) {
      const y = 1 - (2 * i + 1) / samples;
      const r = Math.sqrt(Math.max(1 - y * y, 0));
      const theta = golden * i;
      dirs.push(new Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
    }
    const heights = this.groundHeightsKm(renderer, dirs);
    uniform.value = held;

    const sorted = Array.from(heights).sort((a, b) => a - b);
    const index = Math.min(sorted.length - 1, Math.max(0, Math.round(fraction * (sorted.length - 1))));
    uniform.value = sorted[index];
    return uniform.value;
  }

  /**
   * Elevation resolution worth loading: one texel per terrain vertex. Asking for
   * more would alias, since the geometry cannot carry detail finer than its own
   * spacing, and asking for less would leave visible faceting.
   */
  desiredDemWidth() {
    const spacingRadians = Math.PI / 2 / (2 ** this.sphere.deepestLevel * this.sphere.resolution);
    return Math.min(8192, 2 ** Math.ceil(Math.log2((2 * Math.PI) / spacingRadians)));
  }

  /**
   * @param {Vector3} cameraLocal camera position in the body's rotating frame, km
   * @param {Vector3} sunLocal unit vector to the sun in the same frame
   * @param {number} pixelsPerRadian
   */
  /**
   * The plane the ground textures are laid on: tangent at a point near the
   * camera and kept there until the camera has gone far enough that the
   * planet's curve would tilt it noticeably. The anchor's place on it is
   * worked out here in doubles and wrapped to the period the textures repeat
   * over, so the shader only ever adds small numbers to it.
   */
  /** Where the anchor stands in the pattern of great waves, worked out in doubles. */
  _placeSwell(anchor, eye) {
    const swell = this.spec.greatSwell;
    if (!swell) return;
    const u = this.material.uniforms;
    const low = clamp((60 - (eye.length() - this.radius)) / 30, 0, 1);
    u.uSwell.value.set(swell.heightKm * low, this._swellSpacing(), swell.frontKm, swell.backKm);
    const { east, narrow, north } = this._swellPlace(anchor);
    u.uSwellAt.value.set(east, narrow, north);
  }

  /** A whole number of waves round the equator. */
  _swellSpacing() {
    const round = 2 * Math.PI * this.radius;
    return round / Math.max(1, Math.round(round / this.spec.greatSwell.spacingKm));
  }

  _swellPlace(at) {
    const spacing = this._swellSpacing();
    const r = at.length();
    const narrow = Math.max(Math.hypot(at.x, at.z) / r, 0.05);
    // uSeaEast is (-z, 0, x), the way this angle grows.
    const run = Math.atan2(at.z, at.x) * this.radius - (performance.now() / 1000) * this.spec.greatSwell.speedKmS / narrow;
    // The crest's shape repeats every 31 km.
    const north = Math.asin(clamp(at.y / r, -1, 1)) * this.radius;
    return { east: ((run % spacing) + spacing) % spacing, narrow, north: ((north % SWELL_BEND_KM) + SWELL_BEND_KM) % SWELL_BEND_KM };
  }

  /** How high the great waves lift the sea at a spot, km: the shader's own sum. */
  swellKm(dir) {
    const swell = this.spec.greatSwell;
    if (!swell) return 0;
    const spacing = this._swellSpacing();
    const { east, narrow, north } = this._swellPlace(dir);
    const bend = Math.sin(north * 0.20268) * 1.1 + Math.sin(north * 0.60805 + 1.3) * 0.3;
    const t = (east + bend) / spacing + 0.5;
    const d = (t - Math.floor(t) - 0.5) * spacing * narrow;
    const x = d / (d > 0 ? swell.frontKm : swell.backKm);
    return swell.heightKm * (0.8 + 0.2 * Math.sin(north * 0.40536 + 0.7)) / (1 + x * x * (1 + x * x));
  }

  _placeGroundMap(anchor) {
    const u = this.material.uniforms;
    const map = (this._groundMap ??= { origin: null, t: new Vector3(), b: new Vector3(), n: new Vector3() });
    const dir = anchor.clone().normalize();
    if (!map.origin || map.n.distanceTo(dir) * this.radius > GROUND_MAP_REACH_KM) {
      map.origin = dir.clone().multiplyScalar(this.radius);
      map.n.copy(dir);
      const pole = Math.abs(dir.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
      map.t.crossVectors(pole, dir).normalize();
      map.b.crossVectors(dir, map.t);
      // Rows are the plane's axes, so the matrix takes a body-frame offset
      // to (along, across, up).
      u.uMapBasis.value.set(
        map.t.x, map.t.y, map.t.z,
        map.b.x, map.b.y, map.b.z,
        map.n.x, map.n.y, map.n.z,
      );
    }
    const offset = anchor.clone().sub(map.origin).multiplyScalar(1000);
    const period = this.spec.groundRelief ? 8192 : 1024;
    const wrap = (v) => v - Math.floor(v / period) * period;
    u.uMapFrac.value.set(wrap(offset.dot(map.t)), wrap(offset.dot(map.b)), wrap(offset.dot(map.n)));
  }

  /** Height of a point above this body's own figure, squash included, in km. */
  _eyeKm(cameraLocal) {
    const flatten = Math.max(1 - (this.skyUniforms?.uFlattening?.value ?? 0), 0.5);
    return Math.hypot(cameraLocal.x, cameraLocal.y / flatten, cameraLocal.z) - this.radius;
  }

  /**
   * Down among the land the haze over it is laid on by the land's true
   * distance, which the terrain writes into alpha; from higher up the sky's
   * two passes estimate it, which is right for a disc and wrong for a ridge
   * standing behind a near crest.
   */
  _hazeOverGround(inside, cameraLocal, groundKm) {
    const s = this.skyUniforms;
    // Above the figure, not the sphere: a flattened world's surface lies tens of
    // kilometres inside the sphere near its poles, and measured from that the
    // air there came out thousands of times too thick.
    const altitude = this._eyeKm(cameraLocal);
    const fog = inside && altitude - Math.max(groundKm, 0) < LOW_HAZE_KM;
    // Half again over the single-scattering extinction: the light scattered
    // more than once that brightens the sky dome hazes the land too.
    const k = fog
      ? 1.5 * (((s.uRayleigh.value.x + s.uRayleigh.value.y + s.uRayleigh.value.z) / 3) * Math.exp(-altitude / s.uScaleHeight.value)
        + s.uMie.value * Math.exp(-altitude / s.uMieHeight.value))
      : 0;
    this.material.uniforms.uHazeK.value = k;
    const ground = this.skyInscatterGround;
    if (ground.uniforms.uFogMix.value === (fog ? 1 : 0)) return;
    ground.uniforms.uFogMix.value = fog ? 1 : 0;
    this.skyExtinctionGround.visible = !fog;
    if (fog) {
      ground.blending = CustomBlending;
      ground.blendEquation = AddEquation;
      ground.blendSrc = DstAlphaFactor;
      ground.blendDst = OneMinusDstAlphaFactor;
      // Alpha back to opaque, or the canvas shows through the land.
      ground.blendSrcAlpha = OneFactor;
      ground.blendDstAlpha = ZeroFactor;
    } else {
      ground.blending = AdditiveBlending;
    }
  }

  update({
    cameraLocal, sunLocal, pixelsPerRadian, sunColour, sunIntensity, viewLocal, coneCos,
    occluder, occluder2, umbraLight, sunAngular, shineDir, shine, shineColour, tideDir,
    detailScale = 1, patchScale = 1, microDetail = true, groundKm = 0,
  }) {
    const u = this.material.uniforms;
    u.uCameraLocal.value.copy(cameraLocal);
    u.uSunDir.value.copy(sunLocal);
    // Wall-clock, not simulation time: waves at a thousand-times time rate are
    // a blur, and paused time should not freeze the sea.
    const clock = performance.now() / 1000;
    u.uWaveTime.value = clock % 3600;
    if (this.spec.molten?.[0] > 0) {
      const lavaNear = clamp((LAVA_STILL_KM - (cameraLocal.length() - this.radius)) / (LAVA_STILL_KM * 0.7), 0, 1);
      u.uLavaTime.value = (u.uLavaTime.value + Math.min(clock - (this._lavaAt ?? clock), 0.1) * lavaNear) % 3600;
      this._lavaAt = clock;
    }
    if (sunColour) u.uSunColour.value.copy(sunColour);
    if (sunAngular !== undefined) u.uSunAngular.value = sunAngular;
    if (occluder) u.uOcculter.value.copy(occluder);
    else u.uOcculter.value.w = 0;
    if (occluder2) u.uOcculter2.value.copy(occluder2);
    else u.uOcculter2.value.w = 0;
    u.uUmbraLight.value = umbraLight ?? 0;
    // How much of the sun is showing where the camera is.
    this.sunLeft = sunLeftAt(cameraLocal, sunLocal, u.uSunAngular.value, occluder, occluder2);
    // Standing in the shadow the eye opens up, so the ground is dim and not
    // black, and the day still going on past its edge glows along the horizon.
    const adapted = 1 + 14 * (1 - clamp(this.sunLeft / 0.05, 0, 1)) * clamp(2 - (cameraLocal.length() - this.radius) / 40, 0, 1);
    if (sunIntensity !== undefined) u.uSunIntensity.value = sunIntensity * adapted;
    if (shineDir) u.uShineDir.value.copy(shineDir);
    if (shine !== undefined) u.uShine.value = shine;
    if (shineColour) u.uShineColour.value.copy(shineColour);
    if (tideDir) u.uTideDir.value.copy(tideDir);

    const spec = this.spec;
    u.uCloudCover.value = worldOptions.clouds ? spec.cloudCover ?? 0 : 0;
    u.uHasClouds.value = worldOptions.clouds && u.uCloudMap.value ? 1 : 0;
    const distance = Math.max(cameraLocal.length() - this.radius, 1e-4);
    if (this.cloudVolume) {
      // The flat layer drawn into the ground goes as these come, and back again.
      const near = this.photographedClouds ? clamp((160 - distance) / 45, 0, 1) : 1;
      this.cloudVolume.material.uniforms.uFade.value = near * near * (3 - 2 * near);
      this.cloudVolume.visible = worldOptions.clouds && near > 0 && (!this.photographedClouds || u.uHasClouds.value > 0);
    }
    // Quality enters the surface shader as a lie about how sharp the screen is.
    // Every procedural term picks its octave count from the angular size of a
    // pixel, so telling it the pixels are wider than they are drops octaves in
    // the order they stop being visible — the finest first — rather than
    // clipping the terrain at some arbitrary count.
    // Ground read back from the terrain cache costs the same however fine it is,
    // so there dropping octaves would only blur it.
    const cached = u.uCacheOn?.value > 0.5 && !spec.testWorld;
    u.uPixelsPerRadian.value = pixelsPerRadian * (cached ? Math.max(detailScale, 1) : detailScale);
    if (this._microDetail === undefined) this._microDetail = u.uMicroDetail.value;
    u.uMicroDetail.value = microDetail ? this._microDetail : 0;
    const altitudeRadii = distance / this.radius;
    // Shadow fill only near the ground: from orbit it would wash out the
    // terminator, which is the one place relief shows from up there.
    // Sunlit rock all round throws several hundredths of its light back into a
    // shadow even without air.
    const fill = spec.skyFill ?? (spec.banding ? 0 : spec.atmosphere ? 0.17 : 0.07);
    u.uSkyFill.value = fill * clamp(1 - distance / 160, 0, 1);
    const quad = (this.spec.pixelsPerQuad ?? 10) / Math.max(patchScale, 0.05);
    // Shading takes its relief per pixel, so the mesh only carries silhouettes.
    // Quads a few pixels wide put most pixels on a triangle's edge, where each
    // is shaded several times over: that alone was a third of a low pass.
    this.sphere.pixelsPerQuad = altitudeRadii < 0.05 ? Math.max(8, quad * 0.85) : quad;
    // Near the ground the frame is paid for in fragments, not patches, and a
    // budget cut there is what leaves the far side of the view unrefined.
    this.sphere.maxPatches = Math.max(
      256,
      Math.round((this.spec.maxPatches ?? DEFAULT_MAX_PATCHES) * (altitudeRadii < 0.05 ? Math.max(patchScale, 0.9) : patchScale)),
    );

    // How wide one screen pixel is on the surface at the sub-camera point. The
    // shaders refine this per fragment and per patch; this is the base figure.
    const pixelFootprintKm = distance / pixelsPerRadian;
    const cellKm = this.radius / (spec.craterFreq ?? 400);
    this.lodOctaves = spec.craterOctaves
      ? clamp(
          Math.log(Math.max(cellKm / pixelFootprintKm, 1e-3) / CRATER_DETAIL_MARGIN) / Math.log(CRATER_LACUNARITY),
          0,
          spec.craterOctaves,
        )
      : 0;
    u.uCraterOctaves.value = spec.craterOctaves ?? 0;

    if (this.atmosphereMaterial) {
      const a = this.atmosphereMaterial.uniforms;
      a.uCameraLocal.value.copy(cameraLocal);
      a.uSunDir.value.copy(sunLocal);
      if (sunColour) a.uSunColour.value.copy(sunColour);
      if (sunIntensity !== undefined) a.uSunIntensity.value = sunIntensity * adapted;

      // One or the other, never both: the haze is the view of the air from
      // outside it and the sky is the view from within, and they are two
      // renderings of the same column of gas.
      const inside = cameraLocal.length() < a.uShellRadius.value;
      // A closed deck is seen from above as its own cloud tops, which the
      // surface shader draws; the column model would fog it into a flat disc.
      const skyFromSpace = !(spec.atmosphere.overcast > 0);
      this.atmosphere.visible = !inside && !skyFromSpace;
      this.sky.visible = inside || skyFromSpace;
      // From outside, the near face of the shell is in front of everything on
      // the disc, so it can be depth tested and a craft passing in front of the
      // planet keeps its own colours. From inside there is no near face.
      for (const material of this.skyMaterials) {
        material.side = inside ? BackSide : FrontSide;
        material.depthTest = !inside;
      }
      this._hazeOverGround(inside, cameraLocal, groundKm);
      // How much a lit sky overhead drowns out the stars, for the star field to
      // fade by: nothing at night or from above the air, almost everything under
      // Earth's noon sky, less under a thin one like Mars'.
      this.daylight = 0;
      if (inside) {
        const r = cameraLocal.length();
        const thickness = Math.max(a.uShellRadius.value - this.radius, 1e-3);
        const sunUp = cameraLocal.dot(sunLocal) / Math.max(r * sunLocal.length(), 1e-9);
        const twilight = clamp((sunUp + 0.14) / 0.24, 0, 1);
        const thick = 1 - Math.exp(-(spec.atmosphere.density ?? 1) * 1.6);
        const low = clamp(1 - (r - this.radius) / (thickness * 0.5), 0, 1);
        // An eye used to the day sees the sky go dark only as the last of the
        // sun does, and then the stars are out.
        const shown = clamp(this.sunLeft / 0.05, 0, 1);
        this.daylight = twilight * twilight * (3 - 2 * twilight) * thick * low * (0.32 + 0.68 * shown);
        // Under a closed deck the stars are gone by night as well as by day.
        this.daylight = Math.max(this.daylight, (spec.atmosphere.overcast ?? 0) * low);
      }
      if (u.uOvercast.value > 0) {
        const alt = cameraLocal.length() - this.radius;
        const thickness = Math.max(a.uShellRadius.value - this.radius, 1e-3);
        u.uOvercastSeen.value = clamp((alt / thickness - 0.25) / 0.35, 0, 1);
      }
      {
        const s = this.skyUniforms;
        s.uCameraLocal.value.copy(cameraLocal);
        s.uSunDir.value.copy(sunLocal);
        // Faded out with height so the view of the limb from high up is the
        // reference sphere's, as it is from outside.
        const fade = clamp(1 - distance / Math.max(Math.abs(groundKm) * 100, 1), 0, 1);
        s.uGroundKm.value = groundKm * fade;
        s.uEyeKm.value = this._eyeKm(cameraLocal);
        // The highest land is never taken to be under the eye while the haze is
        // laid by distance: from above it, level rays ran on to the top of the
        // air and lower ones stopped short, with a hard edge between the two.
        const over = s.uEyeKm.value - Math.max(s.uGroundKm.value, 0);
        this.skyInscatterGround.uniforms.uReliefKm.value = Math.max(
          Math.min(1.5, this.radius * 0.01), over < LOW_HAZE_KM ? over + 0.5 : 0,
        );
        const light = this.skyInscatterMaterial.uniforms;
        light.uWeatherTime.value = performance.now() / 1000;
        const thickness = Math.max(a.uShellRadius.value - this.radius, 1e-3);
        const above = clamp((distance / thickness - 0.3) / 0.7, 0, 1);
        light.uFromSpace.value = above * above * (3 - 2 * above);
        if (sunColour) light.uSunColour.value.copy(sunColour);
        if (sunIntensity !== undefined) light.uSunIntensity.value = sunIntensity;
      }
    }

    // Cube-sphere works in radius units on the round sphere, so the camera is
    // taken back through the figure's squash first: otherwise, near the pole of a
    // flattened world, the ground underfoot looks kilometres away and never refines.
    const scaled = this._cameraLocal.copy(cameraLocal).divide(u.uAxisScale.value).divideScalar(this.radius);
    this.groundUnderKm = groundKm;
    this.sphere.cullRadius = 1 + groundKm / this.radius;
    this.sphere.cullRelief = Math.min(12, this.radius * 0.05) / this.radius;
    const count = this.sphere.update(scaled, pixelsPerRadian, viewLocal ?? null, coneCos ?? -1);
    this.sphere.place(cameraLocal, this.radius, u.uAxisScale.value);
    this.patchHeights.assign(scaled, pixelsPerRadian);
    return count;
  }
}
