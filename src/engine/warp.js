import {
  AdditiveBlending,
  BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import { MAG_TO_LOG2_FLUX } from './deep-field.js';

/**
 * Stars drawn out into lines when the camera outruns light.
 *
 * Nothing here is painted on: each line is the path one real star takes across
 * the view while the shutter is open, so a near star streaks far and a distant
 * one hardly moves, and every line runs from the point being flown to. A thin
 * scatter of motes close to the camera is added, because between the planets
 * the real stars are too far off to move at all.
 */

const LIGHT_KMS = 299792.458;
/** How long the shutter stays open, seconds. */
const SHUTTER = 0.075;
const MOTES = 700;

/** 0 below the speed of light, 1 from about a hundred thousand times it. */
export function warpStrength(speedKms) {
  const over = Math.log10(Math.max(speedKms, 1) / LIGHT_KMS);
  const x = Math.min(1, Math.max(0, over / 5));
  return x * (2 - x);
}

const HEAD = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec2 corner;
  uniform vec2 uViewport;
  uniform float uPixelRatio;
  uniform float uStrength;
  varying vec3 vColour;
  varying vec2 vAt;

  // Lays a quad between two points of view space; returns its length in pixels.
  float layLine(vec3 head, vec3 tail, float widthPx, float longest) {
    vAt = corner;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    float front = -1e-4 * max(length(head), 1e-6);
    if (head.z > front) return 0.0;
    if (tail.z > front) tail = mix(head, tail, clamp((front - head.z) / (tail.z - head.z), 0.0, 1.0));
    vec4 a = projectionMatrix * vec4(head, 1.0);
    vec4 b = projectionMatrix * vec4(tail, 1.0);
    vec2 pa = a.xy / a.w * uViewport * 0.5;
    vec2 pb = b.xy / b.w * uViewport * 0.5;
    vec2 along = pb - pa;
    float len = length(along);
    if (len < 1.5) return 0.0;
    along /= len;
    if (len > longest) pb = pa + along * longest;
    len = min(len, longest);
    vec2 at = mix(pa, pb, corner.x) + vec2(-along.y, along.x) * corner.y * widthPx * uPixelRatio * 0.5;
    gl_Position = vec4(at / (uViewport * 0.5) * a.w, a.z, a.w);
    return len / uPixelRatio;
  }
`;

const STAR_LINES = /* glsl */ `
  attribute vec3 iPosition;
  attribute float iMag;
  attribute vec3 iColour;
  uniform vec3 uTrail;
  uniform float limitMagnitude;
  uniform float exposure;
  uniform float hdrKnee;
  uniform float gain;
  uniform float hideInsideKm;
  ${HEAD}
  void main() {
    vColour = vec3(0.0);
    vAt = corner;
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    float dist = length(iPosition);
    float rel = limitMagnitude - (iMag + 5.0 * log(max(dist / 3.085677581e13, 1e-8)) / log(10.0) - 5.0);
    if (dist < hideInsideKm || rel < -0.6) return;
    float light = exp2(rel * ${MAG_TO_LOG2_FLUX}) * exposure;
    light = light / (1.0 + light / hdrKnee) * smoothstep(-0.6, 0.6, rel);
    vec3 head = (viewMatrix * vec4(iPosition, 0.0)).xyz;
    vec3 tail = (viewMatrix * vec4(iPosition + uTrail, 0.0)).xyz;
    float len = layLine(head, tail, clamp(1.1 + 0.22 * log2(1.0 + light), 1.1, 3.2), uViewport.y * 0.42);
    // The same light laid along a line: dimmer the longer it is, but never gone.
    vColour = iColour * (0.35 + light * gain * 2.2 / (1.0 + len * 0.012)) * uStrength * smoothstep(1.5, 7.0, len) * step(1e-5, gain);
    #include <logdepthbuf_vertex>
  }
`;

const MOTE_LINES = /* glsl */ `
  attribute vec3 iPosition;
  uniform vec3 uTrail;
  uniform vec3 uOffset;
  uniform float uClear;
  ${HEAD}
  void main() {
    vec3 at = fract(iPosition - uOffset) - 0.5;
    vec3 head = (viewMatrix * vec4(at, 0.0)).xyz;
    vec3 tail = (viewMatrix * vec4(at + uTrail, 0.0)).xyz;
    float len = layLine(head, tail, 1.0 + fract(iPosition.x * 71.0) * 0.8, uViewport.y * 0.3);
    float r = length(at);
    float shade = 0.25 + 0.75 * fract(iPosition.y * 93.0);
    vColour = mix(vec3(0.62, 0.76, 1.0), vec3(1.0, 0.95, 0.88), fract(iPosition.z * 57.0))
      * shade * smoothstep(0.5, 0.3, r) * smoothstep(0.03, 0.12, r) * uStrength * uClear * step(1.5, len);
    // At the far end of the depth range, so any world in the way covers it.
    gl_Position *= 1e20;
    #include <logdepthbuf_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColour;
  varying vec2 vAt;
  void main() {
    float along = 1.0 - clamp(vAt.x, 0.0, 1.0);
    float light = along * along * (3.0 - 2.0 * along) * exp(-vAt.y * vAt.y * 2.6) * smoothstep(1.0, 0.94, along);
    gl_FragColor = vec4(vColour * light, 1.0);
    #include <logdepthbuf_fragment>
  }
`;

function ribbon() {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('corner', new BufferAttribute(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), 2));
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.computeBoundingSphere = () => {};
  geometry.instanceCount = 0;
  return geometry;
}

/** The numbers a star layer already holds, read once per star instead of once per point. */
function perStar(source) {
  const attribute = new InstancedBufferAttribute(source.array, source.itemSize).setUsage(35048);
  return { source, attribute, version: -1 };
}

export class Warp {
  /** @param layers each `{ points, material }`: camera-relative star points and the uniforms they are lit by. */
  constructor(layers) {
    this.group = new Group();
    this.shared = {
      uTrail: { value: new Vector3() },
      uViewport: { value: new Vector2(1, 1) },
      uPixelRatio: { value: 1 },
      uStrength: { value: 0 },
    };
    this.strength = 0;
    this.velocity = new Vector3();
    this.last = null;
    this.layers = layers.map(({ points, material }) => {
      const from = points.geometry.attributes;
      const geometry = ribbon();
      const parts = [perStar(from.position), perStar(from.absMag), perStar(from.starColor)];
      ['iPosition', 'iMag', 'iColour'].forEach((name, i) => geometry.setAttribute(name, parts[i].attribute));
      const u = material.uniforms;
      const mesh = this.add(geometry, STAR_LINES, {
        limitMagnitude: u.limitMagnitude, exposure: u.exposure, hdrKnee: u.hdrKnee, gain: u.gain, hideInsideKm: u.hideInsideKm,
      });
      return { points, mesh, parts };
    });

    const seeds = new Float32Array(MOTES * 3);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const geometry = ribbon();
    geometry.setAttribute('iPosition', new InstancedBufferAttribute(seeds, 3));
    geometry.instanceCount = MOTES;
    this.offset = new Vector3();
    this.moteTrail = new Vector3();
    this.clear = { value: 1 };
    this.motes = this.add(geometry, MOTE_LINES, { uTrail: { value: this.moteTrail }, uOffset: { value: this.offset }, uClear: this.clear });
  }

  add(geometry, vertexShader, uniforms) {
    const mesh = new Mesh(geometry, new ShaderMaterial({
      uniforms: { ...this.shared, ...uniforms },
      vertexShader,
      fragmentShader: FRAGMENT,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }));
    mesh.material.side = 2;
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    mesh.visible = false;
    this.group.add(mesh);
    return mesh;
  }

  /**
   * @param camera world position, km
   * @param travelling whether the camera is moving itself, and not only being
   *   carried by a world on a fast clock
   * @param clear 0-1, how much of the night sky shows
   */
  update({ camera, dt, travelling, clear, width, height, pixelRatio, enabled = true }) {
    const moved = this.last ? this.velocity.clone().copy(camera).sub(this.last) : null;
    this.last = (this.last ?? new Vector3()).copy(camera);
    if (moved && dt > 0) moved.divideScalar(dt);
    const target = enabled && travelling && moved ? warpStrength(moved.length()) : 0;
    if (moved && target > 0) this.velocity.lerp(moved, 1 - Math.exp(-dt * 14));
    this.strength += (target - this.strength) * (1 - Math.exp(-dt * (target > this.strength ? 3 : 6)));
    const on = this.strength > 0.004 && clear > 0.02;
    this.motes.visible = on;
    for (const layer of this.layers) layer.mesh.visible = on && layer.points.visible;
    if (!on) return;

    this.shared.uStrength.value = this.strength;
    this.shared.uViewport.value.set(width, height);
    this.shared.uPixelRatio.value = pixelRatio;
    this.clear.value = 0.8 * clear;
    this.shared.uTrail.value.copy(this.velocity).multiplyScalar(SHUTTER);

    // The motes keep their own pace: a box of them passes every second or so
    // however many parsecs that was.
    const pace = 0.25 + 1.1 * this.strength;
    this.moteTrail.copy(this.velocity).normalize();
    this.offset.addScaledVector(this.moteTrail, pace * dt);
    for (const axis of ['x', 'y', 'z']) this.offset[axis] -= Math.floor(this.offset[axis]);
    this.moteTrail.multiplyScalar(pace * 0.085);

    for (const { mesh, points, parts } of this.layers) {
      if (!mesh.visible) continue;
      const { start, count } = points.geometry.drawRange;
      mesh.geometry.instanceCount = Math.min(parts[0].source.count, start + count);
      for (const part of parts) {
        if (part.version === part.source.version) continue;
        part.version = part.source.version;
        part.attribute.needsUpdate = true;
      }
    }
  }
}
