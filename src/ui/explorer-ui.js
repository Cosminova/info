/**
 * The universe explorer's interface.
 *
 * This is the composition root: it builds the regions, owns the panels, holds
 * the shortcut table, and is the only thing space.js has to talk to. The layout
 * rule it enforces is that nothing is ever placed in the centre column — panels
 * dock to the left beside the navigation rail, the inspector docks right, the
 * readouts sit along the bottom, and the middle of the screen belongs to the
 * view.
 *
 * Per-frame work is deliberately small. `frame()` computes a handful of derived
 * values, hands strings to readouts that compare before writing, and runs the
 * label layer on a fixed interval rather than every frame. Panels that are
 * closed do no work at all.
 */

import { el, text, css, show, append, reconcile } from './dom.js';
import { createPrefs } from './prefs.js';
import { createShortcuts, prettyChord } from './shortcuts.js';
import {
  panel, slider, check, segmented, createTooltips, createMenu, dialog, icon,
} from './components.js';
import { createSearch } from './search.js';
import { createInspector, describe } from './inspector.js';
import { createHud, createTimeBar, createScaleBar } from './hud.js';
import { createLabelLayer } from './labels.js';
import { createQualityPanel } from './quality-panel.js';
import { createFlightControls } from './flight-controls.js';
import { createIntro } from './intro.js';
import { VIEW_GROUPS } from './view-options.js';
import { createPreview, portrait } from './preview.js';
import { createStrip, snugName } from './strip.js';
import { AU_KM, formatDistance } from '../engine/units.js';
import { platform } from '../engine/platform.js';
import { CLUSTER_LABELS, NEBULA_LABELS, NEUTRON_LABELS } from '../engine/deep-objects.js';

/**
 * A touch device gets its own wording throughout this file rather than wording
 * that covers both.
 *
 * The rule is narrow: never name an input the device does not have. A phone has
 * no wheel to scroll, no second mouse button, and no F11 — and text that offers
 * them is worse than text that says nothing, because it reads as a feature that
 * is broken rather than as one that is somewhere else. Everything the
 * interface says about *what* a control does is unchanged; only the sentences
 * naming the finger or the key that reaches it differ.
 */
const TOUCH = platform.touch;

const CAMERA_MODES = [
  {
    value: 'orbit',
    label: 'Orbit',
    title: TOUCH
      ? 'Go into orbit round whatever you are nearest to. Drag to swing around it, pinch to close in.'
      : 'Go into orbit round whatever you are nearest to (O). Drag to swing around it, scroll to close in.',
  },
  {
    value: 'free',
    label: 'Fly',
    title: TOUCH
      ? 'Fly anywhere on your own, tied to nothing. Flight pad to move, drag to look, pinch sets speed. '
        + 'Speed scales with how close the nearest surface is, and near a world the horizon stays level.'
      : 'Fly anywhere on your own, tied to nothing (F). W/S forward and back, A/D slide, Space up, Shift down, Z boosts, '
        + 'drag to look, the wheel sets speed. Near a world the horizon stays level.',
  },
  {
    value: 'walk',
    label: 'Walk',
    title: TOUCH
      ? 'Stand on the selected world and walk on it. Flight pad to walk, drag to look round.'
      : 'Stand on the selected world and walk on it (L), or scroll all the way into the ground. W/S/A/D walk and speed up as you hold them, Shift runs, [ and ] set the pace, the wheel raises your eye and scrolling out far enough takes off.',
  },
  {
    value: 'ship',
    label: 'Ship',
    title: TOUCH
      ? 'Take a ship. W and S set the throttle, A and D turn, Q and E roll; drag to steer, pinch for throttle.'
      : 'Take a ship (P). W/S throttle, A/D and the arrows steer, Q/E roll, Shift boosts, J engages warp, V switches to the cockpit.',
  },
];

/**
 * Tell the stylesheet it is being touched.
 *
 * The 44-point minimum for anything you press is a property of the finger, not
 * of the window: an iPad is 1024 points across and its buttons need to be just
 * as big as a phone's, while a desktop window dragged down to 400 points is
 * still being driven by a mouse and should keep the compact controls it was
 * designed with. So the size rules hang off this class and the layout rules hang
 * off a width, which are two different questions and were being answered by one.
 *
 * A class rather than `@media (pointer: coarse)` because that query also matches
 * a touchscreen laptop, and this must not be able to change what a desktop is
 * given. `platform` is the one thing that knows, and it asks the native shell
 * before it guesses.
 *
 * The sky view reaches the same rules through controls.js, which is the only
 * thing it loads that this port owns.
 */
function markAsTouchDriven() {
  document.documentElement.classList.add('is-touch');
}

/**
 * Ask iOS for the area under the notch and the home indicator.
 *
 * The safe-area insets the stylesheet compensates for are all zero unless the
 * document has said `viewport-fit=cover`. Without it the browser insets the
 * whole viewport for you: the scene stops at the notch, there are black bars
 * where the hardware is, and `env(safe-area-inset-top)` correctly reports that
 * nothing is overlapping anything. That is a defensible layout for a document
 * and the wrong one for this, which is a single full-bleed view of a scene with
 * an instrument panel floating over it — the scene should run under the notch
 * and only the panel should avoid it.
 *
 * Done here rather than in the markup because it is a consequence of being on a
 * touch device, which is a thing only the resolved platform knows, and because
 * it must not change what a desktop browser is handed. Appended rather than
 * rewritten so that whatever else the tag says survives, and skipped outright if
 * the property is already there.
 */
function askForTheWholeScreen() {
  const tag = document.querySelector('meta[name="viewport"]');
  if (!tag || /viewport-fit/.test(tag.content)) return;
  tag.content = `${tag.content}, viewport-fit=cover`;
}

/** Worlds painted from photographs have no palette to take the map's colour from. */
const ORRERY_TINTS = {
  sun: '#ffcf7a', mercury: '#a79c92', venus: '#e6c88f', earth: '#5d93d6', moon: '#c9c6c1', mars: '#d2714a',
  jupiter: '#d9b48c', saturn: '#e4cf9f', uranus: '#9fdbe0', neptune: '#5b7fe0', pluto: '#cdb294',
  io: '#e5d36a', europa: '#d9cdb8', ganymede: '#a3968a', callisto: '#7d7166', titan: '#dda54e',
};
const ORRERY_NAMED_KM = 2400;

