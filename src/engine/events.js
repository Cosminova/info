import {
  AdditiveBlending, BackSide, CustomBlending, Group, IcosahedronGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  PlaneGeometry, ShaderMaterial, Vector3, Vector4,
} from 'three';
import { equatorialToVector } from '../astro.js';
import { hashName } from './classify.js';
import { noiseTexture, starColour } from './deep-objects.js';
import { EVENT_KINDS, STAR_EVENTS, lengthOf, poseAt } from './events-data.js';
import { PC_KM, equatorialToEcliptic } from './units.js';

/** How big the stage is, km. The blast fills it; see events-data.js on scale. */
export const EVENT_KM = 1.2e10;

const VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    #include <logdepthbuf_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  precision highp sampler3D;
  #include <common>
  #include <logdepthbuf_pars_fragment>
  uniform sampler3D uNoise;
  uniform vec3 uCamera;
  uniform float uTime, uReach, uSteps, uPixel;
  uniform vec3 uSeed, uAxis, uSide;
  uniform vec4 uBallA, uBallB;            // place and radius
  uniform vec3 uBallColA, uBallColB;
  uniform float uGranules;
  uniform float uGrow, uCore, uGas, uThick, uRim, uHot, uClear;
  uniform vec3 uHeat, uOuter, uMiddle, uInner, uRimColour;
  uniform float uClump, uFingers, uRays, uWaist, uHollow, uLumps;
  uniform float uJet, uJetReach;
  uniform vec3 uJetColour;
  uniform float uBridge, uDisc, uRings, uRipple, uCocoon, uEcho, uPulsar, uPhase;
  uniform vec3 uCocoonColour, uEchoColour;
  varying vec3 vLocal;

  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * texture(uNoise, p).r; p = p * 2.03 + 0.171; a *= 0.5; }
    return s / 0.9375;
  }
  float ridge(vec3 p) { float r = 1.0 - abs(fbm(p) * 2.0 - 1.0); return r * r * r * r; }

  // Light given off (rgb) and light stopped (a), per unit length.
  vec4 debris(vec3 p) {
    vec3 light = vec3(0.0);
    float stop = 0.0;
    float r = length(p);
    vec3 n = p / max(r, 1e-4);
    float pole = abs(dot(n, uAxis));
    if (uGrow > 0.001) {
      // Pinched at the waist, or, below nought, flattened to a thick ring.
      float form = uWaist >= 0.0 ? mix(1.0, 0.42 + 0.58 * pow(pole, 0.8), uWaist) : mix(1.0, 1.0 - 0.62 * pole * pole, -uWaist);
      float q = r / (uGrow * form);
      if (q < 1.25) {
        // The pattern flies outwards with the gas it is in.
        vec3 at = mix(p / uGrow, n * (0.62 + 0.16 * q), uFingers) * 0.2 * uLumps + uSeed;
        vec3 bend = texture(uNoise, at * 0.8 + 3.1).gba - 0.5;
        float f = fbm(at + bend * 0.16);
        float g = texture(uNoise, at * 2.7 + 7.7).g;
        float strand = ridge(at * 1.9 + bend * 0.3 + 1.7);
        float edge = q + (f - 0.5) * (0.35 + 0.9 * uClump) * smoothstep(0.1, 0.8, q);
        float body = (1.0 - smoothstep(0.82, 1.0, edge)) * mix(1.0, smoothstep(uHollow - 0.25, uHollow + 0.18, edge), step(0.001, uHollow));
        float torn = mix(1.0, smoothstep(0.44, 0.66, f) * 1.7 + strand * 2.6, min(uClump, 1.0)) + max(uClump - 1.0, 0.0) * strand * 6.0;
        float thread = 0.0;
        if (uRays > 0.0) {
          float w = texture(uNoise, n * 0.93 + uSeed * 0.7).r * 0.6 + texture(uNoise, n * 2.1 + uSeed).g * 0.4;
          thread = pow(smoothstep(0.52, 0.82, w), 2.0) * smoothstep(0.05, 0.3, q) * (1.0 - smoothstep(0.7 + g * 0.3, 0.8 + g * 0.3, q));
        }
        float depth = edge + (g - 0.5) * 0.45;
        vec3 colour = mix(uInner, uMiddle, smoothstep(0.28, 0.6, depth));
        colour = mix(colour, uOuter, smoothstep(0.58, 0.88, depth));
        // Once it has thinned, only the strands of it are left to see.
        body *= mix(1.0, 0.1 + strand * 3.6 + smoothstep(0.55, 0.8, f) * 0.5, uClear * min(uClump + 0.15, 1.0)) * (1.0 - smoothstep(1.08, 1.24, q));
        float gas = body * torn + thread * uRays * 1.6;
        light += colour * gas * uGas * 0.36 / uGrow;
        stop += gas * uThick * 2.4 / uGrow;
        // The shock wave out in front, thinnest where it is seen face on.
        float skin = (q + (f - 0.5) * 0.12 - 0.985) / 0.028;
        light += uRimColour * exp(-skin * skin) * uRim * (0.45 + 1.4 * strand + g * 0.5) * 0.55 / uGrow;
        // What is still too thick to see into: it shines like the face of a star.
        float ball = q + (f - 0.5) * 0.5 * min(1.0, uClump + 0.25);
        float hot = 1.0 - smoothstep(uCore * 0.82, uCore, ball);
        if (hot > 0.0 && uHot > 0.0) {
          float k = hot * 26.0 / uGrow;
          stop += k;
          light += uHeat * (0.35 + 1.25 * smoothstep(0.35, 0.7, f) + strand * 0.8) * k * mix(1.25, 0.5, smoothstep(0.4, 1.0, ball));
        }
      }
    }
    if (uJet > 0.0) {
      float h = abs(dot(p, uAxis));
      float rho = length(p - uAxis * dot(p, uAxis));
      float w = 0.008 + 0.085 * h;
      float flow = texture(uNoise, vec3(rho * 2.0, h * 0.9 - uTime * 0.35, 0.3) + uSeed).r;
      float beam = exp(-rho * rho / (w * w)) * pow(max(1.0 - h / uJetReach, 0.0), 1.3) * (0.35 + 1.5 * flow * flow);
      light += uJetColour * beam * uJet * (3.2 + 0.5 / (h + 0.05));
    }
    if (uBridge > 0.0 && uBallB.w > 0.0) {
      // The stream from the big one to the small one, curling as it falls.
      vec3 from = uBallB.xyz, to = uBallA.xyz;
      vec3 way = to - from;
      float span = max(length(way), 1e-4);
      float u = clamp(dot(p - from, way) / (span * span), 0.0, 1.0);
      vec3 mid = from + way * u + cross(uAxis, way) * (-0.17 * sin(u * 3.1416) * u);
      float w = mix(uBallB.w * 0.42, max(uBallA.w * 0.5, 0.009), sqrt(u));
      float d = length(p - mid) / w;
      float flow = texture(uNoise, vec3(u * 1.2 - uTime * 0.16, d * 0.12, 0.6) + uSeed).r;
      float gas = exp(-d * d) * (0.35 + flow * 1.3) * uBridge;
      light += mix(uBallColB, uBallColA, u * u * 0.6) * gas * 0.16 / w;
      stop += gas * 0.05 / w;
      // Thrown off sideways, winding out behind them.
      if (uBridge > 1.0) {
        float up = dot(p, uAxis);
        vec3 fl = p - uAxis * up;
        float rr = length(fl);
        float ang = atan(dot(fl, cross(uAxis, uSide)), dot(fl, uSide));
        float arm = 0.5 + 0.5 * cos(ang * 2.0 + rr * 34.0 - uPhase * 2.0);
        float s = exp(-up * up * 1300.0) * pow(arm, 3.0) * smoothstep(0.06, 0.12, rr) * smoothstep(0.42, 0.14, rr);
        light += uBallColB * s * (uBridge - 1.0) * 3.0;
      }
    }
    if (uCocoon > 0.0) {
      vec3 at = p * 0.42 + uSeed;
      float f = fbm(at + (texture(uNoise, at * 0.7).gba - 0.5) * 0.3);
      float gas = smoothstep(0.42, 0.72, f) * (1.0 - smoothstep(0.55, 1.0, r)) * smoothstep(0.1, 0.32, r);
      light += uCocoonColour * gas * uCocoon * (0.35 + 0.35 * uHot) ;
      stop += gas * 1.3 * min(uCocoon, 1.0);
    }
    if (uEcho > 0.0) {
      vec3 at = p * 0.55 + uSeed * 1.3;
      float f = ridge(at + (texture(uNoise, at * 0.6).gba - 0.5) * 0.5) + smoothstep(0.5, 0.75, fbm(at * 1.4)) * 0.8;
      float d = (r - uEcho) / 0.075;
      light += uEchoColour * f * exp(-d * d) * 2.2 * (1.0 - smoothstep(0.75, 1.0, r));
    }
    return vec4(light, stop);
  }

  vec4 face(vec3 eye, vec3 way, vec4 ball, vec3 colour, float spin, out float where) {
    where = 1e6;
    if (ball.w <= 0.0) return vec4(0.0);
    vec3 to = ball.xyz - eye;
    float along = dot(to, way);
    float miss = length(to - way * along);
    float soft = along * uPixel;
    if (along < 0.0 || miss > ball.w + soft) return vec4(0.0);
    float half_ = sqrt(max(ball.w * ball.w - miss * miss, 0.0));
    where = along - half_;
    vec3 n = (eye + way * where - ball.xyz) / ball.w;
    float mu = clamp(half_ / ball.w, 0.0, 1.0);
    float c = cos(spin), s = sin(spin);
    vec3 m = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
    float cells = fbm(m * 0.42 + uSeed + uTime * 0.004) - 0.5;
    float fine = texture(uNoise, m * 1.9 + uTime * 0.012).r - 0.5;
    vec3 light = colour * (0.38 + 0.62 * mu) * (1.0 + uGranules * (cells * 2.6 + fine * 0.5));
    return vec4(max(light, 0.0), 1.0 - smoothstep(ball.w - soft, ball.w + soft, miss));
  }

  // Flat things lie in the plane the stars circle in, and are met just once.
  vec3 flatLight(vec3 p) {
    vec3 light = vec3(0.0);
    if (uDisc > 0.0) {
      vec3 d = p - uBallA.xyz;
      float r = length(d) / 0.1;
      if (r < 1.0) {
        float ang = atan(dot(d, cross(uAxis, uSide)), dot(d, uSide));
        float turn = ang - uTime * 1.4 / (0.12 + r * sqrt(r));
        float streak = texture(uNoise, vec3(cos(turn), sin(turn), r * 5.0) * 0.16 + uSeed).r;
        float glow = smoothstep(1.0, 0.75, r) * smoothstep(0.12, 0.2, r) * (0.4 + 1.6 * streak * streak);
        light += mix(vec3(1.0, 0.45, 0.2), vec3(0.75, 0.85, 1.2), smoothstep(0.75, 0.15, r)) * glow * uDisc * (0.5 + 0.35 / (r + 0.12));
      }
    }
    if (uRipple > 0.0) {
      float r = length(p);
      float ang = atan(dot(p, cross(uAxis, uSide)), dot(p, uSide));
      float wave = cos(ang * 2.0 + r * 44.0 - uPhase * 2.0);
      light += vec3(0.22, 0.4, 0.75) * pow(0.5 + 0.5 * wave, 6.0) * uRipple * 0.1 * smoothstep(0.03, 0.12, r) * (1.0 - smoothstep(0.45, 1.0, r)) / (r * 2.4 + 0.25);
    }
    return light;
  }

  // The three rings of 1987A: one round the waist, one above, one below.
  vec3 ringLight(vec3 p, float size, float big) {
    vec3 d = p - uAxis * dot(p, uAxis) - uSide * (big * 0.035);
    float r = length(d);
    float ang = atan(dot(d, cross(uAxis, uSide)), dot(d, uSide));
    float bead = texture(uNoise, vec3(cos(ang), sin(ang), big) * 0.62 + uSeed).r;
    float wide = mix(0.017, 0.011, big);
    float line = exp(-pow((r - size) / wide, 2.0)) + 0.25 * exp(-pow((r - size) / (wide * 3.2), 2.0));
    float hit = max(uRings - 1.0, 0.0) * (1.0 - big);
    vec3 colour = mix(vec3(1.0, 0.36, 0.22), vec3(1.0, 0.74, 0.66), min(hit, 1.0));
    return colour * line * (min(uRings, 1.0) * mix(0.85, 0.3, big) * (0.6 + bead * 0.7) + hit * pow(smoothstep(0.4, 0.75, bead), 1.5) * 5.0);
  }

  void main() {
    #include <logdepthbuf_fragment>
    vec3 way = normalize(vLocal - uCamera);
    float b = dot(uCamera, way);
    float c2 = dot(uCamera, uCamera);
    float tA, tB;
    vec4 a = face(uCamera, way, uBallA, uBallColA, uTime * 0.02, tA);
    vec4 z = face(uCamera, way, uBallB, uBallColB, uPhase, tB);

    // Flat things first, held until the march has come to them.
    float down = dot(way, uAxis);
    float tFlat[3];
    vec3 lFlat[3];
    for (int i = 0; i < 3; i++) { tFlat[i] = -1.0; lFlat[i] = vec3(0.0); }
    if (abs(down) > 1e-4) {
      tFlat[0] = -dot(uCamera, uAxis) / down;
      if (tFlat[0] > 0.0) lFlat[0] = flatLight(uCamera + way * tFlat[0]) + (uRings > 0.0 ? ringLight(uCamera + way * tFlat[0], 0.4, 0.0) : vec3(0.0));
      if (uRings > 0.0) {
        tFlat[1] = (0.42 - dot(uCamera, uAxis)) / down;
        if (tFlat[1] > 0.0) lFlat[1] = ringLight(uCamera + way * tFlat[1], 0.72, 1.0);
        tFlat[2] = (-0.42 - dot(uCamera, uAxis)) / down;
        if (tFlat[2] > 0.0) lFlat[2] = ringLight(uCamera + way * tFlat[2], 0.72, 1.0);
      }
    }

    vec3 sum = vec3(0.0);
    float through = 1.0;
    float t0 = 0.0, t1 = 0.0;
    float inside = b * b - c2 + uReach * uReach;
    if (inside > 0.0) { t0 = max(-b - sqrt(inside), 0.0); t1 = max(-b + sqrt(inside), 0.0); }
    float dt = (t1 - t0) / uSteps;
    float t = t0 + dt * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float before = 0.0;
    bool doneA = false, doneB = false;
    for (int i = 0; i < 72; i++) {
      bool last = float(i) >= uSteps || dt <= 0.0;
      float now = last ? 1e5 : t;
      for (int k = 0; k < 3; k++) if (tFlat[k] > before && tFlat[k] <= now) {
        // Nothing flat shows through a star that is in front of it.
        float seen = 1.0;
        if (tFlat[k] > tA) seen *= 1.0 - a.a;
        if (tFlat[k] > tB) seen *= 1.0 - z.a;
        sum += lFlat[k] * through * seen;
      }
      if (!doneA && tA <= now) { sum += a.rgb * a.a * through; through *= 1.0 - a.a; doneA = true; }
      if (!doneB && tB <= now) { sum += z.rgb * z.a * through; through *= 1.0 - z.a; doneB = true; }
      if (last || through < 0.01) break;
      vec4 s = debris(uCamera + way * t);
      float pass = exp(-s.a * dt);
      sum += s.rgb * through * (s.a > 1e-3 ? (1.0 - pass) / s.a : dt);
      through *= pass;
      before = now;
      t += dt;
    }
    if (uPulsar > 0.0) {
      // The neutron star left behind, and the glow it stirs up round it.
      float miss = length(uCamera - way * b);
      float beat = 0.72 + 0.28 * sin(uTime * 9.0);
      sum += (vec3(0.6, 0.78, 1.3) * 0.0009 / (miss * miss + 0.00012) * 0.12 * beat + vec3(0.25, 0.4, 0.8) * exp(-miss * miss * 160.0) * 0.5) * uPulsar;
    }
    gl_FragColor = vec4(sum, 1.0 - through);
  }
