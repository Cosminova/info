/**
 * On-screen controls for free flight.
 *
 * Free flight worked long before this existed, but nothing on screen said so:
 * choosing the Free camera mode changed how the camera would behave and then
 * sat there, because the movement is on keys and the keys were only mentioned
 * in a tooltip. Someone who clicked Free and pressed nothing concluded, quite
 * reasonably, that the mode did nothing.
 *
 * So the pad is a teaching device as much as a control. The buttons are laid
 * out the way the keys sit on the keyboard — Q W E over A S D — and each one is
 * labelled with its key rather than an arrow, so using the mouse shows you
 * where to put your left hand. Nothing here moves the camera directly; the
 * buttons press the same inputs the keyboard does, so there is one movement
 * path and the pad cannot drift out of step with the keys it is advertising.
 */
import { el, css, text } from './dom.js';
import { platform } from '../engine/platform.js';

/**
 * Mirrors the physical key positions. `code` is what gets pressed on the
 * controls; `tip` is what the button claims to do, and has to keep agreeing
 * with _applyKeys in camera-controls.js.
 */
const PAD = [
  { code: 'KeyQ', label: 'Q', tip: 'Down' },
  { code: 'KeyW', label: 'W', tip: 'Thrust forward' },
  { code: 'KeyE', label: 'E', tip: 'Up' },
  { code: 'KeyA', label: 'A', tip: 'Slide left' },
  { code: 'KeyS', label: 'S', tip: 'Thrust back' },
  { code: 'KeyD', label: 'D', tip: 'Slide right' },
];

/** The flySpeed range the slider spans, as a multiplier on altitude per second. */
const SPEED_MIN = 0.1;
const SPEED_MAX = 4;

/**
 * The line under the keycaps, in the words of the device.
 *
 * The keycaps stay labelled with their keys even on a phone, and deliberately:
 * the label is what makes the pad and the keyboard visibly the same control, an
 * iPad with a keyboard attached can press every one of them, and a button
 * marked W is no more mysterious than a button marked with an arrow. What has
 * to change is this line, which on a desktop names the keys as the way in and
 * then names two things — steering, and the throttle while roaming — that are
 * on a wheel and a drag. On a touch screen the keys are not the way in, and
 * there is no wheel.
 *
 * Kept to the same length as the desktop pair, and not because brevity is a
 * virtue in itself: on a phone this line is shown where the desktop hides it,
 * and it has 342 points of a 366-point bar to say it in. A sentence one word
 * longer wraps to two lines, and those twelve points come off the middle of the
 * frame.
 */
const HINT = platform.touch
  ? {
    flying: 'Hold W/S to thrust \u00b7 slide A/D \u00b7 climb E, dive Q \u00b7 drag to steer',
    roaming: 'Hold W/S to thrust \u00b7 slide A/D \u00b7 climb E, dive Q \u00b7 pinch sets speed',
    ship: 'W/S throttle \u00b7 A/D turn \u00b7 Q/E roll \u00b7 drag to steer \u00b7 pinch throttle',
    walking: 'Hold W/S to walk, longer to run \u00b7 Boost: 10\u00d7 \u00b7 rise E, crouch Q \u00b7 drag to look',
  }
  : {
    flying: 'Move W/A/S/D \u00b7 up Space, down Shift \u00b7 hold to speed up \u00b7 Z boost \u00b7 wheel sets speed \u00b7 drag to look \u00b7 click a star to fly there',
    roaming: 'Move W/A/S/D \u00b7 up Space, down Shift \u00b7 hold to speed up \u00b7 Z boost \u00b7 wheel sets speed \u00b7 drag to look \u00b7 click a star to fly there',
    ship: 'Throttle W/S \u00b7 turn A/D, arrows \u00b7 roll Q/E \u00b7 drag to steer \u00b7 Shift boost \u00b7 J warp \u00b7 V view \u00b7 X stop',
    walking: 'Walk W/S \u00b7 step A/D \u00b7 hold to speed up \u00b7 Shift or Boost: 10\u00d7 \u00b7 [ ] set pace \u00b7 wheel rises \u00b7 drag to look',
  };

