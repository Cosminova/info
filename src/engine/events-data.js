/**
 * Things that happen: stars blowing up, stars running into each other, and
 * eclipses. Each star event is a run of keyframes, `t` in seconds of the
 * showing, between which every figure is eased; engine/events.js draws them.
 *
 * Sizes are squeezed. An exploding star grows a million times over, so the
 * blast is drawn to a scale of its own, and `stage` says what is really there.
 */

/** Emission-line colours, as the narrow-band photographs of real remnants show them. */
const HYDROGEN = [1.0, 0.2, 0.17];
const OXYGEN = [0.18, 0.75, 0.68];
const SULPHUR = [1.0, 0.36, 0.1];
const IRON = [1.0, 0.62, 0.28];
const SILICON = [0.45, 0.62, 1.0];
const SHOCKED = [0.3, 0.5, 1.0];
const GOLD = [1.0, 0.24, 0.1];
const DUST = [0.62, 0.3, 0.16];

/** How each kind of explosion looks when nothing else is said of it. */
const NOTHING = {
  a: 0, b: 0, sep: 0, bridge: 0, disc: 0, cocoon: 0, flash: 0, grow: 0, heat: 0, temp: 9000, core: 0, gas: 0, thick: 0,
  rim: 0, jet: 0, rings: 0, echo: 0, ripple: 0, pulsar: 0,
};
const frame = (t, stage, note, values) => ({ t, stage, note, ...values });

/**
 * The kinds. `outer`, `middle` and `inner` colour the debris by depth; `clump`
 * how broken it is, `fingers` how far drawn out along the blast, `rays` thin
 * straight threads, `waist` how pinched, `hollow` where its inside starts.
 */
