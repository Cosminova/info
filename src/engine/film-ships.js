import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * The two ships of Interstellar, flown round Gargantua in place of our own.
 *
 * The Endurance is a ring of twelve pressurised modules turning about a hub,
 * sixty-odd metres across; the Ranger is the wedge that comes down from it.
 * Built in metres, nose along +z, like the ship in ship.js.
 */

const box = (w, h, d, x, y, z, turn = 0) => {
  const geometry = new BoxGeometry(w, h, d);
  geometry.translate(x, y, z);
  if (turn) geometry.rotateZ(turn);
  return geometry;
};
const tube = (r, length, x, y, z, r2 = r, sides = 20) => {
  const geometry = new CylinderGeometry(r2, r, length, sides);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(x, y, z);
  return geometry;
};

function materials() {
  return {
    white: new MeshStandardMaterial({ color: 0xc9c9c6, metalness: 0.2, roughness: 0.62, flatShading: true }),
    grey: new MeshStandardMaterial({ color: 0x74777a, metalness: 0.45, roughness: 0.55, flatShading: true }),
    dark: new MeshStandardMaterial({ color: 0x1d2024, metalness: 0.35, roughness: 0.7, flatShading: true }),
    glass: new MeshStandardMaterial({ color: 0x05080b, metalness: 0.9, roughness: 0.12, emissive: 0x1a1408, emissiveIntensity: 0.5 }),
    lit: new MeshBasicMaterial({ color: new Color(1.5, 1.15, 0.7), toneMapped: false }),
    glow: new MeshBasicMaterial({ color: new Color(1.3, 1.9, 2.8), toneMapped: false }),
    plume: new MeshBasicMaterial({
      color: new Color(0.5, 0.75, 1.5), transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false, toneMapped: false, side: DoubleSide,
    }),
  };
}

/** Collects pieces by material and joins each lot, so a ship is a handful of draws. */
function assembly(mats) {
  const lots = new Map();
  return {
    add: (name, ...pieces) => lots.set(name, [...(lots.get(name) ?? []), ...pieces.map((p) => plain(p))]),
    build: () => {
      const group = new Group();
      for (const [name, pieces] of lots) group.add(new Mesh(mergeGeometries(pieces), mats[name]));
      return group;
    },
  };
}

function plain(geometry) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute('uv');
  return flat;
}

function nozzle(ship, plumes, mats, x, y, z, r) {
  const glow = new Mesh(new CircleGeometry(r * 0.8, 20), mats.glow);
  glow.rotation.y = Math.PI;
  glow.position.set(x, y, z + 0.05);
  const cone = new ConeGeometry(r * 0.75, 1, 16, 1, true);
  cone.translate(0, -0.5, 0);
  cone.rotateX(Math.PI / 2);
  const plume = new Mesh(cone, mats.plume);
  plume.position.set(x, y, z);
  ship.add(glow, plume);
  plumes.push(plume);
}

const RING_M = 27;

/** One module of the ring, at the top, its outer face up. */
function module(parts, i) {
  const turn = (i / 12) * Math.PI * 2;
  const at = (...a) => box(...a, turn);
  // Engines, cabins and landing pods, a third of the ring each.
  const kind = i % 3;
  const wide = 9.6;
  const y = RING_M;
  parts.add('white', at(wide, 6.2, 8.6, 0, y, 0), at(wide * 0.82, 0.9, 7.6, 0, y + 3.5, 0), at(wide * 0.86, 0.7, 6.4, 0, y - 3.4, 0));
  // Panels standing off the faces, and the darker joints between them.
  for (const side of [1, -1]) {
    parts.add('grey', at(wide * 0.9, 0.35, 0.3, 0, y + 1.1, side * 4.35), at(0.3, 5.6, 0.3, -1.7, y, side * 4.35), at(0.3, 5.6, 0.3, 1.9, y, side * 4.35));
    parts.add('dark', at(2.2, 1.5, 0.25, 3.3, y - 1.2, side * 4.4), at(1.5, 1.1, 0.25, -3.4, y + 2.2, side * 4.4));
    parts.add('grey', at(1.6, 1.6, 0.7, -3.3, y - 1.4, side * 4.5));
  }
  parts.add('dark', at(wide * 0.6, 0.35, 4.4, 0, y + 4.05, 0));
  parts.add('grey', at(1.1, 0.8, 1.6, -2.4, y + 4.2, 1.6), at(0.9, 0.7, 2.4, 2.6, y + 4.2, -1.3), at(2.6, 0.6, 0.8, 0.4, y + 4.15, 2.6));
  if (kind === 1) for (const x of [-2.9, -0.2, 2.6]) parts.add('lit', at(0.7, 0.42, 0.1, x, y + 0.2, 4.56), at(0.7, 0.42, 0.1, x, y + 0.2, -4.56));
  if (kind === 2) {
    // The landing pods carry a heat shield outwards.
    parts.add('dark', at(wide * 0.94, 0.8, 8.9, 0, y + 3.1, 0));
  }
  // The tunnel through to the next.
  const next = turn + Math.PI / 12;
  parts.add('dark', box(5.4, 3.4, 4.4, 0, RING_M * 0.985, 0, next));
  parts.add('grey', box(3.9, 4.1, 5.0, 0, RING_M * 0.985, 0, next));
}

