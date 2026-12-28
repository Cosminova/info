import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';
import { build } from './find-build.js';

/**
 * Models for the ground, made off the main thread so that landing does not
 * stutter while half a dozen animals are being worked out. Each is made once.
 */
const made = new Map();
const waiting = new Map();
let worker;
let next = 1;

function start() {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./find-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const wait = waiting.get(data.id);
      waiting.delete(data.id);
      if (data.error) wait?.fail(new Error(data.error));
      else wait?.done(data.made);
    };
    worker.onerror = (event) => {
      // Somewhere workers cannot load: make what was asked for here instead.
      console.warn('Building models on the main thread:', event.message);
      worker = null;
      for (const wait of waiting.values()) wait.retry();
      waiting.clear();
    };
  } catch (error) {
    console.warn('Building models on the main thread:', error);
    worker = null;
  }
  return worker;
}

/** How tall a model is, and how wide where a person would walk into it. */
function footprint(geometry) {
  const p = geometry.attributes.position, reach = [];
  let top = 0;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    top = Math.max(top, y);
    if (y > 0.3 && y < 1.9) reach.push(Math.hypot(p.getX(i), p.getZ(i)));
  }
  reach.sort((a, b) => a - b);
  geometry.boundingSphere ??= new Sphere(new Vector3(), 1);
  return { topM: top, footM: reach.length ? reach[Math.floor(reach.length * 0.93)] : 0, reachM: geometry.boundingSphere.radius };
}

/** @returns {Promise<{geometry: BufferGeometry, figures: object}>} */
export function model(order) {
  const key = JSON.stringify(order);
  if (!made.has(key)) {
    const here = () => Promise.resolve().then(() => build(order));
    const answer = start()
      ? new Promise((done, fail) => {
        const id = next++;
        waiting.set(id, { done, fail, retry: () => here().then(done, fail) });
        worker.postMessage({ id, order });
      })
      : here();
    made.set(key, answer.then(({ arrays, index, figures }) => {
      const geometry = new BufferGeometry();
      for (const a of arrays) geometry.setAttribute(a.name, new BufferAttribute(a.array, a.size));
      geometry.setIndex(new BufferAttribute(index, 1));
      geometry.computeBoundingSphere();
      return { geometry, figures: { ...figures, ...footprint(geometry) } };
    }));
    made.get(key).catch(() => made.delete(key));
  }
  return made.get(key);
}
