import {
  DepthStencilFormat,
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Matrix3,
  Matrix4,
  NearestFilter,
  Quaternion,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * A full picture out of frames that are each only part of one.
 *
 * Close to a world every pixel costs the same whatever is switched off, so the
 * way to a smooth frame is fewer pixels. Each frame is drawn at two thirds
 * size, nudged by a different fraction of a pixel, and laid over the ones
 * before it at the size of the screen: over a few frames every screen pixel
 * has been sampled from several places. That is also what smooths the edges, so
 * the scene no longer needs several samples a pixel, and what stops fine ground
 * shimmering as the camera moves.
 *
 * Last frame's picture is found by where each point of the ground was then,
 * worked out in the world's own turning frame. Anything that moved some other
 * way is caught by keeping old colour within the range of what is there now.
 */

/** Share of the output's width and height that is actually drawn. */
export const DRAW_SCALE = 2 / 3;
const JITTER_FRAMES = 16;

function halton(index, base) {
  let result = 0;
  let share = 1;
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    share /= base;
    result += share * (i % base);
  }
  return result;
}

const JITTER = Array.from({ length: JITTER_FRAMES }, (_, i) => [
  halton(i + 1, 2) - 0.5,
  halton(i + 1, 3) - 0.5,
]);

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const RESOLVE = /* glsl */ `
  precision highp float;
  precision highp sampler2D;
  uniform sampler2D tColour;
  uniform sampler2D tDepth;
  uniform sampler2D tHistory;
  uniform vec2 uLow;
  uniform vec2 uHigh;
  uniform vec2 uJitter;
  uniform vec2 uTan;
  uniform vec2 uTanBefore;
  uniform mat3 uTurn;
  uniform vec3 uShift;
  uniform mat3 uSkyTurn;
  uniform float uDepthLog;
  uniform float uReset;
  varying vec2 vUv;

  // Weighed by brightness, or one glint outvotes every other sample.
  vec3 squash(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
  vec3 unsquash(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 1e-4); }
  vec3 toYcocg(vec3 c) {
    return vec3(dot(c, vec3(0.25, 0.5, 0.25)), 0.5 * (c.r - c.b), dot(c, vec3(-0.25, 0.5, -0.25)));
  }
  vec3 fromYcocg(vec3 c) {
    return vec3(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z);
  }
  vec3 clean(vec3 c) {
    return any(isnan(c)) ? vec3(0.0) : clamp(c, 0.0, 6e4);
  }

  // Catmull-Rom in five taps: read plainly, the picture softens a little more
  // every frame the camera moves.
  vec4 historyAt(vec2 uv) {
    vec2 p = uv * uHigh;
    vec2 c = floor(p - 0.5) + 0.5;
    vec2 f = p - c;
    vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
    vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
    vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
    vec2 w3 = f * f * (-0.5 + 0.5 * f);
    vec2 w12 = w1 + w2;
    vec2 t0 = (c - 1.0) / uHigh;
    vec2 t3 = (c + 2.0) / uHigh;
    vec2 t12 = (c + w2 / w12) / uHigh;
    vec4 mid = texture2D(tHistory, t12);
    vec3 sum = squash(mid.rgb) * w12.x * w12.y;
    float weight = w12.x * w12.y;
    sum += squash(texture2D(tHistory, vec2(t12.x, t0.y)).rgb) * w12.x * w0.y;
    sum += squash(texture2D(tHistory, vec2(t0.x, t12.y)).rgb) * w0.x * w12.y;
    sum += squash(texture2D(tHistory, vec2(t3.x, t12.y)).rgb) * w3.x * w12.y;
    sum += squash(texture2D(tHistory, vec2(t12.x, t3.y)).rgb) * w12.x * w3.y;
    weight += w12.x * w0.y + w0.x * w12.y + w3.x * w12.y + w12.x * w3.y;
    return vec4(max(sum / weight, 0.0), mid.a);
  }

  void main() {
    // Where this screen pixel fell on the smaller, nudged picture.
    vec2 at = vUv * uLow + uJitter;
    ivec2 centre = ivec2(floor(at));
    ivec2 last = ivec2(uLow) - 1;
    vec2 spread = uHigh / uLow;

    vec3 sum = vec3(0.0);
    float weight = 0.0;
    vec3 mean = vec3(0.0);
    vec3 square = vec3(0.0);
    float nearest = 1.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        ivec2 q = clamp(centre + ivec2(x, y), ivec2(0), last);
        vec3 s = toYcocg(squash(clean(texelFetch(tColour, q, 0).rgb)));
        vec2 d = (vec2(centre + ivec2(x, y)) + 0.5 - at) * spread;
        float w = exp(-2.0 * dot(d, d));
        sum += s * w;
        weight += w;
        mean += s;
        square += s * s;
        nearest = min(nearest, texelFetch(tDepth, q, 0).r);
      }
    }
    vec3 now = sum / max(weight, 1e-5);
    mean /= 9.0;
    vec3 range = sqrt(max(square / 9.0 - mean * mean, 0.0)) * 1.25;

    vec3 ray = vec3((vUv * 2.0 - 1.0) * uTan, -1.0);
    vec3 before = nearest >= 1.0
      ? uSkyTurn * ray
      : uTurn * (ray * (exp2(nearest * uDepthLog) - 1.0)) + uShift;
    vec2 uvBefore = before.xy / (max(-before.z, 1e-9) * uTanBefore) * 0.5 + 0.5;

    bool lost = uReset > 0.5 || before.z >= 0.0
      || any(lessThan(uvBefore, vec2(0.0))) || any(greaterThan(uvBefore, vec2(1.0)));
    float seen = 0.0;
    vec3 old = now;
    if (!lost) {
      vec4 h = historyAt(uvBefore);
      old = toYcocg(h.rgb);
      // Pulled towards the middle of what is here now until it fits, so a thing
      // that has moved on leaves no trail.
      vec3 away = old - mean;
      vec3 over = abs(away) / max(range, vec3(1e-4));
      float most = max(over.x, max(over.y, over.z));
      if (most > 1.0) old = mean + away / most;
      seen = h.a / (1.0 + 0.25 * clamp(most - 1.0, 0.0, 8.0));
      // Resampled every frame while moving, so lean on it for fewer of them.
      float moved = length((uvBefore - vUv) * uHigh);
      seen = min(seen, mix(9.0, 5.0, clamp(moved / 12.0, 0.0, 1.0)));
    }
    float fresh = clamp(weight, 0.05, 1.0);
    vec3 colour = mix(old, now, fresh / (seen + fresh));
    gl_FragColor = vec4(unsquash(max(fromYcocg(colour), 0.0)), seen + fresh);
  }`;

