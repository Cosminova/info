import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/**
 * Modelling for the things found on the ground: animals, bones, crystals,
 * wrecks. Sizes are in metres, y is up and z is forward.
 *
 * Living and weathered shapes are carved out of a distance field, so a leg
 * runs into a body the way flesh does and not as one tube stuck in another.
 */

export const mix = (a, b, t) => a + (b - a) * t;
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mixRgb = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Smooth noise, 0 to 1. */
export function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t);
  const u = f(x - i), v = f(y - j), w = f(z - k);
  const row = (b, c) => mix(hash3(i, b, c), hash3(i + 1, b, c), u);
  return mix(mix(row(j, k), row(j + 1, k), v), mix(row(j, k + 1), row(j + 1, k + 1), v), w);
}

export const fbm = (x, y, z) => noise(x, y, z) * 0.55 + noise(x * 2.1, y * 2.1, z * 2.1) * 0.29 + noise(x * 4.3, y * 4.3, z * 4.3) * 0.16;

/** Nearer of two distances, run together over a width of k. */
export function join(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** A limb from a to b, as thick as ra at one end and rb at the other; `flat` squashes it across. */
export function limb(a, b, ra, rb = ra, extra = {}) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  return { a, ab, len2: Math.max(ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2, 1e-9), ra, rb, ...extra };
}

export function limbDistance(l, x, y, z) {
  const px = x - l.a[0], py = y - l.a[1], pz = z - l.a[2];
  const t = clamp((px * l.ab[0] + py * l.ab[1] + pz * l.ab[2]) / l.len2);
  const sx = l.wide ?? 1, sy = l.tall ?? 1;
  const dx = (px - l.ab[0] * t) / sx, dy = (py - l.ab[1] * t) / sy, dz = pz - l.ab[2] * t;
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - mix(l.ra, l.rb, t)) * Math.min(sx, sy, 1);
}

/** All of the limbs as one body. */
export function bodyOf(limbs, k) {
  return (x, y, z) => {
    let d = 1e9;
    for (const l of limbs) d = join(d, limbDistance(l, x, y, z), l.k ?? k);
    return d;
  };
}

const _p = new Vector3();
const _n = new Vector3();

export class MeshMaker {
  constructor() {
    this.position = [];
    this.normal = [];
    this.colour = [];
    this.glow = [];
    // What moves and how: step phase, swing of a leg, nod of the head, sway.
    this.motion = [];
    this.index = [];
  }

  get count() { return this.position.length / 3; }

  vertex(p, n, colour, glow = [0, 0, 0], motion = [0, 0, 0, 0]) {
    this.position.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.colour.push(colour[0], colour[1], colour[2]);
    this.glow.push(glow[0], glow[1], glow[2]);
    this.motion.push(motion[0], motion[1], motion[2], motion[3]);
    return this.count - 1;
  }