`;

const FLASH_FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vLocal;
  uniform vec3 uColour;
  uniform float uFlash, uTurn;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 p = vLocal.xy * 2.0;
    float r = length(p);
    float ang = atan(p.y, p.x) + uTurn;
    float fade = smoothstep(1.0, 0.25, r);
    float glow = 0.012 / (r * r + 0.0022) + 0.09 / (r + 0.12);
    float spikes = pow(abs(cos(ang * 2.0 + 0.35)), 260.0) * 0.16 / (r + 0.05) + pow(abs(cos(ang * 3.0 + 1.1)), 180.0) * 0.05 / (r + 0.06);
    gl_FragColor = vec4(uColour * (glow + spikes) * fade * fade * uFlash, 1.0);
  }
`;

/** A colour at a temperature, brighter for being hotter but not by its true million. */
function heatColour(teff, gain, out) {
  const [r, g, b] = starColour(Math.min(teff, 38000));
  const k = gain * (0.55 + 0.45 * Math.min(1.8, (teff / 6000) ** 0.7));
  // The table is nearly white all through; its hues are pressed, the cool ones most.
  const press = 1.5 + Math.max(0, 6500 - teff) / 1300;
  return out.set(r ** press * k, g ** press * k, b ** (press * 0.9) * k);
}

