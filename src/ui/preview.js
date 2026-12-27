/**
 * The card a click brings up: what it is, what it looks like, the system it
 * belongs to, and whether to go.
 *
 * The picture is made by the same code that will draw the place on arrival,
 * and turns while the card is open. Everything else in its system is along the
 * bottom, and choosing one of those looks at it instead.
 */

import { el, text, show, reconcile } from './dom.js';
import { createStrip, snugName } from './strip.js';

/** Facts worth a place on the card, best first; the first few it has are shown. */
const FACTS = [
  'Temperature', 'Surface', 'Mass', 'Radius', 'Gravity', 'Luminosity', 'Spectral type', 'Spin period', 'Event horizon', 'Day', 'Year',
  'Orbital period', 'Light travel', 'Redshift', 'Magnitude', 'Diameter', 'Age', 'Speed',
];
const LIVE_PX = 384;

/** Taken only once it can be seen, so a planet with ninety moons does not queue ninety pictures. */
const seen = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    seen.unobserve(target);
    target.take();
  }
}, { rootMargin: '0px 160px' });

/** A small still of something, filled in when it has been taken. */
export function portrait(hooks, key, px = 96, className = '') {
  const canvas = el('canvas', { class: `portrait ${className}`.trim(), width: px, height: px, 'aria-hidden': 'true' });
  canvas.take = () => hooks.portraitStill(key, canvas);
  seen.observe(canvas);
  return canvas;
}

export function createPreview({ hooks, resolveWorld, describeFor, systemOf, onTravel }) {
  let key = null;

  const live = el('canvas', { class: 'pv-live', width: LIVE_PX, height: LIVE_PX, 'aria-hidden': 'true' });
  const kicker = el('div', { class: 'pv-class' });
  const name = el('h2', { class: 'pv-name' });
  const facts = el('dl', { class: 'pv-facts' });
  const systemName = el('div', { class: 'pv-system-name' });
  const strip = el('div', { class: 'pv-strip' });
  const scroller = createStrip(strip);
  const system = el('div', { class: 'pv-system' }, [systemName, scroller.root]);
  const travel = el('button', { type: 'button', class: 'pv-go', onClick: () => go() }, [el('span', { text: 'Travel' }), el('kbd', { text: 'Enter' })]);
  const stay = el('button', { type: 'button', class: 'pv-stay', onClick: () => close() }, [el('span', { text: 'Stay' }), el('kbd', { text: 'Esc' })]);

  const root = el('section', { class: 'pv takes-pointer', hidden: true, role: 'dialog', 'aria-label': 'Preview' }, [
    el('div', { class: 'pv-main' }, [
      el('div', { class: 'pv-picture' }, [live]),
      el('div', { class: 'pv-text' }, [kicker, name, facts]),
      el('div', { class: 'pv-actions' }, [travel, stay]),
    ]),
    system,
  ]);

  function go() {
    const wanted = key;
    close();
    if (wanted) onTravel(wanted);
  }

  function close() {
    if (!key) return;
    key = null;
    show(root, false);
    hooks.portraitLive(null, live);
  }

  function open(next) {
    const resolved = resolveWorld(next);
    if (!resolved) return false;
    const fresh = key === null;
    key = next;
    const about = describeFor(next, resolved);
    text(kicker, about.className ?? '');
    text(name, resolved.name);
    const rows = new Map(about.rows.filter(([, , prose]) => !prose).map(([label, value]) => [label, value]));
    const shown = [['Distance', rows.get('Distance')], ...FACTS.filter((f) => rows.has(f)).map((f) => [f, rows.get(f)])].filter(([, v]) => v).slice(0, 4);
    reconcile(facts, `${next}|${shown.join()}`, () => shown.map(([label, value]) => el('div', {}, [el('dt', { text: label }), el('dd', { text: value })])));

    const { root: home, members } = systemOf(next, resolved);
    const galaxy = resolveWorld(home.key)?.kind === 'galaxy';
    // Worlds of a star in order outwards; a planet's moons largest first, as they come.
    const star = home.key === 'sun' || home.key.startsWith('star:');
    const known = members.filter((member) => resolveWorld(member.key));
    const ordered = star ? known.map((m) => [hooks.orbitOrder(m.key), m]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, m]) => m) : known;
    const all = known.length ? [home, ...ordered] : [];
    show(system, all.length > 1);
    text(systemName, all.length > 1 ? `${galaxy ? home.name : home.key === 'sun' ? 'Solar System' : `${home.name} system`} \u00b7 ${known.length} ${galaxy ? (known.length === 1 ? 'star' : 'stars') : known.length === 1 ? 'object' : 'objects'}` : '');
    reconcile(strip, `${home.key}|${all.map((m) => m.key).join()}`, () => all.map((member) => el('button', {
      type: 'button', class: 'pv-member', dataset: { key: member.key }, title: member.name, onClick: () => open(member.key),
    }, [portrait(hooks, member.key, 128), snugName(member.name)])));
    for (const button of strip.children) button.classList.toggle('is-active', button.dataset.key === next);

    show(root, true);
    scroller.reveal(strip.querySelector('.is-active'));
    root.classList.toggle('has-no-picture', !hooks.portraitLive(next, live));
    if (fresh) {
      root.classList.remove('is-entering');
      void root.offsetWidth;
      root.classList.add('is-entering');
    }
    return true;
  }

  window.addEventListener('keydown', (event) => {
    if (!key || event.key !== 'Enter' || event.target.closest?.('input, textarea, button')) return;
    event.preventDefault();
    go();
  });

  return { root, open, close, get key() { return key; } };
}
