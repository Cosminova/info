import {
  BufferAttribute,
  Camera,
  DynamicDrawUsage,
  FloatType,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NearestFilter,
  RedFormat,
  Scene,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
} from 'three';

/**
 * Terrain heights stored per patch instead of rebuilt per vertex per frame.
 *
 * Close to a planet a thousand patches are drawn, some seven hundred vertices
 * each, and every one of them used to run the whole terrain function every
 * frame for ground that had not moved. Each patch now owns a small tile of an
 * atlas, one texel per grid vertex, drawn once when the patch first appears.
 *
 * The heights do depend on the camera, because relief finer than a vertex can
 * carry is faded out with distance. So a tile remembers the pixel angle it was
 * built at and is rebuilt once that has moved far enough to matter, a few at a
 * time. Neighbours built at slightly different distances disagree by a sliver
 * of their finest octave, which the patch skirts already cover.
 */

// How far, in octaves, a patch's pixel angle may drift before it is rebuilt.
const STALE_OCTAVES = 0.2;
// Tiles rebuilt in one frame for drift. New patches are always built at once.
const REFRESH_BUDGET = 64;
const MAX_ATLAS = 4096;
// A body drawn with fewer patches than this is far off and cheap already, and
// is not worth the atlas's memory.
const MIN_PATCHES = 150;

const FILL_VERTEX = /* glsl */ `
  attribute vec3 iTileOrigin;
  attribute vec3 iTileRight;
  attribute vec3 iTileUp;
  attribute vec2 iTile;
  uniform vec2 uAtlasSize;
  uniform float uTileSize;
  varying vec2 vTexel;
  flat varying vec3 vOrigin;
  flat varying vec3 vRight;
  flat varying vec3 vUp;
  void main() {
    vTexel = position.xy * uTileSize;
    vOrigin = iTileOrigin;
    vRight = iTileRight;
    vUp = iTileUp;
    gl_Position = vec4((iTile + position.xy) * uTileSize / uAtlasSize * 2.0 - 1.0, 0.0, 1.0);
  }
`;

const fillFragment = (chunks) => /* glsl */ `
  precision highp float;
  uniform float uTileSize;
  varying vec2 vTexel;
  flat varying vec3 vOrigin;
  flat varying vec3 vRight;
  flat varying vec3 vUp;
  ${chunks}
  void main() {
    vec2 at = floor(vTexel) / (uTileSize - 1.0);
    vec3 dir = normalize(vOrigin + at.x * vRight + at.y * vUp);
    gl_FragColor = vec4(surfaceHeightKm(dir, pixelAngleAt(dir)), 0.0, 0.0, 1.0);
  }
`;

export class PatchHeights {
  /**
   * @param {object} options
   * @param {import('./cubesphere.js').CubeSphere} options.sphere
   * @param {object} options.uniforms the surface material's uniforms, shared
   * @param {string} options.chunks GLSL defining surfaceHeightKm and pixelAngleAt
   */
  constructor({ sphere, uniforms, chunks }) {
    this.sphere = sphere;
    this.surface = uniforms;
    this.chunks = chunks;
    this.tile = sphere.resolution + 1;
    this.columns = Math.floor(MAX_ATLAS / this.tile);
    // Room for more than one view's worth, so looking away and back is free.
    const rows = Math.min(Math.ceil((sphere.maxPatches * 1.5) / this.columns), this.columns);
    this.slots = rows * this.columns;
    this.width = this.columns * this.tile;
    this.height = rows * this.tile;

    this.slotOf = new Map();
    this.idOf = new Float64Array(this.slots).fill(-1);
    this.angleOf = new Float64Array(this.slots);
    this.usedAt = new Float64Array(this.slots).fill(-1);
    this.frame = 0;
    this.hand = 0;
    this.pending = [];
    this.active = false;
    this.signature = '';
    this.supported = null;

    uniforms.uPatchHeights = { value: null };
    uniforms.uPatchCache = { value: 0 };
    uniforms.uPatchColumns = { value: this.columns };
  }

  invalidate() {
    this.slotOf.clear();
    this.idOf.fill(-1);
    this.usedAt.fill(-1);
  }

  /** Everything the heights depend on apart from where the camera is. */
  _signature() {
    const s = this.surface;
    return [
      s.uHasDem.value, s.uDemMap.value?.uuid, s.uDemStrength.value, s.uDemLodBias?.value,
      s.uSeaLevelKm.value, s.uHasOcean?.value, s.uOceanMap?.value?.uuid, s.uSurfaceSeed.value,
      s.uCraterOctaves.value, s.uCraterDepth.value, s.uCraterDensity.value, s.uRoughness.value,
      s.uMacroRelief.value, s.uTerrain.value, s.uErosion.value, s.uDrainage?.value, s.uBasinDepth.value,
      s.uHighlandMap.value?.uuid, s.uPixelsPerRadian.value.toPrecision(3),
    ].join('|');
  }

  /** A slot nothing drew last frame, swept like a clock so it is cheap to find. */
  _claim() {
    for (let i = 0; i < this.slots; i++) {
      const slot = this.hand;
      this.hand = (this.hand + 1) % this.slots;
      if (this.usedAt[slot] < this.frame - 1) return slot;
    }
    return -1;
  }

  _evict(slot) {
    if (this.idOf[slot] >= 0) this.slotOf.delete(this.idOf[slot]);
    this.idOf[slot] = -1;
  }