/** The one explosion or collision being watched, and the list of all there are. */
export class StarEvents {
  /** @param {(host: string) => {position: Vector3, normal: Vector3, radiusKm: number}|null} hostOf a galaxy, by its catalogue name */
  constructor(hostOf) {
    this.items = new Map();
    for (const row of STAR_EVENTS) {
      const way = equatorialToVector(row.ra, row.dec);
      equatorialToEcliptic(way);
      const world = way.clone().multiplyScalar(row.distPc * PC_KM);
      const host = row.host && hostOf(row.host);
      let from = null;
      if (host) {
        // Out where its galaxy's disc is along that line, not just at its distance.
        const facing = way.dot(host.normal);
        const at = Math.abs(facing) > 0.15 ? host.position.dot(host.normal) / facing : -1;
        world.copy(way).multiplyScalar(at);
        if (at < 0 || world.distanceTo(host.position) > host.radiusKm) world.copy(way).multiplyScalar(host.position.length());
      }
      // Come at it with its galaxy behind it, seen from over the disc.
      if (host) {
        // Lifted off the disc a little, so the galaxy lies spread out below.
        world.addScaledVector(host.normal, facingUs(host, way) * host.radiusKm * 0.3);
        from = world.clone().sub(host.position).normalize().addScaledVector(host.normal, facingUs(host, way) * 0.18).normalize();
      }
      this.items.set(`ev:${row.key}`, { key: `ev:${row.key}`, row, kind: EVENT_KINDS[row.kind], world, from });
    }
    this.group = new Group();
    this.group.name = 'star-events';
    this.group.visible = false;
    this.active = null;
    this.time = 0;
    this.playing = true;
    this.phase = 0;
    this.stage = '';
    this.note = '';
  }

