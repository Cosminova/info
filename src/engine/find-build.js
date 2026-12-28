import { rng } from './classify.js';
import { buildSpecies } from './creatures.js';
import * as more from './find-formations.js';
import { crystalCluster, geyserVent, giantBones, glowingCave, stoneArch, stoneSpire, wreck } from './find-shapes.js';

const SHAPES = {
  crystal: crystalCluster, vent: geyserVent, bones: giantBones, cave: glowingCave, arch: stoneArch, spire: stoneSpire, wreck,
  columns: more.basaltColumns, balanced: more.balancedRock, mushroom: more.mushroomRock, blades: more.iceBlades, terraces: more.terraces,
  sphere: more.stoneSphere, geode: more.geode, wave: more.rockWave, needles: more.stoneNeedles, glass: more.glassShards, forest: more.stoneForest,
  shell: more.giantShell, eggs: more.eggNest, holed: more.holedRock, tufa: more.tufaTower, fulgurite: more.lightningGlass, meteorite: more.meteorite,
  probe: more.lostProbe, ring: more.stoneRing, dome: more.onionDome, skull: more.loneSkull, spatter: more.spatterCone,
};

/** Makes one model from an order: a species, or a shape by name with its colours. */
export function build(order) {
  const { geometry, figures } = order.species
    ? buildSpecies(order.species)
    : { geometry: SHAPES[order.shape](rng(order.seed), ...(order.colours ?? [])), figures: {} };
  const arrays = Object.entries(geometry.attributes).map(([name, a]) => ({ name, size: a.itemSize, array: a.array }));
  return { arrays, index: Uint32Array.from(geometry.index.array), figures };
}
