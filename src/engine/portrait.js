import {
  BufferAttribute, BufferGeometry, DoubleSide, Group, HalfFloatType, LineBasicMaterial, LineLoop, Mesh, NoBlending, PerspectiveCamera, Points,
  PointsMaterial, RingGeometry, MeshBasicMaterial, Scene, ShaderMaterial, SphereGeometry, Vector3, WebGLRenderTarget,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { BlackHole } from './black-hole.js';
import { NeutronStar } from './deep-objects.js';
import { starBody } from './compact.js';
import { craftExtent, craftGeometry, createCraftMaterial } from './craft-models.js';
import { dressRings } from './exo-system.js';
import { GalaxySprites } from './galaxy-sprites.js';
import { Planet } from './planet.js';

/**
 * Pictures of places, taken without going there.
 *
 * Each sitter is built from the same description and the same classes the
 * world itself is drawn with, and stood in front of a small camera of its own,
 * so the picture in a card is the thing that will be there on arrival. One is
 * kept live and turning; the rest are photographed once and kept.
 */

const SIZE = 384;
const FOV = 30;
const HALF = Math.tan((FOV * Math.PI) / 360);
const STILL = 256;
const KEEP = 200;
/** Radians a second a sitter is walked round at. */
const TURN = 0.1;
const UP = new Vector3(0, 1, 0);
const ALL_LAYERS = 0xffffffff | 0;

const TONE = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uGain;
  varying vec2 vUv;
  vec3 aces(vec3 v) {
    v = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * (v / 0.6);
    v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
    return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * v, 0.0, 1.0);
  }
  void main() {
    // Upside down, because a canvas counts its rows from the top.
    vec3 c = texture2D(tDiffuse, vec2(vUv.x, 1.0 - vUv.y)).rgb;
    c = aces(max(c, vec3(0.0)) * uGain);
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    // Clear where it is black, so the picture sits on any panel without a box
    // round it; anything brighter than a faint glow is solid.
    float a = min(max(c.r, max(c.g, c.b)) * 3.0, 1.0);
    gl_FragColor = vec4(c / max(a, 1e-3), a);
  }