function buildEndurance() {
  const mats = materials();
  const ring = assembly(mats);
  for (let i = 0; i < 12; i++) module(ring, i);
  // Two spokes in to the hub, square trusses with a tunnel inside.
  for (const turn of [0, Math.PI]) {
    ring.add('grey', box(2.1, 20, 2.1, 0, 14, 0, turn));
    for (const [x, z] of [[1.4, 1.4], [-1.4, 1.4], [1.4, -1.4], [-1.4, -1.4]]) ring.add('white', box(0.3, 20, 0.3, x, 14, z, turn));
    for (let y = 6; y < 24; y += 2.5) ring.add('dark', box(3.2, 0.3, 3.2, 0, y, 0, turn));
  }
  ring.add('white', tube(4.4, 9, 0, 0, 0, 4.4, 12), tube(3.1, 4.5, 0, 0, 6.6, 2.4, 12), tube(3.1, 4.5, 0, 0, -6.6, 3.6, 12));
  ring.add('dark', tube(4.6, 1.2, 0, 0, 2.6, 4.6, 12), tube(4.6, 1.2, 0, 0, -2.6, 4.6, 12), tube(1.5, 1.6, 0, 0, 9.4, 1.3, 16));
  ring.add('grey', tube(4.7, 0.5, 0, 0, 0, 4.7, 12), box(1.8, 1.8, 7, 0, 5, 0), box(1.8, 1.8, 7, 0, -5, 0), box(7, 1.6, 5, 5.4, 0, 0), box(7, 1.6, 5, -5.4, 0, 0));

  const root = new Group();
  const wheel = ring.build();
  root.add(wheel);
  const plumes = [];
  // The engine modules burn along the axis.
  for (let i = 0; i < 12; i += 3) {
    const turn = (i / 12) * Math.PI * 2;
    for (const across of [-2, 2]) {
      const x = -Math.sin(turn) * RING_M + Math.cos(turn) * across;
      const y = Math.cos(turn) * RING_M + Math.sin(turn) * across;
      const bell = new Mesh(new CylinderGeometry(0.7, 1.35, 1.8, 18, 1, true), mats.dark);
      bell.material.side = DoubleSide;
      bell.rotation.x = Math.PI / 2;
      bell.position.set(x, y, -5.2);
      wheel.add(bell);
      nozzle(wheel, plumes, mats, x, y, -6, 1.3);
    }
  }
  return { root, wheel, plumes, plumeMat: mats.plume, lengthM: 66, chase: [0.2, -2.4] };
}

/** A body lofted through cross-sections: white above the chine, black tile below. */
function loft(sections) {
  const upper = [];
  const lower = [];
  const outline = ({ z, w, top, bottom }) => [
    [w * 0.42, top], [w * 0.8, top * 0.62], [w, 0], [w * 0.78, -bottom * 0.72], [w * 0.4, -bottom],
  ].flatMap((p, i, all) => (i === 0 ? all.map(([x, y]) => [x, y, z]) : [])).concat([
    [-w * 0.4, -bottom, z], [-w * 0.78, -bottom * 0.72, z], [-w, 0, z], [-w * 0.8, top * 0.62, z], [-w * 0.42, top, z],
  ]);
  const rings = sections.map(outline);
  const n = rings[0].length;
  const tri = (out, a, b, c) => out.push(...a, ...b, ...c);
  for (let s = 0; s + 1 < rings.length; s++) {
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const out = i >= 2 && i <= 6 ? lower : upper;
      const [a, b, c, d] = [rings[s][i], rings[s][j], rings[s + 1][i], rings[s + 1][j]];
      tri(out, a, c, b);
      tri(out, b, c, d);
    }
  }
  const cap = (ring, flip) => {
    for (let i = 1; i + 1 < n; i++) {
      if (flip) tri(lower, ring[0], ring[i + 1], ring[i]);
      else tri(upper, ring[0], ring[i], ring[i + 1]);
    }
  };
  cap(rings[0], true);
  cap(rings[rings.length - 1], false);
  return [upper, lower].map((points) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.computeVertexNormals();
    return geometry;
  });
}

