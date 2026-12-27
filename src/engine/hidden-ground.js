import {
  Color, FloatType, Mesh, NearestFilter, RedFormat, Scene, ShaderMaterial, Vector2, WebGLRenderTarget,
} from 'three';

/**
 * Which ground is behind other ground, worked out before any of it is shaded.
 *
 * The surface writes its own depth, because the depth buffer is logarithmic, and
 * a shader that does that cannot be skipped by the GPU's depth test. Standing on
 * hilly land every pixel was shaded two or three times over and all but one
 * thrown away. So the same mesh is drawn first with a shader that only records
 * how near it is, and the real one stops at once wherever something nearer was
 * recorded.
 */

export const HIDDEN_GROUND_GLSL = /* glsl */ `
  uniform sampler2D uNearest;
  uniform float uNearestOn;

  // Holds one over the distance, so that nothing there reads as endlessly far.
  bool hiddenGround(vec3 rel) {
    if (uNearestOn < 0.5) return false;
    ivec2 at = ivec2(gl_FragCoord.xy);
    ivec2 last = textureSize(uNearest, 0) - 1;
    // The farthest of the pixel and its neighbours: along a ridge line the ground
    // behind still shows through part of the pixel.
    float far = texelFetch(uNearest, at, 0).r;
    far = min(far, texelFetch(uNearest, min(at + ivec2(1, 0), last), 0).r);
    far = min(far, texelFetch(uNearest, max(at - ivec2(1, 0), ivec2(0)), 0).r);
    far = min(far, texelFetch(uNearest, min(at + ivec2(0, 1), last), 0).r);
    far = min(far, texelFetch(uNearest, max(at - ivec2(0, 1), ivec2(0)), 0).r);
    return 1.0 / length(rel) < far * 0.998;
  }
`;

const NEAREST_FRAGMENT = /* glsl */ `
  precision highp float;
  #include <common>
  #include <logdepthbuf_pars_fragment>
  varying vec3 vRel;
  void main() {
    #include <logdepthbuf_fragment>
    gl_FragColor = vec4(1.0 / max(length(vRel), 1e-9), 0.0, 0.0, 1.0);
  }
`;

export class HiddenGround {
  /** The uniforms are the surface's own, so both draws put every point in the same place. */
  constructor({ geometry, uniforms, vertexShader }) {
    this.uniforms = { uNearest: { value: null }, uNearestOn: { value: 0 } };
    Object.assign(uniforms, this.uniforms);
    this.geometry = geometry;
    this.source = { uniforms, vertexShader };
    this.size = new Vector2();
    this.colour = new Color();
    this.target = null;
  }

  _build(renderer) {
    if (this.target !== null) return this.target;
    if (!renderer.extensions.has('EXT_color_buffer_float')) {
      this.target = false;
      return false;
    }
    this.target = new WebGLRenderTarget(1, 1, {
      format: RedFormat, type: FloatType,
      minFilter: NearestFilter, magFilter: NearestFilter,
      depthBuffer: true, stencilBuffer: false, generateMipmaps: false,
    });
    this.uniforms.uNearest.value = this.target.texture;
    this.material = new ShaderMaterial({ ...this.source, fragmentShader: NEAREST_FRAGMENT });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.matrixWorldAutoUpdate = false;
    this.scene = new Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh);
    return this.target;
  }

  /** Called just before the surface is drawn, with everything it reads already set. */
  update(renderer, camera, matrixWorld, wanted) {
    if (!wanted || !this._build(renderer)) {
      this.uniforms.uNearestOn.value = 0;
      return;
    }
    const previous = renderer.getRenderTarget();
    if (previous) this.size.set(previous.width, previous.height);
    else renderer.getDrawingBufferSize(this.size);
    if (this.target.width !== this.size.x || this.target.height !== this.size.y) {
      this.target.setSize(this.size.x, this.size.y);
    }
    this.mesh.matrixWorld.copy(matrixWorld);

    const autoClear = renderer.autoClear;
    const alpha = renderer.getClearAlpha();
    const colour = renderer.getClearColor(this.colour);
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, false);
    renderer.render(this.scene, camera);
    renderer.setClearColor(colour, alpha);
    renderer.setRenderTarget(previous);
    renderer.autoClear = autoClear;
    this.uniforms.uNearestOn.value = 1;
  }

  dispose() {
    this.target?.dispose?.();
    this.material?.dispose();
  }
}
