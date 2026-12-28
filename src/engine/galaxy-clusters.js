import { Vector3 } from 'three';
import { equatorialToVector } from '../astro.js';
import { hashName } from './classify.js';
import { morphCode, morphColour } from './deep-field.js';
import { properName } from './procgen.js';
import { equatorialToEcliptic, MPC_KM, PC_KM } from './units.js';

/**
 * The named groups, clusters and superclusters of galaxies.
 *
 * Each is a real place at its measured distance. The catalogue has the bright
 * members of the near ones; the rest of a cluster's known number are filled in
 * once the camera is close, packed towards the middle and mostly elliptical,
 * as they are in every cluster that has been photographed.
 */

const LABEL = { group: 'Galaxy group', cluster: 'Galaxy cluster', supercluster: 'Supercluster' };
/** How close, in its own radii, before the rest of a cluster is filled in. */
const NEAR = 7;

function randomFrom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function direction(random, out) {
  const z = random() * 2 - 1;
  const a = random() * Math.PI * 2;
  const s = Math.sqrt(1 - z * z);
  return out.set(s * Math.cos(a), z, s * Math.sin(a));
}

/** The galaxies of a cluster that no catalogue here lists. */
function fillIn(cluster, listed) {
  const random = randomFrom(hashName(cluster.key));
  const galaxies = [];
  const loose = cluster.type === 'group';
  // The count given is of bright members; there are as many again to be seen.
  const wanted = Math.max(0, Math.round(cluster.members * (loose ? 1 : 1.7)) - listed);
  for (let q = 0; q < wanted; q++) {
    const chief = q === 0 && listed === 0;
    // Thickest in the middle, thinning as clusters do: half within a third.
    const out = chief ? 0 : cluster.radiusMpc * (loose ? 0.6 * random() : 0.11 * Math.sqrt(1 / (1 - random() * 0.975) - 1));
    const at = direction(random, new Vector3()).multiplyScalar(out).add(cluster.worldMpc);
    const luminosity = chief ? (loose ? 1.6 : 6) : 0.04 * 60 ** (random() ** 1.7);
    const roll = random() + (loose ? 0.45 : 0) + 0.3 * Math.min(out / cluster.radiusMpc, 1);
    const morph = chief ? 'E' : roll < 0.45 ? 'E' : roll < 0.82 ? 'S0' : roll < 1.05 ? 'Sb' : roll < 1.25 ? 'SBb' : 'Sc';
    const n = direction(random, new Vector3());
    const u = direction(random, new Vector3());
    u.addScaledVector(n, -u.dot(n)).normalize();
    const code = morphCode(morph);
    const seed = hashName(`${cluster.key}:${q}`);
    const key = `cgm:${cluster.id}:${q}`;
    galaxies.push({
      id: key, key, seed, u, n, luminosity,
      w: new Vector3().crossVectors(n, u).normalize(),
      name: luminosity > 0.5 ? `${properName(randomFrom(seed))} Galaxy` : `${cluster.id} member ${q + 1}`,
      // Seen together, against each other and not a sky, they read brighter.
      shine: chief ? 1.9 : 1.6,
      kind: 'generated', morphLabel: morph, morph: code, colour: morphColour(morph),
      center: at.multiplyScalar(MPC_KM),
      radiusKm: 15000 * luminosity ** 0.42 * (chief && !loose ? 2 : 0.8 + random() * 0.4) * PC_KM,
      holeMassSol: (code < 1.5 ? 2e8 : 1.2e7) * luminosity ** 1.3,
    });
  }
  return galaxies;
}

export class GalaxyClusters {
  /** @param places every catalogued galaxy's position in km, to count who is there already */
  constructor(rows, places) {
    this.places = places;
    this.byKey = new Map(rows.map((row) => {
      const way = equatorialToVector(row.ra, row.dec);
      equatorialToEcliptic(way);
      const worldMpc = new Vector3(way.x, way.y, way.z).normalize().multiplyScalar(row.d);
      const key = `gc:${row.id}`;
      return [key, {
        key, id: row.id, type: row.k, label: LABEL[row.k], row, members: row.n, radiusMpc: row.r, worldMpc,
        world: worldMpc.clone().multiplyScalar(MPC_KM), radiusKm: row.r * MPC_KM,
      }];
    }));
    /** The filled-in members of whichever clusters the camera is close to. */
    this.near = new Map();
  }

  /** Fills and empties clusters as the camera moves. True when any changed. */
  update(cameraKm) {
    let changed = false;
    for (const cluster of this.byKey.values()) {
      if (!cluster.members) continue;
      const away = cluster.world.distanceTo(cameraKm) / cluster.radiusKm;
      const has = this.near.has(cluster.key);
      if (!has && away < NEAR) {
        this.near.set(cluster.key, fillIn(cluster, this._listed(cluster)));
        changed = true;
      } else if (has && away > NEAR * 1.15) {
        this.near.delete(cluster.key);
        changed = true;
      }
    }
    return changed;
  }

  _listed(cluster) {
    let count = 0;
    const reach = (cluster.radiusKm * 1.2) ** 2;
    this.listed ??= this.places();
    for (const at of this.listed) if (cluster.world.distanceToSquared(at) < reach) count++;
    return count;
  }
}
