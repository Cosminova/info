import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
  Vector4,
} from 'three';
import { hashName, rng } from './classify.js';
import { platform } from './platform.js';

/**
 * What the ground is made of underfoot: photographs of real ground, loaded once
 * and laid on every world, rather than a pattern worked out for every pixel.
 *
 * Eight of them, in two texture arrays (packed by scripts/build-ground-photos.py):
 * fine dust, scattered stones, rubble, bedrock, sand, grass, snow and cracked
 * crust. Each world mixes the ones that suit it, and each spot takes the two
 * that suit it best: bedrock where it is steep, sand along a shore, grass where
 * the land is green, snow where it is white. A photograph is divided by its own
 * mean, so it gives a world texture and leaves it its colour, and as it blurs
 * out with distance the ground settles to the colour it has from orbit.
 */
const LAYERS = 8;
const SOURCE_PX = 1024;

const empty = (value) => {
  const texture = new DataArrayTexture(new Uint8Array(LAYERS * 4).fill(value), 1, 1, LAYERS);
  texture.needsUpdate = true;
  return texture;
};

/** Shared by every planet, so arriving anywhere finds them already loaded. */
const shared = {
  uPhotoColour: { value: empty(128) },
  uPhotoNormal: { value: empty(128) },
  uPhotoReady: { value: 0 },
};
let started = false;

/** Unpacks one strip a square at a time, giving frames room to run between. */
async function loadStrip(url, size, colorSpace) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const data = new Uint8Array(size * size * 4 * LAYERS);
  for (let k = 0; k < LAYERS; k++) {
    context.drawImage(image, 0, k * SOURCE_PX, SOURCE_PX, SOURCE_PX, 0, 0, size, size);
    data.set(context.getImageData(0, 0, size, size).data, k * size * size * 4);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  image.close();
  const texture = new DataArrayTexture(data, size, size, LAYERS);
  texture.format = RGBAFormat;
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  // The pixels are only needed until they are on the graphics card.
  texture.onUpdate = () => { texture.image.data = null; texture.onUpdate = null; };
  return texture;
}

async function loadPhotos() {
  const size = platform.deviceClass === 'phone' ? 512 : SOURCE_PX;
  try {
    const colour = await loadStrip('textures/ground/photo-colour.webp', size, SRGBColorSpace);
    const normal = await loadStrip('textures/ground/photo-normal.webp', size, NoColorSpace);
    shared.uPhotoColour.value = colour;
    shared.uPhotoNormal.value = normal;
    shared.uPhotoReady.value = 1;
  } catch (error) {
    // The older ground detail carries on by itself.
    console.warn('Ground photographs did not load:', error);
  }
}

// [dust, stones, sand, cracked], and how cold: 1 where white ground is snow or ice.
const KNOWN = {
  mercury: [[1, 0.6, 0, 0], 0],
  venus: [[0, 0.7, 0, 1.1], 0],
  earth: [[0, 0.7, 0.45, 0.05], 1],
  moon: [[1.1, 0.35, 0, 0], 0],
  mars: [[0.2, 1, 0.8, 0.05], 1],
  io: [[0.7, 0.3, 0.2, 0.7], 1],
  europa: [[0.1, 0.1, 0, 0.9], 1],
  ganymede: [[0.6, 0.4, 0, 0.5], 1],
  callisto: [[0.9, 0.7, 0, 0.1], 1],
  titan: [[0, 0.8, 1, 0], 0],
  enceladus: [[0.3, 0.1, 0, 0.5], 1],
  triton: [[0.3, 0.2, 0, 0.8], 1],
  pluto: [[0.4, 0.3, 0, 0.7], 1],
  ceres: [[1, 0.6, 0, 0.1], 0],
  vesta: [[1, 0.7, 0, 0], 0],
};