export const EVENT_KINDS = {
  // A red supergiant's core falls in. Torn, clumpy, red with hydrogen.
  plateau: {
    label: 'Core-collapse supernova', type: 'Type II', group: 'Supernovas',
    looks: { outer: HYDROGEN, middle: SULPHUR, inner: OXYGEN, rimColour: SHOCKED, clump: 1, fingers: 0.55, rays: 0, waist: 0.12, hollow: 0.2, lumps: 1.5, starA: 3500, granules: 1 },
    run: [
      frame(0, 'A red supergiant', 'Its core has burned all the way to iron, and iron gives no more heat.', { a: 0.17 }),
      frame(5, 'The core falls in', 'In a quarter of a second the core collapses into a ball 20 km wide.', { a: 0.15 }),
      frame(6.2, 'The shock breaks out', 'Hours later the blast reaches the surface in a flash of ultraviolet light.', { a: 0.16, flash: 0.5, temp: 30000 }),
      frame(7.4, 'The shock breaks out', 'Hours later the blast reaches the surface in a flash of ultraviolet light.', { a: 0, flash: 3.2, grow: 0.17, heat: 5, core: 1, temp: 40000, thick: 1 }),
      frame(12, '10 days', 'The fireball is bigger than the orbit of Neptune, and still 12,000 degrees.', { flash: 0.9, grow: 0.34, heat: 2.6, core: 0.95, temp: 12000, thick: 1, gas: 0.2 }),
      frame(20, '3 months', 'Hydrogen holds its glow steady for a hundred days: the plateau.', { flash: 0.25, grow: 0.52, heat: 1.5, core: 0.72, temp: 5600, thick: 0.8, gas: 0.8 }),
      frame(28, '1 year', 'The gas thins, and the elements made inside show through.', { grow: 0.7, heat: 0.7, core: 0.3, temp: 4200, thick: 0.4, gas: 1.3, rim: 0.2 }),
      frame(40, '1,000 years', 'What is left: a cloud of new oxygen, sulphur and iron, and a spinning neutron star.', { grow: 0.94, core: 0, gas: 1.15, thick: 0.18, rim: 0.7, pulsar: 1 }),
    ],
  },
  // A blue supergiant inside three rings it had thrown off before.
  ringed: {
    label: 'Core-collapse supernova', type: 'Type II, peculiar', group: 'Supernovas',
    looks: { outer: HYDROGEN, middle: [0.75, 0.35, 0.8], inner: OXYGEN, rimColour: [0.7, 0.75, 1], clump: 0.8, fingers: 0.3, rays: 0, waist: 0.5, hollow: 0, lumps: 1.8, starA: 17000, granules: 0.3 },
    run: [
      frame(0, 'A blue supergiant', 'Sanduleak -69 202. Three rings of gas hang round it, thrown off 20,000 years before.', { a: 0.09, rings: 0.22 }),
      frame(6, 'The core falls in', 'Neutrinos reach the Earth first, three hours ahead of the light.', { a: 0.085, rings: 0.22 }),
      frame(7.4, 'The flash', '23 February 1987: the nearest supernova seen since the telescope was invented.', { flash: 3, grow: 0.09, heat: 5, core: 1, temp: 40000, thick: 1, rings: 0.3 }),
      frame(12, '3 months', 'The flash has reached the rings, and they light up.', { flash: 0.7, grow: 0.17, heat: 2.2, core: 0.9, temp: 5800, thick: 1, gas: 0.3, rings: 1 }),
      frame(22, '10 years', 'The debris fades. The rings are still glowing from the flash.', { grow: 0.27, heat: 0.4, core: 0.4, temp: 4200, thick: 0.5, gas: 1.2, rings: 0.6 }),
      frame(32, '20 years', 'The blast wave hits the inner ring, and it lights up in beads.', { grow: 0.4, gas: 1, thick: 0.3, rings: 2.2, rim: 0.4 }),
      frame(42, 'Today', 'The ring is being torn apart from inside. A neutron star hides in the dust.', { grow: 0.5, gas: 0.9, thick: 0.25, rings: 1.7, rim: 0.6 }),
    ],
  },
  // Most of its hydrogen already stripped: many-coloured knots, and jets.
  stripped: {
    label: 'Core-collapse supernova', type: 'Type IIb', group: 'Supernovas',
    looks: { outer: [1, 0.24, 0.1], middle: [1, 0.68, 0.2], inner: [0.15, 0.95, 0.5], rimColour: [0.15, 0.42, 1], clump: 1.35, fingers: 0.12, rays: 0.1, waist: 0, hollow: 0.66, lumps: 2.6, starA: 5200, starB: 14000, granules: 0.8 },
    run: [
      frame(0, 'A star being robbed', 'A close companion has pulled away nearly all of its hydrogen.', { a: 0.12, b: 0.055, sep: 0.27, bridge: 0.7 }),
      frame(6, 'The core falls in', 'With so little left on top, the blast gets out fast.', { a: 0.11, b: 0.055, sep: 0.27, bridge: 0.5 }),
      frame(7.4, 'The shock breaks out', 'First a flash from the thin hydrogen skin.', { b: 0.05, sep: 0.27, flash: 3, grow: 0.14, heat: 5, core: 1, temp: 40000, thick: 1 }),
      frame(12, '3 weeks', 'Then a second peak, lit by radioactive nickel made in the blast.', { flash: 0.7, grow: 0.32, heat: 2.3, core: 0.8, temp: 8500, thick: 1, gas: 0.4 }),
      frame(22, '1 year', 'Clear gas already: oxygen, sulphur and calcium in separate knots.', { grow: 0.6, heat: 0.4, core: 0.2, temp: 4500, thick: 0.4, gas: 1.3, rim: 0.3, jet: 0.12 }),
      frame(40, '350 years', 'A shell of knots flying at 5,000 km a second, with a jet out of each side.', { grow: 0.9, gas: 0.8, thick: 0.1, rim: 1.1, jet: 0.2, pulsar: 0.4 }),
    ],
  },
  // A white dwarf fed by a companion goes off whole: round, even, layered.
  whitedwarf: {
    label: 'White dwarf supernova', type: 'Type Ia', group: 'Supernovas',
    looks: { outer: SILICON, middle: IRON, inner: [1, 0.42, 0.22], rimColour: [0.35, 0.6, 1], clump: 0.42, fingers: 0, rays: 0, waist: 0, hollow: 0.25, lumps: 3.4, starA: 30000, starB: 4600, granules: 0.7 },
    run: [
      frame(0, 'A white dwarf, feeding', 'Gas from a companion star piles up on it, nearing the most a white dwarf can hold.', { a: 0.022, b: 0.15, sep: 0.4, bridge: 1, disc: 1 }),
      frame(6, '1.4 times the Sun', 'Carbon catches fire in the middle. There is nothing to put it out.', { a: 0.02, b: 0.15, sep: 0.4, bridge: 1, disc: 1.2, flash: 0.2, temp: 40000 }),
      frame(7.2, 'It burns whole', 'The entire star is gone in two seconds.', { b: 0.15, sep: 0.4, flash: 3.4, grow: 0.1, heat: 6, core: 1, temp: 45000, thick: 1.2 }),
      frame(12, '19 days', 'As bright as five billion Suns, and always about the same: a measuring stick for the universe.', { b: 0.13, sep: 0.42, flash: 1.3, grow: 0.36, heat: 3, core: 0.94, temp: 12500, thick: 1.2, gas: 0.2 }),
      frame(20, '2 months', 'Lit from inside by nickel decaying to cobalt, then to iron.', { b: 0.12, sep: 0.5, flash: 0.2, grow: 0.56, heat: 1.2, core: 0.6, temp: 6000, thick: 0.8, gas: 0.8 }),
      frame(28, '1 year', 'Half a Sun of iron, glowing. No star is left at the centre.', { b: 0.1, sep: 0.72, grow: 0.72, heat: 0.3, core: 0.2, temp: 4500, thick: 0.4, gas: 1.1, rim: 0.3 }),
      frame(40, '450 years', 'A nearly perfect ball, with a thin blue shock wave for a skin.', { b: 0, sep: 0.9, grow: 0.95, gas: 0.7, thick: 0.12, rim: 1.7 }),
    ],
  },
  // Two white dwarfs, and nothing at all left over.
  twodwarfs: {
    label: 'White dwarf supernova', type: 'Type Ia, two white dwarfs', group: 'Supernovas',
    looks: { outer: [0.6, 0.72, 1], middle: SILICON, inner: IRON, rimColour: [0.45, 0.7, 1], clump: 0.25, fingers: 0, rays: 0.12, waist: 0.1, hollow: 0.45, lumps: 2.6, starA: 26000, starB: 18000, granules: 0.1 },
    run: [
      frame(0, 'Two white dwarfs', 'Each the size of the Earth and the weight of a Sun, circling closer.', { a: 0.034, b: 0.044, sep: 0.3 }),
      frame(6.5, 'Touching', 'The lighter one is pulled into a ribbon and poured onto the other.', { a: 0.036, b: 0.04, sep: 0.085, bridge: 1.6, disc: 1.6, flash: 0.15, temp: 40000 }),
      frame(7.6, 'It burns whole', 'Both stars go at once.', { flash: 3.8, grow: 0.1, heat: 6, core: 1, temp: 45000, thick: 1.2 }),
      frame(12, '3 weeks', 'In the year 1006 this cast shadows at night: the brightest star ever written down.', { flash: 1.6, grow: 0.36, heat: 3.2, core: 0.94, temp: 13000, thick: 1.2, gas: 0.2 }),
      frame(22, '1 year', 'The glow of radioactive iron, fading.', { grow: 0.66, heat: 0.4, core: 0.3, temp: 5000, thick: 0.5, gas: 0.9, rim: 0.3 }),
      frame(40, '1,000 years', 'A faint, hollow ball 60 light-years across, and nothing inside it.', { grow: 0.96, gas: 0.3, thick: 0.06, rim: 1.9 }),
    ],
  },
  // A failed one: the star survives, and its wreckage stands out like fireworks.
  zombie: {
    label: 'Failed supernova', type: 'Type Iax', group: 'Supernovas',
    looks: { outer: [1, 0.3, 0.22], middle: SULPHUR, inner: [0.7, 0.8, 1], rimColour: [0.8, 0.3, 0.3], clump: 0.1, fingers: 1, rays: 3.2, waist: 0, hollow: 0.28, lumps: 2.2, starA: 28000, starB: 20000, granules: 0.1 },
    run: [
      frame(0, 'Two white dwarfs', 'About to merge, and heavy enough together to explode.', { a: 0.036, b: 0.04, sep: 0.26 }),
      frame(6.5, 'Touching', 'One is torn up and wrapped round the other.', { a: 0.04, b: 0.036, sep: 0.08, bridge: 1.6, disc: 1.4 }),
      frame(7.6, 'It half burns', 'The flame goes out before it has eaten the whole star.', { a: 0.03, flash: 1.8, grow: 0.1, heat: 3, core: 1, temp: 24000, thick: 1 }),
      frame(13, '6 months', 'In 1181 people in China and Japan saw this as a new star for 185 days.', { a: 0.03, flash: 0.5, grow: 0.36, heat: 1.2, core: 0.6, temp: 7000, thick: 0.6, gas: 0.6 }),
      frame(24, '100 years', 'Threads of sulphur fly straight outwards.', { a: 0.03, flash: 0.35, temp: 60000, grow: 0.66, gas: 1.1, thick: 0.1 }),
      frame(40, '800 years', 'A firework that never finished, and a star that should be dead: 200,000 degrees, with a wind of 16,000 km a second.', { a: 0.03, flash: 0.5, temp: 60000, grow: 0.95, gas: 1.1, thick: 0.05 }),
    ],
  },
  // Buried in what the star had already thrown off, and far brighter for it.
  superluminous: {
    label: 'Superluminous supernova', type: 'Type IIn', group: 'Supernovas',
    looks: { outer: [0.75, 0.6, 1], middle: [1, 0.55, 0.75], inner: [0.55, 0.8, 1], rimColour: [0.65, 0.8, 1], clump: 0.85, fingers: 0.2, rays: 0, waist: 0.75, hollow: 0.35, lumps: 2.0, starA: 15000, granules: 0.5, cocoonColour: [0.9, 0.42, 0.24] },
    run: [
      frame(0, 'A giant wrapped in its own wreckage', 'A hundred times the weight of the Sun, it has been throwing off whole Suns of gas.', { a: 0.1, cocoon: 1 }),
      frame(6, 'The core gives way', 'The blast starts out inside a thick cloud.', { a: 0.1, cocoon: 1, flash: 0.2, temp: 30000 }),
      frame(7.6, 'The blast', 'An ordinary supernova, so far.', { flash: 2.4, grow: 0.14, heat: 5, core: 1, temp: 40000, thick: 1.2, cocoon: 1.6 }),
      frame(14, '2 months', 'It ploughs into the cloud, and motion turns to light: a hundred times brighter than usual.', { flash: 3.2, grow: 0.42, heat: 6, core: 0.95, temp: 16000, thick: 1.4, gas: 0.5, cocoon: 1.4, rim: 2 }),
      frame(24, '8 months', 'Still as bright as other supernovas ever get.', { flash: 1.2, grow: 0.62, heat: 2.4, core: 0.7, temp: 9000, thick: 0.9, gas: 1.2, cocoon: 0.6, rim: 1.6 }),
      frame(40, '100 years', 'Two great lobes of gas, still being lit from within.', { grow: 0.92, heat: 0.3, core: 0.15, temp: 6000, gas: 1.2, thick: 0.35, rim: 0.7 }),
    ],
  },
  // A bare core, spinning, drives jets out of both poles.
  gammaburst: {
    label: 'Gamma-ray burst', type: 'Type Ic, broad-lined', group: 'Supernovas',
    looks: { outer: [0.62, 0.45, 1], middle: OXYGEN, inner: [0.45, 1, 0.75], rimColour: [0.6, 0.7, 1], clump: 0.75, fingers: 0.7, rays: 0.4, waist: 0.85, hollow: 0.1, lumps: 1.7, starA: 52000, granules: 0.35, jetColour: [0.62, 0.72, 1.3] },
    run: [
      frame(0, 'A bare, spinning star', 'A Wolf\u2013Rayet star: its hydrogen and helium are long gone.', { a: 0.075, cocoon: 0.25 }),
      frame(6, 'The core becomes a black hole', 'The rest of the star falls in, spinning, and cannot all get inside.', { a: 0.07, cocoon: 0.25, flash: 0.2, temp: 40000 }),
      frame(8, 'The jets break out', 'Two beams at 99.99% of the speed of light. Anyone in the way sees a gamma-ray burst.', { a: 0.06, flash: 3.4, temp: 50000, jet: 3, jetReach: 0.7 }),
      frame(12, '1 minute', 'In that minute it gives off more energy than the Sun will in its whole life.', { flash: 2, grow: 0.16, heat: 5, core: 1, temp: 42000, thick: 1, jet: 2.6, jetReach: 1 }),
      frame(20, '2 weeks', 'Then the star itself: blown apart at a tenth of the speed of light.', { flash: 0.7, grow: 0.5, heat: 2, core: 0.7, temp: 9500, thick: 0.9, gas: 0.8, jet: 0.5, jetReach: 1 }),
      frame(38, '1 year', 'Oxygen, stretched along the line the jets took. A black hole is left inside.', { grow: 0.93, heat: 0.1, core: 0.1, temp: 5000, gas: 1.2, thick: 0.25, jet: 0.1, rim: 0.3, jetReach: 1 }),
    ],
  },
  // Two neutron stars: blue from the poles, deep red round the middle.
  kilonova: {
    label: 'Neutron star collision', type: 'Kilonova', group: 'Collisions',
    looks: { outer: GOLD, middle: [1, 0.36, 0.2], inner: [0.45, 0.55, 1], rimColour: SHOCKED, clump: 0.6, fingers: 0.35, rays: 0.5, waist: -0.8, hollow: 0, lumps: 1.8, starA: 40000, starB: 40000, granules: 0.05, jetColour: [0.7, 0.75, 1.3] },
    run: [
      frame(0, 'Two neutron stars', 'Each 20 km wide and heavier than the Sun. They stir space itself, and so fall closer.', { a: 0.026, b: 0.024, sep: 0.34, ripple: 0.7 }),
      frame(8.5, 'The last seconds', 'A hundred turns a second. The ripples reached the Earth on 17 August 2017.', { a: 0.027, b: 0.025, sep: 0.052, ripple: 2.2, bridge: 0.4 }),
      frame(9.3, 'They collide', 'Two seconds later: a burst of gamma rays.', { flash: 4, temp: 50000, grow: 0.06, heat: 6, core: 1, thick: 1, jet: 2, jetReach: 0.6, ripple: 1.4 }),
      frame(13, '12 hours', 'The debris glows blue first, from the poles.', { flash: 1.1, grow: 0.36, heat: 3, core: 0.85, temp: 17000, thick: 1, gas: 0.4, jet: 0.7, jetReach: 1 }),
      frame(20, '4 days', 'Then red, round the middle, where the heaviest elements were made.', { flash: 0.15, grow: 0.62, heat: 0.9, core: 0.5, temp: 3000, thick: 0.9, gas: 1.2, jet: 0.12, jetReach: 1 }),
      frame(36, '3 weeks', 'Several Earths\u2019 weight of gold and platinum, drifting off. What is left is probably a black hole.', { grow: 0.94, heat: 0, core: 0, gas: 0.85, thick: 0.35 }),
    ],
  },
  // Two ordinary stars spiral together, and the result swells up cool and red.
  merger: {
    label: 'Star collision', type: 'Luminous red nova', group: 'Collisions',
    looks: { outer: DUST, middle: [1, 0.35, 0.14], inner: [1, 0.6, 0.35], rimColour: [1, 0.4, 0.2], clump: 0.95, fingers: 0, rays: 0, waist: -0.65, hollow: 0.3, lumps: 1.6, starA: 7200, starB: 5600, granules: 0.8, echoColour: [0.85, 0.5, 0.42] },
    run: [
      frame(0, 'Two stars, nearly touching', 'They circle in hours, and share one atmosphere.', { a: 0.12, b: 0.085, sep: 0.235, bridge: 0.5 }),
      frame(7, 'Sinking in', 'Gas is flung out in a spiral. That costs them speed, so they sink faster.', { a: 0.125, b: 0.08, sep: 0.13, bridge: 1.8, grow: 0.3, gas: 0.5, thick: 0.4 }),
      frame(9, 'They merge', 'The smaller core falls to the middle of the larger.', { a: 0.15, sep: 0.02, flash: 2, temp: 8000, grow: 0.36, gas: 0.8, thick: 0.6, heat: 2, core: 0.5 }),
      frame(16, '2 months', 'One star now, puffed up to the size of Jupiter\u2019s orbit, and among the coolest there are.', { a: 0.24, tempA: 2500, flash: 0.5, temp: 4000, grow: 0.52, gas: 1.0, thick: 0.6, echo: 0.36 }),
      frame(28, '2 years', 'The flash is still travelling outwards, lighting up dust as it goes.', { a: 0.2, tempA: 2700, grow: 0.66, gas: 0.7, thick: 0.5, echo: 0.72 }),
      frame(42, '10 years', 'It is settling down as a single star that looks younger than it is.', { a: 0.14, tempA: 3400, grow: 0.86, gas: 0.6, thick: 0.35, echo: 1.05 }),
    ],
  },
  // Only the skin of a white dwarf goes off. It will do so again.
  nova: {
    label: 'Nova', type: 'Nova', group: 'Supernovas',
    looks: { outer: [1, 0.26, 0.3], middle: [1, 0.5, 0.45], inner: [0.6, 0.8, 1], rimColour: [1, 0.45, 0.5], clump: 0.9, fingers: 0.75, rays: 0.7, waist: 0.55, hollow: 0.62, lumps: 3.0, starA: 32000, starB: 3500, granules: 1 },
    run: [
      frame(0, 'A white dwarf and a red giant', 'The dwarf skims hydrogen off its neighbour, a little every day.', { a: 0.02, b: 0.19, sep: 0.44, bridge: 0.8, disc: 1 }),
      frame(7, 'The skin catches fire', 'A layer of hydrogen a few metres deep burns all at once.', { a: 0.022, b: 0.19, sep: 0.44, bridge: 0.6, disc: 0.6, flash: 0.6, temp: 40000 }),
      frame(8.2, 'The eruption', 'A thousand times brighter within hours. Both stars live through it.', { a: 0.022, b: 0.19, sep: 0.44, flash: 2.4, grow: 0.2, heat: 3, core: 0.7, temp: 20000, thick: 0.6 }),
      frame(15, '1 week', 'It fades as fast as it came.', { a: 0.022, b: 0.19, sep: 0.44, flash: 0.7, grow: 0.5, gas: 0.9, thick: 0.2, temp: 14000, heat: 0.4, core: 0.3 }),
      frame(26, '1 year', 'A thin torn shell drifts off, and the gas starts to flow again.', { a: 0.02, b: 0.19, sep: 0.44, flash: 0.15, temp: 14000, grow: 0.82, gas: 0.8, thick: 0.08, bridge: 0.5, disc: 0.6 }),
      frame(38, 'Until the next one', 'Then it waits, until enough has piled up to do it again.', { a: 0.02, b: 0.19, sep: 0.44, grow: 0.96, gas: 0.4, thick: 0.03, bridge: 0.8, disc: 1 }),
    ],
  },
};