export function createFlightControls({ controls, prefs }) {
  const buttons = [];

  /**
   * A button that holds its input down while it is held down.
   *
   * Pointer capture is what makes this reliable: without it, dragging off the
   * button loses the pointerup and the input stays pressed, which is the stuck
   * -thrust bug in miniature. Space and Enter are handled separately because a
   * button reached by keyboard fires click, not pointerdown, and a movement
   * control that only responds to a mouse is a poor trade for one that was
   * already on the keyboard.
   */
  function holdButton({ code, label, tip }) {
    const node = el('button', {
      type: 'button',
      class: 'flight-key',
      text: label,
      'data-tip': `${tip} (${label})`,
      'aria-label': tip,
    });

    const press = (on) => {
      controls.setInput(code, on);
      css(node, 'is-down', on);
    };

    node.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      node.setPointerCapture?.(event.pointerId);
      press(true);
    });
    for (const type of ['pointerup', 'pointercancel']) {
      node.addEventListener(type, () => press(false));
    }
    // Losing focus mid-hold leaves nothing to release the input.
    node.addEventListener('blur', () => press(false));
    node.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        press(true);
      }
    });
    node.addEventListener('keyup', (event) => {
      if (event.key === ' ' || event.key === 'Enter') press(false);
    });

    buttons.push({ code, node, press });
    return node;
  }

  const pad = el('div', { class: 'flight-pad' }, PAD.map(holdButton));

  // Boost latches rather than being held: it is a multiplier you fly under for
  // a while, not a nudge, and holding two things at once on a touchscreen is
  // awkward.
  const boost = el('button', {
    type: 'button',
    class: 'flight-boost',
    text: 'Boost',
    'data-tip': platform.touch ? 'Fly 5\u00d7 faster, walk 10\u00d7 faster' : 'Fly 5\u00d7 faster, walk 10\u00d7 faster (hold Z)',
    'aria-pressed': 'false',
    onClick: () => {
      const on = boost.getAttribute('aria-pressed') !== 'true';
      boost.setAttribute('aria-pressed', String(on));
      css(boost, 'is-active', on);
      controls.setInput('KeyZ', on);
    },
  });

  const speedValue = el('span', { class: 'flight-speed-value' });
  const speed = el('input', {
    type: 'range',
    class: 'flight-speed-range',
    min: String(SPEED_MIN),
    max: String(SPEED_MAX),
    step: '0.05',
    'aria-label': 'Flight speed',
    'data-tip': 'How fast thrust moves you, relative to your altitude',
    onInput: () => {
      const value = Number(speed.value);
      controls.flySpeed = value;
      prefs.set('flight.speed', value);
      text(speedValue, `${value.toFixed(2)}\u00d7`);
    },
  });

  // Restored before first paint so the slider and the controls agree from the
  // start rather than after the first drag.
  const saved = Number(prefs.get('flight.speed', controls.flySpeed));
  const initial = Number.isFinite(saved) ? Math.min(Math.max(saved, SPEED_MIN), SPEED_MAX) : controls.flySpeed;
  controls.flySpeed = initial;
  speed.value = String(initial);
  text(speedValue, `${initial.toFixed(2)}\u00d7`);

  const hint = el('div', {
    class: 'flight-hint',
    text: HINT.flying,
  });

  // Free flight has no target to read a distance from, so it says what it can:
  // how fast you are going and what you are nearest.
  const readoutSpeed = el('span', { class: 'flight-readout-speed' });
  const readoutNear = el('span', { class: 'flight-readout-near' });
  const readout = el('div', { class: 'flight-readout', hidden: true }, [
    el('span', { class: 'flight-readout-label', text: 'Free flight' }),
    readoutSpeed,
    readoutNear,
  ]);

  const root = el('div', { class: 'flight takes-pointer', hidden: true }, [
    readout,
    el('div', { class: 'flight-row' }, [
      pad,
      el('div', { class: 'flight-side' }, [
        boost,
        el('div', { class: 'flight-speed' }, [
          el('span', { class: 'flight-speed-label', text: 'Speed' }),
          speed,
          speedValue,
        ]),
      ]),
    ]),
    /*
     * The keycaps teach where to put your hand but not what each key does, and
     * steering is not on a key at all — so the line under them carries both.
     * This is the sentence that was missing: everything here was already
     * possible, and nothing on screen said so.
     */
    hint,
  ]);

  let visible = false;
  let roaming = false;
  let piloting = false;
  let walking = false;
  const speedRow = speed.parentElement;
  const syncHint = () => {
    hint.textContent = piloting ? HINT.ship : walking ? HINT.walking : roaming ? HINT.roaming : HINT.flying;
    // The ship has a throttle of its own; the flight speed scale means nothing to it.
    speedRow.hidden = piloting;
  };

  return {
    root,

    /**
     * Shown only in the modes where thrust does anything. Every input is
     * released on the way out: a button held down as the pad disappears would
     * otherwise leave the camera thrusting with nothing on screen to stop it.
     */
    setVisible(on) {
      if (on === visible) return;
      visible = on;
      root.hidden = !on;
      // The scale bar is fixed to the bottom centre, which is where the pad
      // appears; the class lifts it clear rather than letting the two overlap.
      document.body.classList.toggle('is-flying', on);
      if (on) {
        // Restarts the arrival animation, so switching into the mode draws the
        // eye to the controls that just appeared.
        root.classList.remove('is-entering');
        void root.offsetWidth;
        root.classList.add('is-entering');
      } else {
        roaming = false;
        for (const button of buttons) button.press(false);
        boost.setAttribute('aria-pressed', 'false');
        css(boost, 'is-active', false);
        controls.setInput('KeyZ', false);
      }
    },

    /**
     * Roaming steers and throttles differently enough to need saying: the drag
     * turns you where you stand instead of swinging you around a body, and the
     * wheel has no distance left to close so it sets speed instead. Both are
     * discoverable only by being told.
     */
    setRoaming(on) {
      if (on === roaming) return;
      roaming = on;
      syncHint();
    },

    setReadout(values) {
      const on = Boolean(values) && roaming && !piloting;
      if (readout.hidden === on) readout.hidden = !on;
      if (!on) return;
      if (readoutSpeed.textContent !== values.speed) readoutSpeed.textContent = values.speed;
      if (readoutNear.textContent !== values.nearest) readoutNear.textContent = values.nearest;
    },

    setShip(on) {
      if (on === piloting) return;
      piloting = on;
      syncHint();
    },

    setWalking(on) {
      if (on === walking) return;
      walking = on;
      syncHint();
    },

    /** Reflects keyboard presses on the pad, so the two never look unrelated. */
    sync() {
      if (!visible) return;
      for (const button of buttons) {
        css(button.node, 'is-down', controls.isInputDown?.(button.code) ?? false);
      }
    },
  };
}