/** What a world's ground is made of, from what is known or was invented about it. */
export function groundMix(spec) {
  if ((spec.banding ?? 0) > 0 || spec.radiusKm > 20000 || spec.key === 'sun') return { kind: [0, 0, 0, 0], cold: 0, life: 0 };
  const known = KNOWN[spec.key];
  if (known) return { kind: known[0], cold: known[1], life: spec.key === 'earth' ? 1 : 0 };
  const random = rng(hashName(`${spec.key}:ground-v1`));
  const vary = (v) => v * (0.6 + random() * 0.8);
  const t = spec.details?.temperatureK ?? (spec.atmosphere ? 280 : 200);
  const cold = t < 285 ? 1 : 0;
  // Lava skins over into cracked plates.
  if ((spec.molten?.[0] ?? 0) > 0.15) return { kind: [0, vary(0.25), 0, 1.8], cold: 0, life: 0 };
  const life = spec.groundLife?.amount ?? 0;
  if (!spec.atmosphere) {
    return { kind: [vary(1), vary(0.65), 0, t < 170 ? vary(0.5) : t > 700 ? vary(1) : random() * 0.2], cold, life: 0 };
  }
  const dry = !(spec.oceanFraction > 0);
  return {
    kind: [0.05, vary(0.85), vary(spec.dunes ? 0.9 : dry ? 0.5 : 0.3), t > 420 ? vary(1) : dry ? random() * 0.7 : 0.05],
    cold,
    life,
  };
}

export function groundPhotoUniforms(spec) {
  const { kind, cold, life } = groundMix(spec);
  if (!started && typeof document !== 'undefined') {
    started = true;
    loadPhotos();
  }
  return {
    ...shared,
    uGroundKind: { value: new Vector4(...kind) },
    uGroundCold: { value: cold },
    uGroundLife: { value: life },
    uGroundTint: { value: new Vector3(...(spec.key === 'mars' ? [0.46, 0.98, 1.4] : spec.key === 'earth' ? [1.06, 0.9, 1.12] : [1, 1, 1])) },
    uLifeTint: { value: new Vector3(...(spec.groundLife?.tint ?? [0.1, 0.2, 0.07])) },
  };
}

/** Declared ahead of the albedo, which paints the land where things grow. */
export const GROUND_LIFE_GLSL = /* glsl */ `
  uniform float uGroundLife;
  uniform vec3 uLifeTint;
  // How much of this spot is grown over, 0 to 1, as the albedo found it.
  float gGrown = 0.0;
`;

