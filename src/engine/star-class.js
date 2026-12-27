/**
 * What to call a star: "Red dwarf", "Orange giant", "White dwarf".
 *
 * Its spectral type says outright how swollen it is, when the catalogue has the
 * whole of it. Where it has only a temperature, the size against a grown star
 * of that temperature says the same thing.
 */

/** Radius of an ordinary, hydrogen-burning star by temperature, in Suns. */
const GROWN = [[2300, 0.1], [3000, 0.18], [3500, 0.42], [3900, 0.6], [4500, 0.72], [5300, 0.88], [5800, 1], [6500, 1.35], [7500, 1.65], [9600, 2.1], [15000, 3], [22000, 5], [30000, 7.5], [42000, 12]];

function grownRadius(teff) {
  if (teff <= GROWN[0][0]) return GROWN[0][1];
  for (let i = 1; i < GROWN.length; i++) {
    const [t0, r0] = GROWN[i - 1];
    const [t1, r1] = GROWN[i];
    if (teff <= t1) return r0 + ((r1 - r0) * (teff - t0)) / (t1 - t0);
  }
  return GROWN[GROWN.length - 1][1];
}

/** Roman numerals after the temperature class, longest first. */
const SIZE_CLASS = /(?:^|[^A-Za-z])(III|II|IV|VI|V|Ia-?0|Ia\+|Iab|Ia|Ib|I)(?![A-HJ-UW-Z])/;

function sizeOf({ spect, teff, radiusSol }) {
  // "IV-V" is a star only thinking about swelling.
  const numeral = /IV\s*[-/]\s*V(?![A-Z])/.test(spect ?? '') ? 'V' : SIZE_CLASS.exec(spect ?? '')?.[1];
  if (numeral) {
    if (/0|\+/.test(numeral)) return 'hypergiant';
    if (numeral === 'II' || numeral === 'III') return 'giant';
    if (numeral === 'IV') return 'subgiant';
    if (numeral === 'V') return 'dwarf';
    if (numeral === 'VI') return 'subdwarf';
    return 'supergiant';
  }
  if (!radiusSol) return 'dwarf';
  const swollen = radiusSol / grownRadius(teff);
  const light = radiusSol ** 2 * (teff / 5772) ** 4;
  if (swollen > 4 && light > 3e4) return 'supergiant';
  // Hot stars grow a good deal within their ordinary lives.
  if (teff > 10000) return swollen > 3.5 ? 'giant' : 'dwarf';
  if (swollen > 3.4) return 'giant';
  return swollen > 1.9 && teff > 4000 ? 'subgiant' : 'dwarf';
}

function colourOf(teff, size) {
  const big = size === 'giant' || size === 'supergiant' || size === 'hypergiant';
  // Giants run cooler for the same letter, and are called red a little sooner.
  if (teff < (big ? 4400 : 3950)) return 'Red';
  if (teff < (big ? 4900 : 5300)) return 'Orange';
  if (teff < (big ? 7000 : 6000)) return 'Yellow';
  if (teff < 7400) return 'Yellow\u2013white';
  if (teff < (size === 'supergiant' ? 9500 : 10200)) return 'White';
  if (size === 'supergiant' || size === 'hypergiant') return 'Blue';
  return teff < 25000 ? 'Blue\u2013white' : 'Blue';
}

const COMPACT = { 'white-dwarf': 'White dwarf', 'neutron-star': 'Neutron star', 'black-hole': 'Black hole' };

/**
 * @param {{spect?: string, teff: number, radiusSol?: number, massSol?: number, cls?: string}} star
 */
export function starClass(star) {
  const { spect, teff, radiusSol, massSol, cls } = star;
  if (COMPACT[cls]) return COMPACT[cls];
  const type = spect?.trim() ?? '';
  if (/^D[ABCOQZX]/.test(type) || (radiusSol && radiusSol < 0.035 && teff > 3000)) return 'White dwarf';
  if (/^W[NCOR]/.test(type)) return 'Wolf\u2013Rayet star';
  if (/^(C[\d\-(,]|C$|R\d|N\d|CN)/.test(type)) return 'Carbon star';
  if (/^[LTY]\d/.test(type) || (teff < 2300 && (radiusSol ?? 0.1) < 1)) return massSol > 0.078 ? 'Red dwarf' : 'Brown dwarf';
  if (/^sd[OB]/.test(type)) return 'Hot subdwarf';
  const size = sizeOf(star);
  const colour = colourOf(teff, size);
  // "White dwarf" and "blue dwarf" mean something else altogether.
  if (size === 'dwarf' && teff >= 7400) return `${colour} star`;
  return `${colour} ${size}`;
}
