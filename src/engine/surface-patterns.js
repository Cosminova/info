/**
 * The large markings that set one invented world apart from the next.
 *
 * Colour alone never did it: with one kind of patchiness under every palette,
 * a hundred worlds were the same ball repainted. Each world draws one of these
 * structures instead, with its own scale and strength.
 */
import { hashName, rng } from './classify.js';

export const PATTERN = {
  mottled: 0, plates: 1, streaks: 2, marbled: 3, spots: 4, twoFaced: 5, lines: 6, belts: 7,
};

// Which structures suit which ground, and how often.
const CHOICES = {
  alpine: { mottled: 2, belts: 2, marbled: 1 },
  archipelago: { mottled: 2, belts: 1 },
  oceanic: { mottled: 2, belts: 1 },
  verdant: { belts: 2, mottled: 1.5, marbled: 1 },
  rifted: { lines: 2, streaks: 1.5, plates: 1, twoFaced: 1 },
  desert: { streaks: 3, belts: 1.5, marbled: 1.5, mottled: 0.5 },
  mesa: { marbled: 2, streaks: 2, belts: 1, plates: 0.6 },
  iron: { streaks: 1.5, twoFaced: 1.5, marbled: 1.5, spots: 1 },
  volcanic: { plates: 3, spots: 2, lines: 1 },
  sulfur: { spots: 3, marbled: 2, plates: 1 },
  carbon: { marbled: 2, plates: 1.5, twoFaced: 1.5 },
  salt: { plates: 3, lines: 1.5, marbled: 1 },
  cratered: { mottled: 1.5, twoFaced: 2, spots: 1, streaks: 1 },
  glacial: { lines: 3, plates: 2, twoFaced: 1, belts: 0.6 },
};

// What freezes out on a cold world is rarely clean water snow.
const ICES = [
  [0.82, 0.86, 0.88], [0.62, 0.76, 0.86], [0.82, 0.66, 0.58], [0.58, 0.32, 0.22],
  [0.84, 0.78, 0.55], [0.50, 0.66, 0.62], [0.78, 0.70, 0.74], [0.40, 0.42, 0.46],
];

// Cloud and haze: water, sulphuric acid, soot, iron dust, ammonia, methane.
const CLOUDS = [
  [0.95, 0.96, 0.98], [0.95, 0.96, 0.98], [0.90, 0.80, 0.50], [0.46, 0.38, 0.32], [0.82, 0.50, 0.32],
  [0.86, 0.72, 0.58], [0.52, 0.70, 0.76], [0.66, 0.74, 0.60], [0.80, 0.66, 0.68],
];

// Seas are the colour of what is dissolved, suspended or growing in them.
const SEAS = [
  [[0.008, 0.035, 0.065], [0.035, 0.13, 0.16]], [[0.008, 0.035, 0.065], [0.035, 0.13, 0.16]],
  [[0.004, 0.02, 0.09], [0.02, 0.10, 0.24]], [[0.01, 0.07, 0.07], [0.07, 0.26, 0.23]],
  [[0.03, 0.06, 0.02], [0.13, 0.20, 0.07]], [[0.07, 0.022, 0.016], [0.22, 0.09, 0.05]],
  [[0.012, 0.013, 0.016], [0.06, 0.06, 0.055]], [[0.10, 0.15, 0.17], [0.28, 0.38, 0.38]],
];

function weighted(r, weights) {
  const entries = Object.entries(weights);
  let roll = r() * entries.reduce((sum, [, w]) => sum + w, 0);
  for (const [name, w] of entries) {
    roll -= w;
    if (roll <= 0) return name;
  }
  return entries[0][0];
}

/**
 * Pattern, ices, cloud colour, molten ground and figure of one invented world.
 * Everything is drawn from its name, so it looks the same on every visit.
 */