const HOME = (key, name, kind, ra, dec, distPc, when, more = {}) => ({ key, name, kind, ra, dec, distPc, when, ...more });
const AWAY = (key, name, kind, ra, dec, distMpc, host, when, more = {}) => ({ key, name, kind, ra, dec, distPc: distMpc * 1e6, host, when, ...more });

export const STAR_EVENTS = [
  HOME('sn1987a', 'Supernova 1987A', 'ringed', 83.8667, -69.2697, 51400, 'Seen on 23 February 1987', { host: 'Large Magellanic Cloud', aka: ['SN 1987A explosion'] }),
  HOME('sn1054', 'Supernova of 1054', 'plateau', 83.633, 22.0145, 2000, 'Seen on 4 July 1054', { aka: ['SN 1054', 'Crab supernova'], left: 'The Crab Nebula' }),
  HOME('sn1006', 'Supernova of 1006', 'twodwarfs', 225.7, -41.9, 2200, 'Seen on 30 April 1006', { aka: ['SN 1006 explosion'] }),
  HOME('sn1572', 'Tycho\u2019s Supernova', 'whitedwarf', 6.33, 64.14, 2500, 'Seen on 6 November 1572', { aka: ['SN 1572', 'B Cassiopeiae'] }),
  HOME('sn1604', 'Kepler\u2019s Supernova', 'whitedwarf', 262.67, -21.49, 5100, 'Seen on 9 October 1604', { aka: ['SN 1604'], turn: 2.2, note: 'The last one anyone saw in our own galaxy' }),
  HOME('sn1181', 'Supernova of 1181', 'zombie', 13.297, 67.5, 2300, 'Seen on 4 August 1181', { aka: ['SN 1181', 'Pa 30', 'Parker\u2019s Star'] }),
  HOME('sn185', 'Supernova of 185', 'whitedwarf', 220.7, -62.5, 2500, 'Seen in December 185', { aka: ['SN 185'], turn: 4, note: 'The oldest written record of one' }),
  HOME('casa', 'Cassiopeia A explosion', 'stripped', 350.85, 58.815, 3400, 'Reached the Earth in about 1680; nobody is known to have noticed', { aka: ['Cas A supernova'] }),
  AWAY('sn1885a', 'SN 1885A', 'whitedwarf', 10.6847, 41.2687, 0.77, 'NGC 224', 'Seen on 20 August 1885', { aka: ['S Andromedae'], turn: 1.1, hostName: 'Andromeda Galaxy' }),
  AWAY('sn1993j', 'SN 1993J', 'stripped', 148.854, 69.0204, 3.63, 'NGC 3031', 'Seen on 28 March 1993', { turn: 2, hostName: 'Bode\u2019s Galaxy' }),
  AWAY('sn2011fe', 'SN 2011fe', 'whitedwarf', 210.774, 54.2737, 7.38, 'NGC 5457', 'Seen on 24 August 2011', { turn: 3, hostName: 'Pinwheel Galaxy' }),
  AWAY('sn2014j', 'SN 2014J', 'whitedwarf', 148.9256, 69.6739, 3.5, 'NGC 3034', 'Seen on 21 January 2014', { turn: 5, hostName: 'Cigar Galaxy' }),
  AWAY('sn2023ixf', 'SN 2023ixf', 'plateau', 210.9107, 54.3117, 7.38, 'NGC 5457', 'Seen on 19 May 2023', { turn: 1.5, hostName: 'Pinwheel Galaxy' }),
  AWAY('sn2006gy', 'SN 2006gy', 'superluminous', 49.3625, 41.4053, 73, 'NGC 1260', 'Seen on 18 September 2006', { hostName: 'NGC 1260' }),
  AWAY('asassn15lh', 'ASASSN-15lh', 'superluminous', 330.5646, -61.6597, 960, null, 'Seen on 14 June 2015', { turn: 2.4, note: 'The brightest ever seen; it may have been a star torn up by a black hole instead' }),
  AWAY('sn1998bw', 'SN 1998bw', 'gammaburst', 293.7638, -52.8458, 38, null, 'Seen on 25 April 1998', { aka: ['GRB 980425'], note: 'The first burst ever tied to a dying star' }),
  AWAY('grb221009a', 'GRB 221009A', 'gammaburst', 288.2645, 19.7735, 640, null, 'Seen on 9 October 2022', { aka: ['The BOAT', 'Brightest of all time'], turn: 2, note: 'The brightest burst ever recorded: once in 10,000 years' }),
  HOME('betelgeuse', 'Betelgeuse explodes', 'plateau', 88.793, 7.407, 168, 'Not yet: some time in the next 100,000 years or so', { imagined: true, turn: 3.3 }),
  HOME('etacar', 'Eta Carinae explodes', 'superluminous', 161.265, -59.6844, 2300, 'Not yet: perhaps within a million years', { imagined: true, turn: 1.2 }),
  HOME('tcrb', 'T Coronae Borealis erupts', 'nova', 239.8757, 25.9202, 887, 'Last seen in February 1946, and due again about now', { aka: ['Blaze Star nova'] }),
  HOME('rsoph', 'RS Ophiuchi erupts', 'nova', 267.555, -6.708, 2400, 'Last seen on 8 August 2021', { turn: 2.6 }),
  HOME('gkper', 'Nova Persei 1901', 'nova', 52.8, 43.9047, 440, 'Seen on 21 February 1901', { aka: ['GK Persei nova', 'Firework Nebula'], turn: 4.4 }),
  AWAY('gw170817', 'GW170817', 'kilonova', 197.4504, -23.3815, 40, 'NGC 4993', 'Seen and felt on 17 August 2017', { aka: ['Neutron star merger', 'AT 2017gfo', 'Kilonova'], hostName: 'NGC 4993' }),
  HOME('v838mon', 'V838 Monocerotis', 'merger', 106.0202, -3.8506, 5900, 'Seen on 6 January 2002', { aka: ['V838 Mon'] }),
  HOME('v1309sco', 'V1309 Scorpii', 'merger', 269.3872, -30.7196, 3000, 'Seen on 2 September 2008', { aka: ['Nova Scorpii 2008'], turn: 2.8, note: 'Watched for years beforehand as the two stars closed in' }),
];

