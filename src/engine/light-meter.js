import { NoBlending, ShaderMaterial, WebGLRenderTarget } from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

/**
 * How bright the picture is, measured off the picture.
 *
 * What the ground gives back depends on its rock, its slope and the height of
 * the sun, and no rule for the exposure holds for all of them: noon on the
 * lunar highlands is several times brighter than on the plains. So a few times
 * a second the scene is shrunk to a handful of points and read back without
 * waiting, and `bright` is the level only the brightest sixth of them pass.
 */
const WIDE = 24;
const HIGH = 16;
const EVERY_MS = 220;
const SHARE = 0.84;

export class LightMeter extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    this.bright = null;
    this.busy = false;
    this.last = 0;
    this.target = new WebGLRenderTarget(WIDE, HIGH, { depthBuffer: false });
    this.pixels = new Uint8Array(WIDE * HIGH * 4);
    this.quad = new FullScreenQuad(new ShaderMaterial({
      uniforms: { tDiffuse: { value: null } },
      depthTest: false, depthWrite: false, blending: NoBlending,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        varying vec2 vUv;
        void main() {
          float sum = 0.0;
          for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
            vec2 at = vUv + (vec2(float(x), float(y)) - 1.0) / (3.0 * vec2(${WIDE}.0, ${HIGH}.0));
            float l = dot(max(texture2D(tDiffuse, at).rgb, vec3(0.0)), vec3(0.2126, 0.7152, 0.0722));
            sum += l / (1.0 + l);
          }
          gl_FragColor = vec4(vec3(sum / 9.0), 1.0);
        }`,
    }));
  }

  render(renderer, _write, read) {
    const now = performance.now();
    if (this.busy || now - this.last < EVERY_MS) return;
    this.last = now;
    this.busy = true;
    this.quad.material.uniforms.tDiffuse.value = read.texture;
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    const reading = renderer.readRenderTargetPixelsAsync(this.target, 0, 0, WIDE, HIGH, this.pixels);
    // Left bound until the answer comes, it would fail every readback before then.
    const gl = renderer.getContext();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    reading.then(() => {
      const levels = Array.from({ length: WIDE * HIGH }, (_, i) => this.pixels[i * 4]).sort((a, b) => a - b);
      const level = Math.min(levels[Math.floor(levels.length * SHARE)] / 255, 0.98);
      this.bright = level / (1 - level);
    }).catch((error) => console.warn('light meter', error)).finally(() => { this.busy = false; });
  }
}