  /**
   * The surface of a distance field, by naive surface nets: one point to each
   * cell the surface passes through, joined to its neighbours.
   */
  carve(field, [lo, hi], cell, { colour, glow, motion, step = cell * 0.5 } = {}) {
    const n = [0, 1, 2].map((i) => Math.max(Math.ceil((hi[i] - lo[i]) / cell), 2) + 1);
    const [nx, ny, nz] = n;
    const at = (i, j, k) => i + nx * (j + ny * k);
    const values = new Float32Array(nx * ny * nz);
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      values[at(i, j, k)] = field(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell);
    }
    const made = new Int32Array(values.length).fill(-1);
    const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const v = corner.map(([a, b, c]) => values[at(i + a, j + b, k + c)]);
      let inside = 0;
      for (const x of v) if (x < 0) inside++;
      if (inside === 0 || inside === 8) continue;
      let x = 0, y = 0, z = 0, hits = 0;
      for (const [a, b] of edges) {
        if ((v[a] < 0) === (v[b] < 0)) continue;
        const t = v[a] / (v[a] - v[b]);
        x += mix(corner[a][0], corner[b][0], t); y += mix(corner[a][1], corner[b][1], t); z += mix(corner[a][2], corner[b][2], t);
        hits++;
      }
      const p = [lo[0] + (i + x / hits) * cell, lo[1] + (j + y / hits) * cell, lo[2] + (k + z / hits) * cell];
      _n.set(
        field(p[0] + step, p[1], p[2]) - field(p[0] - step, p[1], p[2]),
        field(p[0], p[1] + step, p[2]) - field(p[0], p[1] - step, p[2]),
        field(p[0], p[1], p[2] + step) - field(p[0], p[1], p[2] - step),
      ).normalize();
      const nn = [_n.x, _n.y, _n.z];
      made[at(i, j, k)] = this.vertex(p, nn, colour(p, nn), glow?.(p, nn), motion?.(p, nn));
    }
    const quad = (a, b, c, d, flip) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      if (flip) this.index.push(a, c, b, a, d, c);
      else this.index.push(a, b, c, a, c, d);
    };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const here = values[at(i, j, k)] < 0;
      if (here !== values[at(i + 1, j, k)] < 0) quad(made[at(i, j - 1, k - 1)], made[at(i, j, k - 1)], made[at(i, j, k)], made[at(i, j - 1, k)], !here);
      if (here !== values[at(i, j + 1, k)] < 0) quad(made[at(i - 1, j, k - 1)], made[at(i - 1, j, k)], made[at(i, j, k)], made[at(i, j, k - 1)], !here);
      if (here !== values[at(i, j, k + 1)] < 0) quad(made[at(i - 1, j - 1, k)], made[at(i, j - 1, k)], made[at(i, j, k)], made[at(i - 1, j, k)], !here);
    }
    return this;
  }

  /** A tube along points, `radius(t)` thick; for stems, horns and tentacles. */
  tube(points, radius, sides, { colour, glow, motion }) {
    const base = this.count;
    const across = new Vector3();
    const up = new Vector3();
    const along = new Vector3();
    points.forEach((q, i) => {
      const t = i / (points.length - 1);
      const a = points[Math.max(i - 1, 0)], b = points[Math.min(i + 1, points.length - 1)];
      along.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      if (i === 0) across.set(1, 0, 0);
      across.addScaledVector(along, -across.dot(along));
      if (across.lengthSq() < 1e-6) across.set(0, 0, 1).addScaledVector(along, -along.z);
      across.normalize();
      up.crossVectors(along, across);
      const r = radius(t);
      for (let s = 0; s < sides; s++) {
        const w = (s / sides) * Math.PI * 2;
        _n.copy(across).multiplyScalar(Math.cos(w)).addScaledVector(up, Math.sin(w));
        const p = [q[0] + _n.x * r, q[1] + _n.y * r, q[2] + _n.z * r];
        const nn = [_n.x, _n.y, _n.z];
        this.vertex(p, nn, colour(p, t), glow?.(p, t), motion?.(p, t));
      }
    });
    for (let i = 0; i < points.length - 1; i++) for (let s = 0; s < sides; s++) {
      const a = base + i * sides + s, b = base + i * sides + (s + 1) % sides;
      this.index.push(a, b, a + sides, b, b + sides, a + sides);
    }
    return this;
  }

  /** A curved leaf: `spine` points, `width(t)` either side of it along `side`, cupped by `cup`. */
  leaf(spine, width, side, cup, { colour, glow, motion }) {
    const base = this.count;
    const along = new Vector3();
    const across = new Vector3(...side).normalize();
    const face = new Vector3();
    spine.forEach((q, i) => {
      const t = i / (spine.length - 1);
      const a = spine[Math.max(i - 1, 0)], b = spine[Math.min(i + 1, spine.length - 1)];
      along.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      face.crossVectors(along, across).normalize();
      if (face.y < 0) face.negate();
      const w = width(t);
      for (const s of [-1, 0, 1]) {
        _p.set(...q).addScaledVector(across, s * w).addScaledVector(face, Math.abs(s) * w * cup);
        _n.copy(face).addScaledVector(across, -s * cup).normalize();
        const p = [_p.x, _p.y, _p.z];
        this.vertex(p, [_n.x, _n.y, _n.z], colour(p, t, s), glow?.(p, t), motion?.(p, t));
      }
    });
    for (let i = 0; i < spine.length - 1; i++) for (const s of [0, 1]) {
      const a = base + i * 3 + s;
      this.index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
    }
    return this;
  }

  /** Flat-faced triangles from corners; for crystals and torn plate. */
  facet(corners, colour, glow, motion) {
    const [a, b, c] = corners;
    _p.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    _n.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    _p.cross(_n).normalize();
    const nn = [_p.x, _p.y, _p.z];
    const first = this.count;
    for (let i = 0; i < corners.length; i++) this.vertex(corners[i], nn, colour(corners[i]), glow?.(corners[i]), motion);
    for (let i = 1; i < corners.length - 1; i++) this.index.push(first, first + i, first + i + 1);
    return this;
  }

  ball(centre, r, colour, motion, squash = 1) {
    const rows = 7, cols = 10, base = this.count;
    for (let i = 0; i <= rows; i++) for (let j = 0; j < cols; j++) {
      const a = (i / rows) * Math.PI, b = (j / cols) * Math.PI * 2;
      const n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
      this.vertex([centre[0] + n[0] * r * squash, centre[1] + n[1] * r, centre[2] + n[2] * r], n, colour, [0, 0, 0], motion);
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = base + i * cols + j, b = base + i * cols + (j + 1) % cols;
      this.index.push(a, b, a + cols, b, b + cols, a + cols);
    }
    return this;
  }

  build() {
    const g = new BufferGeometry();
    const set = (name, data, size) => g.setAttribute(name, new BufferAttribute(new Float32Array(data), size));
    set('position', this.position, 3);
    set('normal', this.normal, 3);
    set('colour', this.colour, 3);
    set('glow', this.glow, 3);
    set('motion', this.motion, 4);
    g.setIndex(this.index);
    return g;
  }
}
