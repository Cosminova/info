import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import { galacticToEquatorial } from '../astro.js';
import { equatorialToEcliptic, KPC_KM, MPC_KM, PC_KM } from './units.js';
import { platform } from './platform.js';
import { hashName } from './classify.js';
import { catalogueShape, lookOf, makeModel, spreadOf } from './galaxy-model.js';

export const MAG_TO_LOG2_FLUX = 1.3287712;

// A galaxy narrower than this many pixels is not drawn, fading in over the gap
// to the second figure. This is only about aliasing — a sub-pixel disc can
// only be a flickering white dot — so it is set as low as it can be while
// still doing that, which also spares the fill of a few thousand quads that
// were never visible.
const GALAXY_MIN_PX = 2;
const GALAXY_FULL_PX = 6;

export const STAR_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute float absMag;
  attribute vec3 starColor;

  uniform float limitMagnitude;
  uniform float exposure;
  uniform float pixelRatio;
  uniform float coreSize;
  uniform float sizeExponent;
  uniform float maxSize;
  uniform float hdrKnee;
  uniform float gain;
  uniform float hideInsideKm;

  varying vec3 vColor;
  varying float vSizePx;

  void main() {
    float dist = length(position);
    if (dist < hideInsideKm) {
      gl_PointSize = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      vColor = vec3(0.0);
      return;
    }

    float distPc = max(dist / 3.085677581e13, 1e-8);
    float mag = absMag + 5.0 * log(distPc) / log(10.0) - 5.0;
    float rel = limitMagnitude - mag;
    float intensity = exp2(rel * ${MAG_TO_LOG2_FLUX}) * exposure;
    intensity = intensity / (1.0 + intensity / hdrKnee);
    float visibility = smoothstep(-1.15, 0.3, rel);
    intensity *= visibility;

    float sizePx = clamp(coreSize * pow(max(intensity, 1e-4), sizeExponent), 1.2, maxSize);
    vColor = starColor * intensity * gain;
    vSizePx = sizePx;
    gl_PointSize = sizePx * pixelRatio;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

export const STAR_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float coreSigma;
  varying vec3 vColor;
  varying float vSizePx;

  void main() {
    vec2 pc = (gl_PointCoord - 0.5) * 2.0;
    float d2 = dot(pc, pc);
    if (d2 > 1.0) discard;
    float d = sqrt(d2);
    float radiusPx = vSizePx * 0.5;
    float dPx = d * radiusPx;
    float core = exp(-(dPx * dPx) / (2.0 * coreSigma * coreSigma));
    // A wider, stronger skirt than the bare core had. The glow around a bright
    // star is most of what the eye reads its brightness from, and without it
    // every star in the field was the same two-pixel dot whatever its
    // magnitude — a scatter of identical specks rather than a sky with an
    // order to it.
    float halo = exp(-dPx / 1.15) * 0.26;
    float wing = exp(-dPx / max(radiusPx * 0.34, 0.5)) * 0.04;
    // No diffraction spikes here, deliberately. The sky view draws them, but
    // its sprites reach ninety pixels; the knee that keeps this field's
    // brightest star inside a nine-pixel sprite leaves the arms nowhere to go,
    // so they cost a branch per star and render as nothing.
    float edge = 1.0 - smoothstep(0.82, 1.0, d);
    gl_FragColor = vec4(vColor * (core + halo + wing) * edge, 1.0);
    #include <logdepthbuf_fragment>
  }
`;

export const GALAXY_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 iOffset;
  attribute vec3 iAxisU;
  attribute vec3 iAxisV;
  attribute vec2 iSize;
  attribute vec3 iColor;
  attribute vec3 iParams;
  attribute vec4 iLookA;
  attribute vec4 iLookB;
  attribute vec4 iLookC;
  attribute vec4 iLookD;

  uniform float uPxPerRad;
  uniform vec2 uSizeGate;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSpread;
  varying float vMorph;
  varying float vSeed;
  varying float vLum;
  varying float vFade;
  varying float vPx;
  varying float vEdge;
  varying float vHeight;
  varying vec4 vLookA;
  varying vec4 vLookB;
  varying vec4 vLookC;
  varying vec4 vLookD;

  void main() {
    vUv = position.xy;
    vColor = iColor;
    vSpread = iSize.y;
    vMorph = iParams.x;
    vSeed = iParams.y;
    vLum = iParams.z;
    vLookA = iLookA;
    vLookB = iLookB;
    vLookC = iLookC;
    vLookD = iLookD;

    // How wide this disc lands on screen. The fragment stage needs this to
    // size its detail in pixels rather than in fractions of the quad, and a
    // disc thinner than a pixel or two has nothing to draw but an aliased
    // white dot, so it is dropped: the catalogue holds nearly four thousand
    // galaxies and from outside the Milky Way almost all of them are that
    // small.
    vPx = 2.0 * length(iAxisU) * uPxPerRad / max(length(iOffset), 1.0);
    vFade = smoothstep(uSizeGate.x, uSizeGate.y, vPx);
    vEdge = 0.0;
    vHeight = 0.0;
    if (vFade <= 0.0) {
      // Off the clip volume entirely, so the quad costs no fragments.
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    // The quad lies in the disc's own plane, so on edge it would be a line. A
    // disc has some thickness: as it turns edge-on, whichever of its axes
    // points down the line of sight is lifted out of the plane to show it.
    vec3 axisU = iAxisU;
    vec3 axisV = iAxisV;
    if (vMorph > 0.6) {
      float radius = length(iAxisU);
      vec3 u = iAxisU / radius;
      vec3 v = normalize(iAxisV);
      vec3 n = cross(u, v);
      vec3 d = normalize(iOffset);
      float nd = dot(n, d);
      vEdge = 1.0 - smoothstep(0.06, 0.34, abs(nd));
      float side = nd < 0.0 ? 1.0 : -1.0;
      float lift = radius * 0.15 * vEdge;
      float ud = dot(u, d);
      float vd = dot(v, d);
      axisU += n * side * ud * lift;
      axisV += n * side * vd * lift;
      vHeight = side * (ud * position.x + vd * position.y);
    }
    vec3 world = iOffset + axisU * position.x + axisV * position.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

export const GALAXY_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform float uNearGain;
  uniform float uSmudge;     // 1 to the eye from home, which finds no shape in any of them
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vSpread;    // disc scale, or an elliptical's, over the radius
  varying float vMorph;
  varying float vSeed;
  varying float vLum;
  varying float vFade;
  varying float vPx;
  varying float vEdge;      // 1 seen edge-on
  varying float vHeight;    // above the disc's plane, seen edge-on
  varying vec4 vLookA;      // arms, winding, phase, contrast
  varying vec4 vLookB;      // bulge, its size, bar length, bar angle
  varying vec4 vLookC;      // ring radius, width, strength; how broken the arms are
  varying vec4 vLookD;      // young light, knots, dust, special feature

  float hash21(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }
  float fbm(vec2 p) {
    float a = 0.0;
    float w = 0.5;
    for (int i = 0; i < 4; i++) {
      a += w * noise(p);
      p *= 2.07;
      w *= 0.5;
    }
    return a;
  }

  void main() {
    vec2 p = vUv;
    float r = length(p);
    if (r > 1.0) discard;
    // The quad reaches 0.82 of the model's radius.
    float rr = r * 0.82;
    float ang = atan(p.y, p.x);
    float n = fbm(p * 5.5 + vSeed * 80.0);

    bool elliptical = vMorph < 0.6;
    float irregular = smoothstep(5.4, 6.0, vMorph);
    float feature = floor(vLookD.w);
    float featureSize = fract(vLookD.w);
    vec3 oldCol = vec3(1.00, 0.76, 0.48);
    vec3 colour;

    if (elliptical) {
      // A smooth ball of old stars, more or less spread out, some with the
      // faint shells or the band of dust left by a galaxy they swallowed.
      float e = r * 0.22 / max(vSpread, 0.05);
      float body = exp(-pow(e * 8.5, 0.9)) * 0.19 + exp(-e * 2.6) * 0.045 + exp(-r * r * 280.0) * 0.28;
      if (feature == 2.0) {
        float shell = sin(r * (17.0 + 9.0 * vSeed) + vSeed * 6.28) * cos(ang * 1.0 + vSeed * 9.0);
        body *= 1.0 + 0.55 * smoothstep(0.55, 1.0, shell) * smoothstep(0.2, 0.4, r);
      }
      colour = oldCol * body;
      if (feature == 1.0) {
        float band = p.x + 0.12 * p.y + 0.05 * sin(p.y * 7.0 + vSeed * 6.0) + (n - 0.5) * 0.1;
        float dark = exp(-pow(band / 0.06, 2.0)) * (1.0 - smoothstep(featureSize, featureSize * 1.7, abs(p.y)));
        colour *= 1.0 - dark * vec3(0.72, 0.82, 0.9);
      }
    } else {
      float open = 1.0 - vEdge;
      float arms = 0.0;
      float lanes = 0.0;
      float patches = mix(1.0, 0.25 + 1.6 * noise(p * 15.0 + vSeed * 170.0), vLookC.w);
      if (vLookA.x > 0.5) {
        // The same logarithmic arms the model winds its stars along, with the
        // dust lane that runs along each one's inner edge.
        float a = vLookA.x * (ang - vLookA.y * log(max(rr, 0.02))) + vLookA.z + (n - 0.5) * 1.6 * vLookC.w;
        float c = min(vLookA.w, 1.6);
        float start = smoothstep(0.03, 0.14, r) * smoothstep(vLookB.z * 0.55, vLookB.z * 0.95, rr + 0.001);
        arms = 1.35 * c * exp(-(1.0 - cos(a)) * 2.4) * patches * start;
        lanes = c * exp(-(1.0 - cos(a - 0.5)) * 8.0) * exp(-r * 1.1) * start * (1.0 - 0.5 * vLookC.w);
      }
      float disc = exp(-rr / (vSpread * 2.2)) * (0.45 + 0.6 * n);
      disc *= mix(1.0, 0.25 + 1.3 * pow(n, 1.5) * 2.2, irregular);
      float armLight = arms * exp(-rr / (vSpread * 2.1));
      float ringed = exp(-pow((rr - vLookC.x) / max(vLookC.y, 0.01), 2.0)) * vLookC.z;
      // Where the disc itself was swept into the ring, there is little left inside it.
      disc *= vLookC.z > 10.0 ? 0.18 : 1.0;
      armLight += min(ringed * 0.3, 1.5) * (0.55 + 0.8 * n) * open;
      disc *= mix(1.0, 0.38 + 0.8 * arms, step(0.5, vLookA.x) * open * min(vLookA.w, 1.0));
      armLight *= mix(0.3, 1.0, open);

      vec2 b = mat2(cos(vLookB.w), -sin(vLookB.w), sin(vLookB.w), cos(vLookB.w)) * p * 0.82;
      float bar = vLookB.z > 0.01
        ? exp(-length(vec2(b.x / vLookB.z, b.y / (vLookB.z * 0.3))) * 2.6) * mix(1.0, 0.4, vEdge) : 0.0;
      float bulgeSize = max(vLookB.y, 0.012);
      float bulge = vLookB.x * exp(-pow(rr / (bulgeSize * 2.4), 0.9)) + exp(-r * r * 280.0) * 0.6;

      float young = clamp(0.62 + vLookD.x, 0.0, 1.0);
      vec3 armCol = mix(vec3(0.86, 0.74, 0.58), vec3(0.36, 0.62, 1.0), young);
      vec3 discCol = mix(vec3(0.66, 0.55, 0.42), vec3(0.42, 0.55, 0.78), young * 0.9);
      vec3 hii = vec3(0.95, 0.26, 0.38);

      colour = oldCol * bulge * 0.26;
      colour += discCol * disc * 0.2;
      colour += armCol * armLight * 0.11;
      colour += oldCol * bar * 0.12;
      // Star-forming knots strung along the arms, pink with hydrogen.
      float knots = pow(noise(p * 34.0 + vSeed * 130.0), 7.0) * (armLight * 1.4 + irregular * disc * 1.5) * open;
      colour += mix(hii, vec3(0.6, 0.75, 1.0), step(0.72, n)) * knots * 0.2 * vLookD.y;

      float dust = lanes * 0.62 * open;
      // On edge the dust of the whole disc lines up into a dark band.
      dust += vEdge * exp(-pow((vHeight + (n - 0.5) * 0.12) * 6.5, 2.0)) * exp(-r * 0.9) * 0.62;
      if (feature == 4.0) dust += exp(-pow((rr - featureSize) / 0.05, 2.0)) * 0.8 * (0.6 + 0.8 * n);
      dust += irregular * pow(1.0 - n, 3.0) * 0.6;
      // Dust reddens what it does not hide.
      colour *= vec3(1.0) - min(dust * vLookD.z, 1.0) * vec3(0.55, 0.68, 0.78);
      if (feature == 3.0) {
        float plume = vEdge * exp(-abs(length(p) * 3.0 - abs(vHeight) * 3.0)) * smoothstep(0.1, 0.4, abs(vHeight));
        colour += hii * plume * n * 0.07 * featureSize;
      }
    }
    colour = mix(colour, vec3(0.9, 0.88, 0.86) * (exp(-r * 5.0) * 0.2 + exp(-r * r * 60.0) * 0.16), uSmudge);
    // Wide enough to show its shape, it is about to be handed over to its cloud
    // of light, and is brought up to match; as a smudge on the sky it stays faint.
    colour *= vColor * vLum * mix(1.0, uNearGain, smoothstep(12.0, 90.0, vPx));

    float edge = 1.0 - smoothstep(0.8, 1.0, r);
    colour *= edge * vFade;
    if (dot(colour, vec3(0.3, 0.5, 0.2)) < 0.0004) discard;
    gl_FragColor = vec4(colour, 1.0);
    #include <logdepthbuf_fragment>
  }
`;

const MW_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 starColor;
  uniform float opacity;
  uniform float pixelRatio;
  varying vec3 vColor;
  void main() {
    vColor = starColor * opacity;
    vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = clip;
    gl_PointSize = 1.15 * pixelRatio;
    #include <logdepthbuf_vertex>
  }
`;

const MW_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColor;
  void main() {
    vec2 pc = (gl_PointCoord - 0.5) * 2.0;
    float d = dot(pc, pc);
    if (d > 1.0) discard;
    gl_FragColor = vec4(vColor * (1.0 - d), 1.0);
    #include <logdepthbuf_fragment>
  }
`;

const HOST_STAR_VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec3 local;
  attribute vec3 starColor;
  uniform vec3 uCenter;
  uniform vec3 uU;
  uniform vec3 uV;
  uniform vec3 uN;
  uniform float uOpacity;
  uniform float pixelRatio;
  varying vec3 vColor;
  void main() {
    vec3 pos = uCenter + uU * local.x + uV * local.y + uN * local.z;
    vColor = starColor * uOpacity;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    float bulge = exp(-dot(local.xy, local.xy) * 3.5);
    gl_PointSize = (1.7 + bulge * 2.2) * pixelRatio;
    #include <logdepthbuf_vertex>
  }
`;

const HOST_STAR_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColor;
  void main() {
    vec2 pc = (gl_PointCoord - 0.5) * 2.0;
    float d2 = dot(pc, pc);
    if (d2 > 1.0) discard;
    float core = exp(-d2 * 4.2);
    gl_FragColor = vec4(vColor * core, 1.0);
    #include <logdepthbuf_fragment>
  }
`;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Magellanic types — Sm, SBm, SB(s)m — are named for the Clouds: one-armed or
 * armless, clumpy, often with an off-centre bar. Read as late spirals they got
 * a grand-design pair of arms and dust lanes they do not have.
 */
function isMagellanic(morph) {
  return /^S[AB]*(\([rs]+\))?m\b/.test(morph.trim()) || /^IB?m\b/.test(morph.trim());
}

/** Morph codes for the Magellanic irregulars, barred and not; both read as irregular. */
export const MAGELLANIC_BARRED = 5.75;
export const MAGELLANIC = 5.65;

export function morphColour(morph = '') {
  const m = morph.toUpperCase();
  if (isSpheroidal(m)) return [0.98, 0.86, 0.7];
  if (m.startsWith('E') || m.startsWith('S0')) return [1.0, 0.82, 0.58];
  if (isMagellanic(morph)) return [0.74, 0.8, 0.94];
  if (m.includes('IRR') || m.startsWith('IB') || m.startsWith('I')) return [0.7, 0.78, 0.92];
  if (m.startsWith('SB') || m.startsWith('SA')) return [0.78, 0.8, 0.88];
  return [0.82, 0.8, 0.78];
}

/** The dwarf balls of old stars: "Sph", "dSph", "dE". Read by their first letter they came out as spirals. */
const isSpheroidal = (m) => /^D?SPH|^DE/.test(m);

export function morphCode(morph = '') {
  const m = morph.toUpperCase();
  if (m.startsWith('E') || isSpheroidal(m)) return 0;
  // Between a spheroidal and an irregular, and the blue compact dwarfs.
  if (m === 'TR' || m.startsWith('BCD')) return 6;
  if (m.startsWith('S0') || m.startsWith('SO') || m.startsWith('L')) return 1;
  if (isMagellanic(morph)) return m.includes('SB') || m.startsWith('IB') ? MAGELLANIC_BARRED : MAGELLANIC;
  if (m.includes('SB')) {
    if (m.includes('C') || m.includes('D') || m.includes('M')) return 5;
    return 4;
  }
  if (m.startsWith('S') || m.startsWith('SA')) {
    if (m.includes('C') || m.includes('D') || m.includes('M')) return 3;
    return 2;
  }
  if (m.includes('IRR') || m.startsWith('I')) return 6;
  return 2.2;
}

function hashId(id = '') {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

const _los = new Vector3();
const _north = new Vector3();
const _east = new Vector3();
const _major = new Vector3();
const _minor = new Vector3();

/** Depth of a spiral's disc against its width, seen exactly edge-on. */
const DISC_THICKNESS = 0.16;

function galaxyDiscAxes(los, paDeg, aMaj, aMin, flip, flat = false, tiltDeg = undefined) {
  _los.copy(los).normalize();
  _north.set(0, 1, 0);
  equatorialToEcliptic(_north);
  _north.addScaledVector(_los, -_north.dot(_los));
  if (_north.lengthSq() < 1e-10) _north.set(0, 0, 1);
  _north.normalize();
  _east.crossVectors(_los, _north).normalize();
  const pa = ((paDeg ?? 0) * Math.PI) / 180;
  const c = Math.cos(pa);
  const s = Math.sin(pa);
  _major.copy(_north).multiplyScalar(c).addScaledVector(_east, s).normalize();
  // An elliptical has no disc to tip: its short axis is just its short axis.
  // A disc is a little thick, so one that looks a quarter as deep as it is wide
  // is nearer to edge-on than a flat one would be. Where a big bulge spoils
  // even that, the measured tilt is given.
  const q = Math.min((aMin ?? aMaj * 0.35) / Math.max(aMaj, 1e-6), 0.97);
  const cosI = flat ? 1
    : tiltDeg !== undefined ? Math.cos((tiltDeg * Math.PI) / 180)
      : Math.sqrt(Math.max((q * q - DISC_THICKNESS ** 2) / (1 - DISC_THICKNESS ** 2), 0.0009));
  const sinI = Math.sqrt(Math.max(0, 1 - cosI * cosI)) * (flip ? -1 : 1);
  _minor
    .copy(_north)
    .multiplyScalar(-s)
    .addScaledVector(_east, c)
    .multiplyScalar(cosI)
    .addScaledVector(_los, sinI)
    .normalize();
  return { major: _major, minor: _minor };
}

/**
 * The sky beyond the solar system: catalogue stars at true heliocentric
 * distance, galaxies as elliptical billboards, and a particle stand-in for
 * the Milky Way that appears once you have backed far enough to see the disc
 * from outside.
 */
export class DeepField {
  constructor({ catalog, galaxies, colorLookup, maxPointSize = 90 }) {
    this.count = catalog.count;
    this.world = new Float64Array(catalog.count * 3);
    this.relative = new Float32Array(catalog.count * 3);
    this.absMag = new Float32Array(catalog.count);
    this.showStars = true;

    const pos = catalog.position;
    const dist = catalog.distanceParsec;
    const mag = catalog.magnitude;
    const tmp = new Vector3();
    for (let i = 0; i < catalog.count; i++) {
      let pc = dist[i];
      if (!(pc > 0) || pc > 5e4) pc = 1e4;
      tmp.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      const len = tmp.length() || 1;
      tmp.multiplyScalar((pc * PC_KM) / len);
      equatorialToEcliptic(tmp);
      this.world[i * 3] = tmp.x;
      this.world[i * 3 + 1] = tmp.y;
      this.world[i * 3 + 2] = tmp.z;
      this.absMag[i] = mag[i] - 5 * Math.log10(Math.max(pc, 1e-6)) + 5;
    }

    const colors = new Float32Array(catalog.count * 3);
    for (let i = 0; i < catalog.count; i++) {
      colorLookup.sample(catalog.colorIndex[i], colors, i * 3);
    }

    this.starMaterial = new ShaderMaterial({
      uniforms: {
        limitMagnitude: { value: 8 },
        exposure: { value: 1 },
        pixelRatio: { value: 1 },
        coreSize: { value: 2.1 },
        coreSigma: { value: 0.62 },
        // Size spread across magnitude. At 0.18 a first-magnitude star and a
        // tenth-magnitude one differed by about a pixel, which is why the field
        // read as uniform grain: the brightness hierarchy the catalogue carries
        // was there in the data and nowhere on screen.
        sizeExponent: { value: 0.27 },
        maxSize: { value: Math.min(maxPointSize, 46) },
        // Room above the knee for the bright end to actually be bright.
        hdrKnee: { value: 190 },
        gain: { value: 0.05 },
        hideInsideKm: { value: 2e7 },
      },
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      blending: AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      transparent: true,
    });

    const starGeom = new BufferGeometry();
    this.relAttr = new BufferAttribute(this.relative, 3);
    this.relAttr.setUsage(35048);
    starGeom.setAttribute('position', this.relAttr);
    starGeom.setAttribute('absMag', new BufferAttribute(this.absMag, 1));
    starGeom.setAttribute('starColor', new BufferAttribute(colors, 3));
    starGeom.computeBoundingSphere = () => {};
    this.stars = new Points(starGeom, this.starMaterial);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = 2;
    this.stars.frustumCulled = false;

    this.galaxies = this._buildGalaxies(galaxies);
    this.milkyWay = this._buildMilkyWay();
    this.hostStars = this._buildHostStars();

    this.objects = [this.milkyWay.points, this.galaxies.mesh, this.stars, this.hostStars.points];
    this._tmp = new Vector3();
    this._lastCam = new Vector3(NaN, NaN, NaN);
  }

  _buildGalaxies(payload) {
    const list = payload?.galaxies ?? [];
    this.galaxyRecords = list;
    const count = list.length;
    const offsets = new Float32Array(count * 3);
    const sizes = new Float32Array(count * 2);
    const colors = new Float32Array(count * 3);
    const params = new Float32Array(count * 3);
    const axisU = new Float32Array(count * 3);
    const axisV = new Float32Array(count * 3);
    const looks = Array.from({ length: 4 }, () => new Float32Array(count * 4));
    this.galaxyWorld = new Float64Array(count * 3);
    this.galaxySizeKm = new Float32Array(count);
    this.galaxyAxisU = axisU;
    this.galaxyAxisV = axisV;
    const tmp = new Vector3();

    for (let i = 0; i < count; i++) {
      const g = list[i];
      const distKm = g.d * MPC_KM;
      tmp.set(g.p[0], g.p[1], g.p[2]);
      const len = tmp.length() || 1;
      tmp.multiplyScalar(distKm / len);
      equatorialToEcliptic(tmp);
      this.galaxyWorld[i * 3] = tmp.x;
      this.galaxyWorld[i * 3 + 1] = tmp.y;
      this.galaxyWorld[i * 3 + 2] = tmp.z;
      const majRad = ((g.aMaj ?? 0.1) * Math.PI) / 180;
      const majKm = Math.tan(majRad / 2) * distKm * 2;
      this.galaxySizeKm[i] = Math.max(majKm, 1e10);
      // Half the galaxy's width, less the faint rim: the same 0.82 of its
      // radius its cloud of light fills, so that one takes over from the other.
      sizes[i * 2] = Math.max(majKm * 0.5 * 0.82, 1);
      tmp.set(this.galaxyWorld[i * 3], this.galaxyWorld[i * 3 + 1], this.galaxyWorld[i * 3 + 2]);
      const shape = catalogueShape(g, morphCode(g.morph));
      const elliptical = shape.morph < 0.6;
      const model = makeModel({
        ...shape,
        id: g.id,
        kind: 'catalog',
        seed: hashName(g.id),
        radiusKm: Math.max(this.galaxySizeKm[i] * 0.5, 300 * PC_KM),
      });
      const look = lookOf(model);
      for (let k = 0; k < 16; k++) looks[k >> 2][i * 4 + (k & 3)] = look[k];
      const { major, minor } = galaxyDiscAxes(tmp, g.pa ?? 0, g.aMaj ?? 0.1, g.aMin, hashId(g.id) > 0.5, elliptical, shape.tilt);
      // A disc is as wide one way as the other in its own plane, and only looks
      // narrow because that plane is tipped.
      const across = sizes[i * 2] * (elliptical ? model.flattening : 1);
      axisU[i * 3] = major.x * sizes[i * 2];
      axisU[i * 3 + 1] = major.y * sizes[i * 2];
      axisU[i * 3 + 2] = major.z * sizes[i * 2];
      axisV[i * 3] = minor.x * across;
      axisV[i * 3 + 1] = minor.y * across;
      axisV[i * 3 + 2] = minor.z * across;
      sizes[i * 2 + 1] = spreadOf(model);
      const c = morphColour(g.morph);
      for (let k = 0; k < 3; k++) colors[i * 3 + k] = c[k] * (model.tint?.[k] ?? 1);
      // Surface brightness, not total magnitude: a bright nearby galaxy is
      // large and faint, not a white floodlight. Mag only trims the distant
      // ones so the sky is not tiled with equally bright smudges.
      const mag = g.mag ?? 12;
      const lum = 0.22 * Math.min(1.0, Math.pow(10, -0.12 * Math.max(mag - 3.5, 0)));
      params[i * 3] = shape.morph;
      params[i * 3 + 1] = hashId(g.id);
      // A dwarf's few stars spread over degrees of sky are fainter than the sky
      // between them: the Sagittarius Dwarf, at magnitude 4.5 and seven degrees
      // across, hung there as big and plain as the Clouds of Magellan.
      const squareArcmin = Math.max((g.aMaj ?? 0.1) * (g.aMin ?? g.aMaj ?? 0.1) * 2827, 0.01);
      const spread = mag + 2.5 * Math.log10(squareArcmin);
      const haze = Math.max(0.05, Math.pow(10, -0.4 * Math.max(spread - 14.6, 0)));
      params[i * 3 + 2] = Math.max(0.12, Math.min(0.32, lum)) * haze;
    }

    const plane = new PlaneGeometry(2, 2);
    const geometry = new InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.attributes.position);
    geometry.setAttribute('uv', plane.attributes.uv);
    this.galaxyOffsetAttr = new InstancedBufferAttribute(offsets, 3);
    this.galaxyOffsetAttr.setUsage(35048);
    geometry.setAttribute('iOffset', this.galaxyOffsetAttr);
    geometry.setAttribute('iAxisU', new InstancedBufferAttribute(axisU, 3));
    geometry.setAttribute('iAxisV', new InstancedBufferAttribute(axisV, 3));
    geometry.setAttribute('iSize', new InstancedBufferAttribute(sizes, 2));
    geometry.setAttribute('iColor', new InstancedBufferAttribute(colors, 3));
    this.galaxyParamsAttr = new InstancedBufferAttribute(params, 3);
    geometry.setAttribute('iParams', this.galaxyParamsAttr);
    looks.forEach((array, k) => geometry.setAttribute(`iLook${'ABCD'[k]}`, new InstancedBufferAttribute(array, 4)));
    this.galaxyBaseLum = new Float32Array(count);
    this.galaxyDim = new Float32Array(count).fill(1);
    // How much of each is to be seen from home, and what that is worked out
    // from: its brightness, and how thinly that is spread over the sky.
    this.galaxyHome = new Float32Array(count).fill(1);
    this.galaxyMag = Float32Array.from(list, (g) => g.mag ?? 12);
    this.galaxySpread = Float32Array.from(list, (g) => (g.mag ?? 12) + 2.5 * Math.log10(Math.max((g.aMaj ?? 0.1) * (g.aMin ?? g.aMaj ?? 0.1) * 2827, 0.01)));
    this._homeKey = '';
    for (let i = 0; i < count; i++) this.galaxyBaseLum[i] = params[i * 3 + 2];
    geometry.instanceCount = count;

    const material = new ShaderMaterial({
      uniforms: {
        uPxPerRad: { value: 600 },
        uNearGain: { value: 1 },
        uSmudge: { value: 0 },
        // Nothing below the first figure is drawn; between the two it fades in.
        // Both are apparent widths in CSS pixels.
        uSizeGate: { value: new Vector2(GALAXY_MIN_PX, GALAXY_FULL_PX) },
      },
      vertexShader: GALAXY_VERTEX,
      fragmentShader: GALAXY_FRAGMENT,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      // A galaxy has no back. These are single quads carrying the disc's real
      // orientation, and the default front-face culling meant each one was
      // invisible from one entire hemisphere — which never showed up while they
      // were specks on the sky seen only from Earth, and is ruinous once you can
      // fly to them, because half of every approach arrives at nothing at all.
      side: DoubleSide,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.galaxyMaterial = material;
    return { mesh, offsets, sizes, count };
  }

  _buildMilkyWay() {
    const count = platform.milkyWayParticles;
    const random = mulberry32(0x4d696c6b);
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const tmp = new Vector3();
    const sunGc = 8.178;

    for (let i = 0; i < count; i++) {
      const bulge = random() < 0.18;
      let x;
      let y;
      let z;
      if (bulge) {
        const u = random() * 2 - 1;
        const v = random() * 2 - 1;
        const w = random() * 2 - 1;
        const r = Math.pow(random(), 0.55) * 1.6;
        x = u * r;
        y = v * r;
        z = w * r * 0.55;
      } else {
        const R = -3.5 * Math.log(Math.max(random(), 1e-6));
        const theta = random() * Math.PI * 2;
        x = R * Math.cos(theta);
        y = R * Math.sin(theta);
        z = (random() + random() + random() - 1.5) * 0.22 * Math.exp(-R / 4);
        const arm = Math.floor(random() * 4);
        const a = theta + arm * (Math.PI / 2) + R * 0.55;
        x = R * Math.cos(a);
        y = R * Math.sin(a);
      }
      const helioX = x + sunGc;
      const helioY = y;
      const helioZ = z + 0.02;
      const r = Math.hypot(helioX, helioY, helioZ) || 1;
      const l = (Math.atan2(helioY, helioX) * 180) / Math.PI;
      const b = (Math.asin(clamp(helioZ / r, -1, 1)) * 180) / Math.PI;
      const { ra, dec } = galacticToEquatorial(l, b);
      const cd = Math.cos((dec * Math.PI) / 180);
      tmp.set(
        cd * Math.cos((ra * Math.PI) / 180),
        Math.sin((dec * Math.PI) / 180),
        -cd * Math.sin((ra * Math.PI) / 180),
      );
      equatorialToEcliptic(tmp);
      tmp.multiplyScalar(r * KPC_KM);
      positions[i * 3] = tmp.x;
      positions[i * 3 + 1] = tmp.y;
      positions[i * 3 + 2] = tmp.z;

      const warm = bulge ? 0.55 : 0.15;
      colors[i * 3] = (0.55 + warm) * 0.55;
      colors[i * 3 + 1] = (0.62 + warm * 0.4) * 0.55;
      colors[i * 3 + 2] = (0.78 - warm * 0.35) * 0.55;
    }

    this.mwWorld = new Float64Array(count * 3);
    this.mwRelative = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i++) this.mwWorld[i] = positions[i];

    this.mwMaterial = new ShaderMaterial({
      uniforms: {
        opacity: { value: 0 },
        pixelRatio: { value: 1 },
      },
      vertexShader: MW_VERTEX,
      fragmentShader: MW_FRAGMENT,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      transparent: true,
    });
    const geometry = new BufferGeometry();
    this.mwRelAttr = new BufferAttribute(this.mwRelative, 3);
    this.mwRelAttr.setUsage(35048);
    geometry.setAttribute('position', this.mwRelAttr);
    geometry.setAttribute('starColor', new BufferAttribute(colors, 3));
    geometry.computeBoundingSphere = () => {};
    const points = new Points(geometry, this.mwMaterial);
    points.frustumCulled = false;
    points.renderOrder = 0;
    points.visible = false;
    return { points, count };
  }

  _buildHostStars() {
    const count = platform.hostGalaxyStars;
    const random = mulberry32(0x53746172);
    const local = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const kind = random();
      let x;
      let y;
      let z;
      if (kind < 0.14) {
        const r = Math.pow(random(), 0.5) * 0.32;
        const th = random() * Math.PI * 2;
        const ph = Math.acos(random() * 2 - 1);
        x = r * Math.sin(ph) * Math.cos(th);
        y = r * Math.sin(ph) * Math.sin(th);
        z = r * Math.cos(ph) * 0.75;
      } else if (kind < 0.28) {
        const r = 0.35 + Math.pow(random(), 0.7) * 0.9;
        const th = random() * Math.PI * 2;
        const ph = Math.acos(random() * 2 - 1);
        x = r * Math.sin(ph) * Math.cos(th) * 0.7;
        y = r * Math.sin(ph) * Math.sin(th) * 0.7;
        z = r * Math.cos(ph) * 0.55;
      } else {
        const R = Math.min(-0.62 * Math.log(Math.max(random(), 1e-5)), 0.98);
        const arm = Math.floor(random() * 2);
        const theta = random() * Math.PI * 2 + arm * Math.PI + R * 8.5;
        x = R * Math.cos(theta);
        y = R * Math.sin(theta);
        z = (random() + random() + random() - 1.5) * 0.07 * Math.exp(-R * 1.2);
      }
      local[i * 3] = x;
      local[i * 3 + 1] = y;
      local[i * 3 + 2] = z;
      const Rxy = Math.hypot(x, y);
      const warm = kind < 0.14 ? 0.62 : Math.exp(-Rxy * 1.4) * 0.22;
      const bright = kind < 0.14 ? 0.85 + random() * 0.5 : 0.38 + random() * 0.7;
      colors[i * 3] = (0.95 + warm * 0.2) * bright;
      colors[i * 3 + 1] = (0.88 + warm * 0.05) * bright;
      colors[i * 3 + 2] = (0.82 + (1.0 - warm) * 0.4) * bright;
    }

    this.hostMaterial = new ShaderMaterial({
      uniforms: {
        uCenter: { value: new Vector3() },
        uU: { value: new Vector3() },
        uV: { value: new Vector3() },
        uN: { value: new Vector3() },
        uOpacity: { value: 0 },
        pixelRatio: { value: 1 },
      },
      vertexShader: HOST_STAR_VERTEX,
      fragmentShader: HOST_STAR_FRAGMENT,
      blending: AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      transparent: true,
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('local', new BufferAttribute(local, 3));
    geometry.setAttribute('starColor', new BufferAttribute(colors, 3));
    geometry.computeBoundingSphere = () => {};
    const points = new Points(geometry, this.hostMaterial);
    points.frustumCulled = false;
    points.renderOrder = 3;
    points.visible = false;
    return { points, count };
  }

  /**
   * Writes camera-relative positions. Only the arrays that are currently
   * visible are touched, so a close-up of a crater does not rewrite 70k
   * galaxy-scale particles every frame.
   */
  update({
    cameraWorld, pixelRatio, sunDistanceKm, limitMagnitude = 7.0, gain,
    focusGalaxyIndex = -1, viewPxPerRad, veil = 1,
  }) {
    this.galaxies.mesh.visible = this.showGalaxies !== false && veil > 0.2;
    this.starMaterial.uniforms.pixelRatio.value = pixelRatio;
    this.starMaterial.uniforms.limitMagnitude.value = limitMagnitude;
    if (gain !== undefined) this.starMaterial.uniforms.gain.value = gain;
    this.mwMaterial.uniforms.pixelRatio.value = pixelRatio;
    this.hostMaterial.uniforms.pixelRatio.value = pixelRatio;
    // Zoom changes the field of view, so the size gate has to be told the
    // scale every frame rather than only on resize.
    if (viewPxPerRad > 0) this.galaxyMaterial.uniforms.uPxPerRad.value = viewPxPerRad;

    const cx = cameraWorld.x;
    const cy = cameraWorld.y;
    const cz = cameraWorld.z;

    // Far from home the catalogue is a few thousand parsecs of one galaxy's
    // disc, seen from outside: too faint to draw a single star of, and the
    // procedural universe is drawing the stars you are actually among.
    const farFromSun = sunDistanceKm > 8 * KPC_KM;
    this.stars.visible = this.showStars && !farFromSun;
    if (this.stars.visible) {
      const rel = this.relative;
      const world = this.world;
      for (let i = 0, n = this.count; i < n; i++) {
        const i3 = i * 3;
        rel[i3] = world[i3] - cx;
        rel[i3 + 1] = world[i3 + 1] - cy;
        rel[i3 + 2] = world[i3 + 2] - cz;
      }
      this.relAttr.needsUpdate = true;
    }

    const go = this.galaxies.offsets;
    const gw = this.galaxyWorld;
    for (let i = 0, n = this.galaxies.count; i < n; i++) {
      const i3 = i * 3;
      go[i3] = gw[i3] - cx;
      go[i3 + 1] = gw[i3 + 1] - cy;
      go[i3 + 2] = gw[i3 + 2] - cz;
    }
    this.galaxyOffsetAttr.needsUpdate = true;

    const kpc = sunDistanceKm / KPC_KM;
    this._seeFromHome(kpc, viewPxPerRad);
    // From home the other galaxies are the faint smudges they are in the sky.
    this.galaxyMaterial.uniforms.uNearGain.value = 1 + 6.5 * clamp((kpc - 60) / 200, 0, 1);
    // Tens of thousands of particles summed into a pixel or two are a blazing
    // dot, not a galaxy; once it is that small the far field draws it as one.
    const mwPx = viewPxPerRad > 0 ? (2 * 0.82 * 15 * KPC_KM * viewPxPerRad) / Math.max(sunDistanceKm, 1) : 1e9;
    // Its light per pixel is held to what it is with the disc a couple of
    // hundred pixels across, so as it shrinks it does not condense into a lamp.
    const mwSmall = clamp((mwPx - GALAXY_MIN_PX) / (GALAXY_FULL_PX - GALAXY_MIN_PX), 0, 1)
      * Math.min(1, (mwPx / 220) ** 2);
    const mwFade = clamp((Math.log10(Math.max(kpc, 1e-6)) + 0.3) / 1.4, 0, 1) * mwSmall;
    this.mwMaterial.uniforms.opacity.value = mwFade * 0.14 * veil;
    this.milkyWay.points.visible = mwFade * veil > 0.02;
    if (this.milkyWay.points.visible) {
      const mw = this.mwRelative;
      const ww = this.mwWorld;
      for (let i = 0, n = this.milkyWay.count; i < n; i++) {
        const i3 = i * 3;
        mw[i3] = ww[i3] - cx;
        mw[i3 + 1] = ww[i3 + 1] - cy;
        mw[i3 + 2] = ww[i3 + 2] - cz;
      }
      this.mwRelAttr.needsUpdate = true;
    }

    let host = focusGalaxyIndex;
    if (!(host >= 0) || host >= this.galaxies.count) {
      host = -1;
      let best = Infinity;
      for (let i = 0; i < this.galaxies.count; i++) {
        const dx = gw[i * 3] - cx;
        const dy = gw[i * 3 + 1] - cy;
        const dz = gw[i * 3 + 2] - cz;
        const dist = Math.hypot(dx, dy, dz);
        const limit = this.galaxySizeKm[i] * 8;
        if (dist < limit && dist < best) {
          best = dist;
          host = i;
        }
      }
    }
    if (host >= 0) {
      const dx = gw[host * 3] - cx;
      const dy = gw[host * 3 + 1] - cy;
      const dz = gw[host * 3 + 2] - cz;
      const dist = Math.hypot(dx, dy, dz);
      const radius = this.galaxySizeKm[host] * 0.5;
      const fade = clamp((12 - dist / Math.max(radius, 1)) / 9, 0, 1);
      const u = this.hostMaterial.uniforms;
      u.uCenter.value.set(dx, dy, dz);
      u.uU.value.set(this.galaxyAxisU[host * 3], this.galaxyAxisU[host * 3 + 1], this.galaxyAxisU[host * 3 + 2]);
      u.uV.value.set(this.galaxyAxisV[host * 3], this.galaxyAxisV[host * 3 + 1], this.galaxyAxisV[host * 3 + 2]);
      u.uN.value
        .copy(u.uU.value)
        .cross(u.uV.value)
        .normalize()
        .multiplyScalar(this.galaxySizeKm[host] * 0.07);
      u.uOpacity.value = fade * 1.35;
      this.hostStars.points.visible = fade > 0.03;
    } else {
      this.hostStars.points.visible = false;
    }
  }

  /**
   * From inside the Milky Way the sky holds the galaxies an eye can find in
   * it: the two Clouds of Magellan, and Andromeda and Triangulum as faint
   * smudges. Everything else comes out with a telescope's zoom, or by leaving.
   */
  _seeFromHome(kpc, pxPerRad) {
    const away = clamp((kpc - 40) / 160, 0, 1);
    // A zoom gathers light as a telescope does.
    const zoom = Math.max(0, 5 * Math.log10(Math.max(pxPerRad, 1) / 1100));
    const key = `${away.toFixed(3)}|${zoom.toFixed(1)}`;
    if (key === this._homeKey) return;
    this._homeKey = key;
    this.galaxyMaterial.uniforms.uSmudge.value = (1 - away) * clamp(1 - zoom / 2.5, 0, 1);
    const params = this.galaxyParamsAttr.array;
    for (let i = 0; i < this.galaxies.count; i++) {
      const bright = clamp((6.6 + zoom - this.galaxyMag[i]) / 1.5, 0, 1);
      const dense = clamp((15 + zoom * 0.35 - this.galaxySpread[i]) / 0.8, 0, 1);
      this.galaxyHome[i] = away + (1 - away) * bright * dense;
      params[i * 3 + 2] = this.galaxyBaseLum[i] * this.galaxyDim[i] * this.galaxyHome[i];
    }
    this.galaxyParamsAttr.needsUpdate = true;
  }

  /**
   * Scale one catalogue galaxy's painted disc, so the procedural universe can
   * fade it out while its sprite cloud takes over. Each galaxy keeps its own
   * factor until it is set back to 1.
   */
  setGalaxyDim(index, factor) {
    const attr = this.galaxyParamsAttr;
    if (!attr || index < 0 || index >= this.galaxies.count) return;
    this.galaxyDim[index] = factor;
    const value = this.galaxyBaseLum[index] * factor * this.galaxyHome[index];
    if (attr.array[index * 3 + 2] !== value) {
      attr.array[index * 3 + 2] = value;
      attr.needsUpdate = true;
    }
  }

  galaxyAt(index) {
    const g = this.galaxyRecords[index];
    if (!g) return null;
    const i3 = index * 3;
    // The disc's normal, from the two axes the billboard is built on. A galaxy
    // is a flat thing carrying the orientation it has in the real sky, which is
    // fine to look at from Earth and a coin toss once you can fly to it: half
    // of all approaches arrive in the plane of the disc and see it edge-on as a
    // line. Handing the normal out lets the flight code arrive somewhere worth
    // arriving.
    const u = { x: this.galaxyAxisU[i3], y: this.galaxyAxisU[i3 + 1], z: this.galaxyAxisU[i3 + 2] };
    const v = { x: this.galaxyAxisV[i3], y: this.galaxyAxisV[i3 + 1], z: this.galaxyAxisV[i3 + 2] };
    const n = {
      x: u.y * v.z - u.z * v.y,
      y: u.z * v.x - u.x * v.z,
      z: u.x * v.y - u.y * v.x,
    };
    const len = Math.hypot(n.x, n.y, n.z) || 1;
    return {
      key: `gal:${g.id}`,
      name: g.name || g.id,
      kind: 'galaxy',
      radiusKm: this.galaxySizeKm[index] * 0.5,
      x: this.galaxyWorld[i3],
      y: this.galaxyWorld[i3 + 1],
      z: this.galaxyWorld[i3 + 2],
      normal: { x: n.x / len, y: n.y / len, z: n.z / len },
      record: g,
    };
  }
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
