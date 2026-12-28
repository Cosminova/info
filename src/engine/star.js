import {
  AdditiveBlending,
  Color,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Sphere,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { TERRAIN_GLSL } from './terrain-glsl.js';

/**
 * The Sun: an emissive photosphere plus a corona billboard.
 *
 * The photosphere is limb darkened with the standard quadratic law, which is a
 * large effect at visible wavelengths — the edge of the disc is about a third
 * the brightness of the centre — and it is most of what stops a star reading as
 * a flat circle. Granulation and faculae come from noise keyed to the surface
 * texture.
 */

const SURFACE_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>

  uniform float uLumpy;
  uniform float uSeed;
  uniform float uTime;
  varying vec3 vDir;
  varying float vLift;

  ${TERRAIN_GLSL}

  void main() {
    vDir = normalize(position);
    // The giant cells heave the surface in and out, slowly.
    float lift = 0.0;
    if (uLumpy > 0.0) {
      lift = fbmd(vDir * 1.7 + vec3(uSeed, uTime * 0.002, -uSeed), 3, 2.1, 0.5).x - 0.5;
    }
    vLift = lift;
    vec3 p = position * (1.0 + lift * uLumpy * 2.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);

    #include <logdepthbuf_vertex>
  }
`;

const SURFACE_FRAGMENT = /* glsl */ `
  precision highp float;

  #include <common>
  #include <logdepthbuf_pars_fragment>

  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec3 uColour;
  uniform float uIntensity;
  uniform float uTime;
  uniform vec3 uCameraLocal;
  uniform float uGranScale;
  uniform float uGranContrast;
  uniform float uSpots;
  uniform vec2 uLimb;
  uniform float uSeed;
  uniform float uLumpy;
  uniform float uWhite;
  uniform float uBands;

  varying vec3 vDir;
  varying float vLift;

  ${TERRAIN_GLSL}

  uniform float uBelt[6];     // belts, warp, cell size, cover, streak, contrast
  uniform vec3 uDeck;
  uniform vec3 uHot;
  uniform vec3 uTop;
  uniform vec3 uAurora;
  uniform vec3 uPole;
  uniform vec4 uStorms[4];
  uniform float uIce;

  /** A brown dwarf or a rogue planet; see cool-worlds.js. */
  vec3 coolFace(vec3 dir, float fine) {
    float t = uTime * 0.0025;
    vec3 d = dir;
    float eye = 0.0;
    // Storms wind the cloud round themselves.
    for (int k = 0; k < 4; k++) {
      float size = abs(uStorms[k].w);
      if (size <= 0.0) continue;
      vec3 o = uStorms[k].xyz;
      vec3 off = (dir - o) * vec3(1.0, 1.8, 1.0);
      float a = length(off) / size;
      float grip = exp(-a * a * 1.4);
      float turn = grip * 4.2 * sign(o.y + 1e-3);
      d = normalize(d * cos(turn) + cross(o, d) * sin(turn) + o * dot(o, d) * (1.0 - cos(turn)));
      eye += sign(uStorms[k].w) * (exp(-pow((a - 0.62) * 3.2, 2.0)) * 0.55 + exp(-a * a * 5.0) * 0.8);
    }
    vec4 wide = fbmd(vec3(d.x, d.y * 2.2, d.z) * 1.8 + vec3(uSeed, t, -uSeed), 4, 2.1, 0.5);
    float lat = d.y + wide.y * uBelt[1];
    vec3 q = vec3(d.x, d.y * uBelt[4], d.z) * uBelt[2] + wide.yzw * 0.45 + vec3(t * 3.0, uSeed, -uSeed);
    vec4 cell = fbmd(q, 5, 2.1, 0.55);
    float detail = fbmd(q * 4.3 + cell.yzw * 0.35, 4, 2.1, 0.56).x * fine;
    if (uIce > 0.5) {
      // No air left to speak of: frozen gases, cracked, warm along the cracks.
      vec4 plate = fbmd(dir * 1.7 + uSeed, 3, 2.1, 0.45);
      vec4 plate2 = fbmd(dir * 5.5 - uSeed, 2, 2.1, 0.45);
      float crack = max(1.0 - smoothstep(0.0, 0.022, abs(plate.x)), 0.6 - smoothstep(0.0, 0.03, abs(plate2.x)));
      vec4 frost = fbmd(dir * 3.1 - uSeed * 2.0, 6, 2.1, 0.6);
      float relief = clamp(0.8 + dot(frost.yzw, normalize(vec3(0.5, 0.6, 0.3))) * 0.09, 0.35, 1.4);
      vec3 ice = mix(uDeck * 3.0, uTop * 1.15, smoothstep(-0.45, 0.4, frost.x)) * relief * 0.8;
      return ice * (1.0 - 0.6 * max(crack, 0.0)) + vec3(0.9, 0.22, 0.05) * max(crack, 0.0) * smoothstep(-0.05, 0.4, wide.x) * 0.7;
    }
    float belts = sin(lat * uBelt[0] + wide.x * 1.8 + uSeed) * 0.6 + sin(lat * uBelt[0] * 2.7 + wide.x * 3.0) * 0.28;
    float polar = smoothstep(0.62, 0.95, abs(dir.y));
    float v = (belts * (1.0 - 0.7 * polar) + cell.x * 1.25 + detail * 0.5) * uBelt[5] + uBelt[3] + eye;
    // Gaps show the heat below; the tops of the highest cloud catch a little.
    float open = smoothstep(-0.9, 1.35, v);
    float high = smoothstep(0.15, 1.25, -v + cell.y * 0.12 + detail * 0.6);
    vec3 c = mix(uDeck, uHot, open * open);
    c = mix(c, uTop * (0.5 + 0.6 * detail), high * 0.5);
    // Curtains of light round the magnetic poles, which are not the true ones.
    vec3 pole = normalize(uPole);
    vec3 east = normalize(cross(pole, vec3(0.31, 0.2, 0.93)));
    float round = atan(dot(dir, east), dot(dir, cross(pole, east)));
    float m = abs(dot(dir, pole)) + sin(round * 3.0 + uSeed) * 0.012 + sin(round * 7.0 - uTime * 0.02) * 0.006;
    // Sharp on the poleward side, trailing off below, in folds and rays.
    float edge = (m - 0.925) * 60.0;
    float ring = edge > 0.0 ? exp(-edge * edge * 1.6) : exp(edge * 0.75);
    float inner = exp(-pow((m - 0.955) * 110.0, 2.0)) * (0.5 + 0.5 * sin(round * 2.0 + uSeed * 3.0));
    float folds = sin(round * 19.0 + sin(round * 5.0 + uTime * 0.05) * 3.0) * 0.5 + 0.5;
    float curtain = (0.25 + 0.75 * folds * folds) * (0.55 + 0.45 * sin(round + uSeed * 2.0));
    ring += inner * 0.6;
    // Air, seen edge on.
    float mu = clamp(dot(dir, normalize(uCameraLocal)), 0.0, 1.0);
    c += uTop * pow(1.0 - mu, 4.0) * 0.8;
    return c + uAurora * ring * curtain * 1.6;
  }

  void main() {
    #include <logdepthbuf_fragment>

    vec3 dir = normalize(vDir);
    vec2 uv = vec2(0.5 + atan(dir.z, -dir.x) / 6.2831853, 0.5 + asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265);

    // Gradient taken the short way round where u wraps, or the seam reads the
    // coarsest mip and draws a line down the disc.
    vec2 gx = dFdx(uv);
    vec2 gy = dFdy(uv);
    gx.x -= floor(gx.x + 0.5);
    gy.x -= floor(gy.x + 0.5);
    vec3 base = uHasMap > 0.5 ? textureGrad(uMap, uv, gx, gy).rgb : uColour;

    float mu = clamp(dot(dir, normalize(uCameraLocal)), 0.0, 1.0);
    // Grain finer than a pixel would only shimmer.
    float grainShown = 1.0 - smoothstep(0.25, 0.9, length(fwidth(dir)) * uGranScale);
    float gran = grainShown > 0.0 ? fbmd(dir * uGranScale + vec3(uSeed, uTime * 0.03, 0.0), 4, 2.03, 0.52).x * grainShown : 0.0;

    if (uHasMap > 0.5) {
      base *= max(1.0 + gran * uGranContrast * 0.7, 0.5);
    } else if (uBands > 0.5) {
      base = coolFace(dir, grainShown);
    } else {
      // Gas welling up and sinking back at several sizes at once, each carried
      // sideways by the one above it so it reads as flowing and not as clouds.
      vec4 flow = fbmd(dir * 2.3 + vec3(uSeed, uTime * 0.004, -uSeed), 3, 2.1, 0.5);
      vec3 p = dir + flow.yzw * 0.045;
      vec4 swirl = fbmd(p * 7.0 + vec3(-uTime * 0.008, uSeed, 0.0), 4, 2.1, 0.55);
      p += swirl.yzw * 0.007;
      float cells = fbmd(p * 31.0 + vec3(0.0, uTime * 0.015, uSeed), 4, 2.1, 0.55).x;
      float heat = flow.x * 0.55 + swirl.x * 0.6 + cells * 0.4 + gran * 0.35;
      if (uLumpy > 0.0) heat += clamp(vLift * 3.0, -0.6, 0.6) * min(uLumpy * 18.0, 1.0);
      heat *= uGranContrast * 2.2;
      heat /= 1.0 + 0.55 * abs(heat);

      // Cooler gas is darker and a deeper colour, hotter gas brighter and
      // nearer white, which is what makes a disc look like it is glowing.
      vec3 cold = uColour * uColour / max(max(uColour.r, uColour.g), uColour.b) * 0.42;
      vec3 hotter = mix(uColour, vec3(1.0), 0.12 + 0.45 * uWhite) * 1.75;
      base = heat < 0.0 ? mix(uColour, cold, min(-heat * 1.35, 1.0)) : mix(uColour, hotter, min(heat * 1.15, 1.0));

      // Active regions: bright knots strung along the edges of the spot belts.
      float knots = smoothstep(0.32, 0.75, swirl.x + 0.35 * flow.x) * uSpots;
      base += hotter * knots * (0.6 + 0.8 * abs(cells));
    }

    // Starspots: dark, cool umbrae inside a lighter penumbra, in belts either
    // side of the equator the way the Sun's sit, wider on a heavily spotted star.
    float belt = exp(-pow((abs(dir.y) - 0.3) / mix(0.12, 0.45, uSpots), 2.0));
    float field = fbmd(dir * 9.0 + 7.0 + uSeed * 3.0, 4, 2.15, 0.5).x;
    float spotMask = smoothstep(0.7 - uSpots * 0.5, 0.76 - uSpots * 0.5, field) * belt * step(0.001, uSpots);
    float umbra = smoothstep(0.78 - uSpots * 0.5, 0.84 - uSpots * 0.5, field) * belt * step(0.001, uSpots);
    base *= mix(vec3(1.0), vec3(0.62, 0.5, 0.4), spotMask * 0.7);
    base *= mix(vec3(1.0), vec3(0.32, 0.22, 0.16), umbra);

    // Quadratic limb darkening, coefficients by temperature.
    float limb = max(1.0 - uLimb.x * (1.0 - mu) - uLimb.y * (1.0 - mu) * (1.0 - mu), 0.05);
    // The limb of a cool star is redder as well as darker: you are seeing
    // higher, cooler layers there.
    base *= mix(vec3(1.0), vec3(1.0, 0.8, 0.62), (1.0 - mu) * uLimb.x * 0.6);
    // Looking straight down into a star you see its hottest light, and at the
    // very edge the thin red-lit layer above the surface.
    if (uHasMap < 0.5) base = mix(base, vec3(dot(base, vec3(0.3333))) * 1.25, 0.34 * mu * mu * uWhite);
    base += uColour * pow(1.0 - mu, 5.0) * 0.55 * (1.0 - uBands);

    gl_FragColor = vec4(base * uIntensity * limb, 1.0);
  }
`;

const CORONA_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>

  uniform float uScale;
  uniform float uLensOffset;
  varying vec2 vUv;
  varying vec3 vAround;
  void main() {
    vUv = position.xy;
    // Which way out from the star this is in space, so what stands on its limb
    // turns with the view instead of being painted on the lens.
    vAround = transpose(mat3(viewMatrix)) * vec3(position.xy, 0.0);
    // View-space billboard so the corona always faces us.
    vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    // Move along the eye-to-source ray, preserving the projected centre and
    // angular size. A Z-only shift displaces off-axis glare from its star.
    float lensScale = max(0.01, 1.0 - uLensOffset / max(-centre.z, 1e-6));
    centre.xyz *= lensScale;
    centre.xy += position.xy * uScale * lensScale;
    gl_Position = projectionMatrix * centre;

    // The scene runs on a logarithmic depth buffer, and the corona has to write
    // its depth the same way as everything else or it cannot be compared against
    // anything. Without this it had to be drawn with depth testing switched off,
    // which meant the Sun's glow came through whatever was in front of it: stand
    // over the night side of a planet with the Sun behind it and the Sun was
    // painted across the planet.
    #include <logdepthbuf_vertex>
  }
`;

const CORONA_FRAGMENT = /* glsl */ `
  precision highp float;

  #include <common>
  #include <logdepthbuf_pars_fragment>

  uniform vec3 uColour;
  uniform float uIntensity;
  uniform float uDiscFraction;   // photosphere radius as a fraction of the quad
  uniform float uShell;
  uniform float uSeed;
  uniform float uTime;
  uniform float uFlames;
  varying vec2 vUv;
  varying vec3 vAround;

  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec4 k = vec4(0.0, 1.0, 57.0, 113.0);
    float n = dot(i, k.yzw);
    #define NH(o) fract(sin(n + (o)) * 43758.5453)
    return mix(mix(mix(NH(0.0), NH(1.0), f.x), mix(NH(57.0), NH(58.0), f.x), f.y),
               mix(mix(NH(113.0), NH(114.0), f.x), mix(NH(170.0), NH(171.0), f.x), f.y), f.z);
  }

  float shellHash(float n) { return fract(sin(n) * 43758.5453); }

  void main() {
    float d = length(vUv);
    if (d >= 1.0) discard;

    #include <logdepthbuf_fragment>

    // Dust a supergiant has shed: broken arcs at a few radii, lit by the star
    // from inside, dull orange. In star radii, so they hold their place on the
    // disc however the billboard is scaled.
    float shellLight = 0.0;
    if (uShell > 0.0) {
      float rs = d / max(uDiscFraction, 1e-4);
      float ang = atan(vUv.y, vUv.x);
      for (int k = 0; k < 4; k++) {
        float fk = float(k);
        float rk = 1.6 + fk * (0.9 + shellHash(uSeed + fk) * 0.9);
        float wk = 0.08 + 0.12 * shellHash(uSeed * 1.7 + fk);
        float arc = exp(-pow((rs - rk) / wk, 2.0));
        // Each shell only part of the way round, lopsided like real ones.
        float span = smoothstep(-0.2, 0.7, sin(ang * (1.0 + fk) + shellHash(uSeed + fk * 3.1) * 6.28));
        shellLight += arc * span / (1.0 + fk * 0.6);
      }
      shellLight *= uShell * (1.0 - smoothstep(0.85, 1.0, d));
    }


    // Measured outwards from the limb rather than from the centre, so the glow
    // begins where the star's edge actually is and the falloff does not change
    // shape as the billboard is resized with distance.
    float s = clamp((d - uDiscFraction) / max(1.0 - uDiscFraction, 1e-3), 0.0, 1.0);

    // A tight inner glow riding on a broad faint halo, which is roughly how a
    // bright source spreads through a real optic.
    float glow = exp(-s * 7.0) * 0.9 + exp(-s * 1.7) * 0.22;

    // Streamers: broad rays of the outer atmosphere drawn out by the wind,
    // fixed to the star, growing outwards from a smooth limb.
    vec3 around = normalize(vAround + 1e-6);
    float rays = noise3(around * 4.0 + uSeed) * 0.6 + noise3(around * 11.0 - uSeed) * 0.3 + noise3(around * 29.0) * 0.22;
    glow *= mix(1.0, 0.35 + 1.25 * rays * rays * 1.6, smoothstep(0.0, 0.3, s));

    // Prominences: arches and tongues of glowing gas standing on the limb.
    float flames = 0.0;
    float rise = d / max(uDiscFraction, 1e-4) - 1.0;
    if (uFlames > 0.0 && rise > -0.02 && rise < 0.3) {
      float where = smoothstep(0.66, 0.86, noise3(around * 6.0 + uSeed * 1.7 + uTime * 0.002));
      float reach = 0.012 + 0.15 * where;
      // Threads that lean over as they climb, brightest where they turn.
      vec3 lean = around + vec3(rise, -rise, rise) * (noise3(around * 9.0 + uSeed) - 0.5) * 3.0;
      float thread = 1.0 - abs(noise3(lean * 46.0 + vec3(uSeed, rise * 14.0 - uTime * 0.03, 0.0)) * 2.0 - 1.0);
      float fine = 1.0 - abs(noise3(lean * 120.0 + vec3(rise * 40.0, 0.0, uTime * 0.05)) * 2.0 - 1.0);
      flames = pow(thread, 5.0) * (0.35 + 0.65 * fine * fine) * where * pow(max(1.0 - rise / reach, 0.0), 0.8) * uFlames;
      flames += exp(-max(rise, 0.0) * 110.0) * 0.22 * uFlames;
    }

    // Faded to nothing at the billboard's edge. Left to itself the outer halo is
    // still a few per cent bright where the quad ends, and cutting it there drew
    // a hard circle around the star.
    glow *= pow(1.0 - s, 1.5);

    // Held back across the photosphere so the disc keeps its granulation and
    // limb darkening instead of being washed flat by the glow painted over it.
    glow *= smoothstep(uDiscFraction * 0.8, uDiscFraction * 1.04, d);

    vec3 dust = vec3(1.0, 0.55, 0.28) * shellLight * 0.35 * smoothstep(uDiscFraction * 1.1, uDiscFraction * 1.5, d);
    vec3 fire = mix(uColour, uColour * vec3(1.0, 0.42, 0.3), 0.6) * flames * smoothstep(uDiscFraction * 0.99, uDiscFraction * 1.01, d);
    gl_FragColor = vec4(uColour * uIntensity * glow + (dust + fire * 5.0) * uIntensity, 1.0);
  }
`;

/** How the lens is set, for every star at once: strength, and how much of a camera it is. */
export const starOptics = { glare: { value: 1 }, spikes: { value: 1 } };

/*
 * The glare a bright star throws in an eye or a lens: a blinding core, light
 * falling away smoothly around it, a burst of fine rays of every length, and
 * thin spikes from the edges of the aperture. Sized in pixels from the light
 * arriving, so it starts as the star's own point and grows as you close in.
 */
const FLARE_FRAGMENT = /* glsl */ `
  precision highp float;

  #include <common>
  #include <logdepthbuf_pars_fragment>

  uniform vec3 uColour;
  uniform float uIntensity;
  uniform float uSpikes;
  uniform float uLensSpikes;
  uniform float uResolved;
  uniform float uAngle;
  uniform float uDiscFraction;
  uniform float uPixels;
  varying vec2 vUv;

  float hash1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  // Noise round a circle that meets itself.
  float ring(float turn, float count, float seed) {
    float x = turn * count;
    float i = floor(x);
    float f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(hash1(mod(i, count) + seed), hash1(mod(i + 1.0, count) + seed), f);
  }

  void main() {
    float d = length(vUv);
    if (d >= 1.0) discard;

    #include <logdepthbuf_fragment>

    float s = clamp((d - uDiscFraction) / max(1.0 - uDiscFraction, 1e-3), 0.0, 1.0);
    float edge = (1.0 - d) * (1.0 - d);
    float halo = (0.42 / (1.0 + s * s * 900.0) + 0.16 / (1.0 + s * s * 70.0) + 0.035 * exp(-s * 2.6)) * edge;

    // Fine rays only once there are pixels to draw them with.
    float room = smoothstep(26.0, 90.0, uPixels);
    float turn = atan(vUv.y, vUv.x) / 6.2831853 + 0.5;
    float reach = 0.25 + 0.75 * ring(turn, 47.0, 3.0) * ring(turn, 13.0, 9.0) * 1.7;
    float rays = pow(ring(turn, 173.0, 1.0), 4.0) * 0.7 + pow(ring(turn, 89.0, 5.0), 5.0) * 0.8;
    rays *= exp(-s * 5.5 / reach) * edge * room;

    // Six thin spikes, narrowing as they go.
    float spikes = 0.0;
    for (int k = 0; k < 3; k++) {
      float a = uAngle + float(k) * 1.0471976;
      vec2 q = vec2(cos(a) * vUv.x + sin(a) * vUv.y, -sin(a) * vUv.x + cos(a) * vUv.y);
      float len = k == 0 ? 1.0 : 0.72;
      float width = 0.9 / uPixels + 0.0045 * (1.0 - abs(q.x));
      spikes += exp(-pow(q.y / width, 2.0)) * pow(max(1.0 - abs(q.x) / len, 0.0), 2.6);
    }
    spikes *= smoothstep(14.0, 60.0, uPixels) * uLensSpikes;

    float core = exp(-pow(d * uPixels / (3.0 + uPixels * 0.03), 2.0)) * 5.0 * (1.0 - uResolved);

    // Kept off a resolved disc so a close star keeps its surface.
    float off = mix(1.0, smoothstep(uDiscFraction * 0.9, uDiscFraction * 1.1, d), uResolved);
    vec3 tint = mix(uColour, vec3(1.0), 0.6 * exp(-s * 9.0));
    float lens = (rays * 0.55 + spikes * 0.5) * uSpikes * off;
    gl_FragColor = vec4(uIntensity * (tint * (halo * 2.4 * off + lens) + vec3(core)), 1.0);
  }
`;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (v) => { const x = clamp(v, 0, 1); return x * x * (3 - 2 * x); };

/**
 * How a light source too small to resolve is drawn.
 *
 * Past a certain distance a star stops being a disc and becomes a point, and
 * the two want drawing quite differently. A disc has its light spread over its
 * own angular size; a point has the same light concentrated into whatever the
 * eye or the optic spreads it into, which is why the Sun is blinding from
 * Saturn even though it is a twentieth of a pixel across there.
 *
 * So size comes from brightness rather than from geometry, and only
 * logarithmically, the way a bright star's image spreads on a plate: a hot
 * giant reads brighter than a red dwarf without becoming a dinner plate.
 *
 * @param brightness the light arriving at the camera, at the exposure the rest
 *   of the frame is drawn at. 1 is full sunlight at Earth.
 */
// Visible fraction of a stellar disc behind a spherical foreground body.
// Lens artifacts respond to the source as a whole, not the billboard's depth.
export function lensTransmission(camera, star, starRadius, body, bodyRadius) {
  const toStar=star.clone().sub(camera),toBody=body.clone().sub(camera);
  const ds=toStar.length(),db=toBody.length();
  if(db-bodyRadius>=ds || ds<=starRadius || db<=0)return 1;
  const a=Math.asin(Math.min(starRadius/ds,1)),b=Math.asin(Math.min(bodyRadius/db,1));
  const separation=Math.acos(Math.max(-1,Math.min(1,toStar.dot(toBody)/(ds*db))));
  if(separation>=a+b)return 1;
  if(separation<=Math.abs(b-a))return b>=a?0:1-b*b/(a*a);
  const d=separation/a,r=b/a;
  const x=Math.acos(Math.max(-1,Math.min(1,(d*d+1-r*r)/(2*d))));
  const y=Math.acos(Math.max(-1,Math.min(1,(d*d+r*r-1)/(2*d*r))));
  const area=x+r*r*y-.5*Math.sqrt(Math.max(0,(-d+1+r)*(d+1-r)*(d-1+r)*(d+1+r)));
  return Math.max(0,Math.min(1,1-area/Math.PI));
}

export function pointGlare(brightness) {
  const light = clamp(brightness, 0.03, 6);
  return {
    pixels: clamp(5 + 4.5 * Math.log10(1 + light * 9), 4.5, 26),
    // Enough to clip at the core. A star that does not saturate the few pixels
    // it covers does not read as a star; it reads as a grey smudge, which is
    // what the Sun looked like from Saturn.
    intensity: 4.2 * clamp(light, 0.7, 2.4),
  };
}

/**
 * 0-1, how visible a point source of this luminosity is from this far away,
 * by its apparent magnitude against the faintest the frame shows. The glare
 * keeps a floor of brightness so a far Sun still reads as a star, and without
 * this the floor held from anywhere: a bright point at the edge of the universe.
 */
export function pointVisibility(luminositySol, distanceKm, limitMagnitude = 8.7) {
  return clamp((limitMagnitude - apparentMagnitude(luminositySol, distanceKm)) / 3, 0, 1);
}

export function apparentMagnitude(luminositySol, distanceKm) {
  const pc = Math.max(distanceKm / 3.0856775814913673e13, 1e-9);
  return 4.83 - 2.5 * Math.log10(Math.max(luminositySol, 1e-12)) + 5 * Math.log10(pc) - 5;
}

export class Star {
  constructor({ radiusKm, colour = [1.0, 0.94, 0.86], intensity = 2.8, look = null }) {
    const surface = look ?? { granScale: 420, granContrast: 0.46, spots: 0.12, limb: [0.32, 0.23], seed: 0 };
    this.radius = radiusKm;
    this.group = new Group();

    const geometry = new SphereGeometry(radiusKm, 128, 64);
    geometry.boundingSphere = new Sphere(new Vector3(), radiusKm);
    this.material = new ShaderMaterial({
      uniforms: {
        uMap: { value: null },
        uHasMap: { value: 0 },
        uColour: { value: new Color(...colour) },
        uIntensity: { value: intensity },
        uTime: { value: 0 },
        uCameraLocal: { value: new Vector3(0, 0, radiusKm * 4) },
        uGranScale: { value: surface.granScale },
        uGranContrast: { value: surface.granContrast },
        uSpots: { value: surface.spots },
        uLimb: { value: new Vector2(...surface.limb) },
        uSeed: { value: surface.seed },
        uLumpy: { value: surface.lumpy ?? 0 },
        uWhite: { value: surface.white ?? 0.5 },
        uBands: { value: surface.cool ? 1 : 0 },
        uBelt: { value: surface.cool?.belt ?? [0, 0, 0, 0, 0, 0] },
        uDeck: { value: new Vector3(...(surface.cool?.deck ?? [0, 0, 0])) },
        uHot: { value: new Vector3(...(surface.cool?.hot ?? [0, 0, 0])) },
        uTop: { value: new Vector3(...(surface.cool?.top ?? [0, 0, 0])) },
        uAurora: { value: new Vector3(...(surface.cool?.aurora ?? [0, 0, 0])) },
        uPole: { value: new Vector3(...(surface.cool?.tilt ?? [0, 1, 0])) },
        uStorms: { value: (surface.cool?.storms ?? [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]).map((v) => new Vector4(...v)) },
        uIce: { value: surface.cool?.ice ?? 0 },
      },
      vertexShader: SURFACE_VERTEX,
      fragmentShader: SURFACE_FRAGMENT,
    });
    this.mesh = new Mesh(geometry, this.material);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.baseIntensity = intensity;

    // Something too cool to be a star does not dazzle the lens once you can see its face.
    this.glareShare = surface.cool?.glare ?? 1;
    this.baseCorona = intensity * 0.22 * (surface.glow ?? 1);
    // The glow of a swollen star reaches several of its own radii out, and
    // its dust shells further still.
    this.coronaReach = (surface.shell ?? 0) > 0 ? 7 : (surface.glow ?? 1) > 1.3 ? 3.5 : 1.6;
    this.coronaMaterial = new ShaderMaterial({
      uniforms: {
        uLensOffset: { value: 0 },
        uColour: { value: new Color(...colour) },
        uIntensity: { value: this.baseCorona },
        uScale: { value: radiusKm * 3 },
        uDiscFraction: { value: 1 / 3 },
        uShell: { value: surface.shell ?? 0 },
        uSeed: { value: surface.seed },
        uTime: { value: 0 },
        uFlames: { value: surface.flames ?? 1 },
      },
      vertexShader: CORONA_VERTEX,
      fragmentShader: CORONA_FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.corona = new Mesh(new PlaneGeometry(2, 2), this.coronaMaterial);
    this.corona.frustumCulled = false;
    this.corona.renderOrder = 20;
    this.group.add(this.corona);

    this.flareMaterial = new ShaderMaterial({
      uniforms: {
        uColour: { value: new Color(...colour) },
        uIntensity: { value: 0 },
        uScale: { value: radiusKm * 6 },
        uLensOffset: { value: radiusKm * 1.01 },
        uSpikes: { value: 1 },
        uResolved: { value: 0 },
        uLensSpikes: starOptics.spikes,
        uPixels: { value: 100 },
        uAngle: { value: 0.26 },
        uDiscFraction: { value: 0 },
      },
      vertexShader: CORONA_VERTEX,
      fragmentShader: FLARE_FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.flare = new Mesh(new PlaneGeometry(2, 2), this.flareMaterial);
    this.flare.frustumCulled = false;
    this.flare.renderOrder = 21;
    this.group.add(this.flare);
  }

  setMap(texture) {
    this.material.uniforms.uMap.value = texture;
    this.material.uniforms.uHasMap.value = texture ? 1 : 0;
  }

  /**
   * @param pixelsPerRadian screen scale, so the star can tell whether its disc
   *   is resolved; 0 leaves it drawn as a disc at any size.
   * @param brightness this star's light where the camera is, at the exposure
   *   the rest of the frame is being drawn at. 1 is full sunlight at Earth.
   */
  update({ cameraLocal, time, distanceKm, pixelsPerRadian = 0, brightness = 1, visibility = 1, flare = true, lensTransmission = 1, magnitude = null }) {
    this.material.uniforms.uCameraLocal.value.copy(cameraLocal);
    this.material.uniforms.uTime.value = time;
    // The corona is sized in world units, so it has to grow with distance to
    // hold a constant angular size; capped so it never swallows the disc when
    // you are close.
    const discScale = Math.max(this.radius * this.coronaReach, Math.min(distanceKm * 0.06, this.radius * 40));
    const discPixels = pixelsPerRadian ? (this.radius / distanceKm) * pixelsPerRadian * 2 : Infinity;

    /*
     * Sizing the glow off the star's own geometry, which is all this did, makes
     * its light shrink away with the disc: the Sun came out a grey speck from
     * Earth and nothing at all from Saturn, and every host star went the same
     * way seen from its own planets. Once unresolved it is drawn from the light
     * arriving instead. For the Sun the distance cancels, which is right — it
     * is the same blazing point from every planet, because the camera is opened
     * up for the fainter sunlight out there.
     */
    const glare = pointGlare(brightness);
    const glareScale = pixelsPerRadian
      ? (glare.pixels * distanceKm) / (2 * pixelsPerRadian)
      : discScale;

    // Crossed over between about three and eight pixels of disc, so the change
    // of treatment is not a pop as you approach.
    const point = 1 - clamp((discPixels - 3) / 5, 0, 1);
    const scale = discScale + (glareScale - discScale) * point;
    this.coronaMaterial.uniforms.uScale.value = scale;
    this.coronaMaterial.uniforms.uDiscFraction.value = clamp(this.radius / scale, 0.004, 0.9);
    this.coronaMaterial.uniforms.uTime.value = time;
    this.coronaMaterial.uniforms.uIntensity.value =
      (this.baseCorona + (glare.intensity - this.baseCorona) * point) * visibility;
    this.mesh.visible = visibility > 0.002;
    this.corona.visible = this.mesh.visible;

    const light = clamp(brightness, 0, 4);
    // A sun a few dozen pixels across, the way a host star stands in its own
    // planet's sky, clips to white in any camera; drawn at surface brightness
    // it came out a grey disc. Close enough to fill the view it is a surface
    // again and keeps its detail.
    const discRadius = discPixels / 2;
    const blowout = 1 + 1.2 * (1 - clamp((discRadius - 10) / 34, 0, 1)) * clamp(light, 0, 1);
    this.material.uniforms.uIntensity.value = this.baseIntensity * blowout;
    // Every star whose disc is drawn has its glare: the camera's response to
    // a bright source does not stop because the source is the one selected,
    // or because a lens in front of it has dimmed it.
    this.flare.visible = flare && this.mesh.visible && pixelsPerRadian > 0 && starOptics.glare.value > 0.01;
    /*
     * How strong the glare is, 0 to about 1, from the light arriving: at the
     * exposure of the frame, and as a plain magnitude, whichever is more. The
     * second keeps the other suns of a system glaring beside the one the
     * camera is set for. Both fall away with distance, so a star flown to from
     * light-years off starts as the point it was and opens up on the way in.
     */
    const byLight = clamp((Math.log10(Math.max(brightness, 1e-12)) + 5.5) / 6.1, 0, 1) ** 2.2;
    const byMagnitude = magnitude === null ? 0 : clamp((0.5 - magnitude) / 34, 0, 0.75) ** 1.25;
    const wanted = Math.max(byLight, byMagnitude);
    // Eased, so a camera setting itself for somewhere else does not flash.
    const dt = clamp(time - (this.glareAt ?? time), 0, 0.1);
    this.glareAt = time;
    this.glare = this.glare === undefined ? Math.min(wanted, 0.02) : this.glare + (wanted - this.glare) * (1 - Math.exp(-dt * 3.2));
    if (this.flare.visible) {
      const discRadiusPx = discPixels / 2;
      const g = this.glare;
      const flarePx = Math.max(12 + 480 * g, discRadiusPx * 2.6);
      const flareScale = (flarePx * distanceKm) / pixelsPerRadian;
      const f = this.flareMaterial.uniforms;
      f.uScale.value = flareScale;
      f.uPixels.value = flarePx;
      f.uDiscFraction.value = clamp(this.radius / flareScale, 0, 0.9);
      f.uSpikes.value = Math.max(1 - clamp((discRadiusPx - 4) / 40, 0, 1), 0.3);
      f.uResolved.value = clamp((discRadiusPx - 14) / 30, 0, 1);
      f.uIntensity.value = (0.25 + 0.95 * Math.sqrt(g)) * smooth(g / 0.012)
        * (1 - 0.62 * f.uResolved.value) * (1 - f.uResolved.value * (1 - this.glareShare)) * visibility * Math.max(lensTransmission, 0.35) * smooth(lensTransmission / 0.02) * starOptics.glare.value;
    }
  }
}