export const GROUND_PHOTO_GLSL = /* glsl */ `
  uniform sampler2DArray uPhotoColour;
  uniform sampler2DArray uPhotoNormal;
  uniform float uPhotoReady;
  uniform vec4 uGroundKind;
  uniform float uGroundCold;
  // The map's colour is stretched for contrast on some worlds; this is what the
  // ground looks like to someone standing on it.
  uniform vec3 uGroundTint;

  // Each photograph's mean in linear light, printed by the script that packs them.
  const vec3 PHOTO_MEAN[8] = vec3[8](
    vec3(0.2123, 0.1869, 0.1565), // moon_02
    vec3(0.3106, 0.1817, 0.0836), // dry_ground_rocks
    vec3(0.1965, 0.1725, 0.1356), // gray_rocks
    vec3(0.2985, 0.2696, 0.2333), // marble_cliff_05
    vec3(0.2824, 0.2370, 0.1959), // aerial_beach_01
    vec3(0.1268, 0.1611, 0.0343), // Grass004
    vec3(0.5740, 0.5817, 0.5859), // Snow006
    vec3(0.6318, 0.4019, 0.2247) // mud_cracked_dry_03
  );
  // How many metres of ground each one covers. All divide the period the map
  // coordinates wrap at.
  const float PHOTO_METRES[8] = float[8](4.0, 2.0, 2.0, 8.0, 4.0, 2.0, 4.0, 2.0);
  const float PHOTO_BUMP[8] = float[8](0.7, 0.9, 1.0, 0.9, 0.7, 0.7, 0.6, 0.9);

  /** How far the photographs stand in for the coarser ground detail here. */
  float photoCover(float footprintM, float dry) {
    float any = min(dot(uGroundKind, vec4(1.0)) * 4.0, 1.0);
    return uPhotoReady * any * dry * (1.0 - smoothstep(0.4, 1.2, footprintM));
  }

  void photoAt(int k, vec2 m, vec2 dx, vec2 dy, out vec3 tone, out vec2 slope, out float height) {
    float layer = float(k);
    float s = 1.0 / PHOTO_METRES[k];
    vec3 near = textureGrad(uPhotoColour, vec3(m * s, layer), dx * s, dy * s).rgb / PHOTO_MEAN[k];
    // Again fourteen times larger and turned, which breaks up the repeat. The
    // turn is a whole-number one, so it still meets itself where the map wraps.
    mat2 turn = mat2(1.0, -2.0, 2.0, 1.0) * (s / 32.0);
    vec3 far = textureGrad(uPhotoColour, vec3(turn * m, layer), turn * dx, turn * dy).rgb / PHOTO_MEAN[k];
    tone = near * mix(vec3(1.0), far, 0.55);
    vec4 packed = textureGrad(uPhotoNormal, vec3(m * s, layer), dx * s, dy * s);
    vec2 n = packed.xy * 2.0 - 1.0;
    // Under a low sun the same bumps every few metres line up into rows running
    // to the horizon. Weaker in some places than others, by the larger copy,
    // they stop reading as rows, and past a hand's width to the pixel they go:
    // by then no single stone is seen, only the repeat.
    float across = max(dot(dx, dx), dot(dy, dy));
    float uneven = clamp(dot(far, vec3(0.45)) - 0.35, 0.25, 1.4);
    slope = -n / max(sqrt(max(1.0 - dot(n, n), 0.0)), 0.5) * PHOTO_BUMP[k]
      * uneven * (1.0 - 0.8 * smoothstep(0.0009, 0.03, across));
    height = packed.z;
  }

  /** One kind of ground at a point, in metres about it, however it has to be laid there. */
  void layerAt(int k, vec3 q, vec3 qx, vec3 qy, vec3 facet, bool airless, out vec3 tone, out vec3 slope, out float height) {
    vec2 s;
    if (k != 3) {
      photoAt(k, q.xy, qx.xy, qy.xy, tone, s, height);
      slope = vec3(s, 0.0);
      // Dust with no air over it lies in hard light, every grain with its shadow.
      if (airless && (k == 0 || k == 2)) tone = pow(max(tone, vec3(0.0)), vec3(1.6));
      // Snow has little light and dark of its own, and is the brightest ground
      // there is.
      if (k == 6) tone = pow(max(tone, vec3(0.0)), vec3(2.2)) * 1.35;
      return;
    }
    // Rock faces take theirs from the side, or it would be drawn out in streaks.
    vec3 facing = pow(abs(uMapBasis * facet), vec3(4.0));
    vec3 share = facing / (facing.x + facing.y + facing.z);
    tone = vec3(0.0);
    slope = vec3(0.0);
    height = 0.0;
    for (int axis = 0; axis < 3; axis++) {
      float part = axis == 0 ? share.x : axis == 1 ? share.y : share.z;
      if (part < 0.08) continue;
      vec3 t;
      float h;
      photoAt(3, axis == 0 ? q.yz : axis == 1 ? q.xz : q.xy, axis == 0 ? qx.yz : axis == 1 ? qx.xz : qx.xy,
              axis == 0 ? qy.yz : axis == 1 ? qy.xz : qy.xy, t, s, h);
      tone += t * part;
      height += h * part;
      slope += part * (axis == 0 ? vec3(0.0, s) : axis == 1 ? vec3(s.x, 0.0, s.y) : vec3(s, 0.0));
    }
    tone /= dot(vec3(greaterThanEqual(share, vec3(0.08))) * share, vec3(1.0));
  }

  /**
   * Lays the photographs on a lit point: multiplies the albedo and tilts the
   * normal. rel is metres from the camera's anchor, shoreKm the height above
   * the waterline where there is one.
   */
  void groundPhotos(vec3 dir, vec3 rel, float heightM, float steep, float shoreKm, vec3 facet, float cover,
                    inout vec3 albedo, inout vec3 normal) {
    vec3 local = uMapBasis * rel;
    vec3 q = uMapFrac + vec3(local.xy - (uMapBasis * dir).xy * heightM, local.z);
    vec3 qx = dFdx(q), qy = dFdy(q);

    // Two slow wanderings, from the photographs' own heights blurred, that
    // decide where one kind of ground gives way to another. Frayed by smaller
    // ones, so a patch breaks up into scattered stones toward its edge.
    float fray = (textureLod(uPhotoNormal, vec3(q.xy / 16.0 + 0.21, 2.0), 5.0).z - 0.5) * 0.3
      + (textureLod(uPhotoNormal, vec3(q.yx / 8.0 + 0.63, 1.0), 6.0).z - 0.5) * 0.25;
    float patchA = smoothstep(0.3, 0.68, fray + textureLod(uPhotoNormal, vec3(q.xy / 64.0, 1.0), 5.0).z
      * 0.5 + 0.5 * textureLod(uPhotoNormal, vec3(q.yx / 256.0, 2.0), 5.0).z);
    float patchB = smoothstep(0.3, 0.68, textureLod(uPhotoNormal, vec3(q.xy / 128.0 + 0.37, 3.0), 5.0).z - fray);

    float top = max(albedo.r, max(albedo.g, albedo.b));
    float least = min(albedo.r, min(albedo.g, albedo.b));
    float white = smoothstep(0.34, 0.5, least) * smoothstep(0.7, 0.86, least / max(top, 1e-4)) * uGroundCold;
    float flatness = 1.0 - smoothstep(0.1, 0.24, steep);
    // Turf covers what is under it.
    float bare = 1.0 - 0.85 * smoothstep(0.1, 0.5, gGrown);

    float w[8];
    w[0] = uGroundKind.x;
    w[1] = uGroundKind.y * (0.5 + 0.9 * patchA);
    w[2] = uGroundKind.y * (1.25 * smoothstep(0.55, 0.9, patchB) + smoothstep(0.05, 0.15, steep))
      // Impacts leave their rubble in patches over the dust.
      + uGroundKind.x * (0.5 + 0.42 * smoothstep(0.4, 0.85, patchB));
    w[3] = 3.5 * smoothstep(0.12, 0.26, steep);
    w[4] = (uGroundKind.z * (1.45 - patchA) * bare + (uSeaLevelKm > 0.0 ? 3.4 * bare * smoothstep(0.008, 0.002, shoreKm) : 0.0)) * flatness;
    w[5] = 2.6 * gGrown * (0.45 + 0.55 * patchB) * (1.0 - smoothstep(0.16, 0.32, steep));
    w[6] = 3.2 * white * (1.0 - smoothstep(0.2, 0.42, steep));
    w[7] = uGroundKind.w * (0.35 + 1.1 * patchB) * flatness * bare;

    int a = 0, b = 1;
    float wa = -1.0, wb = -1.0, wc = -1.0;
    for (int k = 0; k < 8; k++) {
      if (w[k] > wa) { wc = wb; wb = wa; b = a; wa = w[k]; a = k; }
      else if (w[k] > wb) { wc = wb; wb = w[k]; b = k; }
      else if (w[k] > wc) wc = w[k];
    }
    wc = max(wc, 0.0);
    if (wa <= 0.0) return;

    // Dust and rubble that no weather has touched and nothing has grown on.
    bool airless = uGroundKind.x > 0.25;
    vec3 tone, slope;
    float height;
    layerAt(a, q, qx, qy, facet, airless, tone, slope, height);

    // The runner-up comes in over a wide margin, standing higher here and lower
    // there, so stones thin out into sand and grass gives way in tufts. Both are
    // counted from the third in line: a change of runner-up then happens where
    // it does not show at all, where it used to end in a line on the ground.
    float t = (wb - wc) / max(wa + wb - 2.0 * wc, 1e-4);
    float f = 0.0;
    if (t > 0.08) {
      vec3 toneB, slopeB;
      float hB;
      layerAt(b, q, qx, qy, facet, airless, toneB, slopeB, hB);
      f = clamp(smoothstep(0.08, 0.92, t) + (hB - height) * (airless ? 6.0 : 4.0) * t * (1.0 - t) * smoothstep(0.08, 0.2, t), 0.0, 1.0);
      tone = mix(tone, toneB, f);
      slope = mix(slope, slopeB, f);
    }
    float turf = a == 5 ? 1.0 - f : b == 5 ? f : 0.0;

    // Its light and dark in full and its colour in part: the world has its own.
    float light = dot(tone, vec3(0.3, 0.5, 0.2));
    gFissure = 1.0 - smoothstep(0.3, 0.72, light);
    tone = clamp(mix(vec3(light), tone, airless ? 0.08 : uGroundLife > 0.0 ? 0.55 : 0.25), 0.15, 2.4);
    // Leaves underfoot are greener and lighter than the same land from orbit,
    // where the shade between them is averaged in.
    // A meadow is never one green: it dries to straw in patches a stride across
    // and in others the size of a field.
    if (turf > 0.0) {
      float straw = clamp(patchA * 0.55 + patchB * 0.25 + (light - 1.0) * 0.35, 0.0, 0.85);
      vec3 leaves = mix(vec3(0.062, 0.088, 0.034), vec3(0.142, 0.128, 0.066), straw);
      albedo = mix(albedo, leaves, 0.8 * turf * cover * uGroundLife * step(0.5, uHasColourMap));
    }
    albedo *= mix(vec3(1.0), tone, cover);
    vec3 lean = transpose(uMapBasis) * slope;
    lean -= normal * dot(lean, normal);
    // A sun on the horizon would throw every pebble into black and white.
    float high = smoothstep(0.0, 0.5, dot(dir, uSunDir));
    normal = normalize(normal - lean * cover * mix(0.3, 1.0, high));
  }
`;
