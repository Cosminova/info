import { el, text } from './dom.js';

/**
 * The caption under an event: what is happening, how long after, and a bar to
 * run it back and forth with. Shown only while one is being watched.
 */
export function createEventBar({ getShow }) {
  const title = el('div', { class: 'event-title' });
  const note = el('div', { class: 'event-note' });
  const play = el('button', { type: 'button', class: 'btn event-play', onClick: () => getShow()?.toggle() });
  const slider = el('input', { type: 'range', min: 0, max: 1000, step: 1, class: 'event-range', 'aria-label': 'Where in the event' });
  slider.addEventListener('input', () => getShow()?.seek(Number(slider.value) / 1000));
  const root = el('div', { class: 'event-bar takes-pointer', hidden: true }, [title, note, el('div', { class: 'event-controls' }, [play, slider])]);
  document.body.append(root);

  return {
    root,
    frame() {
      const show = getShow();
      root.hidden = !show;
      if (!show) return;
      text(title, show.title);
      text(note, show.note);
      text(play, show.progress >= 1 ? 'Play again' : show.playing ? 'Pause' : 'Play');
      if (document.activeElement !== slider || show.playing) slider.value = String(Math.round(show.progress * 1000));
    },
  };
}