  /**
   * Gives every selected patch a slot and lists the tiles to draw. Runs before
   * the frame's attributes are uploaded; the drawing itself waits for flush().
   */
  assign(cameraLocal, pixelsPerRadian) {
    const { sphere } = this;
    this.active = this.supported !== false && sphere.patchCount >= MIN_PATCHES;
    // Tiles listed for a frame that never drew this body hold nothing.
    for (const i of this.pending) this._evict(i.slot);
    this.pending = [];
    if (!this.active) return;

    this.frame++;
    const signature = this._signature();
    if (signature !== this.signature) {
      this.signature = signature;
      this.invalidate();
    }
    const { ids, origins, rights, ups, slots } = sphere;
    const stale = [];
    for (let i = 0; i < sphere.patchCount; i++) {
      const k = i * 3;
      const angle = this._pixelAngle(
        origins[k] + (rights[k] + ups[k]) * 0.5,
        origins[k + 1] + (rights[k + 1] + ups[k + 1]) * 0.5,
        origins[k + 2] + (rights[k + 2] + ups[k + 2]) * 0.5,
        cameraLocal, pixelsPerRadian,
      );
      let slot = this.slotOf.get(ids[i]) ?? -1;
      if (slot < 0) {
        slot = this._claim();
        if (slot >= 0) {
          this._evict(slot);
          this.idOf[slot] = ids[i];
          this.slotOf.set(ids[i], slot);
          this.angleOf[slot] = angle;
          this.pending.push({ i, slot });
        }
      } else {
        const drift = Math.abs(Math.log2(angle / this.angleOf[slot]));
        if (drift > STALE_OCTAVES) stale.push({ i, slot, angle, drift });
      }
      if (slot >= 0) this.usedAt[slot] = this.frame;
      slots[i] = slot;
    }
    if (stale.length > REFRESH_BUDGET) stale.sort((a, b) => b.drift - a.drift);
    for (const { i, slot, angle } of stale.slice(0, REFRESH_BUDGET)) {
      this.angleOf[slot] = angle;
      this.pending.push({ i, slot });
    }
  }

  /** The shader's pixelAngleAt, for the centre of a patch, in body radii. */
  _pixelAngle(x, y, z, camera, pixelsPerRadian) {
    const inv = 1 / Math.hypot(x, y, z);
    const cx = x * inv;
    const cy = y * inv;
    const cz = z * inv;
    const dx = camera.x - cx;
    const dy = camera.y - cy;
    const dz = camera.z - cz;
    const dist = Math.max(Math.hypot(dx, dy, dz), 1e-9);
    const grazing = Math.max(Math.abs(cx * dx + cy * dy + cz * dz) / dist, 0.03);
    return (dist / pixelsPerRadian) * Math.min(1 / grazing, 32);
  }

  _ensure(renderer) {
    if (this.supported !== null) return this.supported;
    this.supported = renderer.extensions.has('EXT_color_buffer_float');
    if (!this.supported) return false;
    this.target = new WebGLRenderTarget(this.width, this.height, {
      type: FloatType,
      format: RedFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      generateMipmaps: false,
    });
    this.surface.uPatchHeights.value = this.target.texture;

    this.geometry = new InstancedBufferGeometry();
    this.geometry.setAttribute('position',
      new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    this.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const attribute = (name, size) => {
      const attr = new InstancedBufferAttribute(new Float32Array(this.sphere.levels.length * size), size);
      attr.setUsage(DynamicDrawUsage);
      this.geometry.setAttribute(name, attr);
      return attr;
    };
    this.attributes = {
      origin: attribute('iTileOrigin', 3),
      right: attribute('iTileRight', 3),
      up: attribute('iTileUp', 3),
      tile: attribute('iTile', 2),
    };
    this.material = new ShaderMaterial({
      uniforms: {
        ...this.surface,
        uAtlasSize: { value: new Vector2(this.width, this.height) },
        uTileSize: { value: this.tile },
      },
      vertexShader: FILL_VERTEX,
      fragmentShader: fillFragment(this.chunks),
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene = new Scene();
    this.scene.add(mesh);
    this.camera = new Camera();
    return true;
  }

  /** Draws the tiles assign() listed. Called just before the surface is drawn. */
  flush(renderer) {
    const ready = this.active && this._ensure(renderer);
    this.surface.uPatchCache.value = ready ? 1 : 0;
    const { pending } = this;
    if (!ready || !pending.length) return;
    const { origins, rights, ups } = this.sphere;
    const { origin, right, up, tile } = this.attributes;
    pending.forEach(({ i, slot }, w) => {
      for (let k = 0; k < 3; k++) {
        origin.array[w * 3 + k] = origins[i * 3 + k];
        right.array[w * 3 + k] = rights[i * 3 + k];
        up.array[w * 3 + k] = ups[i * 3 + k];
      }
      tile.array[w * 2] = slot % this.columns;
      tile.array[w * 2 + 1] = Math.floor(slot / this.columns);
    });
    for (const attr of [origin, right, up, tile]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, pending.length * attr.itemSize);
      attr.needsUpdate = true;
    }
    this.geometry.instanceCount = pending.length;
    this.pending = [];

    const previous = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previous);
    renderer.autoClear = autoClear;
  }

  dispose() {
    this.target?.dispose();
    this.geometry?.dispose();
    this.material?.dispose();
  }
}
