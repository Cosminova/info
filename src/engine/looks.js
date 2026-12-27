import { createRings } from './rings.js';
import { previewSpec } from './exo-system.js';
import { starTint } from './stellar.js';
import { Color } from 'three';

/**
 * What a place looks like, by its key, whether or not it has been built: the
 * description `portrait.js` makes its pictures from. A barycentre is
 * shown as the two bodies that circle it.
 */
export function createLooks({
  bodyByKey, moonSpec, textures, exoSystem, destOf, starProfile, pairOf, holeSpec, deepObjects, galaxyFrame, craftSpec,
}) {
  /** The real maps of a body of the Sun's, on a planet that is only for a picture. */
  const dress = (key, spec) => (planet, done) => textures().loadFar(key).then((maps) => {
    if (maps.colour) planet.setColourMap(maps.colour);
    if (maps.night) planet.setNightMap(maps.night);
    if (maps.ocean) planet.setOceanMap(maps.ocean);
    if (maps.clouds && key === 'earth') planet.setCloudMap(maps.clouds);
    if (maps.dem) planet.setDemMap(maps.dem, maps.demInfo);
    if (maps.norm) planet.setNormalMap(maps.norm);
    if (!maps.rings || !spec.rings) return done(null);
    const { innerKm, outerKm } = spec.rings;
    const rings = createRings({ innerKm, outerKm, planetRadiusKm: planet.radius, texture: maps.rings });
    planet.spin.add(rings.mesh);
    planet.setRings(maps.rings, innerKm, outerKm);
    return done({ ...rings, outerKm });
  });

  /** The colour of a star's light, with its brightness taken out. */
  const lightOf = (teff) => {
    if (!teff) return null;
    const [r, g, b] = starTint(teff);
    const peak = Math.max(r, g, b, 1e-6);
    return new Color(0.5 + (0.5 * r) / peak, 0.5 + (0.5 * g) / peak, 0.5 + (0.5 * b) / peak);
  };

  const sunLook = ({ cls, teff, radiusSol, massSol, name, spec, nature }) => {
    if (cls === 'black-hole') return { kind: 'hole', spec: spec ?? { key: name, name, massSol, spin: 0.6, brightness: 0.8 } };
    if (cls === 'neutron-star') return { kind: 'neutron', spec: spec ?? { key: name, name, type: 'pulsar', periodS: 0.4, massSol, ra: 0, dec: 0, distPc: 0 } };
    return { kind: 'star', teff, radiusSol, name, nature };
  };

  const SUN_PART = { 'black-hole': 'dark', 'neutron-star': 'neutron' };
  const sunPart = (cls, teff) => ({ kind: SUN_PART[cls] ?? 'star', teff });
  /** What goes round a barycentre. */
  const pairLook = (key) => {
    if (key === 'pluto:bary') return { kind: 'pair', parts: [{ colour: 0xcdb596 }, { colour: 0x9a938c }], ratio: 0.122 };
    const exo = exoSystem();
    if (exo && key.startsWith(`${exo.key}:bary`)) {
      const point = exo.barycentres().find((p) => p.key === key);
      if (point?.moon) return { kind: 'pair', parts: [{ colour: 0xb09c84 }, { colour: 0x8f8b88 }], ratio: point.moon.share / Math.max(1 - point.moon.share, 0.1) };
      const [a, b] = exo.suns;
      if (point && b) return { kind: 'pair', parts: [sunPart(a.cls, a.teff), sunPart(b.cls, b.teff)], ratio: (b.massSol || 1) / (a.massSol || 1) };
    }
    const pair = pairOf(key);
    if (pair && key === pair.baryKey) return { kind: 'pair', parts: [{ kind: 'dark' }, sunPart(pair.kind, pair.teff)], ratio: (pair.massB || 5) / (pair.massA || 10) };
    return null;
  };

  return function looksOf(key) {
    const craft = craftSpec(key);
    if (craft) return { kind: 'craft', model: craft.model };
    const between = pairLook(key);
    if (between) return between;
    if (key === 'sun') return { kind: 'star', teff: 5772, radiusSol: 1, name: 'Sun', map: () => textures().loadFar('sun').then((maps) => maps.colour) };
    const body = bodyByKey.get(key);
    if (body) return { kind: 'planet', spec: moonSpec(body), maps: dress(key, body) };

    const exo = exoSystem();
    if (exo) {
      const sun = exo.suns.find((s) => s.key === key);
      if (sun) return sunLook({ ...sun, spec: sun.star.spec, name: sun.name ?? key });
      const item = exo.planets.find((p) => p.spec.key === key);
      if (item) return { kind: 'planet', spec: item.spec, ringName: item.rings ? item.spec.name : null, sunColour: lightOf(exo.system.teff) };
      const moon = exo.moons.find((m) => m.spec.key === key);
      if (moon) return { kind: 'planet', spec: moon.spec, sunColour: lightOf(exo.system.teff) };
    }

    const pair = pairOf(key);
    if (pair && key === pair.partnerKey && pair.kind === 'star') return { kind: 'star', teff: pair.teff, radiusSol: pair.radiusSol, name: pair.name };
    const hole = holeSpec(key);
    if (hole) return { kind: 'hole', spec: hole };
    if (pair) return sunLook({ cls: pair.kind, massSol: pair.massB, teff: pair.teff, radiusSol: pair.radiusSol, name: pair.name });

    const dest = destOf(key);
    if (dest?.kind === 'galaxy') return { kind: 'galaxy', frame: galaxyFrame(dest) };
    if (dest?.kind === 'neutron-star') return { kind: 'neutron', spec: dest.spec };
    if (dest?.kind === 'nebula' || dest?.kind === 'cluster') return { kind: 'cloud', item: deepObjects.copyOf(key) };
    if (dest?.kind === 'star') {
      const { teff, radiusSol } = starProfile(dest);
      return sunLook({ cls: dest.system?.starClass, nature: dest.system?.nature ?? dest.figures?.nature, teff, radiusSol, massSol: dest.system?.massSol ?? 1, name: dest.name });
    }
    if (dest?.kind === 'exo-planet') {
      const made = previewSpec(dest.system, key);
      return made && { kind: 'planet', ...made, sunColour: lightOf(dest.system.teff) };
    }
    return null;
  };
}
