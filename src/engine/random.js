/**
 * Mulberry32: the generator the cosmos cells use too. A star's colour is drawn
 * when its cell is filled and drawn again when its system is built, and the two
 * only agree if they come out of the same generator from the same seed.
 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