export function worldLook(name, kind, d) {
  const r = rng(hashName(`${name}:look-v1`));
  const pick = (list) => list[Math.floor(r() * list.length) % list.length];
  const between = (lo, hi) => lo + r() * (hi - lo);
  const t = d.temperatureK ?? 280;
  const airless = d.volatiles === 'airless';
  const pattern = weighted(r, CHOICES[kind] ?? { mottled: 1 });
  const scale = 1.6 * 2 ** between(0, 2.6);
  const strength = between(0.6, 1);

  // Lava shows in the seams of any young volcanic crust and takes over the
  // ground as the whole world nears melting.
  const young = (kind === 'volcanic' && r() < 0.55) || (kind === 'sulfur' && r() < 0.3);
  const heat = Math.min(Math.max((t - 480) / 620, 0), 1);
  const glow = Math.max(heat, young ? between(0.45, 0.85) : 0);
  // Close in, a world keeps one face to its star for good.
  const locked = !d.gaseous && (t > 560 ? r() < 0.6 : t > 230 && t < 420 && r() < 0.1);

  const flattening = r() < 0.4 ? 0.02 + 0.2 * r() ** 1.6 : 0;
  const lumpy = airless && r() < 0.32;
  const small = Math.min(1, 3000 / Math.max(d.radiusKm, 1));
  const snow = t < 255 && r() < 0.55 ? between(0.3, 1) : 0;
  return {
    surfacePattern: [PATTERN[pattern], scale, strength, r() * 6.283],
    molten: [glow, between(0.05, 0.13) + heat * 0.08, locked ? 1 : 0, locked && t < 420 ? 1 : 0],
    ice: t < 255 ? pick(ICES) : undefined,
    snow,
    // Caps from a frosting of the poles to half the world, or none.
    caps: snow ? between(0.55, 0.97) : 0,
    // Fresh lava is nearly black, and so is the ground round it.
    scorch: glow > 0 ? 1 - 0.68 * Math.min(1, glow * 1.4) : 1,
    // Over open lava only smoke and ash hang in the air, and not much of it.
    cloudTint: glow > 0.4 ? [0.30, 0.25, 0.23] : pick(CLOUDS),
    cloudShare: glow > 0.4 ? 0.45 : 1,
    sea: t < 200 ? undefined : pick(SEAS),
    // Under a deck for good, or thick air you can still see the ground through.
    shrouded: r() < 0.35,
    flattening: d.gaseous ? 0.02 + 0.16 * r() ** 1.5 : flattening,
    // An egg, a bean or a battered lump. The sky is drawn round, so only worlds
    // without one are pulled out of shape.
    axes: lumpy ? [1 + between(0.05, 0.28) * small, 1 - between(0.04, 0.22) * small, 1 - between(0, 0.14) * small] : undefined,
    irregular: lumpy ? between(0.03, 0.13) * small : undefined,
  };
}