  get(key) { return this.items.get(key) ?? null; }

  build() {
    if (this.material) return;
    const v = () => ({ value: new Vector3() });
    const n = (value = 0) => ({ value });
    this.material = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: BackSide, transparent: true, depthWrite: false,
      blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      uniforms: {
        uNoise: { value: noiseTexture() }, uCamera: v(), uTime: n(), uReach: n(1), uSteps: n(56), uPixel: n(0.001),
        uSeed: v(), uAxis: v(), uSide: v(), uBallA: { value: new Vector4() }, uBallB: { value: new Vector4() }, uBallColA: v(), uBallColB: v(), uGranules: n(),
        uGrow: n(), uCore: n(), uGas: n(), uThick: n(), uRim: n(), uHot: n(), uClear: n(), uHeat: v(), uOuter: v(), uMiddle: v(), uInner: v(), uRimColour: v(),
        uClump: n(), uFingers: n(), uRays: n(), uWaist: n(), uHollow: n(), uLumps: n(1), uJet: n(), uJetReach: n(), uJetColour: v(),
        uBridge: n(), uDisc: n(), uRings: n(), uRipple: n(), uCocoon: n(), uEcho: n(), uPulsar: n(), uPhase: n(), uCocoonColour: v(), uEchoColour: v(),
      },
    });
    this.mesh = new Mesh(new IcosahedronGeometry(1.03, 5), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.flash = new Mesh(new PlaneGeometry(1, 1), new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FLASH_FRAGMENT, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uColour: v(), uFlash: n(), uTurn: n() },
    }));
    this.flash.frustumCulled = false;
    this.flash.renderOrder = 8;
    this.flash.scale.setScalar(5);
    this.group.add(this.mesh, this.flash);
    this.group.scale.setScalar(EVENT_KM);
  }

  /** Raises the curtain on one, from the start; `null` closes it. */
  show(key) {
    const item = this.get(key);
    if (item === this.active) return;
    this.active = item;
    this.group.visible = Boolean(item);
    if (!item) return;
    this.build();
    this.replay();
    const u = this.material.uniforms;
    const { looks } = item.kind;
    const turn = item.row.turn ?? 0;
    const seed = hashName(item.row.key);
    u.uSeed.value.set((seed % 997) / 124, ((seed >>> 8) % 991) / 124, ((seed >>> 16) % 983) / 124);
    // Tipped towards us by a third or so, the way 1987A's rings are.
    const way = item.world.clone().normalize();
    const across = new Vector3(0, 1, 0).cross(way).normalize();
    const over = way.clone().cross(across);
    u.uAxis.value.copy(way).multiplyScalar(-0.6).addScaledVector(across, 0.8 * Math.sin(turn + 0.5)).addScaledVector(over, 0.8 * Math.cos(turn + 0.5)).normalize();
    u.uSide.value.crossVectors(u.uAxis.value, way).normalize();
    this.flash.material.uniforms.uTurn.value = (seed % 628) / 100;
    for (const [name, value] of [['uOuter', looks.outer], ['uMiddle', looks.middle], ['uInner', looks.inner], ['uRimColour', looks.rimColour],
      ['uJetColour', looks.jetColour ?? [0.6, 0.7, 1.2]], ['uCocoonColour', looks.cocoonColour ?? [0.5, 0.6, 0.9]], ['uEchoColour', looks.echoColour ?? [0.8, 0.5, 0.4]]]) u[name].value.fromArray(value);
    for (const [name, key] of [['uClump', 'clump'], ['uFingers', 'fingers'], ['uRays', 'rays'], ['uWaist', 'waist'], ['uHollow', 'hollow'], ['uLumps', 'lumps'], ['uGranules', 'granules']]) u[name].value = looks[key];
  }

  replay() { this.time = 0; this.phase = 0; this.playing = true; }
  seek(fraction) { this.time = fraction * this.length; }
  get length() { return this.active ? lengthOf(this.active.kind) : 1; }
  get progress() { return Math.min(1, this.time / this.length); }

  /** @param {object} o cameraLocal is the camera from the middle of the event, km. */
  update({ dt, cameraLocal, cameraQuaternion, pixelsPerRadian, steps = 56 }) {
    const item = this.active;
    if (!item) return;
    if (this.playing) this.time = Math.min(this.length, this.time + dt);
    const { pose, stage, note } = poseAt(item.kind, this.time);
    this.stage = stage;
    this.note = note;
    const { looks } = item.kind;
    const u = this.material.uniforms;
    // The gas goes on stirring after the showing has run its course.
    this.clock = ((this.clock ?? 0) + dt) % 4000;
    if (pose.b > 0 && pose.sep > 0) this.phase += dt * Math.min(26, 0.16 / Math.max(pose.sep, 0.02) ** 1.5) * (this.playing ? 1 : 0.4);
    u.uTime.value = this.clock;
    u.uPhase.value = this.phase % (Math.PI * 200);
    u.uCamera.value.copy(cameraLocal).divideScalar(EVENT_KM);
    u.uPixel.value = 0.8 / pixelsPerRadian;
    const side = u.uSide.value;
    const other = _v.crossVectors(u.uAxis.value, side);
    const spot = _w.copy(side).multiplyScalar(Math.cos(this.phase)).addScaledVector(other, Math.sin(this.phase));
    // Each circles the point between them, the bigger one less.
    const share = pose.b > 0 ? pose.b / (pose.a + pose.b + 1e-6) : 0;
    const lead = looks.disc === 0 || pose.b > pose.a ? 0.72 : share;
    u.uBallA.value.set(spot.x * pose.sep * lead, spot.y * pose.sep * lead, spot.z * pose.sep * lead, pose.a < 0.004 ? 0 : pose.a);
    u.uBallB.value.set(-spot.x * pose.sep * (1 - lead), -spot.y * pose.sep * (1 - lead), -spot.z * pose.sep * (1 - lead), pose.b < 0.004 ? 0 : pose.b);
    heatColour(pose.tempA, 0.75, u.uBallColA.value);
    heatColour(looks.starB ?? 5000, 0.7, u.uBallColB.value);
    for (const [name, key] of UNIFORM_OF) u[name].value = pose[key];
    u.uHot.value = pose.heat;
    u.uClear.value = Math.min(1, Math.max(0, 1.15 - pose.thick * 1.7));
    heatColour(pose.temp, pose.heat * 0.32, u.uHeat.value);
    u.uJetReach.value = pose.jetReach;
    // Only as far out as there is anything to march through.
    u.uReach.value = pose.jet > 0 || pose.cocoon > 0 || pose.echo > 0 ? 1
      : Math.min(1.02, Math.max(pose.grow * 1.15, pose.bridge > 1 ? 0.44 : pose.bridge > 0 ? pose.sep + pose.b : 0, 0.02));
    u.uSteps.value = steps;
    const f = this.flash.material.uniforms;
    // Whiter than the thing itself: it is the glare in the eye, not its light.
    heatColour(pose.temp, 1, f.uColour.value).lerp(_w.setScalar(f.uColour.value.y), 0.45);
    f.uFlash.value = pose.flash * 0.2;
    this.flash.visible = pose.flash > 0.004;
    this.flash.quaternion.copy(cameraQuaternion);
  }
}
const UNIFORM_OF = [
  ['uGrow', 'grow'], ['uCore', 'core'], ['uGas', 'gas'], ['uThick', 'thick'], ['uRim', 'rim'], ['uJet', 'jet'], ['uBridge', 'bridge'],
  ['uDisc', 'disc'], ['uRings', 'rings'], ['uRipple', 'ripple'], ['uCocoon', 'cocoon'], ['uEcho', 'echo'], ['uPulsar', 'pulsar'],
];
/** The side of a galaxy's disc that is towards the Sun, as a factor of its pole. */
const facingUs = (host, way) => (host.normal.dot(way) > 0 ? -1 : 1);
const _v = new Vector3();
const _w = new Vector3();