function buildRanger() {
  const mats = materials();
  mats.white.side = DoubleSide;
  mats.dark.side = DoubleSide;
  const parts = assembly(mats);
  const [top, belly] = loft([
    { z: 9.2, w: 1.3, top: 0.12, bottom: 0.2 },
    { z: 8.2, w: 1.9, top: 0.5, bottom: 0.45 },
    { z: 5.2, w: 2.7, top: 1.35, bottom: 0.75 },
    { z: 2.4, w: 3.4, top: 1.95, bottom: 0.9 },
    { z: -3.5, w: 4.7, top: 2.05, bottom: 1.0 },
    { z: -7.4, w: 5.4, top: 1.8, bottom: 0.95 },
    { z: -8.6, w: 5.1, top: 1.45, bottom: 0.8 },
  ]);
  parts.add('white', top);
  parts.add('dark', belly);
  // Engine blocks either side of a sunken deck, and the panel lines on them.
  for (const side of [1, -1]) {
    parts.add('white', box(2.5, 1.5, 6.2, side * 3.3, 1.35, -5.4), box(1.9, 0.4, 5.2, side * 3.3, 2.25, -5.6));
    parts.add('dark', box(2.55, 0.12, 0.14, side * 3.3, 1.7, -3.6), box(2.56, 1.52, 0.12, side * 3.3, 1.35, -6.1), box(1.2, 0.2, 1.7, side * 3.3, 2.42, -4.4));
    parts.add('grey', box(0.5, 0.35, 4.4, side * 1.65, 2.0, -4.9), box(0.9, 0.5, 1.1, side * 3.3, 2.35, -7.4));
    // Stub fins folded along the flanks.
    parts.add('dark', box(0.9, 0.16, 3.4, side * 5.5, 0.25, -6.1), box(0.14, 1.1, 2.2, side * 5.0, 1.0, -7.2));
  }
  parts.add('grey', box(2.4, 0.18, 5.4, 0, 2.1, -4.6), box(1.3, 0.3, 1.3, 0, 2.2, -1.1));
  parts.add('dark', box(1.5, 0.12, 0.12, 0, 2.24, -3.3), box(1.5, 0.12, 0.12, 0, 2.24, -5.6));
  // The windscreen: narrow dark panes round the brow.
  const pane = (x, y, z, w, h, turn) => {
    const geometry = new BoxGeometry(w, h, 0.08);
    geometry.rotateX(-1.05);
    geometry.rotateY(turn);
    geometry.translate(x, y, z);
    return geometry;
  };
  parts.add('glass', pane(-0.62, 1.5, 4.75, 1.1, 1.05, 0), pane(0.62, 1.5, 4.75, 1.1, 1.05, 0), pane(-1.75, 1.22, 4.35, 0.8, 0.95, -0.5), pane(1.75, 1.22, 4.35, 0.8, 0.95, 0.5));
  const root = new Group();
  root.add(parts.build());
  const plumes = [];
  for (const x of [-3.9, -2.7, 2.7, 3.9]) {
    const bell = new Mesh(new CylinderGeometry(0.4, 0.58, 0.9, 16, 1, true), mats.dark);
    bell.rotation.x = Math.PI / 2;
    bell.position.set(x, 1.2, -8.8);
    root.add(bell);
    nozzle(root, plumes, mats, x, 1.2, -9.15, 0.5);
  }
  return { root, wheel: null, plumes, plumeMat: mats.plume, lengthM: 19, chase: [0.36, -2.1] };
}

export const FILM_SHIPS = { endurance: buildEndurance, ranger: buildRanger };
