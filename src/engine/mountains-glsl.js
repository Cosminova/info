/**
 * Mountain ranges for worlds nobody has mapped.
 *
 * Built from mass to detail. Two broad octaves raise the massifs; every finer
 * one is then held back by the slope already there, so long flanks stay clean
 * while crests and valley heads break up, which is what running water and
 * falling rock leave behind. Drawing ridges where noise crosses zero instead
 * gives cords that wander over smooth ground like veins.
 *
 * Needs landNoiseWithCurvature: the holding back depends on the slope, so its
 * own slope depends on the curvature, and leaving that out lights the ground
 * as a different shape from the one that is drawn.
 */
export const MOUNTAINS_GLSL = /* glsl */ `
  // Slope of the two broad octaves alone.
  vec3 gMountainLead;

  /**
   * p is in ranges; octaves may be fractional; drift is the level snow or sand
   * fills the valleys to. Returns height, about 0 to 1, and its exact slope.
   * rock is 0 on the drift and 1 on bare mountain.
   */
  vec4 mountaind(vec3 p, float octaves, float drift, out float rock) {
    // Bent first, or every range runs straight for its whole length.
    vec4 bend = noised(p * 0.43 + 19.7);
    vec3 way = vec3(0.50, -0.39, 0.44);
    vec3 q = p + way * bend.x;

    float height = 0.0;
    vec3 slope = vec3(0.0);
    vec3 built = vec3(0.0);
    mat3 builtCurve = mat3(0.0);
    float amp = 0.5;
    float freq = 1.0;
    gMountainLead = vec3(0.0);
    mat3 rot = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);
    mat3 turn = mat3(1.0);
    for (int i = 0; i < 11; i++) {
      float w = clamp(octaves - float(i), 0.0, 1.0);
      if (w <= 0.0) break;
      mat3 h;
      vec4 n = landNoiseWithCurvature(turn * q * freq + float(i) * 7.31, h);
      vec3 g = (n.yzw * turn) * freq;
      h = transpose(turn) * h * turn * (freq * freq);
      if (i < 2) {
        // The massifs come to a crest, a broad one.
        float r = sqrt(n.x * n.x + 0.008);
        h = -1.9 * (outerProduct(g, g) * (0.008 / (r * r * r)) + h * (n.x / r));
        g *= -1.9 * n.x / r;
        n.x = 0.62 - 1.9 * r;
      } else if (i > 2) {
        // Rock breaks along edges, so the finer relief is part creased: crags
        // and notches rather than lumps. Only part, or it is all needles.
        const float CREASED = 0.55;
        float r = sqrt(n.x * n.x + 0.006);
        h = h * (1.0 - CREASED) - 1.7 * CREASED * (outerProduct(g, g) * (0.006 / (r * r * r)) + h * (n.x / r));
        g *= mix(1.0, -1.7 * n.x / r, CREASED);
        n.x = mix(n.x, 0.42 - 1.7 * r, CREASED);
      }
      float a = amp * w;
      built += a * g;
      builtCurve += a * h;
      float hold = 1.0 / (1.0 + 0.09 * dot(built, built));
      vec3 holdSlope = -0.18 * hold * hold * (built * builtCurve);
      height += a * n.x * hold;
      slope += a * (g * hold + n.x * holdSlope);
      if (i < 2) gMountainLead = slope;
      turn = rot * turn;
      freq *= 2.03;
      amp *= i < 5 ? 0.54 : 0.49;
    }
    height = 0.44 + 1.15 * height;
    slope *= 1.15;
    slope += bend.yzw * 0.43 * dot(way, slope);
    gMountainLead *= 1.15;

    vec4 level = noised(p * 0.31 + 5.1);
    vec4 fill = vec4(drift * (1.0 + 0.5 * level.x), drift * 0.5 * 0.31 * level.yzw);
    float over = height - fill.x;
    float soft = sqrt(over * over + 0.0006);
    float share = 0.5 * (1.0 + over / soft);
    rock = smoothstep(0.0, 0.08, over);
    return vec4(0.5 * (height + fill.x + soft), mix(fill.yzw, slope, share));
  }
`;
