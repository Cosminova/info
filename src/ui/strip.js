/**
 * A row of things wider than the space it has: it scrolls by wheel, by drag,
 * by finger and by the arrows at its ends, which are there only while there is
 * more that way.
 */

import { el, css } from './dom.js';

/** A drag shorter than this is still a click. */
const SLOP = 5;

export function createStrip(strip) {
  const step = (way) => strip.scrollBy({ left: way * strip.clientWidth * 0.8, behavior: 'smooth' });
  const arrow = (way, label) => el('button', { type: 'button', class: `strip-arrow ${way < 0 ? 'is-left' : 'is-right'}`, 'aria-label': label, text: way < 0 ? '\u2039' : '\u203a', onClick: () => step(way) });
  const root = el('div', { class: 'strip' }, [strip, arrow(-1, 'Back'), arrow(1, 'More')]);

  const sync = () => {
    css(root, 'has-left', strip.scrollLeft > 4);
    css(root, 'has-right', strip.scrollLeft < strip.scrollWidth - strip.clientWidth - 4);
  };
  strip.addEventListener('scroll', sync, { passive: true });
  new ResizeObserver(sync).observe(strip);
  new MutationObserver(sync).observe(strip, { childList: true });

  strip.addEventListener('wheel', (event) => {
    if (strip.scrollWidth <= strip.clientWidth) return;
    event.preventDefault();
    event.stopPropagation();
    strip.scrollLeft += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
  }, { passive: false });

  // A finger scrolls by itself; this is the same for a mouse.
  let grab = null;
  strip.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button === 0) grab = { x: event.clientX, from: strip.scrollLeft, moved: false };
  });
  window.addEventListener('pointermove', (event) => {
    if (!grab) return;
    if (Math.abs(event.clientX - grab.x) > SLOP) grab.moved = true;
    if (grab.moved) strip.scrollLeft = grab.from - (event.clientX - grab.x);
  });
  window.addEventListener('pointerup', () => {
    const was = grab;
    grab = null;
    if (!was?.moved) return;
    // The click that ends a drag is not a choice.
    const swallow = (event) => { event.stopPropagation(); event.preventDefault(); };
    strip.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => strip.removeEventListener('click', swallow, { capture: true }), 0);
  });
  strip.addEventListener('dragstart', (event) => event.preventDefault());

  return {
    root,
    /** Bring one of its children into view. */
    reveal(child) {
      if (!child) return;
      const left = child.offsetLeft - strip.offsetLeft;
      if (left < strip.scrollLeft || left + child.offsetWidth > strip.scrollLeft + strip.clientWidth) {
        strip.scrollLeft = left - (strip.clientWidth - child.offsetWidth) / 2;
      }
      sync();
    },
  };
}

/** A name in a narrow place: the longer it is, the narrower its letters. */
export function snugName(name, fits = 12) {
  const stretch = Math.min(Math.max((100 * fits) / name.length, 50), 100);
  return el('span', { class: 'snug', text: name, style: { fontStretch: `${Math.round(stretch)}%` } });
}