export function createExplorerUI(config) {
  const {
    root, labelRoot, canvas, controls, camera, state,
    destinations, quickTargets, resolveWorld, hooks,
  } = config;

  const prefs = createPrefs();
  prefs.applyAppearance();
  if (TOUCH) {
    markAsTouchDriven();
    askForTheWholeScreen();
  }
  const shortcuts = createShortcuts(prefs);
  createTooltips();
  const menu = createMenu();

  // ------------------------------------------------------------------ regions

  const regionTop = el('div', { class: 'region-top' });
  const regionLeft = el('div', { class: 'region-left' });
  // The rail and the panels it opens are siblings in a row, and the panels
  // themselves stack in a column beside it. Without the inner column the panels
  // would lay out along the rail and march across the middle of the view.
  const dockLeft = el('div', { class: 'dock' });
  const regionRight = el('div', { class: 'region-right' });
  const regionBottom = el('div', { class: 'region-bottom' });
  const regionCenter = el('div', { class: 'region-center' });
  const layer = el('div', { class: 'ui-layer' }, [
    regionTop, regionLeft, regionCenter, regionRight, regionBottom,
  ]);
  root.append(layer);

  // ------------------------------------------------------------------ reticle

  const reticle = el('div', { class: 'reticle' });
  regionCenter.append(reticle);

  const hoverBox = el('div', { class: 'hover-box' });
  const hoverName = el('div', { class: 'hover-name' });
  const hover = el('div', { class: 'hover-target', hidden: true }, [hoverBox, hoverName]);
  document.body.append(hover);

  // ------------------------------------------------------------------- search

  const search = createSearch({
    destinations,
    liveDestinations: () => hooks.liveDestinations?.() ?? [],
    resolve: (key) => {
      const resolved = resolveWorld(key);
      if (!resolved) return null;
      return {
        ...resolved,
        cameraDistanceKm: resolved.position.distanceTo(controls.worldPosition),
      };
    },
    craftStatus: (key) => hooks.craftRecord?.(key),
    onPick: (key) => hooks.selectTarget(key, { fly: true }),
    onAction: (key, action) => runAction(action, key),
    prefs,
  });

  // -------------------------------------------------------------------- panels

  /**
   * Panels are registered so the rail, the shortcuts and the saved preferences
   * all address them the same way, and so restoring visibility at startup is one
   * loop rather than a line per panel.
   */
  const panels = new Map();

  /**
   * Panels start closed on a phone whatever the saved preference says.
   *
   * Two of them are open by default, which is right on a monitor: they take a
   * margin the scene was not using and they are how someone finds out the app
   * has panels at all. On a 390-point screen there is no margin — a 216-point
   * panel beside a 56-point rail is two thirds of the width — so opening on one
   * puts a wall of chrome over the thing the app exists to show, on the visit
   * where that view has to do the persuading.
   *
   * Overriding the preference rather than changing the default, because the
   * default is shared with the desktop and with the planetarium and is correct
   * for both. This does mean a panel opened on a phone is not reopened on the
   * next visit, which is the ordinary way a phone behaves: the rail is one tap
   * away and the view is what you came back for.
   */
  const startClosed = platform.deviceClass === 'phone';
  const narrow = window.matchMedia('(max-width: 680px)');

  /** The other panels open in the same column as this one. */
  const besidePanel = (made) => [...panels.values()]
    .filter((o) => o !== made && !o.root.hidden && o.root.parentElement === made.root.parentElement);

  /**
   * A column is one screen high, so one panel in it is unfolded at a time and
   * the rest wait as their title bars. Sharing the height cut every one short.
   */
  function unfoldPanel(made) {
    if (made.collapsed) made.setCollapsed(false);
    for (const other of besidePanel(made)) if (!other.collapsed) other.setCollapsed(true);
  }

  function registerPanel(id, made, region) {
    panels.set(id, made);
    region.append(made.root);
    show(made.root, !startClosed && prefs.get(`panels.${id}`, false));
    if (!made.root.hidden && besidePanel(made).some((o) => !o.collapsed)) made.setCollapsed(true);
    // After the header's own listener, which has folded or unfolded it by now.
    made.head.addEventListener('click', () => { if (!made.collapsed) unfoldPanel(made); });
    return made;
  }

  function togglePanel(id, force) {
    const made = panels.get(id);
    if (!made) return;
    // Asking for one that is open but folded means wanting to see it.
    const next = force === undefined ? made.root.hidden || made.collapsed : force;
    // Below 680 points the left and right docks overlap, so a second panel
    // would land on top of the first.
    if (next && narrow.matches) {
      for (const [other, o] of panels) {
        if (other !== id && !o.root.hidden) {
          show(o.root, false);
          prefs.set(`panels.${other}`, false);
        }
      }
    }
    show(made.root, next);
    if (next) unfoldPanel(made);
    prefs.set(`panels.${id}`, next);
    if (next) made.root.classList.add('is-entering');
    syncRail();
  }

  // ---- navigation panel

  const modeControl = segmented({
    options: CAMERA_MODES,
    value: 'orbit',
    onChange: (value) => setCameraMode(value),
  });

  // The keys, on the buttons: an attribute drawn by the stylesheet, so the
  // buttons still read as their names.
  for (const [i, action] of ['nav.orbit', 'nav.roam', 'nav.land', 'ship.toggle'].entries()) modeControl.buttons[i].dataset.shortcut = action;

  const quickList = el('div', { class: 'quick-list' });

  const navPanel = registerPanel('navigation', panel({
    id: 'navigation',
    title: 'Navigation',
    collapsed: false,
    onToggle: (collapsed) => prefs.set('collapsed.navigation', collapsed),
    body: [
      el('div', { class: 'section-title', text: 'Destinations' }),
      quickList,
      el('div', { class: 'section' }, [
        el('div', { class: 'section-title', text: 'Views' }),
        el('div', { class: 'obj-actions', style: { borderTop: '0', paddingTop: '0', marginTop: '0' } }, [
          el('button', { type: 'button', class: 'btn', text: 'From Earth', title: 'Stand on Earth and look at the target',
            onClick: () => hooks.setViewFromEarth(!state.viewFromEarth) }),
          el('button', { type: 'button', class: 'btn', text: 'Zoom out', title: 'Continuous exponential pull-back',
            onClick: () => hooks.tour() }),
          el('button', { type: 'button', class: 'btn', text: 'Earth \u2192 Saturn', title: 'Fly the real-scale cruise',
            onClick: () => hooks.saturnRun() }),
        ]),
      ]),
    ],
  }), dockLeft);

  for (const entry of quickTargets) {
    quickList.append(el('button', {
      type: 'button',
      class: 'btn quick',
      text: entry.name,
      // Say that clicking one travels rather than merely selecting. It is the
      // shortest route into the scene and the one most likely to be tried
      // first, so it should not be a button whose effect you find out by
      // pressing it.
      dataset: { key: entry.key, tip: `Fly to ${entry.name}` },
      onClick: () => hooks.selectTarget(entry.key, { fly: !state.viewFromEarth }),
    }));
  }

  // ---- camera panel

  const cam = prefs.get('camera');
  controls.setFov(cam.fov);
  controls.flySpeed = cam.flySpeed;
  controls.orbitSensitivity = cam.orbitSensitivity;
  controls.lookSensitivity = cam.lookSensitivity;
  controls.zoomSpeed = cam.zoomSpeed;
  controls.autoCenter = cam.autoCenter;

  const fovSlider = slider({
    label: 'Field of view',
    min: controls.minFov, max: controls.maxFov, step: 0.5, value: controls.fov,
    format: (v) => `${v.toFixed(1)}\u00b0`,
    onInput: (v) => { controls.setFov(v); prefs.set('camera.fov', controls.fov); },
  });

  const speedSlider = slider({
    label: 'Camera speed',
    min: 0.05, max: 4, step: 0.05, value: controls.flySpeed,
    format: (v) => `${v.toFixed(2)}\u00d7`,
    title: 'How fast W/A/S/D moves you. Scaled by altitude, so it feels the same at every distance.',
    onInput: (v) => { controls.flySpeed = v; prefs.set('camera.flySpeed', v); },
  });

  const rotateSlider = slider({
    label: 'Rotation speed',
    min: 0.001, max: 0.02, step: 0.0005, value: controls.orbitSensitivity,
    format: (v) => `${(v * 1000).toFixed(1)}`,
    title: 'Drag sensitivity when orbiting.',
    onInput: (v) => { controls.orbitSensitivity = v; prefs.set('camera.orbitSensitivity', v); },
  });

  const lookSlider = slider({
    label: 'Look sensitivity',
    min: 0.001, max: 0.012, step: 0.0002, value: controls.lookSensitivity,
    format: (v) => `${(v * 1000).toFixed(1)}`,
    title: 'Drag sensitivity when looking around (right-drag or shift-drag).',
    onInput: (v) => { controls.lookSensitivity = v; prefs.set('camera.lookSensitivity', v); },
  });

  const zoomSlider = slider({
    label: 'Zoom sensitivity',
    min: 0.0004, max: 0.006, step: 0.0002, value: controls.zoomSpeed,
    format: (v) => `${(v * 1000).toFixed(1)}`,
    onInput: (v) => { controls.zoomSpeed = v; prefs.set('camera.zoomSpeed', v); },
  });

  const autoCenterCheck = check({
    label: 'Auto-center on target',
    checked: controls.autoCenter,
    title: 'Ease the view back onto the target after you look away.',
    onChange: (v) => { controls.autoCenter = v; prefs.set('camera.autoCenter', v); },
  });

  registerPanel('camera', panel({
    id: 'camera',
    title: 'Camera',
    body: [
      fovSlider.root, speedSlider.root, rotateSlider.root, lookSlider.root, zoomSlider.root,
      autoCenterCheck.root,
      el('div', { class: 'section' }, [
        el('div', { class: 'section-title', text: 'Surface' }),
        el('button', {
          type: 'button', class: 'btn', text: 'Descend to surface',
          title: 'Drop to just above the surface of the target and look around',
          onClick: () => runAction('land'),
        }),
      ]),
    ],
  }), dockLeft);

  // ---- display panel

  const labelCheck = check({
    label: 'Object labels',
    checked: prefs.get('labels'),
    onChange: (v) => { prefs.set('labels', v); syncDisplay(); },
  });
  const densitySlider = slider({
    label: 'Label density',
    min: 0, max: 1, step: 0.05, value: prefs.get('labelDensity'),
    format: (v) => `${Math.round(v * 100)}%`,
    onInput: (v) => prefs.set('labelDensity', v),
  });
  const hudCheck = check({
    label: 'Bottom readouts',
    checked: prefs.get('hud'),
    onChange: (v) => { prefs.set('hud', v); syncDisplay(); },
  });
  const reticleCheck = check({
    label: 'Center reticle',
    checked: prefs.get('reticle'),
    onChange: (v) => { prefs.set('reticle', v); syncDisplay(); },
  });
  const exposureSlider = slider({
    label: 'Exposure',
    min: 0.2, max: 3, step: 0.05, value: state.exposure,
    onInput: (v) => hooks.setExposure(v),
  });

  // One checkbox per row of the options table, and the same call used to apply
  // the saved value at startup. Written this way so a toggle cannot end up
  // showing one thing while the renderer does another.
  const viewChecks = new Map();
  function setViewOption(key, value) {
    prefs.set(`view.${key}`, value);
    viewChecks.get(key)?.set(value);
    hooks.setView?.(key, value);
  }
  const viewSections = VIEW_GROUPS.map((group) => el('div', { class: 'section' }, [
    el('div', { class: 'section-title', text: group.title }),
    ...group.options.map((option) => {
      const box = check({
        label: option.label,
        title: option.title,
        checked: prefs.get(`view.${option.key}`, option.default),
        onChange: (value) => setViewOption(option.key, value),
      });
      viewChecks.set(option.key, box);
      return box.root;
    }),
  ]));

  registerPanel('display', panel({
    id: 'display',
    title: 'Visuals',
    body: [
      exposureSlider.root,
      el('div', { class: 'section' }, [
        el('div', { class: 'section-title', text: 'Interface' }),
        labelCheck.root, densitySlider.root, hudCheck.root, reticleCheck.root,
      ]),
      ...viewSections,
    ],
  }), dockLeft);

  // ---- performance panel

  const quality = createQualityPanel({ prefs, hooks });
  registerPanel('quality', quality.panel, dockLeft);

  // ---- inspector

  const heroSlot = el('div', { class: 'obj-hero' });
  const inspector = createInspector({ onAction: (action) => runAction(action) });
  const inspectorPanel = registerPanel('inspector', panel({
    id: 'inspector',
    title: 'Object',
    body: [heroSlot, inspector.root],
  }), regionRight);

  // ---- system panel: the satellites of whatever system you are in

  const systemTree = el('div', { class: 'system-tree' });
  registerPanel('system', panel({
    id: 'system',
    title: 'Planetary system',
    body: [systemTree],
  }), regionRight);

  // ---- bookmarks

  const bookmarkList = el('div', { class: 'bookmark-list' });
  registerPanel('bookmarks', panel({
    id: 'bookmarks',
    title: 'Bookmarks',
    body: [
      bookmarkList,
      el('button', {
        type: 'button', class: 'btn', text: 'Bookmark current target',
        onClick: () => runAction('bookmark'),
      }),
    ],
  }), regionRight);

  // ------------------------------------------------------------------- top bar

  const railToggle = el('button', {
    type: 'button',
    class: 'btn is-icon is-quiet',
    'aria-label': 'Expand navigation',
    text: '\u2630',
    onClick: () => {
      const open = prefs.get('rail') !== 'labels';
      prefs.set('rail', open ? 'labels' : 'icons');
      syncRail();
    },
  });
  railToggle.dataset.tip = 'Expand the navigation rail';

  const timeBar = createTimeBar({
    getRate: () => state.timeRate,
    setRate: (rate) => { state.timeRate = rate; },
    getPlaying: () => state.playing,
    setPlaying: (playing) => { state.playing = playing; },
    getDate: () => state.date,
    setDate: (date) => hooks.setDate(date),
    onCustom: () => openCustomRate(),
  });

  append(regionTop, [
    el('div', { class: 'topbar' }, [
      railToggle,
      el('div', { class: 'brand' }, [
        el('span', { class: 'brand-name', text: 'COSMINOVA' }),
      ]),
      search.root,
      el('div', { class: 'topbar-spacer' }),
      timeBar.root,
    ]),
  ]);

  // -------------------------------------------------------------------- bottom

  const hud = createHud();
  const scaleBar = createScaleBar();
  regionCenter.append(scaleBar.root);

  const bottomRight = el('div', { class: 'bottom-right' }, [
    el('button', {
      type: 'button', class: 'btn', text: 'Immersive',
      title: TOUCH
        ? 'Hide the entire interface \u2014 tap the line at the bottom to bring it back'
        : 'Hide the entire interface',
      onClick: () => setImmersive(true),
    }),
    el('button', {
      type: 'button', class: 'btn is-icon', text: '?',
      'aria-label': 'Help',
      onClick: () => toggleDialog('help'),
    }),
  ]);
  // Between the readouts and the buttons, so switching to a flight mode makes
  // the controls appear next to the speed and altitude they change.
  const flight = createFlightControls({ controls, prefs });
  const bottomCenter = el('div', { class: 'bottom-center' }, [flight.root, el('div', { class: 'mode-dock takes-pointer' }, [modeControl.root])]);
  append(regionBottom, [hud.root, bottomCenter, bottomRight]);

  /*
   * Immersive mode fades the whole interface out, and on a desktop F11 brings it
   * back. On a touch device that is a one-way door: there are no F keys, and
   * everything that could have restored the interface has just been faded out
   * and told to ignore the pointer.
   *
   * So on touch the hint stops being a note about the way out and becomes the
   * way out. It is the only element in the mode that keeps its pointer events,
   * it settles to a quarter opacity instead of vanishing — see the rule in
   * theme.css — and it is sized as something to press rather than as a caption.
   */
  const immersiveHint = el('div', {
    class: TOUCH ? 'immersive-hint is-touch' : 'immersive-hint',
    text: TOUCH
      ? 'immersive mode \u2014 tap here to bring the interface back'
      : 'immersive mode \u2014 press F11 to bring the interface back',
  });
  if (TOUCH) {
    immersiveHint.addEventListener('click', () => setImmersive(false));
  }
  document.body.append(immersiveHint);

  const intro = createIntro({
    prefs,
    // Earth rather than anywhere more spectacular: the point of the button is to
    // demonstrate that clicking a name travels somewhere, and the destination
    // list is right there to be tried next.
    onStart: () => hooks.selectTarget('earth', { fly: true }),
    onGuide: () => toggleDialog('help', true),
  });
  document.body.append(intro.root);

  // --------------------------------------------------------------------- rail

  const RAIL = [
    { id: 'surprise', label: 'Surprise me', icon: 'dice', action: 'explore' },
    { id: 'scan', label: 'Scan', icon: 'scan', action: 'explore' },
    { id: 'log', label: 'Discoveries', icon: 'log', action: 'dialog' },
    'sep',
    { id: 'search', label: 'Search', icon: 'search', action: 'search' },
    { id: 'navigation', label: 'Navigation', icon: 'compass', action: 'panel' },
    { id: 'camera', label: 'Camera', icon: 'camera', action: 'panel' },
    { id: 'inspector', label: 'Object', icon: 'planet', action: 'panel' },
    // `short` is what the rail shows when it is open; `label` is what the
    // tooltip says and what the panel is called. Only one entry needs the
    // distinction, and it needs it because the rail is now open by default and
    // "Planetary system" is wider than the rail is worth.
    { id: 'system', label: 'Planetary system', short: 'System', icon: 'system', action: 'panel' },
    'sep',
    { id: 'catalog', label: 'Catalog', icon: 'catalog', action: 'dialog' },
    { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmark', action: 'panel' },
    'sep',
    { id: 'display', label: 'Visuals', icon: 'eye', action: 'panel' },
    { id: 'quality', label: 'Performance', icon: 'gauge', action: 'panel' },
    { id: 'settings', label: 'Settings', icon: 'settings', action: 'dialog' },
    { id: 'help', label: 'Help', icon: 'help', action: 'dialog' },
  ];

  const railItems = new Map();
  const rail = el('div', { class: 'rail panel takes-pointer' }, RAIL.map((entry) => {
    if (entry === 'sep') return el('div', { class: 'rail-sep' });
    const button = el('button', {
      type: 'button',
      class: 'rail-item',
      onClick: () => {
        if (entry.action === 'search') search.focus();
        else if (entry.action === 'panel') togglePanel(entry.id);
        else if (entry.action === 'explore') explore(entry.id);
        else toggleDialog(entry.id);
      },
    }, [icon(entry.icon), el('span', { class: 'rail-label', text: entry.short ?? entry.label })]);
    // Under a pointer the rail opens and shows the name itself.
    button.setAttribute('aria-label', entry.label);
    railItems.set(entry.id, button);
    return button;
  }));
  regionLeft.append(rail, dockLeft);

  /** Scan and Surprise me, from the rail or the keyboard. */
  function explore(id) {
    document.activeElement?.blur?.();
    hooks.explore(id);
  }

  function syncRail() {
    css(rail, 'is-open', prefs.get('rail') === 'labels');
    for (const [id, button] of railItems) {
      const made = panels.get(id);
      if (made) css(button, 'is-active', !made.root.hidden);
      else css(button, 'is-active', dialogs.get(id) ? !dialogs.get(id).root.hidden : false);
      // Tooltips carry the shortcut where there is one, so the keys are
      // discoverable without opening the help panel.
      const binding = shortcuts.binding(`open.${id}`);
      if (binding) button.dataset.tipKey = prettyChord(binding);
    }
  }

  // ------------------------------------------------------------------ dialogs

  const dialogs = new Map();
  /** What to do as a dialog opens, for the ones filled afresh each time. */
  const onOpen = new Map();

  function registerDialog(id, made) {
    dialogs.set(id, made);
    document.body.append(made.root);
    show(made.root, false);
    return made;
  }

  let preview = null;
  function toggleDialog(id, force) {
    const made = dialogs.get(id);
    if (!made) return;
    const next = force === undefined ? made.root.hidden : force;
    // Only one dialog at a time; two overlapping translucent dialogs over a
    // starfield are illegible.
    for (const [otherId, other] of dialogs) if (otherId !== id) show(other.root, false);
    show(made.root, next);
    if (next) preview?.close();
    if (id === 'catalog' && next) buildCatalog();
    if (next) onOpen.get(id)?.();
    syncRail();
  }

  // ---- help / shortcuts

  const helpKeys = el('div', { class: 'help-keys' });
  registerDialog('help', dialog({
    title: 'Cosminova \u2014 how to get around',
    placement: 'center',
    onClose: () => toggleDialog('help', false),
    body: [
      el('div', { class: 'help-grid' }, [
        el('div', {}, [
          /*
           * This dialog used to open on "Pointer" and a list of gestures. That
           * tells someone who already knows what they are trying to do which
           * button to hold; it does not tell someone who has just arrived in
           * front of a black screen full of stars what to do first. So the
           * first thing in it is now the shortest path to somewhere worth
           * being, and the gestures follow.
           */
          el('div', { class: 'section-title', text: 'Getting somewhere' }),
          el('p', { class: 'prose', html:
            `${TOUCH ? 'Tap' : 'Click'} anything in the sky for a preview of it and its system, then travel or stay; a second ${TOUCH ? 'tap' : 'click'} goes straight there. Or open the <b>Catalog</b>${TOUCH ? '' : ' (<b>C</b>)'} to browse by kind \u2014 star systems, exoplanets, black holes, `
            + 'neutron stars, nebulae, star clusters, galaxies \u2014 and pick one to fly to it. '
            + 'Or type a name into the search box at the top \u2014 any of five thousand stars, '
            + 'the named moons, a few thousand galaxies, or a planet around another sun. '
            + 'Everything in the scene is somewhere you can actually go.' }),
          el('p', { class: 'prose', html: TOUCH
            ? 'Once you are there: <b>drag</b> to swing around it, <b>pinch</b> to close in or pull back, '
              + 'and <b>Land</b> in the Object panel to drop to the surface and walk on it.'
            : 'Once you are there: <b>drag</b> to swing around it, <b>scroll</b> to close in or pull back, '
              + 'and <b>Land</b> in the Object panel (or <b>L</b>) to drop to the surface and walk on it.' }),

          el('div', { class: 'section-title', text: 'On foot' }),
          el('p', { class: 'prose', html: TOUCH
            ? 'After landing you are standing at eye height. The <b>flight pad</b> walks you over the ground, '
              + 'drag looks around, and pinch sets your pace. Pick another camera mode to take off again.'
            : 'After landing you are standing at eye height in <b>Walk</b> mode. <b>W A S D</b> walk, '
              + '<b>Shift</b> runs, and holding a key builds speed. <b>[</b> and <b>]</b> set your pace, '
              + 'drag looks around, and the wheel raises and lowers your eye. Scroll out far enough and you '
              + 'take off back into the sky; scroll all the way into the ground from orbit and you land. '
              + 'In <b>Fly</b>, <b>[</b> and <b>]</b> set the speed too, and holding <b>W</b> keeps accelerating.' }),

          el('div', { class: 'section-title', text: 'The other camera modes' }),
          el('p', { class: 'prose', html:
            '<b>Orbit</b> circles whatever is selected \u2014 the mode you arrive in. '
            + (TOUCH
              ? '<b>Fly</b> lets go of it completely and you travel on your own with the <b>flight pad</b>: no target, no orbit, anywhere. '
              : '<b>Fly</b> (or <b>R</b>) lets go of it completely and you travel on your own with <b>W A S D</b>, <b>Space</b> up, <b>Shift</b> down and <b>Z</b> to boost. Travel to something while flying and you arrive still flying. ')
            + 'Near a world the horizon stays level, like flying over ground. '
            + (TOUCH
              ? 'Drag turns you on the spot, pinch sets your speed, and how fast you go '
              : 'Drag turns you on the spot, the wheel sets your speed, and how fast you go ')
            + 'scales with whatever happens to be nearest \u2014 so you slow to a crawl on '
            + 'the way in to something and cross the system when nothing is close.' }),

          /*
           * The gesture list, in the words of whatever is holding the app. The
           * touch version is not a translation of the pointer one: two of the
           * five gestures below have no counterpart on a mouse at all, and two
           * of the mouse's — the right button and the wheel — have no finger.
           * A list that named both would be twice as long and half of it would
           * be unusable on the device reading it.
           */
          el('div', { class: 'section-title', text: TOUCH ? 'Touch' : 'Pointer and keys' }),
          el('p', { class: 'prose', html: TOUCH
            ? '<b>Drag</b> orbits the target. <b>Two fingers</b> dragged together look around instead. '
              + '<b>Pinch</b> zooms exponentially and keeps coasting, from metres above a crater out past the Local Group. '
              + '<b>Tap</b> shows a preview, <b>double tap</b> travels, and <b>press and hold</b> opens the object menu. '
              + 'The <b>flight pad</b> at the bottom of the screen thrusts, climbs and dives, and <b>Boost</b> beside it flies four times and walks ten times faster.'
            : '<b>Drag</b> orbits the target. <b>Right-drag</b> or <b>shift-drag</b> looks around. '
              + '<b>Scroll</b> zooms exponentially and keeps coasting, from metres above a crater out past the Local Group. '
              + '<b>Click</b> shows a preview, <b>double-click</b> travels; <b>right-click</b> opens the object menu. '
              + 'In Fly, <b>W A S D</b> moves, <b>Space</b> and <b>Shift</b> go up and down, and <b>Z</b> boosts. On foot, holding a key speeds up to sixty times walking pace. '
              + 'Hover any control to be told what it does.' }),
          el('div', { class: 'section-title', text: 'What you are looking at' }),
          el('p', { class: 'prose', text:
            'One continuous scene at true scale. Surfaces are spacecraft imagery where it exists \u2014 LROC and LOLA for '
            + 'the Moon, Voyager and Galileo for the Jovian moons, Cassini for Titan \u2014 and procedural relief below '
            + 'that. Named moons, nearby stars with confirmed planets and a few thousand galaxies sit at their measured '
            + 'distances.' }),
          el('p', { class: 'prose is-credits', text:
            'Imagery: NASA/GSFC/Arizona State University (LROC, LOLA), NASA/JPL/USGS, Solar System Scope (CC BY 4.0). '
            + 'Stars: HYG v4.1. Galaxies: UNGC, Cosmicflows-3, RC3. Named stars: Wikipedia (CC BY-SA 4.0). Pulsars: ATNF catalogue and McGill magnetar catalogue. Exoplanets: NASA Exoplanet Archive. Milky Way '
            + 'panorama: ESO/S. Brunier. Nebulae: photographs from Wikimedia Commons, credited in each one\u2019s panel. '
            + 'Oldest light: NASA/WMAP.' }),
        ]),
        el('div', {}, [
          /*
           * Kept on touch rather than dropped, and retitled instead. An iPad
           * with a keyboard attached is a common way to use this, and so is an
           * iPhone with one; what would be wrong is presenting the table as
           * the way in when for most touch users there is nothing to press.
           */
          el('div', { class: 'section-title', text: TOUCH
            ? 'With a keyboard attached \u2014 tap a key to rebind'
            : 'Keyboard \u2014 click a key to rebind' }),
          TOUCH && el('p', { class: 'prose', html:
            'Nothing in this table is the only way in \u2014 every panel and dialog also has an '
            + 'icon on the <b>rail</b> down the left edge. Rows reading <b>unset</b> are ones '
            + 'that have no key on this device; tap one to give it whichever you prefer.' }),
          helpKeys,
          el('div', { class: 'section' }, [
            el('button', {
              type: 'button',
              class: 'btn',
              text: 'Show the welcome card again',
              dataset: { tip: 'The three-step card from your first visit' },
              onClick: () => {
                toggleDialog('help', false);
                intro.show();
              },
            }),
          ]),
        ]),
      ]),
    ],
  }));

  // ---- settings

  const scaleSlider = slider({
    label: 'Interface scale',
    min: 0.8, max: 1.6, step: 0.05, value: prefs.get('scale'),
    format: (v) => `${Math.round(v * 100)}%`,
    onInput: (v) => prefs.set('scale', v),
  });
  const alphaSlider = slider({
    label: 'Panel opacity',
    min: 0.3, max: 1, step: 0.02, value: prefs.get('alpha'),
    format: (v) => `${Math.round(v * 100)}%`,
    onInput: (v) => prefs.set('alpha', v),
  });
  const accentSlider = slider({
    label: 'Accent colour',
    min: 0, max: 360, step: 1, value: prefs.get('accent'),
    format: (v) => `${v}\u00b0`,
    onInput: (v) => prefs.set('accent', v),
  });

  registerDialog('settings', dialog({
    title: 'Interface',
    placement: 'right',
    onClose: () => toggleDialog('settings', false),
    body: [
      scaleSlider.root, alphaSlider.root, accentSlider.root,
      el('p', { class: 'prose', text: 'Panel visibility, camera sensitivities and these appearance settings are saved between sessions.' }),
      el('div', { class: 'section' }, [
        el('button', {
          type: 'button', class: 'btn', text: 'Reset interface to defaults',
          onClick: () => {
            prefs.reset();
            scaleSlider.set(prefs.get('scale'));
            alphaSlider.set(prefs.get('alpha'));
            accentSlider.set(prefs.get('accent'));
            for (const [id, made] of panels) show(made.root, prefs.get(`panels.${id}`, false));
            syncRail();
            syncDisplay();
            buildHelpKeys();
          },
        }),
      ]),
    ],
  }));

  // ---- catalog

  const catalogBody = el('div', { class: 'catalog' });
  registerDialog('catalog', dialog({
    title: 'Catalog',
    placement: 'center',
    onClose: () => toggleDialog('catalog', false),
    body: [catalogBody],
  }));

  // Browsed by what a thing is rather than by what it belongs to: grouping by
  // host put every one of four thousand exoplanet systems in a section of its
  // own, and a black hole or a nebula was a needle in that.
  const bySubtype = (labels) => Object.entries(labels).map(([id, label]) => ({ id, label, test: (d) => d.subtype === id }));
  // The kinds of star worth a list of their own.
  const STAR_KINDS = [
    ['Red dwarfs', 'Red dwarf'],
    ['Sun-like', 'Yellow dwarf', 'Orange dwarf', 'Yellow\u2013white dwarf'],
    ['Hot stars', 'White star', 'Blue\u2013white star', 'Blue star'],
    ['Subgiants', 'Red subgiant', 'Orange subgiant', 'Yellow subgiant', 'Yellow\u2013white subgiant', 'White subgiant', 'Blue\u2013white subgiant', 'Blue subgiant'],
    ['Giants', 'Red giant', 'Orange giant', 'Yellow giant', 'Yellow\u2013white giant', 'White giant', 'Blue\u2013white giant', 'Blue giant'],
    ['Supergiants', 'Red supergiant', 'Orange supergiant', 'Yellow supergiant', 'Yellow\u2013white supergiant', 'White supergiant', 'Blue\u2013white supergiant', 'Blue supergiant', 'Yellow hypergiant', 'Red hypergiant', 'White hypergiant', 'Blue\u2013white hypergiant', 'Blue hypergiant'],
    ['Blue variables', 'Luminous blue variable'],
    ['Wolf\u2013Rayet', 'Wolf\u2013Rayet star'],
    ['Carbon stars', 'Carbon star'],
    ['Pulsating', 'Mira variable', 'Cepheid variable', 'RR Lyrae variable'],
    ['Newborn', 'Newborn star'],
    ['Novas', 'Nova', 'X-ray binary'],
    ['White dwarfs', 'White dwarf'],
    ['Brown dwarfs', 'Brown dwarf'],
    ['Rogue planets', 'Rogue planet'],
  ];
  const kinds = (label, ...names) => ({ id: label, label, test: (d) => names.includes(d.subtype) });
  const MINOR_KINDS = [
    kinds('Dwarf planets', 'Dwarf planet'), kinds('Main belt', 'Main-belt asteroid', 'Inner-belt asteroid', 'Outer-belt asteroid'),
    kinds('Near the Earth', 'Near-Earth asteroid'), kinds('Jupiter trojans', 'Jupiter trojan'), kinds('Centaurs', 'Centaur'),
    kinds('Past Neptune', 'Trans-Neptunian object'), kinds('From other stars', 'Interstellar visitor'),
  ];
  const COMET_KINDS = [
    kinds('Short-period', 'Short-period comet', 'Halley-type comet', 'Chiron-type comet'), kinds('Long-period', 'Long-period comet'),
    kinds('Leaving for good', 'Comet leaving the Sun for good'), kinds('From other stars', 'Interstellar comet'),
  ];
  const CATALOG_TABS = [
    { id: 'solar', label: 'Solar system', test: (d) => d.key === 'sun' || (d.kind === 'body' && (!d.minor || d.minor === 'dwarf planet')) || d.kind === 'moon', sections: true },
    { id: 'asteroids', label: 'Asteroids and far worlds', test: (d) => d.minor && d.minor !== 'comet', chips: MINOR_KINDS },
    { id: 'comets', label: 'Comets', test: (d) => d.minor === 'comet', chips: COMET_KINDS },
    {
      id: 'systems', label: 'Star systems', test: (d) => d.kind === 'star' && d.key !== 'sun',
      chips: [
        { id: 'planets', label: 'With planets', test: (d) => d.system?.planets?.length > 0 },
        { id: 'bright', label: 'Bright stars', test: (d) => d.mag != null && d.mag < 4 },
        ...STAR_KINDS.map(([label, ...kinds]) => ({ id: label, label, test: (d) => kinds.includes(d.subtype) })),
        { id: 'invented', label: 'In other galaxies', test: (d) => Boolean(d.system?.generated || d.generated) },
      ],
    },
    { id: 'exoplanets', label: 'Exoplanets', test: (d) => d.kind === 'exo-planet' },
    { id: 'holes', label: 'Black holes', test: (d) => d.kind === 'black-hole' },
    { id: 'neutron', label: 'Neutron stars', test: (d) => d.kind === 'neutron-star', chips: bySubtype(NEUTRON_LABELS) },
    { id: 'nebulae', label: 'Nebulae', test: (d) => d.kind === 'nebula', chips: bySubtype(NEBULA_LABELS) },
    { id: 'clusters', label: 'Star clusters', test: (d) => d.kind === 'cluster', chips: bySubtype(CLUSTER_LABELS) },
    { id: 'galaxies', label: 'Galaxies', test: (d) => d.kind === 'galaxy' },
    { id: 'galaxy-clusters', label: 'Galaxy clusters', test: (d) => d.kind === 'galaxy-cluster', chips: [kinds('Groups', 'Galaxy group'), kinds('Clusters', 'Galaxy cluster'), kinds('Superclusters', 'Supercluster')] },
    { id: 'events', label: 'Events', test: (d) => d.kind === 'event', chips: [kinds('Supernovas', 'Supernovas'), kinds('Collisions', 'Collisions'), kinds('Eclipses', 'Eclipses')] },
    { id: 'craft', label: 'Spacecraft', test: (d) => d.kind === 'craft' },
  ];
  const catalogState = { tab: 'nebulae', chip: null, filter: '', limit: 120 };

  function lightYears(dest) {
    const ly = dest.distMpc != null ? dest.distMpc * 3.26156e6 : dest.distPc != null ? dest.distPc * 3.26156 : null;
    if (ly == null) return '';
    if (ly >= 1e6) return `${(ly / 1e6).toLocaleString(undefined, { maximumFractionDigits: 1 })} million ly`;
    return `${ly.toLocaleString(undefined, { maximumFractionDigits: ly < 100 ? 1 : 0 })} ly`;
  }

  function buildCatalog() {
    const tab = CATALOG_TABS.find((t) => t.id === catalogState.tab) ?? CATALOG_TABS[0];
    const counts = new Map(CATALOG_TABS.map((t) => [t.id, 0]));
    for (const dest of destinations) {
      for (const t of CATALOG_TABS) if (t.test(dest)) counts.set(t.id, counts.get(t.id) + 1);
    }
    const chip = tab.chips?.find((c) => c.id === catalogState.chip) ?? null;
    const query = catalogState.filter.trim().toLowerCase();
    const entries = destinations
      .filter((d) => tab.test(d) && (!chip || chip.test(d)) && (!query || d.name.toLowerCase().includes(query)))
      .sort((a, b) => (a.distMpc ?? a.distPc ?? Infinity) - (b.distMpc ?? b.distPc ?? Infinity) || (b.known ?? 0) - (a.known ?? 0) || a.name.localeCompare(b.name));

    const go = (dest) => { toggleDialog('catalog', false); hooks.selectTarget(dest.key, { fly: true }); };
    const row = (dest) => el('button', { type: 'button', class: 'catalog-row', onClick: () => go(dest) }, [
      el('span', { class: 'catalog-name', text: dest.name }),
      el('span', { class: 'catalog-meta', text: [dest.detail ?? (tab.sections ? null : dest.group), lightYears(dest)].filter(Boolean).join(' \u00b7 ') }),
    ]);
    const shown = entries.slice(0, catalogState.limit);
    let list;
    if (tab.sections && !query) {
      const groups = new Map();
      for (const dest of shown) {
        if (!groups.has(dest.group)) groups.set(dest.group, []);
        groups.get(dest.group).push(dest);
      }
      list = [...groups.entries()].map(([group, items]) => el('div', { class: 'section' }, [
        el('div', { class: 'section-title', text: group }),
        el('div', { class: 'catalog-list' }, items.map(row)),
      ]));
    } else {
      list = el('div', { class: 'catalog-list' }, shown.map(row));
    }

    const rebuild = (patch) => { Object.assign(catalogState, patch); catalogBody.__sig = null; buildCatalog(); };
    const filterInput = el('input', {
      type: 'search', class: 'input catalog-filter', placeholder: `Filter ${tab.label.toLowerCase()}`, value: catalogState.filter,
      onInput: (event) => {
        catalogState.filter = event.target.value;
        catalogState.limit = 120;
        clearTimeout(filterInput.__timer);
        filterInput.__timer = setTimeout(() => {
          rebuild({});
          const next = catalogBody.querySelector('.catalog-filter');
          next?.focus();
          next?.setSelectionRange(next.value.length, next.value.length);
        }, 140);
      },
    });
    const signature = [tab.id, chip?.id, query, catalogState.limit, entries.length, destinations.length].join('|');
    reconcile(catalogBody, signature, () => [
      el('nav', { class: 'catalog-tabs' }, CATALOG_TABS.map((t) => el('button', {
        type: 'button',
        class: `catalog-tab${t.id === tab.id ? ' is-active' : ''}`,
        onClick: () => rebuild({ tab: t.id, chip: null, filter: '', limit: 120 }),
      }, [el('span', { text: t.label }), el('span', { class: 'catalog-count', text: counts.get(t.id).toLocaleString() })]))),
      el('div', { class: 'catalog-main' }, [
        filterInput,
        tab.chips ? el('div', { class: 'catalog-chips' }, [
          el('button', { type: 'button', class: `catalog-chip${chip ? '' : ' is-active'}`, text: 'All', onClick: () => rebuild({ chip: null, limit: 120 }) }),
          ...tab.chips.map((c) => el('button', {
            type: 'button', class: `catalog-chip${chip?.id === c.id ? ' is-active' : ''}`, text: c.label,
            onClick: () => rebuild({ chip: c.id, limit: 120 }),
          })),
        ]) : null,
        el('div', { class: 'catalog-results' }, [
          entries.length ? list : el('div', { class: 'catalog-empty', text: 'Nothing matches.' }),
          entries.length > shown.length
            ? el('button', {
              type: 'button', class: 'btn catalog-more',
              text: `Show more (${(entries.length - shown.length).toLocaleString()} left)`,
              onClick: () => rebuild({ limit: catalogState.limit + 240 }),
            })
            : null,
        ]),
      ]),
    ]);
  }

  // ------------------------------------------------------------------- preview

  preview = createPreview({
    hooks,
    resolveWorld,
    describeFor: (key, resolved) => describeFor(key, resolved),
    systemOf(key, resolved) {
      const { rootKey, rootResolved } = rootOf(resolved);
      // A moon is shown among its planet's moons, not lost among everything the star has.
      const near = resolved.spec?.parent && resolved.spec.parent !== rootKey ? resolveWorld(resolved.spec.parent) : null;
      const home = near ? { key: resolved.spec.parent, name: near.name } : { key: rootKey, name: rootResolved.name };
      return { root: home, members: hooks.satellitesOf(home.key) };
    },
    onTravel: (key) => hooks.selectTarget(key, { fly: true }),
  });
  regionCenter.append(preview.root);

  let lastPick = { key: null, at: 0 };
  /** Something in the view was clicked, or nothing was: look at it first, and go on a second click. */
  function pickedInView(key) {
    if (!key) {
      preview.close();
      return;
    }
    const now = performance.now();
    const again = lastPick.key === key && now - lastPick.at < 450;
    lastPick = { key, at: now };
    if (again || !prefs.get('view.previews', true)) {
      preview.close();
      hooks.selectTarget(key, { fly: true });
    } else if (!preview.open(key)) hooks.selectTarget(key, { fly: true });
  }

  // -------------------------------------------------------------------- notice

  const noticeBox = el('div', { class: 'notice', role: 'status', hidden: true });
  document.body.append(noticeBox);
  let noticeTimer = 0;
  /** A line of text over the view for a few seconds: why something did not happen. */
  function notice(message) {
    text(noticeBox, message);
    show(noticeBox, true);
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => show(noticeBox, false), 3800);
  }

  // ------------------------------------------------------------------- actions

  /** The verbs shared by the inspector, the context menu and search. */
  function runAction(action, key = state.target) {
    const resolved = resolveWorld(key);
    switch (action) {
      case 'goto':
        hooks.selectTarget(key, { fly: true });
        break;
      case 'center':
      case 'target':
        hooks.selectTarget(key, { fly: true });
        break;
      case 'orbit':
        hooks.selectTarget(key, { fly: true, mode: 'orbit' });
        break;
      case 'land':
        hooks.beginWalk(key);
        syncCamera();
        break;
      case 'onboard':
        hooks.viewFromCraft?.(key);
        break;
      case 'info':
        if (key !== state.target) hooks.selectTarget(key, { fly: true });
        togglePanel('inspector', true);
        break;
      case 'bookmark':
        addBookmark(key, resolved?.name ?? key);
        break;
      case 'parent': {
        const parent = resolved?.spec?.parent;
        if (parent) hooks.selectTarget(parent, { fly: true });
        break;
      }
      default:
        break;
    }
  }

  function setCameraMode(mode) {
    // Roam and Fly are one thing now: free flight.
    if (mode === 'roam') mode = 'free';
    if (mode === 'walk') hooks.beginWalk();
    else if (mode === 'orbit') hooks.orbitNearest();
    else if (mode === 'ship') hooks.setShip?.(true);
    else {
      hooks.setShip?.(false);
      if (state.viewFromEarth) hooks.setViewFromEarth(false);
      controls.stopFlight();
      controls.stopWalk();
      controls.startRoam();
    }
    // The button that was clicked must not take the next press of Space.
    document.activeElement?.blur?.();
    syncCamera();
  }

  function currentMode() {
    if (controls.pilot && controls.mode === 'roam') return 'ship';
    if (controls.mode === 'roam') return 'free';
    if (controls.mode === 'walk') return 'walk';
    if (state.viewFromEarth) return 'orbit';
    if (controls.mode === 'fly' || controls.arriveMode === 'roam') return 'free';
    return 'orbit';
  }

  // ----------------------------------------------------------------- bookmarks

  function addBookmark(key, name) {
    const list = prefs.get('bookmarks', []).slice();
    if (list.some((b) => b.key === key)) return;
    list.push({ key, name });
    prefs.set('bookmarks', list);
    buildBookmarks();
    togglePanel('bookmarks', true);
  }

  function removeBookmark(key) {
    prefs.set('bookmarks', prefs.get('bookmarks', []).filter((b) => b.key !== key));
    buildBookmarks();
  }

  function buildBookmarks() {
    const list = prefs.get('bookmarks', []);
    reconcile(bookmarkList, list.map((b) => b.key).join('|') || 'empty', () =>
      list.length
        ? list.map((b) => el('div', { class: 'bookmark-row' }, [
            el('button', {
              type: 'button', class: 'btn is-quiet bookmark-go', text: b.name,
              onClick: () => hooks.selectTarget(b.key, { fly: true }),
            }),
            el('button', {
              type: 'button', class: 'btn is-icon is-quiet', text: '\u00d7',
              'aria-label': `Remove ${b.name}`,
              onClick: () => removeBookmark(b.key),
            }),
          ]))
        : [el('p', { class: 'obj-empty', text: 'No bookmarks yet. Bookmark an object from its menu or from search.' })],
    );
  }

  // -------------------------------------------------------------- context menu

  function openObjectMenu(x, y, key) {
    const resolved = resolveWorld(key);
    if (!resolved) return;
    const described = describeFor(key, resolved);
    const spec = resolved.spec;
    const parentKey = spec?.parent && spec.parent !== 'sun' ? spec.parent : null;
    const satellites = hooks.satellitesOf(key);

    menu.open({
      x, y,
      title: resolved.name,
      subtitle: described?.className,
      items: [
        { label: 'Go to', run: () => runAction('goto', key), shortcut: prettyChord(shortcuts.binding('nav.goto')) },
        { label: 'Orbit', run: () => runAction('orbit', key) },
        { label: 'Land', run: () => runAction('land', key), disabled: !hooks.walkable(key) },
        '-',
        { label: 'View information', run: () => runAction('info', key) },
        { label: 'Add bookmark', run: () => runAction('bookmark', key) },
        '-',
        { label: 'Find parent', run: () => runAction('parent', key), disabled: !parentKey },
        {
          label: satellites.length ? `Find moons (${satellites.length})` : 'Find moons',
          disabled: !satellites.length,
          // Opens a second menu in place rather than a hover submenu, which is
          // fiddly to hit and needs its own timing logic.
          run: () => menu.open({
            x, y,
            title: `${resolved.name} \u00b7 satellites`,
            items: satellites.slice(0, 24).map((moon) => ({
              label: moon.name,
              run: () => hooks.selectTarget(moon.key, { fly: true }),
            })),
          }),
        },
      ],
    });
  }

  // ------------------------------------------------------------------ system

  /**
   * A small plan view of the system: the primary in the middle, each member on
   * a ring of its own in their real order outwards, and moons clustered
   * round their planet. Not to scale; it shows what is there and what goes
   * round what, and every body in it can be clicked.
   */
  function systemOrrery(root, rootResolved) {
    const NS = 'http://www.w3.org/2000/svg';
    const SIZE = 220, MID = SIZE / 2;
    const node = (tag, attrs) => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      return n;
    };
    const svg = node('svg', { viewBox: `0 0 ${SIZE} ${SIZE}`, class: 'system-orrery', role: 'img', 'aria-label': `${root.name} system` });
    const tintOf = (key, fallback) => {
      if (ORRERY_TINTS[key]) return ORRERY_TINTS[key];
      const rgb = resolveWorld(key)?.spec?.palette?.[0];
      return rgb ? `rgb(${rgb.map((c) => Math.round(c * 255)).join(',')})` : fallback;
    };
    const kindOf = (row) => {
      const kind = resolveWorld(row.key)?.kind;
      if (row.key.startsWith('bh:') || kind === 'black-hole') return 'hole';
      if (row.key === 'sun' || kind === 'star' || row.note?.includes('star')) return 'star';
      return 'body';
    };
    const bodyDot = (row, x, y, r, kind) => {
      const group = node('g', { class: `orrery-body is-${kind}${state.target === row.key ? ' is-active' : ''}`, tabindex: '0' });
      if (kind === 'hole') {
        group.append(node('circle', { cx: x, cy: y, r: r * 1.9, class: 'orrery-disk' }));
        group.append(node('circle', { cx: x, cy: y, r, fill: '#000', stroke: 'rgba(255,190,120,0.9)', 'stroke-width': 1.2 }));
      } else {
        if (kind === 'star') group.append(node('circle', { cx: x, cy: y, r: r * 2.2, class: 'orrery-glow', fill: tintOf(row.key, '#ffcf7a') }));
        group.append(node('circle', { cx: x, cy: y, r, fill: kind === 'star' ? tintOf(row.key, '#ffd890') : tintOf(row.key, '#8fa3b8') }));
      }
      if (state.target === row.key) group.append(node('circle', { cx: x, cy: y, r: r + 3, class: 'orrery-ring-active' }));
      const title = node('title', {});
      title.textContent = row.name;
      group.append(title);
      const go = () => hooks.selectTarget(row.key, { fly: true });
      group.addEventListener('click', go);
      group.addEventListener('keydown', (event) => { if (event.key === 'Enter') go(); });
      return group;
    };
    // With too many to draw, the largest stay, still in their order outwards.
    const largest = new Set([...root.children].sort((a, b) => (b.radiusKm ?? 0) - (a.radiusKm ?? 0)).slice(0, 14));
    const rows = root.children.filter((row) => largest.has(row));
    const radiusPx = (km, kind) => (kind === 'star' ? 4.5 : Math.min(Math.max(Math.log10(Math.max(km ?? 1000, 100)) * 1.6 - 3.2, 1.6), 5.5));
    const names = [];
    rows.forEach((row, i) => {
      const orbit = 22 + ((MID - 30) * (i + 1)) / Math.max(rows.length, 1);
      svg.append(node('circle', { cx: MID, cy: MID, r: orbit, class: 'orrery-orbit' }));
      const angle = (i * 2.399963) % (Math.PI * 2);
      const x = MID + orbit * Math.cos(angle), y = MID + orbit * Math.sin(angle);
      const kind = kindOf(row);
      const r = radiusPx(row.radiusKm, kind);
      (row.children ?? []).slice(0, 8).forEach((moon, j) => {
        const reach = r + 4 + j * 2.2;
        const a = j * 2.399963 + angle;
        svg.append(node('circle', { cx: x, cy: y, r: reach, class: 'orrery-moon-orbit' }));
        svg.append(bodyDot(moon, x + reach * Math.cos(a), y + reach * Math.sin(a), 1.4, kindOf(moon)));
      });
      svg.append(bodyDot(row, x, y, r, kind));
      // Named where there is room: every body of a small system, the planets of a large one.
      if (rows.length > 6 && kind === 'body' && (row.radiusKm ?? 0) < ORRERY_NAMED_KM) return;
      const label = node('text', { x, y: y + r + 9, class: `orrery-name${state.target === row.key ? ' is-active' : ''}` });
      label.textContent = row.name;
      names.push(label);
    });
    svg.append(bodyDot(root, MID, MID, kindOf(root) === 'body' ? 7 : 8, kindOf({ key: root.key, note: rootResolved?.kind === 'star' ? 'star' : '' })), ...names);
    return svg;
  }

  /** The top of whatever `resolved` belongs to: its planet's star, its star's black hole. */
  function rootOf(resolved) {
    // The system shown is the one you are in: the primary of a moon, or the body
    // itself when it has satellites of its own. A planet of another star names
    // its host the same way a moon names its planet, so arriving at one of those
    // shows the star and its siblings without this needing to know the
    // difference.
    let rootKey=resolved.key, rootResolved=resolved;
    const ancestors=new Set();
    for(let i=0;i<4;i++){
      const system=rootResolved?.dest?.system;
      const parent=rootResolved?.spec?.parent ?? (rootResolved?.dest?.kind==='exo-planet' ? `star:${system.host}` : system?.hole ? `bh:${system.hole}` : null);
      if(!parent||ancestors.has(parent))break;
      const next=resolveWorld(parent);if(!next)break;
      ancestors.add(rootKey);rootKey=parent;rootResolved=next;
    }
    return {rootKey,rootResolved};
  }

  function buildSystemTree(resolved) {
    if (!resolved) return;
    const {rootKey,rootResolved}=rootOf(resolved);
    const collect=(key,seen=new Set(),depth=0)=>{
      if(depth>3||seen.has(key))return [];
      const next=new Set(seen).add(key);
      // Outwards from the middle, as they really lie; those with no known orbit come last.
      const far=(row)=>Math.min(hooks.orbitOrder(row.key),Number.MAX_VALUE);
      return hooks.satellitesOf(key).map(row=>({...row,children:collect(row.key,next,depth+1)}))
        .sort((a,b)=>far(a)-far(b));
    };
    const members=collect(rootKey);
    const signature=JSON.stringify([rootKey,state.target,members]);
    reconcile(systemTree,signature,()=>{
      const preview=(row)=>{
        return el('button',{type:'button',class:'system-preview-item',title:row.name,onClick:()=>hooks.selectTarget(row.key,{fly:true})},[portrait(hooks,row.key,128),snugName(row.name)]);
      };
      const render=(row,depth=0)=>el('div',{class:'system-branch'},[
        el('button',{type:'button',class:`btn is-quiet tree-kid${state.target===row.key?' is-active':''}`,onClick:()=>hooks.selectTarget(row.key,{fly:true})},[
          el('span',{class:'tree-name',text:row.name}),el('span',{class:'tree-size',text:row.note??`${Math.round(row.radiusKm)} km`})]),
        ...(row.children?.length?[el('div',{class:'tree-kids'},row.children.map(child=>render(child,depth+1)))]:[])
      ]);
      const root={key:rootKey,name:rootResolved.name,radiusKm:rootResolved.radius,children:members};
      const previews=[root,...members.flatMap(row=>[row,...row.children])];
      return [el('details',{class:'system-previews',open:true},[
        el('summary',{text:'System preview'}),
        systemOrrery(root,rootResolved),
        createStrip(el('div',{class:'system-preview-strip'},previews.map(preview))).root]),render(root)];
    });
  }

  // ------------------------------------------------------------------ display

  const labelLayer = createLabelLayer(labelRoot);

  function syncDisplay() {
    show(hud.root, prefs.get('hud'));
    css(reticle, 'is-hidden', !prefs.get('reticle'));
    reticle.style.display = prefs.get('reticle') ? '' : 'none';
    labelRoot.style.display = prefs.get('labels') ? '' : 'none';
    if (!prefs.get('labels')) labelLayer.clear();
  }

  // ---------------------------------------------------------------- immersive

  /**
   * @param {boolean} on
   * @param {boolean} [instant] skip the fade. Capture scripts need the interface
   *   to be provably gone by the time they take the shot, and a transition only
   *   completes if frames are being serviced — which, on a machine slow enough to
   *   be rendering this scene in software, is not something to rely on.
   */
  function setImmersive(on, instant = false) {
    if (instant) {
      css(document.body, 'no-ui-anim', true);
      // Force a style flush so the transition-free rule is in effect before the
      // state change, rather than being batched with it.
      void document.body.offsetWidth;
    }
    css(document.body, 'immersive', on);
    /*
     * A script that hid the interface in order to photograph the scene does not
     * need to be told how to get the interface back — and it got photographed
     * instead. The hint lingers five seconds after the interface goes, which is
     * longer than the first still takes to settle, so the committed hero frame
     * on the site had "press F11 to bring the interface back" written across the
     * bottom of it.
     *
     * It needs saying here rather than in the stylesheet because the no-ui-anim
     * rule above cannot reach it: that zeroes transition durations, and this is
     * a keyframe animation, which has to be called off by name. `instant` is
     * only ever true for the programmatic route, so this is exactly the set of
     * callers that should never see it.
     */
    css(immersiveHint, 'is-silent', instant);
    if (instant) {
      void document.body.offsetWidth;
      css(document.body, 'no-ui-anim', false);
    }
    if (on) {
      menu.close();
      search.close();
      for (const made of dialogs.values()) show(made.root, false);
    }
  }

  function isImmersive() {
    return document.body.classList.contains('immersive');
  }

  // ---------------------------------------------------------------- shortcuts

  function anyDialogOpen() {
    for (const made of dialogs.values()) if (!made.root.hidden) return true;
    return false;
  }

  shortcuts.register({ id: 'open.help', key: 'F1', label: 'Help and controls', group: 'Interface', run: () => toggleDialog('help') });
  shortcuts.register({ id: 'open.search', key: 'F2', label: 'Search', group: 'Interface', allowInInput: true, run: () => search.focus() });
  shortcuts.register({ id: 'open.inspector', key: 'F3', label: 'Object information', group: 'Interface', run: () => togglePanel('inspector') });
  shortcuts.register({ id: 'open.navigation', key: 'F4', label: 'Navigation panel', group: 'Interface', run: () => togglePanel('navigation') });
  shortcuts.register({ id: 'toggle.labels', key: 'F5', label: 'Object labels', group: 'Interface', run: () => { prefs.toggle('labels'); labelCheck.set(prefs.get('labels')); syncDisplay(); } });
  shortcuts.register({ id: 'open.camera', key: 'F6', label: 'Camera panel', group: 'Interface', run: () => togglePanel('camera') });
  shortcuts.register({ id: 'open.system', key: 'F7', label: 'Planetary system', group: 'Interface', run: () => togglePanel('system') });
  shortcuts.register({ id: 'open.bookmarks', key: 'F8', label: 'Bookmarks', group: 'Interface', run: () => togglePanel('bookmarks') });
  shortcuts.register({ id: 'open.catalog', key: 'C', label: 'Catalog: browse by kind of object', group: 'Interface', run: () => toggleDialog('catalog') });
  shortcuts.register({ id: 'open.display', key: 'F9', label: 'Display panel', group: 'Interface', run: () => togglePanel('display') });
  shortcuts.register({ id: 'open.settings', key: 'F10', label: 'Interface settings', group: 'Interface', run: () => toggleDialog('settings') });
  shortcuts.register({ id: 'toggle.immersive', key: 'F11', label: 'Immersive mode', group: 'Interface', allowInInput: true, run: () => setImmersive(!isImmersive()) });
  // Music had only the checkbox in the Display panel, which is behind F9 — so
  // on a Mac, where F9 is a volume key unless the user has been told
  // otherwise, the way to turn the music off was unreachable by keyboard. It
  // goes through setViewOption rather than straight to the hook so the
  // checkbox and the saved preference follow.
  shortcuts.register({ id: 'toggle.music', key: 'F12', label: 'Music', group: 'Interface', run: () => setViewOption('music', !prefs.get('view.music', true)) });
  shortcuts.register({ id: 'toggle.hud', key: 'H', label: 'Bottom readouts', group: 'Interface', run: () => { prefs.toggle('hud'); hudCheck.set(prefs.get('hud')); syncDisplay(); } });

  shortcuts.register({ id: 'time.pause', key: 'Space', label: 'Pause or resume time (K while flying)', group: 'Simulation', when: () => !controls.steering, run: () => { state.playing = !state.playing; timeBar.sync(); } });
  shortcuts.register({ id: 'time.pauseAny', key: 'K', label: 'Pause or resume time, in any mode', group: 'Simulation', run: () => { state.playing = !state.playing; timeBar.sync(); } });
  shortcuts.register({ id: 'time.faster', key: '.', label: 'Faster', group: 'Simulation', run: () => timeBar.setRateAndPlay(nextRate(1)) });
  shortcuts.register({ id: 'time.slower', key: ',', label: 'Slower or reverse', group: 'Simulation', run: () => timeBar.setRateAndPlay(nextRate(-1)) });
  shortcuts.register({ id: 'time.now', key: 'N', label: 'Jump to the present', group: 'Simulation', run: () => { hooks.setDate(new Date()); timeBar.setRateAndPlay(1); } });

  shortcuts.register({ id: 'nav.goto', key: 'G', label: 'Travel to the selection', group: 'Navigation', run: () => runAction('goto') });
  shortcuts.register({ id: 'nav.orbit', key: 'O', label: 'Orbit the nearest object', group: 'Navigation', run: () => setCameraMode('orbit') });
  shortcuts.register({ id: 'nav.roam', key: 'R', label: 'Fly free of any target', group: 'Navigation', run: () => setCameraMode(currentMode() === 'free' ? 'orbit' : 'free') });
  controls.onFlyKey = () => setCameraMode(currentMode() === 'free' ? 'orbit' : 'free');
  shortcuts.register({ id: 'ship.toggle', key: 'P', label: 'Take or leave the ship', group: 'Ship', run: () => setCameraMode(currentMode() === 'ship' ? 'orbit' : 'ship') });
  shortcuts.register({ id: 'ship.view', key: 'V', label: 'Chase or cockpit view', group: 'Ship', when: () => hooks.shipActive?.(), run: () => hooks.toggleShipView?.() });
  shortcuts.register({ id: 'ship.brake', key: 'X', label: 'Full stop', group: 'Ship', when: () => hooks.shipActive?.(), run: () => hooks.shipBrake?.() });
  shortcuts.register({ id: 'ship.warp', key: 'J', label: 'Engage or drop warp', group: 'Ship', when: () => hooks.shipActive?.(), run: () => hooks.toggleWarp?.() });
  shortcuts.register({ id: 'nav.land', key: 'L', label: 'Walk where the crosshair points', group: 'Navigation', run: () => setCameraMode('walk') });
  shortcuts.register({ id: 'open.scan', key: 'T', label: 'Scan a world, or what you are looking at on foot', group: 'Exploring', run: () => explore('scan') });
  shortcuts.register({ id: 'open.log', key: 'I', label: 'Discoveries', group: 'Exploring', run: () => toggleDialog('log') });
  shortcuts.register({ id: 'open.surprise', key: 'U', label: 'Surprise me: go somewhere new', group: 'Exploring', run: () => explore('surprise') });
  shortcuts.register({ id: 'nav.bookmark', key: 'B', label: 'Bookmark the selection', group: 'Navigation', run: () => runAction('bookmark') });

  // Esc unwinds one layer at a time, topmost first, so it is always the way back
  // out of whatever is in front of you rather than a blunt close-everything.
  shortcuts.register({
    id: 'close.any', key: 'Esc', label: 'Close the topmost panel or menu', group: 'Interface', allowInInput: true,
    run: () => {
      if (!ratePopover.hidden) return show(ratePopover, false);
      if (menu.isOpen) return menu.close();
      if (search.isOpen) return search.close();
      if (anyDialogOpen()) { for (const [id] of dialogs) toggleDialog(id, false); return; }
      if (preview.key) return preview.close();
      if (isImmersive()) return setImmersive(false);
      if (controls.flying) controls.stopFlight();
      return undefined;
    },
  });

  function nextRate(direction) {
    const magnitude = Math.abs(state.timeRate) || 1;
    const sign = Math.sign(state.timeRate) || 1;
    return direction > 0 ? magnitude * 10 * sign : Math.max(magnitude / 10, 1) * sign;
  }

  function buildHelpKeys() {
    const groups = shortcuts.list();
    helpKeys.replaceChildren();
    for (const [group, actions] of groups) {
      append(helpKeys, [
        el('div', { class: 'section-title', style: { gridColumn: '1 / -1' }, text: group }),
        ...actions.flatMap((action) => [
          el('button', {
            type: 'button', class: 'rebind', text: prettyChord(action.binding) || 'unset',
            title: 'Click, then press the key you want',
            onClick: (event) => listenForRebind(event.currentTarget, action.id),
          }),
          el('span', { text: action.label }),
        ]),
      ]);
    }
  }

  function listenForRebind(button, id) {
    css(button, 'is-listening', true);
    text(button, 'press\u2026');
    const capture = (event) => {
      event.preventDefault();
      event.stopPropagation();
      window.removeEventListener('keydown', capture, true);
      if (event.key !== 'Escape') {
        // Chord is computed the same way dispatch computes it, so what is stored
        // is guaranteed to match what a press produces.
        const parts = [];
        if (event.ctrlKey) parts.push('Ctrl');
        if (event.metaKey) parts.push('Meta');
        if (event.altKey) parts.push('Alt');
        if (event.shiftKey) parts.push('Shift');
        let key = event.key;
        if (key === ' ') key = 'Space';
        else if (key.length === 1) key = key.toUpperCase();
        else if (key === 'Escape') key = 'Esc';
        parts.push(key);
        shortcuts.rebind(id, parts.join('+'));
      }
      buildHelpKeys();
      syncRail();
    };
    window.addEventListener('keydown', capture, true);
  }

  // --------------------------------------------------------------- custom rate

  /**
   * Custom multiplier, as a small popover anchored to the clock rather than a
   * browser prompt. A native dialog is the wrong texture for this interface, and
   * it stops the render loop while it is up.
   */
  const rateInput = el('input', {
    class: 'input',
    type: 'number',
    step: 'any',
    'aria-label': 'Simulation seconds per real second',
  });
  const ratePopover = el('div', { class: 'menu rate-popover takes-pointer', hidden: true }, [
    el('div', { class: 'menu-head' }, [
      el('div', { class: 't', text: 'Time multiplier' }),
      el('div', { class: 's', text: 'sim seconds per real second' }),
    ]),
    rateInput,
    el('p', { class: 'prose', text: 'Negative values run time backwards.' }),
  ]);
  document.body.append(ratePopover);

  function commitRate() {
    const value = Number(rateInput.value);
    show(ratePopover, false);
    if (!Number.isFinite(value)) return;
    timeBar.setRateAndPlay(value);
  }

  rateInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commitRate();
    else if (event.key === 'Escape') show(ratePopover, false);
    event.stopPropagation();
  });
  rateInput.addEventListener('blur', () => commitRate());

  function openCustomRate() {
    rateInput.value = String(state.timeRate || 1);
    show(ratePopover, true);
    const anchor = timeBar.root.getBoundingClientRect();
    const own = ratePopover.getBoundingClientRect();
    ratePopover.style.left = `${Math.max(8, Math.min(anchor.right - own.width, window.innerWidth - own.width - 8))}px`;
    ratePopover.style.top = `${anchor.bottom + 8}px`;
    rateInput.focus();
    rateInput.select();
  }

  // ------------------------------------------------------------------ picking

  controls.onContextMenu = (x, y) => {
    const key = hooks.pick(x, y);
    if (key) openObjectMenu(x, y, key);
  };

  let hoverKey = null;
  let hoverAt = { x: 0, y: 0 };
  controls.onHover = (x, y) => {
    hoverAt.x = x;
    hoverAt.y = y;
  };
  canvas.addEventListener('pointerleave', () => {
    hoverKey = null;
    show(hover, false);
  });

  // -------------------------------------------------------------------- frame

  let described = null;
  let describedKey = null;
  const lastWorld = { x: 0, y: 0, z: 0, set: false };
  let velocity = 0;
  let labelClock = 0;
  let describeClock = 0;

  function describeFor(key, resolved) {
    return describe(resolved, {
      galaxyRecord: hooks.galaxyRecord(key),
      craftRecord: resolved.kind === 'craft' ? hooks.craftRecord(key) : null,
      cameraDistanceKm: resolved.position.distanceTo(controls.worldPosition),
      sunDistanceKm: hooks.sunDistanceTo(resolved.position),
      nameOf: hooks.bodyName,
    });
  }

  /**
   * Called once per rendered frame from space.js.
   *
   * The expensive parts are on their own clocks: the label layer projects a few
   * dozen candidates six times a second, and the hover probe runs at the same
   * rate, because neither benefits from being recomputed between two frames the
   * camera has barely moved through.
   */
  function frame({ dt, resolved, fps, patches, sunDistanceKm, width, height }) {
    if (isImmersive()) {
      labelLayer.clear();
      show(hover, false);
      return;
    }

    const cameraWorld = controls.worldPosition;

    // Speed from the actual change in world position, which is the only thing
    // that accounts for orbiting, flying, cruising and a scripted flight alike.
    if (lastWorld.set && dt > 0) {
      const moved = Math.hypot(
        cameraWorld.x - lastWorld.x,
        cameraWorld.y - lastWorld.y,
        cameraWorld.z - lastWorld.z,
      );
      // Smoothed, or it is unreadable: exponential zoom changes speed by orders
      // of magnitude between consecutive frames.
      velocity = velocity * 0.9 + (moved / dt) * 0.1;
    }
    lastWorld.x = cameraWorld.x;
    lastWorld.y = cameraWorld.y;
    lastWorld.z = cameraWorld.z;
    lastWorld.set = true;

    if (prefs.get('hud')) {
      hud.set('target', resolved?.name ?? state.target);
      hud.set('distance', formatDistance(resolved?.kind === 'galaxy-cluster' ? resolved.position.distanceTo(controls.worldPosition) : Math.max(controls.altitudeKm, 0)));
      // On foot it is the ground going by that counts, not the world carrying you round.
      if (controls.mode === 'walk') hud.set('velocity', controls.walkVelocity < 0.1 ? `${(controls.walkVelocity * 1000).toFixed(controls.walkVelocity < 0.01 ? 1 : 0)} m/s` : `${controls.walkVelocity.toFixed(2)} km/s`);
      else hud.set('velocity', velocity > 1e5 ? `${(velocity / 299792.458).toFixed(2)} c` : `${velocity.toFixed(velocity < 10 ? 2 : 0)} km/s`);
      hud.set('kind', described?.className ?? '');
      // AU is the readable unit across the solar system and nowhere else, so it
      // is bounded at both ends and formatDistance takes over outside them —
      // metres and kilometres on a surface, parsecs and megaparsecs once the
      // camera has left. Bounded below only, a world in another galaxy read out
      // as three and a half trillion AU, to three decimal places.
      const sunAu = sunDistanceKm / AU_KM;
      hud.set('sun', sunAu > 0.01 && sunAu < 1000
        ? `${sunAu.toFixed(3)} AU`
        : formatDistance(sunDistanceKm));
      hud.set('fps', fps.toFixed(0));
    }

    scaleBar.update(controls.distanceKm);
    show(scaleBar.root, controls.mode === 'orbit' && !preview.key);
    timeBar.frame();
    modeControl.set(currentMode());
    // The mode can change without the mode control being touched: thrusting
    // from orbit switches to flight, and so does F. Reconciled from the
    // controls rather than from the last button press, so the pad turns up
    // whenever thrust is live however that happened. Both calls no-op when
    // nothing has changed.
    // Roaming is thrust too, and this reconciliation used to name only 'fly' —
    // so entering roam raised the pad and the next frame took it away again.
    flight.setVisible(
      !state.viewFromEarth && (controls.mode === 'fly' || controls.mode === 'roam' || controls.mode === 'walk'),
    );
    flight.setRoaming(controls.mode === 'roam');
    flight.setWalking(controls.mode === 'walk');
    flight.setShip(Boolean(controls.pilot) && controls.mode === 'roam');
    flight.sync();
    flight.setReadout(hooks.roamReadout?.() ?? null);
    if (!quality.panel.root.hidden) quality.update(hooks.qualityStats?.());

    // The inspector's numbers move; its structure does not. Rebuild the
    // description only when the selection changes or a few times a second.
    const key = state.target;
    describeClock += dt;
    if (key !== describedKey || describeClock > 0.16) {
      describeClock = 0;
      if (resolved) {
        described = describeFor(key, resolved);
        describedKey = key;
      } else {
        described = null;
        describedKey = null;
      }
    }

    if (!inspectorPanel.root.hidden) {
      reconcile(heroSlot, key, () => (resolved?.kind === 'event' ? [] : [portrait(hooks, key, 256, 'obj-portrait')]));
      inspector.render(described, key);
      inspector.setCapabilities({
        canLand: Boolean(resolved) && hooks.walkable(key),
        canRide: resolved?.kind === 'craft' && !resolved.craft?.onSurface,
        riding: hooks.isRiding?.() === resolved?.craft?.key,
      });
      inspector.setMode(currentMode());
    }

    for (const button of quickList.children) css(button, 'is-active', button.dataset.key === key);

    if (!panels.get('system').root.hidden) buildSystemTree(resolved);

    labelClock += dt;
    if (labelClock > 0.16) {
      labelClock = 0;
      if (prefs.get('labels')) {
        labelLayer.update({
          camera,
          cameraWorld,
          width,
          height,
          items: hooks.collectLabelItems(),
          targetKey: key,
          density: prefs.get('labelDensity'),
        });
      }
      // Hover probe on the same clock. Picking walks the destination list, which
      // is not something to do every frame for a decoration.
      if (hoverAt.x || hoverAt.y) {
        const hit = controls.flying ? null : hooks.pickAt(hoverAt.x, hoverAt.y);
        hoverKey = hit?.key ?? null;
        // Marked where the thing is, not where the cursor is, so what a click
        // would take is plain before it is made.
        const spot = hit && hooks.placeOfPick(hit, width, height);
        if (spot) {
          const size = Math.max(Math.min(spot.radiusPx * 2.2, 220), 22);
          hover.style.left = `${spot.x}px`;
          hover.style.top = `${spot.y}px`;
          hoverBox.style.width = `${size}px`;
          hoverBox.style.height = `${size}px`;
          const kind = hit.className ?? (hit.key ? describeFor(hit.key, hooks.resolveWorld(hit.key))?.className : null);
          text(hoverName, [hit.name, kind].filter(Boolean).join(' \u00b7 '));
          show(hover, true);
        } else {
          show(hover, false);
        }
      }
    }
  }

  // ---------------------------------------------------------------- lifecycle

  function syncCamera() {
    fovSlider.set(controls.fov);
    modeControl.set(currentMode());
  }

  for (const button of modeControl.buttons) button.dataset.key = prettyChord(shortcuts.binding(button.dataset.shortcut)) ?? '';
  buildHelpKeys();
  buildBookmarks();
  syncDisplay();
  syncRail();

  /**
   * Pushes the saved options into the renderer, so there is one direction of
   * travel: preferences decide, the scene follows.
   *
   * Called by the app rather than run here, because half of what these switches
   * reach — the bloom pass, the dither pass — is built after the interface is,
   * and a checkbox restored against a post-processing chain that does not exist
   * yet fails at startup.
   */
  function applyViewPrefs() {
    for (const group of VIEW_GROUPS) {
      for (const option of group.options) {
        hooks.setView?.(option.key, prefs.get(`view.${option.key}`, option.default));
      }
    }
    hooks.setMaxRenderScale?.(prefs.get('quality.maxRenderScale', platform.maxRenderScale));
    hooks.setTargetFps?.(prefs.get('quality.targetFps', platform.targetFps));
    hooks.setQualityPreset?.(prefs.get('quality.preset', 'auto'));
  }

  return {
    frame,
    syncCamera,
    notice,
    pickedInView,
    preview,
    applyViewPrefs,
    prefs,
    shortcuts,
    // Exposed so something outside the panel can change a view option without
    // the checkbox that shows it going stale — the macOS menu toggles music
    // this way, and the Display panel it mirrors stays in step.
    setViewOption,
    setImmersive,
    togglePanel,
    toggleDialog,
    addPanel(id, made) { registerPanel(id, made, regionRight); show(made.root, false); },
    addDialog(id, made, opened) { registerDialog(id, made); onOpen.set(id, opened); },
    pulseRail(id) {
      const button = railItems.get(id);
      button?.classList.remove('is-pulse');
      void button?.offsetWidth;
      button?.classList.add('is-pulse');
    },
    kindOf(key, resolved) { return describeFor(key, resolved)?.className ?? 'Object'; },
    focusSearch: () => search.focus(),
    // Called once the loading screen is out of the way, so the card is not
    // competing with a progress bar for the same middle of the screen.
    showIntroIfNew: () => intro.maybeShow(),
    setCameraMode,
    currentMode,
    runAction,
    openObjectMenu,
  };
}