/** Greatest eclipse, by the almanac; the app finds the exact moment for itself. */
const SOLAR = [
  ['2017-08-21T18:26Z', 'Total', 'the United States'], ['2024-04-08T18:18Z', 'Total', 'Mexico, the United States and Canada'],
  ['2026-08-12T17:47Z', 'Total', 'Greenland, Iceland and Spain'], ['2027-02-06T16:01Z', 'Annular', 'Chile, Argentina and West Africa'],
  ['2027-08-02T10:07Z', 'Total', 'southern Spain, North Africa and Arabia'], ['2028-01-26T15:09Z', 'Annular', 'Ecuador, Brazil and Spain'],
  ['2028-07-22T02:56Z', 'Total', 'Australia and New Zealand'], ['2030-06-01T06:29Z', 'Annular', 'Algeria, Greece, Turkey, Russia and Japan'],
  ['2030-11-25T06:52Z', 'Total', 'southern Africa and Australia'], ['2031-05-21T07:16Z', 'Annular', 'Angola, India and Indonesia'],
  ['2031-11-14T21:07Z', 'Hybrid', 'the Pacific'], ['2033-03-30T18:02Z', 'Total', 'Alaska'], ['2034-03-20T10:18Z', 'Total', 'Nigeria, Egypt, Iran and India'],
  ['2035-09-02T01:56Z', 'Total', 'China, Korea and Japan'], ['2045-08-12T17:42Z', 'Total', 'the United States and Brazil'],
];
const LUNAR = [
  ['2025-03-14T06:59Z', 'the Americas'], ['2025-09-07T18:12Z', 'Asia, Africa and Australia'], ['2026-03-03T11:34Z', 'the Pacific'],
  ['2028-12-31T16:52Z', 'Asia and Australia'], ['2029-06-26T03:22Z', 'the Americas and Africa'], ['2029-12-20T22:42Z', 'Europe and Africa'],
  ['2032-04-25T15:14Z', 'Asia and Australia'], ['2032-10-18T19:03Z', 'Asia, Africa and Europe'], ['2033-10-08T10:55Z', 'the Pacific'],
];
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const ECLIPSES = [
  ...SOLAR.map(([at, type, where]) => ({ key: `solar-${at.slice(0, 10)}`, solar: true, at, type: `${type} solar eclipse`, where, name: `Solar eclipse, ${day(at)}` })),
  ...LUNAR.map(([at, where]) => ({ key: `lunar-${at.slice(0, 10)}`, solar: false, at, type: 'Total lunar eclipse', where, name: `Lunar eclipse, ${day(at)}` })),
];

