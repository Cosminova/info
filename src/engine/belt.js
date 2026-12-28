import { AdditiveBlending, BufferAttribute, BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, Points, ShaderMaterial, Vector3 } from 'three';
import { AU_KM } from './minor-orbit.js';

/**
 * The asteroid belt, Jupiter's trojans and the Kuiper Belt, as they are.
 *
 * Nineteen thousand catalogued bodies, each on its own orbit. Their orbits are
 * solved on the graphics card, so they keep moving at any speed for free.
 */

const VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute vec4 shape;       // a, e, i, node
  attribute vec4 place;       // argument, mean anomaly, H, kind
  uniform float uDays;
  uniform vec3 uCameraAu;
  uniform float uRatio;
  uniform float uGain;
  varying vec3 vColour;
  void main() {
    float a = shape.x, e = shape.y;
    float turns = uDays * 0.0027379093 / (a * sqrt(a));
    float M = place.y + 6.28318530718 * fract(turns);
    float E = M + e * sin(M);
    for (int k = 0; k < 5; k++) E -= (E - e * sin(E) - M) / (1.0 - e * cos(E));
    vec2 p = a * vec2(cos(E) - e, sqrt(1.0 - e * e) * sin(E));
    float cw = cos(place.x), sw = sin(place.x), cn = cos(shape.w), sn = sin(shape.w), ci = cos(shape.z), si = sin(shape.z);
    vec2 q = vec2(p.x * cw - p.y * sw, p.x * sw + p.y * cw);
    vec3 at = vec3(q.x * cn - q.y * ci * sn, q.y * si, -(q.x * sn + q.y * ci * cn));
    vec3 rel = at - uCameraAu;
    float r = length(at), d = max(length(rel), 1e-4);
    float seen = place.z + 5.0 * log(r * d) / 2.302585;
    // Far fainter than an eye would catch, or there would be nothing to see.
    float light = clamp((27.0 - seen) / 13.0, 0.0, 1.0);
    light = light * light * 0.5 * uGain;
    vColour = (place.w > 1.5 ? vec3(0.72, 0.82, 1.0) : place.w > 0.5 ? vec3(0.86, 0.72, 0.6) : vec3(1.0, 0.87, 0.7)) * light;
    vec4 mv = viewMatrix * vec4(rel * ${AU_KM.toFixed(1)}, 0.0);
    mv.w = 1.0;
    gl_Position = light < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
    gl_PointSize = (1.5 + 1.6 * light) * uRatio;
    #include <logdepthbuf_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColour;
  void main() {
    #include <logdepthbuf_fragment>
    float r = length(gl_PointCoord * 2.0 - 1.0);
    if (r > 1.0) discard;
    gl_FragColor = vec4(vColour * exp(-r * r * 2.2), 1.0);
  }
`;

export async function loadBelt(url = 'data/belt.bin') {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`belt: ${response.status}`);
  const buffer = new InterleavedBuffer(new Float32Array(await response.arrayBuffer()), 8);
  const geometry = new BufferGeometry();
  geometry.setAttribute('shape', new InterleavedBufferAttribute(buffer, 4, 0));
  geometry.setAttribute('place', new InterleavedBufferAttribute(buffer, 4, 4));
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(buffer.count * 3), 3));
  const material = new ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uDays: { value: 0 }, uCameraAu: { value: new Vector3() }, uRatio: { value: 1 }, uGain: { value: 1 } },
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  points.name = 'belts';
  return {
    object: points,
    update({ jd, camera, ratio, clear, show }) {
      const au = camera.length() / AU_KM;
      // From among them the sky is nearly empty of asteroids, as it is in life;
      // the belt is a thing to be seen from outside.
      const outside = Math.min(1, Math.max(0.12, (au - 3.5) / 5));
      const gain = clear * outside * Math.min(1, Math.max(0, (1500 - au) / 900));
      points.visible = show && gain > 0.01;
      if (!points.visible) return;
      material.uniforms.uDays.value = jd - 2451545;
      material.uniforms.uCameraAu.value.copy(camera).divideScalar(AU_KM);
      material.uniforms.uRatio.value = ratio;
      material.uniforms.uGain.value = gain;
    },
  };
}