`;

const QUAD_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** A few faint stars behind, so a dark world has something to be dark against. */
function backdrop() {
  const n = 90;
  const position = new Float32Array(n * 3);
  const colour = new Float32Array(n * 3);
  let s = 77;
  const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    position.set([(random() - 0.5) * 1.3, (random() - 0.5) * 1.3, -2], i * 3);
    const b = 0.03 + random() ** 5 * 0.5;
    colour.set([b, b * (0.9 + random() * 0.1), b * (0.85 + random() * 0.25)], i * 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('color', new BufferAttribute(colour, 3));
  const points = new Points(geometry, new PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthTest: false, depthWrite: false }));
  points.frustumCulled = false;
  return points;
}

function disposeTree(object) {
  object.traverse((node) => {
    node.geometry?.dispose?.();
    for (const material of [node.material].flat()) material?.dispose?.();
  });
}

/** From a direction, a frame looking at the origin from it. */
const from = (x, y, z) => new Vector3(x, y, z).normalize();

/*
 * One maker per kind. Each answers with a group, how far off to stand, how
 * bright to print it, and what to do each frame; `at` is the camera's place in
 * the world's axes with the sitter at the origin.
 */
const MAKERS = {
  planet({ spec, maps, ringName, sunColour }, renderer) {
    const planet = new Planet({ ...spec, maxPatches: 500 });
    let rings = null;
    if (ringName) rings = dressRings(planet, spec, ringName);
    let dressed = !maps;
    maps?.(planet, (made) => { rings = made; dressed = true; }).catch(() => { dressed = true; });
    if (spec.oceanFraction > 0 && !spec.fixedSeaLevel) planet.calibrateSeaLevel(renderer, spec.oceanFraction);
    const outer = () => rings?.outerKm ?? spec.rings?.outerKm ?? 0;
    const sun = from(-0.62, 0.34, 0.72);
    const eye = new Vector3();
    const light = new Vector3();
    planet.group.traverse((node) => { node.frustumCulled = false; });
    return {
      group: planet.group,
      distance: () => Math.max(planet.radius / (HALF * 0.74), outer() / (HALF * 1.06)),
      at: from(0, outer() ? 0.3 : 0.12, 1),
      gain: 1.05,
      stars: true,
      waiting: () => !dressed,
      frame(o) {
        planet.spin.updateMatrix();
        const inverse = planet.spin.quaternion.clone().invert();
        eye.copy(o.at).applyQuaternion(inverse);
        // The light goes round with the camera, so the world turns and never goes dark.
        light.copy(sun).applyAxisAngle(UP, o.time * TURN).applyQuaternion(inverse);
        planet.update({
          cameraLocal: eye, sunLocal: light, pixelsPerRadian: o.pixelsPerRadian, sunColour, sunIntensity: 1.25,
          viewLocal: null, coneCos: -1, detailScale: 1, patchScale: 1,
        });
        planet.skyRadianceCache?.update(renderer);
        if (rings?.material) {
          const u = rings.material.uniforms;
          u.uSunDir.value.copy(light);
          u.uCameraLocal.value.copy(eye);
          u.uSunIntensity.value = 1.25;
          if (sunColour) u.uSunColour.value.copy(sunColour);
          u.uPixelsPerRadian.value = o.pixelsPerRadian;
        }
      },
      orbit: true,
      dispose() {
        planet.skyRadianceCache?.dispose();
        planet.patchHeights?.dispose();
        planet.surfaceScatter?.dispose();
        planet.cloudVolume?.geometry.dispose();
        planet.cloudVolume?.material.dispose();
        if (ringName) rings?.texture?.dispose();
        disposeTree(planet.group);
      },
    };
  },

  star({ teff, radiusSol, name, map, nature }) {
    const star = starBody(teff, radiusSol, name, nature);
    map?.().then((texture) => star.setMap(texture ?? null)).catch(() => {});
    return {
      group: star.group,
      distance: () => star.radius / (HALF * 0.5),
      at: from(0, 0.1, 1),
      gain: 1,
      settle: 24,
      orbit: true,
      frame: (o) => star.update({
        cameraLocal: o.at, time: o.time, distanceKm: o.at.length(), pixelsPerRadian: o.pixelsPerRadian,
        brightness: 0.02, magnitude: null, cameraQuaternion: o.quaternion,
      }),
      dispose: () => disposeTree(star.group),
    };
  },

  neutron({ spec }) {
    const star = new NeutronStar(spec);
    return {
      group: star.group,
      distance: () => star.radiusKm * 120,
      at: from(0.2, 0.25, 1),
      gain: 0.5,
      stars: true,
      frame: (o) => star.update(o.time, o.at.length(), o.quaternion),
      dispose: () => disposeTree(star.group),
    };
  },

  hole({ spec }) {
    const hole = new BlackHole({ ra: 0, dec: 0, distPc: 1, ...spec, companion: undefined });
    hole.group.quaternion.identity();
    if (hole.orbiters) hole.orbiters.points.visible = false;
    const reach = Math.max(spec.diskOuterRs ?? 24, 12);
    return {
      group: hole.group,
      hole,
      distance: () => (hole.rs * reach) / (HALF * 1.02),
      at: from(0.25, 0.2, 1),
      gain: 1.1,
      stars: true,
      orbit: true,
      frame: (o) => {
        hole.update({ cameraLocal: o.at, time: o.time, simSeconds: o.time, pixelsPerRadian: o.pixelsPerRadian, pixelRatio: 1, exposure: 0.4 });
        hole.glare.visible = false;
      },
      dispose: () => disposeTree(hole.group),
    };
  },

  craft({ model }) {
    const material = createCraftMaterial();
    material.side = DoubleSide;
    material.uniforms.uAmbient.value = 0.16;
    material.uniforms.uSunDirView.value.set(-0.5, 0.62, 0.6).normalize();
    // The geometry is shared with the craft in the scene, so only the material is this one's.
    const mesh = new Mesh(craftGeometry(model), material);
    const group = new Group();
    const { min, max } = mesh.geometry.boundingBox;
    mesh.position.copy(min).add(max).multiplyScalar(-0.5);
    mesh.frustumCulled = false;
    group.add(mesh);
    const reach = craftExtent(model);
    return {
      group,
      distance: () => reach / (HALF * 1.75),
      at: from(0.62, 0.55, 0.56),
      gain: 1.35,
      orbit: true,
      frame() {},
      dispose: () => material.dispose(),
    };
  },

  /** Two bodies going round the point between them, which is all a barycentre is. */
  pair({ parts, ratio }) {
    const group = new Group();
    const share = Math.min(Math.max(ratio / (1 + ratio), 0.12), 0.5);
    const ring = (radius, opacity) => {
      const at = Array.from({ length: 128 }, (_, i) => new Vector3(Math.cos((i / 64) * Math.PI) * radius, 0, Math.sin((i / 64) * Math.PI) * radius));
      const line = new LineLoop(new BufferGeometry().setFromPoints(at), new LineBasicMaterial({ color: 0x7fc4ff, transparent: true, opacity }));
      line.frustumCulled = false;
      return line;
    };
    const arms = [-share, 1 - share];
    group.add(ring(share, 0.55), ring(1 - share, 0.55));
    const centre = new Mesh(new SphereGeometry(0.018, 12, 8), new MeshBasicMaterial({ color: 0xffffff }));
    group.add(centre);
    const bodies = parts.map((part, i) => {
      const size = i ? 0.13 : 0.19;
      if (part.kind === 'star') {
        const star = starBody(part.teff ?? 5200, 1, `pair${i}`);
        star.group.scale.setScalar(size / star.radius);
        group.add(star.group);
        return { group: star.group, star, size };
      }
      const colour = part.kind === 'neutron' ? 0xcfe2ff : part.kind === 'dark' ? 0x000000 : part.colour ?? 0xb9a894;
      const body = new Group();
      const skin = new MeshBasicMaterial({ color: colour });
      // Lit from the left like everything else that is photographed here.
      if (!part.kind) {
        skin.onBeforeCompile = (shader) => {
          shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvN = normalMatrix * normal;');
          shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vN;')
            .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.02 + 1.5 * max(dot(normalize(vN), normalize(vec3(-0.62, 0.34, 0.72))), 0.0);');
        };
      }
      body.add(new Mesh(new SphereGeometry(part.kind === 'neutron' ? size * 0.4 : size, 48, 32), skin));
      if (part.kind === 'dark') {
        const disc = new Mesh(new RingGeometry(size * 1.25, size * 2.1, 64), new MeshBasicMaterial({ color: 0xffa04a, side: DoubleSide, transparent: true, opacity: 0.85 }));
        disc.rotation.x = Math.PI / 2;
        body.add(disc);
      }
      group.add(body);
      return { group: body, size };
    });
    return {
      group,
      distance: () => (1 - share + 0.14) / (HALF * 0.8),
      at: from(0, 0.62, 1),
      gain: 1,
      settle: 24,
      frame(o) {
        bodies.forEach((body, i) => {
          const turn = o.time * 0.5;
          body.group.position.set(Math.cos(turn) * arms[i], 0, Math.sin(turn) * arms[i]);
          if (!body.star) return;
          const cameraLocal = o.at.clone().sub(body.group.position).multiplyScalar(body.star.radius / body.size);
          body.star.update({
            cameraLocal, time: o.time, distanceKm: cameraLocal.length(), pixelsPerRadian: o.pixelsPerRadian,
            brightness: 0.02, magnitude: null, cameraQuaternion: o.quaternion,
          });
        });
      },
      dispose: () => disposeTree(group),
    };
  },

  galaxy({ frame }) {
    const sprites = new GalaxySprites({ slots: 1 });
    const sitter = { ...frame, center: new Vector3() };
    const R = frame.radiusKm;
    const elliptical = (frame.morph ?? 3) < 0.6;
    let last = null;
    return {
      group: sprites.group,
      absolute: true,
      distance: () => (R / HALF) * 1.12,
      at: new Vector3().addScaledVector(frame.n, elliptical ? 0.35 : 0.72).addScaledVector(frame.u, 0.25).addScaledVector(frame.w, 0.66).normalize(),
      gain: elliptical ? 3.2 : 1.7,
      settle: 40,
      ready: () => sprites.slots[0].ready,
      frame(o) {
        const dt = last === null ? 0.1 : Math.min(Math.max(o.time - last, 0), 0.2);
        last = o.time;
        sprites.update({
          cameraWorld: o.at, wanted: [{ frame: sitter, px: 400 }], pxPerRad: o.pixelsPerRadian, pixelRatio: 1, dt, budgetMs: 4,
        });
      },
      dispose: () => disposeTree(sprites.group),
    };
  },

  cloud({ item, exposure = 1 }) {
    item.group.visible = true;
    return {
      group: item.group,
      distance: () => item.radiusKm / (HALF * (item.points === undefined ? 0.92 : 0.7)),
      at: from(0, 0.15, 1),
      gain: exposure,
      orbit: true,
      frame(o) {
        if (item.measure) {
          item.measure(item.radiusKm * 1.35);
          item.update(o.at, o.pixelsPerRadian, 48);
        } else item.build();
        if (item.brighten) item.brighten(o.at.length());
      },
      dispose: () => disposeTree(item.group),
    };
  },
};

export class PortraitStudio {
  /**
   * @param {object} o
   * @param {(key: string) => object|null} o.describe what a key looks like: `{ kind, ... }` for one of MAKERS
   */
  constructor({ renderer, describe, skyClear }) {
    this.renderer = renderer;
    this.describe = describe;
    this.skyClear = skyClear;
    this.scene = new Scene();
    this.camera = new PerspectiveCamera(FOV, 1, 0.01, 1e24);
    this.camera.layers.mask = ALL_LAYERS;
    this.backdrop = backdrop();
    this.target = new WebGLRenderTarget(SIZE, SIZE, { type: HalfFloatType, samples: 4 });
    this.behind = new WebGLRenderTarget(SIZE, SIZE, { type: HalfFloatType, depthBuffer: false });
    this.print = new WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false });
    this.quad = new FullScreenQuad(new ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, uGain: { value: 1 } },
      vertexShader: QUAD_VERTEX, fragmentShader: TONE, depthTest: false, depthWrite: false, blending: NoBlending,
    }));
    this.copy = new FullScreenQuad(new ShaderMaterial({
      uniforms: { tDiffuse: { value: null } }, vertexShader: QUAD_VERTEX, depthTest: false, depthWrite: false, blending: NoBlending,
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
    }));
    this.pixels = new Uint8Array(SIZE * SIZE * 4);
    /** Finished stills by key, each a canvas. */
    this.stills = new Map();
    this.waiting = new Map();
    this.queue = [];
    this.live = null;
    this.busy = false;
    this.clock = 0;
  }

  make(key) {
    const looks = this.describe(key);
    const maker = looks && MAKERS[looks.kind];
    if (!maker) return null;
    const sitter = maker(looks, this.renderer);
    sitter.key = key;
    sitter.age = 0;
    sitter.started = this.clock;
    return sitter;
  }

  /** Show `key` turning in `canvas`, or nothing. */
  show(key, canvas) {
    if (this.live?.key === key && this.live?.canvas === canvas) return Boolean(this.live.sitter);
    this.live?.sitter?.dispose();
    this.live = null;
    if (!key) return false;
    const still = this.stills.get(key);
    if (still) this.draw(still, canvas);
    let sitter = null;
    try {
      sitter = this.make(key);
    } catch (error) {
      console.warn(`no portrait of ${key}`, error);
    }
    if (sitter) this.live = { key, canvas, sitter };
    return Boolean(sitter);
  }

  /** Paint a still of `key` into `canvas` now if there is one, or when there is. */
  still(key, canvas) {
    const done = this.stills.get(key);
    if (done) {
      this.draw(done, canvas);
      canvas.classList.add('is-ready');
      return;
    }
    if (!this.waiting.has(key)) {
      this.waiting.set(key, new Set());
      this.queue.push(key);
    }
    this.waiting.get(key).add(canvas);
  }

  draw(source, canvas) {
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
  }

  /** Once a frame, after the world has been drawn. Does at most one picture. */
  tick(now) {
    this.clock = now / 1000;
    if (this.busy) return;
    if (this.live && !document.hidden) {
      const { sitter, canvas, key } = this.live;
      // Half the frames are plenty for something turning this slowly.
      this.odd = !this.odd;
      if (this.odd || sitter.age < 3) {
        this.expose(sitter, this.clock - sitter.started);
        this.develop((image) => {
          this.draw(image, canvas);
          if (!this.stills.has(key) && sitter.age > (sitter.settle ?? 6)) this.keep(key, image);
        });
        return;
      }
    }
    this.photograph();
  }

  photograph() {
    if (!this.sitting) {
      let key = null;
      while (this.queue.length && !key) {
        const next = this.queue.shift();
        const wanted = [...(this.waiting.get(next) ?? [])].some((canvas) => canvas.isConnected);
        if (wanted && !this.stills.has(next)) key = next;
        else if (!wanted) this.waiting.delete(next);
      }
      if (!key) return;
      try {
        this.sitting = this.make(key);
      } catch (error) {
        console.warn(`no portrait of ${key}`, error);
      }
      if (!this.sitting) this.waiting.delete(key);
      // Built this frame, photographed the next, so neither is a long one.
      return;
    }
    const sitter = this.sitting;
    // Its maps are still coming down; after ten seconds it is taken as it is.
    if (sitter.waiting?.() && this.clock - sitter.started < 10) return;
    // A star's glare takes a few frames to settle and costs next to nothing.
    for (let i = sitter.settle && !sitter.ready ? 8 : 1; i > 0; i--) this.expose(sitter, 3 + sitter.age * 0.1);
    if (sitter.age < (sitter.settle ?? 3) || (sitter.ready && !sitter.ready())) {
      if (sitter.age < 400) return;
    }
    this.sitting = null;
    this.develop((image) => {
      this.keep(sitter.key, image);
      sitter.dispose();
    });
  }

  keep(key, image) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = STILL;
    this.draw(image, canvas);
    this.stills.set(key, canvas);
    if (this.stills.size > KEEP) this.stills.delete(this.stills.keys().next().value);
    for (const waiting of this.waiting.get(key) ?? []) {
      this.draw(canvas, waiting);
      waiting.classList.add('is-ready');
    }
    this.waiting.delete(key);
  }

  expose(sitter, time) {
    const { renderer, scene, camera } = this;
    sitter.age++;
    const distance = sitter.distance();
    const at = sitter.at.clone();
    if (sitter.orbit) at.applyAxisAngle(UP, time * TURN);
    at.multiplyScalar(distance);
    camera.position.set(0, 0, 0);
    camera.up.set(0, 1, 0);
    camera.lookAt(at.clone().negate());
    camera.near = distance * 1e-4;
    camera.far = distance * 1e4;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (!sitter.absolute) sitter.group.position.copy(at).negate();
    sitter.frame({ at, time, pixelsPerRadian: SIZE / ((FOV * Math.PI) / 180), quaternion: camera.quaternion });

    const before = renderer.getRenderTarget();
    const autoClear = renderer.autoClear;
    const sky = this.skyClear.value;
    this.skyClear.value = 1;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    if (sitter.stars) {
      this.backdrop.quaternion.copy(camera.quaternion);
      this.backdrop.scale.setScalar(distance);
      this.backdrop.updateMatrixWorld(true);
      scene.add(this.backdrop);
      renderer.render(scene, camera);
      scene.remove(this.backdrop);
    }
    scene.add(sitter.group);
    const mesh = sitter.hole?.mesh;
    if (mesh) mesh.visible = false;
    renderer.render(scene, camera);
    if (mesh) {
      // The hole bends what is behind it, so that has to be drawn first.
      this.copy.material.uniforms.tDiffuse.value = this.target.texture;
      renderer.setRenderTarget(this.behind);
      this.copy.render(renderer);
      sitter.hole.setBehind(this.behind.texture);
      mesh.visible = true;
      camera.layers.set(mesh.layers.mask ? Math.log2(mesh.layers.mask) : 0);
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
      camera.layers.mask = ALL_LAYERS;
    }
    scene.remove(sitter.group);
    this.quad.material.uniforms.tDiffuse.value = this.target.texture;
    this.quad.material.uniforms.uGain.value = sitter.gain;
    renderer.setRenderTarget(this.print);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    this.skyClear.value = sky;
  }

  develop(done) {
    this.busy = true;
    const reading = this.renderer.readRenderTargetPixelsAsync(this.print, 0, 0, SIZE, SIZE, this.pixels);
    // It leaves its buffer bound until the pixels arrive, and every other
    // readback in between, the ground underfoot among them, would fail.
    const gl = this.renderer.getContext();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    reading.then(() => {
      if (!this.sheet) {
        this.sheet = document.createElement('canvas');
        this.sheet.width = this.sheet.height = SIZE;
      }
      this.sheet.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(this.pixels.buffer), SIZE, SIZE), 0, 0);
      done(this.sheet);
    }).catch((error) => console.warn('portrait', error)).finally(() => { this.busy = false; });
  }
}