const eased = (x) => x * x * (3 - 2 * x);

/** Where a showing stands at `t` seconds: every figure, and what to say of it. */
export function poseAt(kind, t) {
  const { run } = kind;
  let i = 0;
  while (i < run.length - 1 && run[i + 1].t <= t) i++;
  const from = run[i];
  const to = run[Math.min(i + 1, run.length - 1)];
  const u = to === from ? 0 : eased(Math.min(1, Math.max(0, (t - from.t) / (to.t - from.t))));
  const pose = {};
  for (const name of Object.keys(NOTHING)) {
    const x = from[name] ?? NOTHING[name];
    const y = to[name] ?? NOTHING[name];
    // Flashes go up at once and die away slowly.
    pose[name] = name === 'flash' && y < x ? y + (x - y) * (1 - u) ** 2.2 : x + (y - x) * u;
  }
  pose.temp = from.temp && to.temp ? from.temp * (to.temp / from.temp) ** u : from.temp ?? to.temp ?? NOTHING.temp;
  pose.tempA = (from.tempA ?? kind.looks.starA) + ((to.tempA ?? from.tempA ?? kind.looks.starA) - (from.tempA ?? kind.looks.starA)) * u;
  pose.jetReach = (from.jetReach ?? 0.3) + ((to.jetReach ?? from.jetReach ?? 0.3) - (from.jetReach ?? 0.3)) * u;
  // Named for what it is becoming, once most of the way there.
  const said = u > 0.55 ? to : from;
  return { pose, stage: said.stage, note: said.note };
}
export const lengthOf = (kind) => kind.run[kind.run.length - 1].t + 8;
