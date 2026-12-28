import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  ShaderMaterial,
} from 'three';

/**
 * Solar-system bodies too small to tessellate still have to be visible as
 * points of light — otherwise Saturn vanishes for the entire Earth-to-Saturn
 * cruise. These are camera-relative positions, one point per body.
 */

const MAX = 256;

const VERTEX = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_vertex>
  attribute float size;
  attribute float disc;
  attribute vec3 color;
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vPixels;
  varying float vCore;
  void main() {
    vColor = color;
    // No point of light in the middle of a world already seen as a disc.
    vCore = 1.0 - smoothstep(2.0, 6.0, disc);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(size * uPixelRatio, 1.5, 96.0);
    vPixels = gl_PointSize;
    #include <logdepthbuf_vertex>
  }
`;

const FRAGMENT = /* glsl */ `
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vColor;
  varying float vPixels;
  varying float vCore;
  uniform float uPixelRatio;
  uniform float uClear;
  void main() {
    #include <logdepthbuf_fragment>
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    // A hard bright point in a soft glow of its own colour: a world catching
    // the light, told from a star by its colour and its calm.
    float px = r * vPixels * 0.5 / uPixelRatio;
    float core = exp(-px * px * 0.55);
    float glow = exp(-r * r * 5.0) * 0.16 + 0.3 * mix(0.35, 1.0, vCore) / (1.0 + px * px * mix(0.02, 0.35, vCore));
    glow *= (1.0 - r) * (1.0 - r);
    vec3 light = vColor * glow + mix(vColor, vec3(dot(vColor, vec3(0.3333))), 0.35) * core * vCore;
    gl_FragColor = vec4(light * uClear, 1.0);
  }
`;

export function createDistantBodies() {
  const positions = new Float32Array(MAX * 3);
  const colors = new Float32Array(MAX * 3);
  const sizes = new Float32Array(MAX);
  const discs = new Float32Array(MAX);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.setAttribute('size', new BufferAttribute(sizes, 1));
  geometry.setAttribute('disc', new BufferAttribute(discs, 1));

  const material = new ShaderMaterial({
    uniforms: { uPixelRatio: { value: 1 }, uClear: { value: 1 } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });

  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 4;
  points.name = 'distant-bodies';

  let count = 0;

  return {
    object: points,
    begin() {
      count = 0;
    },
    add(rel, rgb, apparentPixels, albedo = 0.4) {
      if (count >= MAX) return;
      const i = count++;
      positions[i * 3] = rel.x;
      positions[i * 3 + 1] = rel.y;
      positions[i * 3 + 2] = rel.z;
      const boost = 0.55 + albedo;
      colors[i * 3] = rgb[0] * boost;
      colors[i * 3 + 1] = rgb[1] * boost;
      colors[i * 3 + 2] = rgb[2] * boost;
      discs[i] = 0;
      sizes[i] = Math.min(16, Math.max(1.6, apparentPixels * 2.8 + 1.1));
    },
    /**
     * A body drawn by the light it reflects rather than by its size: the
     * apparent magnitude of a sphere of this radius and albedo, lit by `flux`
     * (Earth's sunlight = 1), seen from `distanceKm`. A moon beside its planet
     * is a bright spark, and a far planet of the same size a faint one.
     *
     * `beacon` is the least it is shown at, 0-1, so the worlds of the system
     * being looked over can always be found; `fade` takes the point away as
     * the body itself grows big enough to see.
     */
    addReflected(rel, rgb, { radiusKm, distanceKm, flux, albedo = 0.3, limit = 10.5, beacon = 0, fade = 1, apparentPixels = 0, weight = 1 }) {
      if (count >= MAX) return;
      const reflected = Math.max(flux, 1e-12) * albedo * (radiusKm / Math.max(distanceKm, 1)) ** 2;
      const magnitude = -2.5 * Math.log10(Math.max(reflected, 1e-30)) - 26.74;
      const shown = Math.max(Math.min(1, Math.max(0, (limit - magnitude) / 4)), beacon) * fade;
      if (shown <= 0.01) return;
      const bright = weight * Math.max(Math.min(1, Math.max(0, (limit - 4 - magnitude) / 10)), beacon * 0.6);
      const i = count++;
      positions[i * 3] = rel.x;
      positions[i * 3 + 1] = rel.y;
      positions[i * 3 + 2] = rel.z;
      const gain = shown * (1.2 + 9 * bright);
      colors[i * 3] = rgb[0] * gain;
      colors[i * 3 + 1] = rgb[1] * gain;
      colors[i * 3 + 2] = rgb[2] * gain;
      discs[i] = apparentPixels;
      // Always wider than the disc it stands round.
      sizes[i] = Math.max(8 + 28 * bright, apparentPixels * 2.6);
    },
    /** @param clear 0-1, how much of the night sky shows through the air. */
    end(pixelRatio, clear = 1) {
      material.uniforms.uClear.value = clear;
      material.uniforms.uPixelRatio.value = pixelRatio;
      geometry.setDrawRange(0, count);
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
      geometry.attributes.size.needsUpdate = true;
      geometry.attributes.disc.needsUpdate = true;
      points.visible = count > 0;
    },
  };
}
