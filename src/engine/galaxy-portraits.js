/**
 * Well-known galaxies as their photographs show them.
 *
 * Everything else in the catalogue has its arms, bulge and dust drawn from its
 * Hubble type and its name. These have been photographed well enough that
 * people know the picture, so what is set here replaces what was drawn. Only
 * the features that make the picture recognisable are given; a galaxy's size,
 * tilt and position angle are measured, and come from the catalogue, except
 * `tilt`, in degrees from face-on, where a thick bulge hides how the disc lies.
 *
 * `pitch` is in degrees; `bulge`, `bar`, `disc` and `dust` are multiples of the
 * family's usual; radii are fractions of the galaxy's own.
 */
export const GALAXY_PORTRAITS = {
  // Andromeda: a big yellow bulge, tight faint arms and one broad ring of dust and young stars.
  'NGC 224': { arms: 2, pitch: 8, contrast: 0.6, bulge: 1.5, ring: [0.5, 0.07, 1.7], fray: 0.4, dust: 1.5, young: -0.1, knots: 0.7, warp: 0.06 },
  // Triangulum: ragged, open and blue, with almost no bulge.
  'NGC 598': { arms: 2, pitch: 29, contrast: 0.95, bulge: 0.15, fray: 0.85, dust: 0.7, young: 0.25, knots: 3.2 },
  // Whirlpool: the two-armed grand design.
  NGC5194: { arms: 2, pitch: 20, contrast: 1.6, bulge: 0.75, fray: 0.12, dust: 1.6, young: 0.1, knots: 2.8 },
  // Bode's: smooth golden middle, two clean arms.
  'NGC 3031': { arms: 2, pitch: 14, contrast: 1.35, bulge: 1.8, fray: 0.12, dust: 0.9, young: 0, knots: 1.2 },
  // Cigar: a dusty edge-on starburst blowing red hydrogen out of both faces.
  'NGC 3034': { tilt: 80, arms: 2, contrast: 0, bulge: 0.8, fray: 0.9, dust: 1.9, young: 0.1, knots: 4, outflow: 1 },
  // Virgo A: a huge round elliptical with a jet from its nucleus.
  'NGC 4486': { flattening: 0.92, agn: 2.2, jet: 0.12 },
  // Pinwheel: many loose, lopsided arms strung with pink knots.
  'NGC 5457': { arms: 4, pitch: 25, contrast: 1.25, bulge: 0.3, fray: 0.5, lopsided: 0.45, dust: 0.7, young: 0.22, knots: 3.2 },
  // Sombrero: an enormous bulge and a hard dark rim.
  'NGC 4594': { tilt: 83, arms: 2, contrast: 0.1, bulge: 2.6, bulgeSize: 2.3, ring: [0.66, 0.05, 1.2], dust: 2, dustRim: 0.66, young: -0.6, knots: 0.1 },
  // Centaurus A: a bright elliptical crossed by a thick dark band.
  'NGC 5128': { morph: 0, flattening: 0.86, dustDisc: 0.36, agn: 0.8 },
  // Sculptor: a dusty, mottled starburst seen nearly on edge.
  'NGC 253': { arms: 2, pitch: 15, contrast: 0.9, bulge: 0.5, bar: 0.9, fray: 0.65, dust: 1.8, young: 0.1, knots: 2.6 },
  // The textbook barred spiral: a long straight bar and an arm from each end.
  'NGC 1300': { arms: 2, pitch: 11, contrast: 1.6, bulge: 0.7, bar: 1.75, fray: 0.05, dust: 1, young: 0.05, knots: 1.4 },
  'NGC 1365': { arms: 2, pitch: 18, contrast: 1.6, bulge: 0.8, bar: 1.65, fray: 0.12, dust: 1.4, young: 0.1, knots: 2 },
  // Southern Pinwheel.
  'NGC 5236': { arms: 2, pitch: 17, contrast: 1.45, bulge: 0.6, bar: 0.85, fray: 0.25, dust: 1.3, young: 0.15, knots: 3.8 },
  // Messier 74: the face-on grand design.
  NGC0628: { arms: 2, pitch: 17, contrast: 1.45, bulge: 0.45, fray: 0.2, dust: 0.9, young: 0.15, knots: 2.4 },
  NGC6946: { arms: 4, pitch: 25, contrast: 1.25, bulge: 0.3, fray: 0.4, lopsided: 0.2, dust: 1.1, young: 0.2, knots: 3.8 },
  // Black Eye: a smooth disc with one dark collar round the middle.
  'NGC 4826': { arms: 2, pitch: 9, contrast: 0.3, bulge: 1.3, fray: 0.2, dust: 2, dustRim: 0.2, young: -0.45, knots: 0.2 },
  // Messier 94: a small, brilliant ring of new stars.
  'NGC 4736': { arms: 3, pitch: 9, contrast: 0.45, bulge: 1.3, ring: [0.24, 0.035, 3.2], fray: 0.5, dust: 0.9, young: 0, knots: 1.6 },
  // Sunflower and NGC 2841: short patches of arm all over, no overall pattern.
  'NGC 5055': { arms: 5, pitch: 15, contrast: 0.75, bulge: 0.9, fray: 1, dust: 1.3, young: 0, knots: 1.4 },
  'NGC 2841': { arms: 6, pitch: 9, contrast: 0.7, bulge: 1.4, fray: 0.95, dust: 1.2, young: -0.15, knots: 0.8 },
  // Seen on edge: a slim disc split by its own dust.
  'NGC 4565': { tilt: 87, arms: 2, pitch: 12, contrast: 0.8, bulge: 1.2, dust: 2, fray: 0.3, young: -0.1, knots: 0.6 },
  'NGC 891': { tilt: 88, arms: 2, pitch: 12, contrast: 0.7, bulge: 1, dust: 2.2, fray: 0.4, young: -0.05, knots: 0.7 },
  'NGC 4631': { arms: 2, contrast: 0.5, bulge: 0.25, dust: 1, fray: 0.9, lopsided: 0.4, young: 0.25, knots: 3.5 },
  'NGC 4258': { arms: 2, pitch: 14, contrast: 1.2, bulge: 1, bar: 0.7, fray: 0.25, dust: 1.2, young: 0.05, knots: 1.8, agn: 1 },
  'NGC 4321': { arms: 2, pitch: 16, contrast: 1.45, bulge: 0.8, bar: 0.6, fray: 0.15, dust: 1.1, young: 0.1, knots: 2 },
  'NGC 6744': { arms: 4, pitch: 14, contrast: 0.9, bulge: 0.9, bar: 0.6, ring: [0.3, 0.05, 1.5], fray: 0.6, dust: 0.9, young: 0.1, knots: 2 },
  'NGC 1232': { arms: 5, pitch: 21, contrast: 1.15, bulge: 0.5, bar: 0.4, fray: 0.4, dust: 0.8, young: 0.2, knots: 2.4 },
  // The Clouds: a fat off-centre bar with one stub of an arm, and a ragged wedge.
  LMC: { arms: 1, pitch: 26, contrast: 0.55, fray: 0.6, dust: 0.5, young: 0.2, knots: 4 },
  SMC: { arms: 1, contrast: 0, fray: 0.4, dust: 0.3, young: 0.1, knots: 2 },
  // Antennae: two discs colliding, long tails thrown out.
  'NGC 4038': { arms: 2, contrast: 0.7, bulge: 0.6, fray: 0.9, lopsided: 0.6, tidal: 1.6, dust: 1.6, young: 0.25, knots: 4 },
  'Tadpole Galaxy': { arms: 2, pitch: 22, contrast: 1, bulge: 0.8, bar: 0.4, fray: 0.4, tidal: 1.8, dust: 1, young: 0.15, knots: 2.4 },
  // Ring galaxies: the Cartwheel with its spokes, Hoag's with nothing between ring and core.
  'Cartwheel Galaxy': { arms: 9, pitch: 48, contrast: 0.5, bulge: 0.5, disc: 0.2, ring: [0.82, 0.05, 26], fray: 0.3, dust: 0.3, young: 0.35, knots: 4 },
  "Hoag's Object": { arms: 2, contrast: 0, bulge: 1.6, disc: 0.05, ring: [0.8, 0.09, 260], fray: 0, dust: 0, young: 0.3, knots: 1.5 },
  'NGC 4650A': { bulge: 0.8, polar: 0.85, dust: 0.4 },
  // Swallowed galaxies left shells and stray dust round Fornax A.
  'NGC 1316': { morph: 0, flattening: 0.72, shells: 4, dustDisc: 0.1, agn: 0.5 },
  'NGC 1275': { morph: 0, flattening: 0.85, agn: 2.4, outflow: 0.6 },
};
