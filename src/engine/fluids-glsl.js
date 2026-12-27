/**
 * The two surfaces that move: water and lava.
 *
 * Both are drawn in the ground shader rather than as sheets of their own, so a
 * coast or the edge of a flow falls exactly where the terrain puts it.
 */

/**
 * Waves in metres. The sum runs from a long swell to a hand's breadth of chop,
 * each wave bent by the slope of the ones before it, which bunches the small
 * ones on the faces of the large the way wind does. Stops at the smallest a
 * pixel or a vertex can carry.
 */
export const WAVES_GLSL = /* glsl */ `
  uniform vec3 uSeaEast;
  uniform vec3 uSeaNorth;

  // One world's great waves: height, spacing, and how far the front and the
  // back of each reach, km. Zero height is every other world.
  uniform vec4 uSwell;
  // Where the anchor stands among them, how much a degree of longitude has
  // narrowed there, and its place along the crest.
  uniform vec3 uSwellAt;

  // Height in km and its slope east, for a point km from the anchor.
  vec2 greatSwell(vec3 fromAnchor, float away) {
    float east = dot(fromAnchor, uSeaEast) / uSwellAt.y + uSwellAt.x;
    float north = dot(fromAnchor, uSeaNorth) + uSwellAt.z;
    // The crest wanders, so it is a wave and not a wall.
    float bend = sin(north * 0.20268) * 1.1 + sin(north * 0.60805 + 1.3) * 0.3;
    float d = (fract((east + bend) / uSwell.y + 0.5) - 0.5) * uSwell.y * uSwellAt.y;
    float reach = d > 0.0 ? uSwell.z : uSwell.w;
    float x = d / reach;
    float tall = uSwell.x * (0.8 + 0.2 * sin(north * 0.40536 + 0.7)) * (1.0 - smoothstep(180.0, 320.0, away));
    float high = tall / (1.0 + x * x * (1.0 + x * x));
    float slope = -tall * (2.0 * x + 4.0 * x * x * x) / pow(1.0 + x * x * (1.0 + x * x), 2.0) / reach;
    return vec2(high, slope);
  }

  // Height in metres and its slope east and north.
  vec3 seaWaves(vec2 at, float time, float smallest) {
    float length_ = 74.0;
    float amp = 1.0;
    vec3 sum = vec3(0.0);
    float turn = 0.6;
    vec2 q = at;
    for (int i = 0; i < 17; i++) {
      float shown = smoothstep(1.6, 4.0, length_ / smallest);
      if (shown <= 0.0) break;
      vec2 way = vec2(cos(turn), sin(turn));
      float k = 6.2831853 / length_;
      float phase = dot(way, q) * k - time * sqrt(9.81 * k) * 0.8 + float(i) * 1.7;
      float crest = exp(sin(phase) - 1.0);
      float slope = crest * cos(phase);
      sum += vec3(crest, way * slope * k) * amp * shown;
      q -= way * slope * amp * 0.9;
      amp *= 0.745;
      length_ *= 0.715;
      // Mostly down the wind, spreading to either side.
      turn += (mod(float(i), 2.0) < 0.5 ? 1.0 : -1.0) * (0.5 + float(i) * 0.27);
    }
    return sum;
  }
`;

/**
 * Lava as it looks from any height: rafts of dark crust riding on melt, pulled
 * apart into glowing cracks, always creeping. The size of the rafts follows the
 * size of a pixel, two sizes at a time, so there is always something to see move.
 */
export const LAVA_GLSL = /* glsl */ `
  float lavaGlow(vec4 wide, float fine) {
    float crack = 1.0 - smoothstep(0.0, 0.17, abs(fine));
    float open = smoothstep(0.1, 0.55, wide.x + fine * 0.35);
    return max(crack * (0.45 + 0.55 * smoothstep(-0.4, 0.2, wide.x)), open);
  }

  float lavaRafts(vec3 q, vec3 flow, float time, int fineness, bool small, out float ropes) {
    float result = 0.0;
    ropes = 0.0;
    if (small) {
      // Over so little of the world the flow is the same everywhere, so nothing
      // is ever stretched and one copy will do. The rafts outrun the melt under
      // them, and that is what makes them break and close.
      float gone = time * 0.0825;
      vec4 wide = noised((q - flow * gone * 0.45) * 0.55 + 19.7);
      ropes = fbmd((q - flow * gone) * 1.7 + wide.yzw * 0.35, fineness, 2.17, 0.56).x;
      return lavaGlow(wide, ropes);
    }
    // Two copies half a cycle apart, each carried along and then faded out
    // before it is stretched too far.
    for (int k = 0; k < 2; k++) {
      float turn = time * 0.055 + 0.5 * float(k);
      float age = fract(turn);
      float weight = 1.0 - abs(age * 2.0 - 1.0);
      vec3 at = q - flow * (age - 0.5) * 1.5 + floor(turn) * 7.31 + float(k) * 19.7;
      if (weight < 0.03) continue;
      vec4 wide = noised(at * 0.55);
      float fine = fbmd(at * 1.7 + wide.yzw * 0.35, fineness, 2.17, 0.56).x;
      result += weight * lavaGlow(wide, fine);
      ropes += weight * fine;
    }
    return result;
  }

  // Glow of the melt, 0 crusted over to 1 bare, at this fragment's own scale.
  float lavaSurface(vec3 dir, vec3 metres, float footprintM, float time, out float ropes) {
    // Underfoot the rafts stop at a stride or two across.
    float level = max(log2(max(footprintM, 0.004) * 60.0) / 3.0, 0.8);
    float base = floor(level);
    float mixed = smoothstep(0.4, 0.6, level - base);
    vec3 slow = normalize(cross(dir, vec3(0.31, 0.83, 0.47)));
    float glow = 0.0;
    ropes = 0.0;
    for (int i = 0; i < 2; i++) {
      float share = i == 0 ? 1.0 - mixed : mixed;
      if (share <= 0.001) continue;
      float size = exp2((base + float(i)) * 3.0);
      // A direction in single float is good to a metre or two, and drawn finer
      // than some hundreds of those it comes out in stripes: count from the camera.
      vec3 q = size > uRadius * 0.03 ? dir * (uRadius * 1000.0 / size) : metres / size;
      float r;
      glow += share * lavaRafts(q, slow, time * (0.7 + 0.12 * float(i)), size < 100.0 ? 4 : 3, size < uRadius * 0.5, r);
      ropes += share * r;
    }
    return clamp(glow, 0.0, 1.0);
  }

  // Colour of melt by how hot it is: dull red, orange, straw.
  vec3 lavaColour(float heat) {
    vec3 c = mix(vec3(0.22, 0.008, 0.001), vec3(1.0, 0.11, 0.008), smoothstep(0.05, 0.5, heat));
    return mix(c, vec3(1.5, 0.62, 0.13), smoothstep(0.5, 1.0, heat));
  }
`;