/** Needs hash33 and fbmd, and the four palette uniforms. */
export const SURFACE_PATTERN_GLSL = /* glsl */ `
  uniform vec4 uSurfacePattern; // structure, cells over the radius, strength, heading
  uniform vec4 uMolten;         // glow, seam width, one face to the star, frozen far side
  // How deep in a seam between plates this point is, for the lava that fills it.
  float gSeam = 0.0;

  // Nearest cell, distance to the wall between it and the next, and its number.
  vec3 plateAt(vec3 p) {
    vec3 cell = floor(p), f = p - cell;
    float d1 = 9.0, d2 = 9.0, id = 0.0;
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec3 o = vec3(float(i), float(j), float(k));
      vec3 h = hash33(cell + o + 400.0);
      vec3 r = o + h * 0.9 - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = h.x; } else if (d < d2) d2 = d;
    }
    return vec3(sqrt(d1), sqrt(d2) - sqrt(d1), id);
  }

  vec3 surfacePattern(vec3 dir, vec3 colour, vec4 patches, float province, float strata) {
    float kind = uSurfacePattern.x;
    float scale = uSurfacePattern.y;
    float strength = uSurfacePattern.z;
    vec3 seed = vec3(uSurfaceSeed, uSurfaceSeed * 1.7, uSurfaceSeed * 0.6);
    float a = uSurfacePattern.w;
    vec3 axis = normalize(vec3(cos(a), 0.55 * sin(a * 2.3), sin(a)));
    vec3 warp = patches.yzw * 0.11;
    if (kind < 0.5) return colour;
    if (kind < 1.5) {
      // Plates: rafts of crust or panes of salt and ice, each its own shade,
      // with seams between.
      vec3 cell = plateAt(dir * scale * 1.5 + seed + warp * 0.8 + strata * 0.12);
      float width = uMolten.y * 1.6;
      gSeam = 1.0 - smoothstep(width * 0.35, width, cell.y);
      vec3 plate = mix(mix(uPaletteB, uPaletteA, cell.z), uPaletteC, step(0.72, cell.z) * 0.7);
      plate *= 0.8 + 0.4 * fract(cell.z * 7.3) + strata * 0.35;
      colour = mix(colour, plate, 0.85 * strength);
      return mix(colour, uPaletteB * 0.4, gSeam * strength);
    }
    if (kind < 2.5) {
      // Streaks: what the wind has dragged one way round the world.
      vec3 across = normalize(cross(axis, vec3(0.0, 1.0, 0.0)) + 0.35 * axis);
      vec3 q = dir * scale * 0.55 + warp * 0.5 + seed;
      q += across * dot(dir, across) * scale * 6.0;
      float s = fbmd(q, 4, 2.2, 0.55).x + strata * 0.12;
      vec3 light = mix(uPaletteA, uPaletteC, smoothstep(0.1, 0.45, s));
      return mix(colour, mix(uPaletteB * 0.75, light, smoothstep(-0.25, 0.15, s)), 0.85 * strength);
    }
    if (kind < 3.5) {
      // Marbling: layers folded over one another until they curl.
      vec4 fold = fbmd(dir * scale * 0.6 + seed, 3, 2.1, 0.5);
      float s = fbmd(dir * scale * 0.5 + fold.yzw * 0.32 + warp * 0.25 + seed.zxy, 3, 2.2, 0.5).x;
      float bands = sin(s * 17.0 + strata * 1.6) * 0.5 + 0.5;
      vec3 swirl = mix(uPaletteB * 0.85, uPaletteA, smoothstep(0.1, 0.6, bands));
      swirl = mix(swirl, uPaletteC, smoothstep(0.72, 0.98, bands));
      return mix(colour, swirl, 0.85 * strength);
    }
    if (kind < 4.5) {
      // Spots: vents and the rings of fallout round them.
      vec3 cell = plateAt(dir * scale * 1.9 + seed + warp * 0.18);
      float size = 0.16 + 0.34 * fract(cell.z * 9.7);
      float r = cell.x / size + strata * 0.35;
      float ring = smoothstep(0.55, 0.85, r) * (1.0 - smoothstep(1.0, 1.5, r));
      float eye = 1.0 - smoothstep(0.3, 0.5, r);
      gSeam = eye * step(0.55, cell.z);
      colour = mix(colour, mix(uPaletteC, uPaletteA * 1.2, cell.z), ring * strength);
      return mix(colour, uPaletteB * 0.35, eye * strength);
    }
    if (kind < 5.5) {
      // Two-faced: one half swept up what the other half shed.
      float side = dot(dir, axis) + (province - 0.5) * 0.7 + strata * 0.18;
      vec3 dark = uPaletteB * (0.55 + strata * 0.5);
      vec3 pale = mix(uPaletteC, uPaletteD, 0.45) * (0.95 + strata * 0.4);
      return mix(colour, mix(dark, pale, smoothstep(-0.07, 0.09, side)), 0.9 * strength);
    }
    if (kind < 6.5) {
      // Lines: a shell that has cracked, healed and stained, over and over.
      float n1 = fbmd(dir * scale * 0.7 + seed + warp * 0.12, 3, 2.05, 0.5).x;
      float n2 = fbmd((dir + axis * dot(dir, axis) * 1.4) * scale * 1.1 + seed.yzx, 3, 2.05, 0.5).x;
      float w = 0.022 + abs(strata) * 0.05;
      float line = max(1.0 - smoothstep(w * 0.4, w, abs(n1)), 0.75 * (1.0 - smoothstep(w * 0.3, w * 0.8, abs(n2))));
      gSeam = line;
      vec3 shell = mix(colour, mix(uPaletteA, uPaletteC, 0.6), 0.6 * strength);
      return mix(shell, uPaletteB * 0.75, line * strength);
    }
    // Belts of climate, ragged where they meet.
    float lat = abs(dir.y + 0.12 * axis.y) + (province - 0.5) * 0.5 + strata * 0.1;
    vec3 belt = mix(uPaletteC, uPaletteA, smoothstep(0.18, 0.3, lat));
    belt = mix(belt, uPaletteB, smoothstep(0.48, 0.6, lat));
    return mix(colour, belt * (0.9 + strata * 0.5), 0.85 * strength);
  }
`;