export class TemporalResolve {
  constructor() {
    // With a stencil: the air over the ground and the air over open sky are
    // two draws, and the ground's mark is what keeps them apart.
    this.low = new WebGLRenderTarget(1, 1, { type: HalfFloatType, stencilBuffer: true });
    this.low.depthTexture = new DepthTexture(1, 1, FloatType);
    this.low.depthTexture.format = DepthStencilFormat;
    this.low.depthTexture.minFilter = NearestFilter;
    this.low.depthTexture.magFilter = NearestFilter;
    const history = () => new WebGLRenderTarget(1, 1, {
      type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false,
    });
    this.history = [history(), history()];
    this.frame = 0;
    this.reset = true;
    this.anchor = null;
    this.before = { view: new Matrix3(), spin: new Quaternion(), eye: new Vector3(), tan: new Vector2() };
    this.material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: RESOLVE,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColour: { value: this.low.texture },
        tDepth: { value: this.low.depthTexture },
        tHistory: { value: null },
        uLow: { value: new Vector2() },
        uHigh: { value: new Vector2() },
        uJitter: { value: new Vector2() },
        uTan: { value: new Vector2() },
        uTanBefore: { value: new Vector2() },
        uTurn: { value: new Matrix3() },
        uShift: { value: new Vector3() },
        uSkyTurn: { value: new Matrix3() },
        uDepthLog: { value: 1 },
        uReset: { value: 1 },
      },
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(width, height) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const lw = Math.max(1, Math.round(w * DRAW_SCALE));
    const lh = Math.max(1, Math.round(h * DRAW_SCALE));
    for (const target of this.history) target.setSize(w, h);
    this.low.setSize(lw, lh);
    this.material.uniforms.uHigh.value.set(w, h);
    this.material.uniforms.uLow.value.set(lw, lh);
    this.reset = true;
  }

  /** Gives the memory back while the plain path is drawing. */
  release() {
    this.low.dispose();
    for (const target of this.history) target.dispose();
    this.reset = true;
  }

  /**
   * Draws the scene small and returns the full-size picture built from it.
   *
   * @param {import('three').WebGLRenderer} renderer
   * @param {object[]} passes drawn in order into the small picture
   * @param {import('three').PerspectiveCamera[]} cameras all the passes use
   * @param {{ key: string, spin: Quaternion, centre: Vector3 }} body the world
   *   being looked at, its turn, and its centre in the scene
   */
  render(renderer, passes, cameras, body) {
    const u = this.material.uniforms;
    const camera = cameras[0];
    const [jx, jy] = JITTER[this.frame % JITTER_FRAMES];
    this.frame++;
    u.uJitter.value.set(jx, jy);

    // Only for the drawing: labels and clicks read these same matrices.
    const nudge = _nudge.makeTranslation((2 * jx) / u.uLow.value.x, (2 * jy) / u.uLow.value.y, 0);
    const kept = cameras.map((c) => [c, c.projectionMatrix.clone(), c.projectionMatrixInverse.clone()]);
    for (const c of cameras) {
      c.projectionMatrix.premultiply(nudge);
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    }
    for (const pass of passes) {
      if (pass.enabled) pass.render(renderer, null, this.low, 0, false);
    }
    for (const [c, projection, inverse] of kept) {
      c.projectionMatrix.copy(projection);
      c.projectionMatrixInverse.copy(inverse);
    }

    this._follow(camera, body);
    const [target, previous] = this.history;
    u.tHistory.value = previous.texture;
    u.uDepthLog.value = Math.log2(camera.far + 1);
    u.uReset.value = this.reset ? 1 : 0;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
    // The chain after this puts back whatever was bound when it started.
    renderer.setRenderTarget(null);
    this.history.reverse();
    this.reset = false;
    return target;
  }

  /** Works out, in double, where last frame's eye saw what this one sees. */
  _follow(camera, body) {
    const u = this.material.uniforms;
    const before = this.before;
    const view = _view.setFromMatrix4(camera.matrixWorld);
    const eye = _eye.setFromMatrixPosition(camera.matrixWorld).sub(body.centre);
    const tanY = Math.tan((camera.fov * Math.PI) / 360);
    u.uTan.value.set(tanY * camera.aspect, tanY);
    if (this.anchor !== body.key) this.reset = true;
    this.anchor = body.key;

    if (!this.reset) {
      const toBefore = _toBefore.copy(before.view).transpose();
      _turn.copy(before.spin).multiply(_quat.copy(body.spin).invert());
      _spin.setFromMatrix4(_matrix.makeRotationFromQuaternion(_turn));
      u.uShift.value.copy(eye).applyQuaternion(_turn).sub(before.eye).applyMatrix3(toBefore);
      u.uTurn.value.copy(toBefore).multiply(_spin).multiply(view);
      u.uSkyTurn.value.copy(toBefore).multiply(view);
      u.uTanBefore.value.copy(before.tan);
    }
    before.view.copy(view);
    before.eye.copy(eye);
    before.spin.copy(body.spin);
    before.tan.copy(u.uTan.value);
  }
}

const _nudge = new Matrix4();
const _matrix = new Matrix4();
const _view = new Matrix3();
const _toBefore = new Matrix3();
const _spin = new Matrix3();
const _turn = new Quaternion();
const _quat = new Quaternion();
const _eye = new Vector3();
