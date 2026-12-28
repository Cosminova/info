import { build } from './find-build.js';

self.onmessage = ({ data: { id, order } }) => {
  try {
    const made = build(order);
    self.postMessage({ id, made }, made.arrays.map((a) => a.array.buffer).concat(made.index.buffer));
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
