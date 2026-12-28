import { Quaternion, Vector2, Vector3 } from 'three';
import { platform } from './platform.js';
import { createWalkHeight, smoothWalkHeight } from './walk-camera-height.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smoothstep = (lo, hi, v) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** How many times faster five seconds of holding a direction makes a walk. */
const WALK_BUILDUP = 12;
/** How quickly a walker picks up speed and loses it, per second, and what counts as standing still. */
const WALK_START = 6;
const WALK_STOP = 8;
const WALK_STILL_KM = 0.00005;
/** Above a run the eye rides higher, in seconds of travel, so the ground flows by instead of flickering past. */
const WALK_HOVER_FROM_KM = 0.012;
const WALK_HOVER_SECONDS = 0.05;

/** The least a walker's eye ever stands off the drawn ground: 60 cm. */
const WALK_CLEARANCE_KM = 0.0006;
const LIFT_SETTLE_PER_SECOND = 4;

/**
 * Touch gesture thresholds.
 *
 * Everything here exists because a finger cannot do what a mouse does. A mouse
 * has three buttons and a wheel and sits exactly where it is put; a finger has
 * one button, no wheel, and drifts a few pixels while it is being held still.
 * So the interactions desktop reaches through a right button, a held shift and
 * a scroll wheel have to be recovered from timing and travel instead, and the
 * numbers below are where those two are cut.
 *
 * Half a second is the interval iOS itself uses for a press-and-hold, and eight
 * pixels is about how far a thumb wanders while not moving. The tap window is
 * shorter and its slop wider for the opposite reason: two deliberate taps come
 * fast and land in slightly different places.
 */
const LONG_PRESS_MS = 500;
const LONG_PRESS_SLOP = 8;
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 32;
/** A finger covers more ground than a mouse in the same "still" press. */
const TAP_SLOP_TOUCH = 10;
/**
 * How far two fingers must travel before it is decided whether they are pinching
 * or panning. The cost is a few pixels of dead zone at the start of every
 * two-finger gesture; the alternative is committing on the first sample, which
 * is noise.
 */
const TWO_POINTER_DEADZONE = 10;
/**
 * One double tap of zoom, as a wheel impulse. Roughly halves the distance once
 * the coast has run out — deep enough to be worth the gesture, shallow enough
 * that two by accident is not a journey.
 */
const DOUBLE_TAP_ZOOM = -0.05;
/**
 * About eleven gigaparsecs, just past the most distant galaxy in the
 * catalogue: out there the view is all superclusters whatever the target. Past
 * it there was nothing more to see or click, and every gesture was spent
 * climbing back.
 */
const MAX_DISTANCE_KM = 3.5e23;

/**
 * Fold an angle back into (-pi, pi].
 *
 * Orbit pitch runs all the way round rather than stopping just short of the
 * pole, so it has to be kept bounded somewhere or a long drag in one direction
 * accumulates without limit and eventually loses precision.
 */
const wrapAngle = (a) => {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t < 0 ? t + 2 * Math.PI : t) - Math.PI;
};

/**
 * Orbit-and-approach camera with a free-flight mode.
 *
 * Distance is stored as a multiple of the reference body's radius so one
 * scroll gesture carries you from a crater floor out past the Local Group
 * without the gain feeling wrong at either end. Zoom is multiplicative, and a
 * leftover velocity lets the view keep coasting after you lift your fingers —
 * the same continuous exponential zoom those fly-through films use.
 *
 * The camera's world position is held in ordinary JS numbers (float64). The
 * Three.js camera itself sits at the origin; the scene is translated to it
 * each frame, which is what keeps vertex positions inside float32.
 */
export class OrbitApproachControls {
  constructor(camera, domElement) {
    this.camera = camera;
    this.dom = domElement;

    this.targetKey = 'earth';
    this.targetPosition = new Vector3();
    this.targetRadius = 6371;

    this.yaw = 0.6;
    this.pitch = 0.25;
    this.distanceRadii = 4;

    this.lookYaw = 0;
    this.lookPitch = 0;

    this.yawVelocity = 0;
    this.pitchVelocity = 0;
    this.zoomVelocity = 0;
    this.damping = 0.9;
    this.zoomDamping = 0.92;
    this.zoomSpeed = 0.0016;
    this.orbitSensitivity = 0.0045;
    this.lookSensitivity = 0.0032;
    this.minDistanceRadii = 1.000001;
    this.groundFloor = false;
    this.maxDistanceRadii = 1e22;
    /**
     * For a target sitting on a surface: the ground's up direction there and
     * the least sine of elevation the camera may have above it. The app sets
     * it each frame; null leaves the orbit free.
     */
    this.horizon = null;
    this._horizonInverse = new Quaternion();
    this.riding = false;
    this._riderUp = new Vector3(0, 1, 0);

    /**
     * `orbit`, `fly` or `roam`.
     *
     * The first two both express the camera as a distance and a bearing from
     * the target, which is rebuilt every frame; `fly` only differs in that
     * thrust is applied along the view direction and the bearing is then
     * recovered from where that put you. Useful, but it means the camera is
     * always somewhere *relative to a body* — it inherits that body's motion,
     * its distance is clamped, and its speed is set by its altitude above it.
     *
     * `roam` drops the tether: `worldPosition` becomes the state rather than a
     * derived quantity, and the view direction is its own angle instead of
     * being aimed down the line to the target. See the roam branch in `update`.
     */
    this.mode = 'orbit';
    this.flySpeed = 0.55;
    /**
     * What roaming speed is measured against: kilometres to the nearest body's
     * surface, filled in by the app each frame.
     *
     * Free space needs a speed that spans metres per second on a landing
     * approach and parsecs per second between stars, and no single figure or
     * slider range covers both. Flying keys off altitude above the target,
     * which is the right instinct but the wrong reference once you have left
     * that body behind — a hundred million kilometres from Earth, "altitude
     * above Earth" makes every nudge a jump between planets. Keying off
     * whatever is actually nearest gives the same proportional feel wherever
     * you are, and it is what makes arriving somewhere on manual thrust
     * possible: you slow down automatically as you close on it.
     */
    this.roamReferenceKm = 1e6;
    /** A ship flying the roam camera, or null; see engine/ship.js. */
    this.pilot = null;
    /**
     * Nearest body, for holding the camera's position as an exact offset from
     * something rather than as an absolute vector. Also supplied by the app.
     * @type {string|null}
     */
    this.roamOriginKey = null;
    this.roamOriginPosition = new Vector3();
    /**
     * Where the camera is while roaming, as an offset from that nearest body.
     *
     * Not as an absolute position, for the reason given on `originOffset`: TOI
     * 150 is 336 parsecs out, so a double holding the camera's absolute
     * position there resolves about two kilometres, and thrust in metres would
     * either do nothing or jump. Thrust accumulates here, on a small vector,
     * and the absolute position is derived from it rather than the other way
     * round. Changing anchor rebases this once — see `setRoamAnchor`.
     */
    this.roamOffset = new Vector3();
    /**
     * The free-flight frame: a heading and a pitch measured from `roamUp`
     * rather than from world axes, so near a world the horizon stays level as
     * you fly round it and in open space it holds whatever it last was. The
     * app pulls `roamUp` towards the nearest body through `levelRoamTo`.
     */
    this.roamUp = new Vector3(0, 1, 0);
    this.roamHeading = new Vector3(0, 0, 1);
    this.roamPitch = 0;
    this._roamLevel = new Vector3(0, 1, 0);
    this._roamLevelWeight = 0;
    this.cruise = 0;
    this.earthView = false;
    this.groundUp = new Vector3(0, 1, 0);
    this.standHeightKm = 0.012;

    /**
     * Walking: standing on the target and moving over its ground. The place and
     * the heading are held in the body's own frame (`walkFrame`, set by the app
     * each frame), so you stay where you are standing while the world turns
     * rather than having the ground slide out from under you at the speed of
     * its rotation. The height is not state: it is the ground the app probed
     * under the camera (`walkGroundKm`) plus the eye height.
     */
    this.walkLocal = new Vector3(0, 1, 0);
    this.walkHeadingLocal = new Vector3(0, 0, 1);
    this.walkPitch = 0;
    this.walkFrame = null;
    /** The body's figure: its terrain is drawn on the unit sphere scaled by this. */
    this.walkAxisScale = new Vector3(1, 1, 1);
    this.walkGroundKm = 0;
    this.walkEyeKm = 0.0017;
    /** km/s at the first step; Shift is five times this, and holding a key builds up to five times more. */
    this.walkSpeed = 0.005;
    this._walkGlide = new Vector3();
    /** km/s over the ground this frame, for whoever has to keep the ground ahead of it. */
    this.walkVelocity = 0;
    this._walkFrameInverse = new Quaternion();
    this._walkMove = new Vector3();
    this._walkRight = new Vector3();

    /**
     * Field of view in degrees, owned here rather than on the camera so the
     * interface has one place to read and write it and so it survives the
     * ground-view switch, which needs a wider field and has to put the previous
     * one back afterwards.
     */
    this.fov = camera.fov;
    /**
     * Low enough to be a telescope rather than a crop: about three thousand
     * times the naked-eye view, past what any instrument on the ground gets.
     *
     * It is a floor and not a limit — zooming through it stops magnifying and
     * starts travelling. Where to put it is therefore a question of how long to
     * spend magnifying before that happens, and magnifying has an end: a star
     * is a point at every magnification, so past a certain field there is one
     * dot on an empty sky and the only way to make progress is to go there.
     */
    this.minFov = 0.02;
    this.maxFov = 100;
    /**
     * The wheel is tuned for distance, which spans fifty e-folds; the field
     * spans eight. Feeding it the same impulse crosses the whole field range in
     * a single notch, so it is geared down to about two-thirds of a stop each.
     */
    this.fovZoomScale = 0.3;
    this._fovBeforeGround = camera.fov;
    this._fovBeforeRide = camera.fov;
    /** The field the look offsets are fractions of; see how they are applied. */
    this._lookFovReference = camera.fov;

    /**
     * In free flight the camera normally keeps whatever heading you left it
     * pointing. With tracking on it swings back to the target every frame, so
     * you can fly past something while keeping your eyes on it.
     */
    /** Return the look offsets to centre when nothing is driving them. */
    this.autoCenter = true;
    /**
     * Attitude the orbit offset is expressed in, or null for the world frame.
     * Set while orbiting a spacecraft so the framing rides with the craft.
     * @type {Quaternion|null}
     */
    this.bodyFrame = null;

    this.worldPosition = new Vector3();
    this._flightOffset = new Vector3();
    /**
     * The camera as an exact offset from the thing it was built relative to:
     * the key of that thing, and the vector from it to the camera.
     *
     * `worldPosition` is that sum, and a sum at interstellar magnitudes cannot
     * hold a small offset — a double spaced thirty metres apart eleven parsecs
     * out swallows a station-keeping distance whole. Anything that needs the
     * camera's position near a known body should subtract this instead of
     * subtracting two absolute positions.
     * @type {string|null}
     */
    this.originKey = null;
    this.originOffset = new Vector3();

    this._flight = null;
    this._dragging = null;
    this._moved = 0;
    this._pointers = new Map();
    this._pinch = 0;
    /**
     * What a pair of fingers turned out to be doing: null until they have moved
     * far enough to say, then fixed for the rest of the gesture.
     *
     * A pinch and a two-finger pan are the same two pointers moving at the same
     * time and neither is a subset of the other, so the only thing separating
     * them is which quantity is changing — the distance between the fingers, or
     * the point between them. Both change a little in either gesture, because a
     * hand is not a machine, so it has to be settled on whichever has changed
     * *more* once there is enough travel to compare. Committing to that answer
     * and not revisiting it matters as much as getting it right: a gesture that
     * switches from turning the view to zooming it halfway through is worse than
     * one that guessed.
     * @type {'pinch'|'pan'|null}
     */
    this._twoMode = null;
    /** Travel accumulated for that decision: fingers apart, and midpoint along. */
    this._spread = 0;
    this._slide = 0;
    this._twoMid = new Vector2();
    /**
     * Which of the two fingers have reported a move since the pair was last
     * measured. Pointer events are per pointer, so a two-finger gesture arrives
     * as a stream of half-frames; see `_handleTwoPointer` for why measuring
     * those halves as they come gets the gesture wrong.
     * @type {Set<number>}
     */
    this._twoSeen = new Set();
    /** Pending long press, and where the finger went down. */
    this._pressTimer = 0;
    this._pressAt = new Vector2();
    /**
     * Set once a press has already been answered — by a long press opening the
     * object menu, or by being the second half of a double tap — so that the
     * release does not read it as a plain tap and travel somewhere as well.
     */
    this._pressHandled = false;
    this._lastTapAt = new Vector2();
    this._lastTapTime = 0;
    this._offset = new Vector3();
    this._quat = new Quaternion();
    this._lastDrag = new Vector2();
    this._forward = new Vector3();
    this._right = new Vector3();
    this._up = new Vector3();
    this._lookAt = new Vector3();
    this._keys = new Set();

    this.onClick = null;
    /** `(clientX, clientY) => void` on a right-click that was not a look-drag. */
    this.onContextMenu = null;
    /** `(clientX, clientY) => void` while the pointer moves and nothing is held. */
    this.onHover = null;

    this._bind();
  }

  _bind() {
    const dom = this.dom;
    // Safari hands a pinch or a two-finger slide to the page before the canvas
    // is ever told a pointer moved, so without this the gestures below simply
    // never fire and the page appears to zoom instead. The explorer's
    // stylesheet already says this about #view, but the guarantee belongs next
    // to the code that depends on it rather than in a file this one does not
    // load — which is why controls.js sets it here for the sky canvas, and is
    // the one thing this file was missing.
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', (event) => {
      if (event.button === 1) event.preventDefault();
      dom.setPointerCapture(event.pointerId);
      this._pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      this._dragging = event.button === 2 || event.shiftKey || event.button === 1 ? 'look' : 'orbit';
      this._button = event.button;
      this._moved = 0;
      this.cruise = 0;
      // A press or a drag does not end an approach in progress: a stray click
      // used to leave the camera hanging in the gap it was crossing. Movement
      // keys, the wheel and Escape do.
      if (platform.touch) this._touchDown(event);
    });
    dom.addEventListener('pointermove', (event) => {
      const previous = this._pointers.get(event.pointerId);
      if (!previous) {
        // Nothing held: this is a hover, which the reticle uses to name whatever
        // is under the cursor.
        this.onHover?.(event.clientX, event.clientY);
        return;
      }
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      previous.x = event.clientX;
      previous.y = event.clientY;
      this._moved += Math.hypot(dx, dy);
      // A press that travels is a drag, and a drag must not also open a menu
      // under the finger when it is half a second old.
      if (this._pressTimer && this._moved > LONG_PRESS_SLOP) this._cancelLongPress();
      if (this._flight) {
        this._lastDrag.set(0, 0);
        return;
      }

      if (this._pointers.size === 2) {
        // Two pointers at once is a pinch and nothing else when there is a
        // mouse, because there is only one of it. On a touch screen the same
        // pair has to carry the look drag as well; see _handleTwoPointer.
        if (platform.touch) this._handleTwoPointer(event.pointerId);
        else this._handlePinch();
        return;
      }
      const scale = this.orbitSensitivity * clamp(Math.log10(Math.max(this.distanceRadii, 1.001)), 0.02, 2.4);
      if (this.mode === 'walk') {
        this._walkLook(dx, dy);
        this._lastDrag.set(0, 0);
      } else if (this.mode === 'roam' && this.pilot) {
        this.pilot.steer(dx, dy);
        this._lastDrag.set(0, 0);
      } else if (this.mode === 'roam') {
        // Turning on the spot, and without a limit. The other modes steer with
        // the look offsets, which are clamped to a cone because they are an
        // offset from the line to the target — that would stop a roaming camera
        // from turning round to look at where it had come from.
        this._roamLook(dx, dy);
        // No coasting: aiming by hand wants the view to stop when the hand does.
        this._lastDrag.set(0, 0);
      } else if (this._dragging === 'look' || this.mode === 'fly' || this.earthView || this.riding) {
        const lookScale = this.lookSensitivity;
        // Same convention as the orbit drag above: the view goes with the hand.
        this.lookYaw = clamp(this.lookYaw + dx * lookScale, -2.8, 2.8);
        this.lookPitch = clamp(this.lookPitch + dy * lookScale, -1.5, 1.5);
      } else {
        // A drag carries what you are looking at along with the hand, the way
        // a finger turns a globe: pull left and the body's surface goes left,
        // pull up and it goes up. The other convention turns the camera
        // instead, so the scene slides the opposite way; they are opposites
        // and there is no neutral choice, so this is the one the app uses.
        //
        // Both axes have to agree. They did not — vertical dragged the scene
        // and horizontal turned the camera — and a drag across a planet came
        // out feeling like the horizontal was inverted, which is exactly how
        // it was reported.
        //
        // The sign has to match in _lastDrag, which becomes yawVelocity on
        // release — mismatched, the coast at the end of a drag flings the
        // opposite way to the drag itself.
        this.yaw -= dx * scale;
        this.pitch = wrapAngle(this.pitch + dy * scale);
        this._lastDrag.set(-dx * scale, dy * scale);
      }
    });
    const release = (event) => {
      const point = this._pointers.get(event.pointerId);
      this._pointers.delete(event.pointerId);
      this._cancelLongPress();
      if (this._pointers.size === 0) {
        if (this._dragging === 'orbit') {
          this.yawVelocity = this._lastDrag.x * 0.5;
          this.pitchVelocity = this._lastDrag.y * 0.5;
        }
        // A right-click opens the context menu, but only when it did not turn
        // into a look-drag — right-drag is how you look around, and a menu
        // appearing at the end of every one of those would be unusable.
        const slop = platform.touch ? TAP_SLOP_TOUCH : 5;
        if (this._moved < slop && point) {
          if (this._button === 2) this.onContextMenu?.(event.clientX, event.clientY);
          // On touch the same press can already have been spent on a long press
          // or on being the second of two taps, in which case travelling as
          // well would be a third thing the user did not ask for.
          else if (this._button === 0 && !(platform.touch && this._touchTapHandled(event))) {
            this.onClick?.(event.clientX, event.clientY);
          }
        }
        this._dragging = null;
        this._button = -1;
        this._lastDrag.set(0, 0);
      }
      this._pinch = 0;
      this._twoMode = null;
      this._spread = 0;
      this._slide = 0;
      this._twoSeen.clear();
    };
    dom.addEventListener('pointerup', release);
    dom.addEventListener('pointercancel', release);
    dom.addEventListener('contextmenu', (event) => event.preventDefault());

    dom.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        if (this.mode === 'walk') {
          this.zoomBy(event.ctrlKey ? event.deltaY * 0.014 : event.deltaY * 0.0028);
          return;
        }
        this._endFlight();
        this.cruise = 0;
        // Chrome and Firefox report a trackpad pinch as a wheel with ctrlKey
        // set, in small steps where a hundred is about one e-fold of scale.
        // It is taken directly, like a two-finger pinch on glass, so the
        // view follows the fingers and stops when they do.
        if (event.ctrlKey) {
          this.zoomBy(event.deltaY * 0.014);
          return;
        }
        const impulse = event.deltaY * this.zoomSpeed;
        this.zoomVelocity += impulse;
        this.zoomBy(impulse * 0.35);
      },
      { passive: false },
    );

    // Safari, and the Mac app's web view, report a trackpad pinch as gesture
    // events and send no wheel for it at all, so without these a pinch did
    // nothing there. `scale` is cumulative from gesturestart.
    let gestureScale = 1;
    dom.addEventListener('gesturestart', (event) => {
      event.preventDefault();
      this._endFlight();
      this.cruise = 0;
      gestureScale = event.scale || 1;
    });
    dom.addEventListener('gesturechange', (event) => {
      event.preventDefault();
      // On glass the same pinch also arrives as two pointers, handled above.
      const scale = event.scale || 1;
      if (this._pointers.size < 2) this.zoomBy(-Math.log(scale / gestureScale) * 1.4);
      gestureScale = scale;
    });
    dom.addEventListener('gestureend', (event) => event.preventDefault());

    window.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || event.target?.isContentEditable) return;
      this._keys.add(event.code);
      // Space climbs while moving about, and must not also press whichever
      // button was clicked last.
      if (event.code === 'Space' && this.steering) {
        event.preventDefault();
        if (document.activeElement !== document.body) document.activeElement?.blur?.();
      }
      if (event.code === 'BracketLeft' || event.code === 'BracketRight') {
        const factor = event.code === 'BracketRight' ? 1.6 : 1 / 1.6;
        if (this.mode === 'walk') this.walkSpeed = clamp(this.walkSpeed * factor, 0.001, 5);
        else this.flySpeed = clamp(this.flySpeed * factor, 0.01, 600);
      }
      if (event.code === 'KeyF' && !this.pilot) {
        this.earthView = false;
        // The app owns the mode buttons, so it is asked rather than told.
        if (this.onFlyKey) this.onFlyKey();
        else if (this.mode === 'roam') this.stopRoam();
        else {
          if (this.mode === 'walk') this.stopWalk();
          this.startRoam();
        }
      }
    });
    window.addEventListener('keyup', (event) => {
      this._keys.delete(event.code);
      if (event.code === 'Space' && this.steering) event.preventDefault();
    });
    // A key still down when the window loses focus never gets its keyup, and
    // the camera would go on thrusting in that direction indefinitely — which
    // looks less like a stuck key than like a camera that has run away on its
    // own. Coming back to a window that is flying itself is the same problem in
    // reverse, so the set is emptied on the way out.
    window.addEventListener('blur', () => this._keys.clear());
  }

  /**
   * Press or release a movement input from something that is not the keyboard.
   *
   * The on-screen flight controls go through here rather than moving the camera
   * themselves, so that thrust, its altitude-proportional speed, the boost
   * multiplier and the switch out of orbit mode all stay in one place and
   * cannot drift apart from what the keys do. `code` is a
   * `KeyboardEvent.code` — the buttons are labelled with the key they stand in
   * for, so the mapping is the same thing the user is being taught.
   */
  setInput(code, active) {
    if (active) this._keys.add(code);
    else this._keys.delete(code);
  }

  /** True in the modes where keys move the camera, Space among them. */
  get steering() {
    return this.mode === 'roam' || this.mode === 'fly' || this.mode === 'walk';
  }

  /** Release every movement input. Used when the controls go out of view. */
  clearInputs() {
    this._keys.clear();
  }

  /**
   * Let go of the target and fly under your own power.
   *
   * The camera keeps its position and its view direction exactly: changing
   * mode should be felt in what the controls do afterwards, not seen as the
   * view jumping. The bearing the orbit frame was looking along, free look
   * included, becomes the roaming bearing — `_forward` is the true view
   * direction as of the last frame, which is what makes that conversion a copy
   * rather than a guess.
   */
  startRoam() {
    if (this.mode === 'roam') return;
    this._flight = null;
    this.cruise = 0;
    if (this.riding) this.setRiding(false);
    this.earthView = false;
    const f = this._forward;
    this.yaw = Math.atan2(f.x, f.z);
    this.pitch = clamp(Math.asin(clamp(f.y, -1, 1)), -1.5533, 1.5533);
    // Up is the view's own up as of the last frame, so the horizon does not
    // jump on letting go; levelling towards the nearest world takes over after.
    this.roamUp.copy(this._up.lengthSq() > 0.5 ? this._up : this.roamUp).normalize();
    this.roamPitch = Math.asin(clamp(f.dot(this.roamUp), -1, 1));
    this._roamFlatten(f);
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.yawVelocity = 0;
    this.pitchVelocity = 0;
    this.zoomVelocity = 0;
    this.mode = 'roam';
    // Anchored to the body just left behind until the app names a nearer one.
    // Taking the offset from `originOffset` where it is already the offset from
    // this body keeps the precision the orbit frame had rather than throwing it
    // away on a subtraction of two absolute positions.
    this.roamOriginKey = this.targetKey;
    this.roamOriginPosition.copy(this.targetPosition);
    if (this.originKey !== null && this.originKey === this.targetKey) {
      this.roamOffset.copy(this.originOffset);
    } else {
      this.roamOffset.subVectors(this.worldPosition, this.targetPosition);
    }
  }

  /**
   * Stand on the target where the camera is now and walk from there, facing
   * the way the camera was facing. A `spot` says where instead: a direction
   * and a heading in the frame the terrain is built in.
   */
  startWalk({ descend = false, offset = null, spot = null } = {}) {
    if (this.mode === 'roam') this.stopRoam();
    this._flight = null;
    this._descent = null;
    this.cruise = 0;
    if (this.riding) this.setRiding(false);
    this.earthView = false;
    this.yawVelocity = 0;
    this.pitchVelocity = 0;
    this.zoomVelocity = 0;
    const inverse = this.walkFrame ? this._walkFrameInverse.copy(this.walkFrame).invert() : null;
    // `offset` is the camera from the target's centre where the app knows it
    // exactly; far from home the difference of two positions does not.
    const up = this.walkLocal;
    if (offset) up.copy(offset);
    else if (this.originKey !== null && this.originKey === this.targetKey) up.copy(this.originOffset);
    else up.subVectors(this.worldPosition, this.targetPosition);
    const altitudeKm = up.length() - this.targetRadius;
    // Where the camera is now, in the same frame the landing point ends up in,
    // for a descent that starts from here rather than a cut to the ground.
    const from = (this._descentFrom ??= new Vector3()).copy(up).normalize();
    const fromPitch = Math.asin(clamp(this._forward.dot(from), -1, 1));
    if (inverse) from.applyQuaternion(inverse);
    from.divide(this.walkAxisScale).normalize();
    // Land where the crosshair is. The ray is followed in the frame the terrain
    // is built in, where the ground is a unit sphere with relief on it, and met
    // again at the height of the ground it found until the two agree. Looking
    // past the limb there is nothing to aim at, so then it is straight below.
    this._aimAtGround(up, inverse);
    if (up.lengthSq() < 1e-18) up.set(0, 1, 0);
    up.normalize();
    this.walkGroundEpoch = (this.walkGroundEpoch ?? 0) + 1;
    this._walkHeight = createWalkHeight();
    this._walkGlide.set(0, 0, 0);
    this._walkCameraHeight = NaN;
    this._walkLift = 0;
    const heading = this.walkHeadingLocal.copy(this._forward);
    const along = heading.dot(up);
    heading.addScaledVector(up, -along);
    if (heading.lengthSq() < 1e-8) {
      // Looking straight down: any direction along the ground will do.
      heading.set(1, 0, 0).addScaledVector(up, -up.x);
      if (heading.lengthSq() < 1e-8) heading.set(0, 0, 1).addScaledVector(up, -up.z);
    }
    heading.normalize();
    // Arriving from orbit the camera is looking down at the ground; stand up
    // facing the horizon instead.
    this.walkPitch = Math.abs(along) > 0.8 ? -0.06 : Math.asin(clamp(along, -1, 1));
    if (inverse) {
      up.applyQuaternion(inverse);
      heading.applyQuaternion(inverse);
    }
    // Back onto the round sphere the terrain is built on, from the squashed
    // figure it is drawn as.
    up.divide(this.walkAxisScale).normalize();
    if (spot) {
      up.copy(spot.dir);
      heading.copy(spot.heading);
      this.walkPitch = 0.02;
    }
    heading.addScaledVector(up, -heading.dot(up)).normalize();
    // The ground here has not been measured for walking yet, and until it is the
    // last height, from wherever that was, would put the first steps under it.
    const ground = this.groundHeightAt?.(up);
    if (Number.isFinite(ground)) this.walkGroundKm = ground + WALK_CLEARANCE_KM;
    this.walkEyeKm = 0.0017;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.mode = 'walk';
    if (descend && altitudeKm > 0.2) {
      this._descent = {
        t: 0,
        // A few seconds from a low hover, up to about eleven from orbit.
        duration: clamp(3 + 1.4 * Math.log10(altitudeKm / 0.0017), 4, 11),
        altitudeKm,
        from: from.clone(),
        to: up.clone(),
        fromPitch: clamp(fromPitch, -1.5, 1.5),
        toPitch: this.walkPitch,
      };
      this.walkEyeKm = altitudeKm;
      this.walkLocal.copy(from);
      this.walkHeadingLocal.addScaledVector(from, -this.walkHeadingLocal.dot(from)).normalize();
      this.walkPitch = this._descent.fromPitch;
    }
  }

  /** Moves `up`, the camera's offset from the body, to where the view ray meets its ground. */
  _aimAtGround(up, inverse) {
    const eye = (this._aimEye ??= new Vector3()).copy(up);
    const ray = (this._aimRay ??= new Vector3()).copy(this._forward);
    if (inverse) {
      eye.applyQuaternion(inverse);
      ray.applyQuaternion(inverse);
    }
    eye.divide(this.walkAxisScale);
    ray.divide(this.walkAxisScale).normalize();
    const spot = (this._aimSpot ??= new Vector3());
    const b = eye.dot(ray);
    let height = 0;
    let met = false;
    for (let i = 0; i < 6; i++) {
      const shell = this.targetRadius + height;
      const c = eye.lengthSq() - shell * shell;
      const disc = b * b - c;
      if (disc <= 0) break;
      // From under the round sphere, in a basin, the far side of the shell is
      // the ground ahead only when looking down at it.
      const t = c > 0 ? -b - Math.sqrt(disc) : 0;
      if (t < 0) break;
      spot.copy(eye).addScaledVector(ray, t);
      met = true;
      const ground = this.groundHeightAt?.(this._lookAt.copy(spot).normalize());
      if (!Number.isFinite(ground) || Math.abs(ground - height) < 0.0005) break;
      height = ground;
    }
    if (!met) return;
    up.copy(spot).multiply(this.walkAxisScale);
    if (inverse) up.applyQuaternion(this.walkFrame);
  }

  /** True while the camera is still coming down to stand on the ground. */
  get descending() {
    return Boolean(this._descent);
  }

  /**
   * One step of the descent: the height falls at a steady zoom rate, the way
   * a camera dropping through the air sees the ground grow, the point under
   * it slides over to where you aimed, and only near the end does the view
   * lift from looking down to looking at the horizon.
   */
  _stepDescent(dt, skip) {
    const d = this._descent;
    d.t = skip ? 1 : Math.min(d.t + dt / d.duration, 1);
    const t = d.t;
    const ease = 0.4 * t + 0.6 * t * t * (3 - 2 * t);
    const from = Math.log(d.altitudeKm);
    const to = Math.log(0.0017);
    this.walkEyeKm = Math.exp(from + (to - from) * ease);
    const slide = smoothstep(0, 0.8, t);
    const upL = this.walkLocal.copy(d.from).lerp(d.to, slide).normalize();
    const headingL = this.walkHeadingLocal;
    headingL.addScaledVector(upL, -headingL.dot(upL));
    if (headingL.lengthSq() < 1e-10) headingL.set(1, 0, 0).addScaledVector(upL, -upL.x);
    headingL.normalize();
    // Tipped forward early so the horizon and the haze over it are in view
    // on the way down, then level with it on touching down.
    const oblique = Math.max(d.fromPitch, -0.5);
    this.walkPitch = d.fromPitch + (oblique - d.fromPitch) * smoothstep(0.05, 0.45, t)
      + (d.toPitch - oblique) * smoothstep(0.6, 1, t);
    if (t >= 1) this._descent = null;
  }

  /** Back to orbiting the target from wherever the walk ended. */
  stopWalk() {
    if (this.mode !== 'walk') return;
    this.mode = 'orbit';
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  /**
   * Which way is up for free flight, and how firmly: 1 next to a world, where
   * flying should feel like flying over ground, falling to 0 in open space,
   * where nothing defines it and the frame is left where it is.
   */
  levelRoamTo(up, weight) {
    this._roamLevel.copy(up).normalize();
    this._roamLevelWeight = clamp(weight, 0, 1);
  }

  /** Heading as the part of `dir` level with `roamUp`. */
  _roamFlatten(dir) {
    const up = this.roamUp;
    const h = this.roamHeading.copy(dir).addScaledVector(up, -dir.dot(up));
    if (h.lengthSq() < 1e-10) {
      // Looking straight along up: keep the old heading's level part instead.
      h.copy(this._right).cross(up);
    }
    if (h.lengthSq() < 1e-10) h.set(1, 0, 0).addScaledVector(up, -up.x);
    h.normalize();
  }

  /** Turn on the spot in free flight: yaw about local up, pitch short of vertical. */
  _roamLook(dx, dy) {
    const s = this.lookSensitivity;
    this.roamHeading.applyAxisAngle(this.roamUp, -dx * s);
    this.roamPitch = clamp(this.roamPitch - dy * s, -1.5533, 1.5533);
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  /** Swing up towards the levelling target and return the view direction. */
  _stepRoamFrame(dt) {
    const w = this._roamLevelWeight;
    if (w > 0) {
      const up = this.roamUp;
      // Where the camera looks stays put through the swing: only the horizon
      // rolls level, so the world you were looking at stays in view.
      const cp0 = Math.cos(this.roamPitch);
      const gaze = (this._roamGaze ??= new Vector3())
        .copy(this.roamHeading).multiplyScalar(cp0).addScaledVector(up, Math.sin(this.roamPitch));
      const angle = up.angleTo(this._roamLevel);
      if (angle > 1e-7) {
        const axis = this._quatAxis ??= new Vector3();
        axis.crossVectors(up, this._roamLevel);
        if (axis.lengthSq() > 1e-14) {
          axis.normalize();
          const step = angle * Math.min(1, dt * 3 * w);
          up.applyAxisAngle(axis, step).normalize();
          this.roamHeading.applyAxisAngle(axis, step);
        }
      }
      const along = clamp(gaze.dot(up), -1, 1);
      this.roamPitch = clamp(Math.asin(along), -1.5533, 1.5533);
      // Straight down or up the gaze has no level part; the carried heading does.
      if (Math.abs(along) < 0.9999) this._roamFlatten(gaze);
      else {
        this.roamHeading.addScaledVector(up, -this.roamHeading.dot(up));
        if (this.roamHeading.lengthSq() < 1e-10) this._roamFlatten(this._forward);
        this.roamHeading.normalize();
      }
    }
    const cp = Math.cos(this.roamPitch);
    const f = this._forward.copy(this.roamHeading).multiplyScalar(cp).addScaledVector(this.roamUp, Math.sin(this.roamPitch));
    // Kept in step for whatever takes over from here — a ship launched from
    // free flight starts from the bearing these describe.
    this.yaw = Math.atan2(f.x, f.z);
    this.pitch = Math.asin(clamp(f.y, -1, 1));
    return f;
  }

  /** Take hold of the target again, from wherever roaming left the camera. */
  stopRoam() {
    if (this.mode !== 'roam') return;
    this.mode = 'orbit';
    const local=this.originKey===this.targetKey;
    const dx = local ? this.originOffset.x : this.worldPosition.x-this.targetPosition.x;
    const dy = local ? this.originOffset.y : this.worldPosition.y-this.targetPosition.y;
    const dz = local ? this.originOffset.z : this.worldPosition.z-this.targetPosition.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    this.distanceRadii = clamp(
      dist / Math.max(this.targetRadius, 1e-6),
      this.minDistanceRadii,
      this.maxDistanceRadii,
    );
    this._anglesFrom(dx, dy, dz);
    this.lookYaw = 0;
    this.lookPitch = 0;
  }

  /**
   * Name the body the roaming camera holds its position relative to.
   *
   * Called every frame by the app with whatever is nearest. Re-expressing the
   * offset costs one absolute subtraction, so it is done only when the anchor
   * actually changes; the camera does not move, it is only described from
   * somewhere else.
   */
  setRoamAnchor(key, position) {
    if (key === this.roamOriginKey) {
      this.roamOriginPosition.copy(position);
      return;
    }
    this.roamOffset.subVectors(this.worldPosition, position);
    this.roamOriginKey = key;
    this.roamOriginPosition.copy(position);
  }

  /** Whether a movement input is currently held, from either source. */
  isInputDown(code) {
    return this._keys.has(code);
  }

  _handlePinch() {
    const points = [...this._pointers.values()];
    const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    if (this._pinch > 0 && distance > 0) {
      const amount = Math.log(this._pinch / distance) * 1.4;
      this.zoomVelocity += amount * 0.4;
      this.zoomBy(amount);
    }
    this._pinch = distance;
  }

  /**
   * Touch-only bookkeeping for a press going down.
   *
   * Arms the long press on the first finger, and treats a second one as the end
   * of whatever the first was doing.
   */
  _touchDown(event) {
    if (this._pointers.size > 1) {
      // A second finger means the single-finger gesture is over. The long press
      // has to go — a two-finger pinch that also opened a context menu half a
      // second in would be unusable — and so does the drag the first finger had
      // accumulated, or lifting off at the end of the pinch would release it as
      // a spin.
      this._cancelLongPress();
      this._lastDrag.set(0, 0);
      this._twoMode = null;
      this._spread = 0;
      this._slide = 0;
      this._pinch = 0;
      this._twoSeen.clear();
      return;
    }
    this._pressHandled = false;
    this._pressAt.set(event.clientX, event.clientY);
    // A touch has no second button and no modifier keys, so the right-click
    // that opens the object menu is otherwise unreachable — and with it every
    // action in that menu that has no other home. A press held in place is the
    // platform's own stand-in for a right-click, and it is the only one there
    // is. The coordinates are the ones the finger went down at rather than
    // wherever it has drifted to since, so the menu opens on what was pressed.
    this._pressTimer = setTimeout(() => {
      this._pressTimer = 0;
      this._pressHandled = true;
      this.onContextMenu?.(this._pressAt.x, this._pressAt.y);
    }, LONG_PRESS_MS);
  }

  _cancelLongPress() {
    if (!this._pressTimer) return;
    clearTimeout(this._pressTimer);
    this._pressTimer = 0;
  }

  /**
   * Two fingers on a touch screen, where one pair of pointers has to serve both
   * zooming and looking around.
   *
   * Desktop reaches the look drag through a right button, a middle button or a
   * held shift, and a touch screen has none of the three — so the orbit drag is
   * all a single finger can express, and looking around has nowhere to go. Two
   * fingers sliding together is the gesture every map and photo viewer already
   * uses for a pan, which makes it the one place to put it; telling that apart
   * from the pinch it shares its pointers with is described on `_twoMode`.
   */
  _handleTwoPointer(pointerId) {
    const points = [...this._pointers.values()];
    const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    const midX = (points[0].x + points[1].x) / 2;
    const midY = (points[0].y + points[1].y) / 2;
    if (this._pinch <= 0) {
      this._pinch = distance;
      this._twoMid.set(midX, midY);
      this._twoSeen.clear();
      return;
    }
    // Each finger reports its own move, so a pair sliding across the glass
    // arrives here one half-frame at a time: first finger moved, second still
    // where it was. Measured at that instant every slide looks like the gap
    // between the fingers closing, and then — on the other finger's event —
    // opening again by the same amount. That is a pinch wobbling in place, and
    // it beat the pan on travel every time, so a two-finger slide zoomed
    // instead of turning the view. Waiting for both fingers to report before
    // measuring puts the halves back together.
    //
    // The other reading of two events from one finger is that the other is
    // being held still, which is how a thumb-anchored pinch works. That would
    // wait forever, so a finger reporting twice also completes the frame; the
    // deltas are taken from the last measurement rather than the last event, so
    // nothing is lost by the wait either way.
    if (this._twoSeen.has(pointerId)) {
      this._twoSeen.clear();
    } else {
      this._twoSeen.add(pointerId);
      if (this._twoSeen.size < 2) return;
      this._twoSeen.clear();
    }
    const dDistance = distance - this._pinch;
    const dMidX = midX - this._twoMid.x;
    const dMidY = midY - this._twoMid.y;
    this._pinch = distance;
    this._twoMid.set(midX, midY);

    if (this._twoMode === null) {
      this._spread += Math.abs(dDistance);
      this._slide += Math.hypot(dMidX, dMidY);
      if (Math.max(this._spread, this._slide) < TWO_POINTER_DEADZONE) return;
      this._twoMode = this._spread > this._slide ? 'pinch' : 'pan';
    }

    if (this._twoMode === 'pinch') {
      if (distance > 0) {
        const amount = Math.log((distance - dDistance) / distance) * 1.4;
        this.zoomVelocity += amount * 0.4;
        this.zoomBy(amount);
      }
      return;
    }

    // Steered by the point between the fingers rather than by either of them, so
    // that rolling the pair slightly — which two fingers on one hand do
    // constantly — does not turn the view.
    const lookScale = this.lookSensitivity;
    if (this.mode === 'roam' && this.pilot) {
      this.pilot.steer(dMidX, dMidY);
      this._lastDrag.set(0, 0);
    } else if (this.mode === 'roam') {
      // Roaming has no look offset to move: heading and pitch are the view
      // direction itself, which is why a right-drag already does the same thing
      // as a left one there. Two fingers match that rather than inventing a
      // second way to turn.
      this._roamLook(dMidX, dMidY);
      this._lastDrag.set(0, 0);
    } else {
      this.lookYaw = clamp(this.lookYaw + dMidX * lookScale, -2.8, 2.8);
      this.lookPitch = clamp(this.lookPitch + dMidY * lookScale, -1.5, 1.5);
    }
    // Read by two other places: the release path, which must not turn a look
    // into an orbit flick, and the auto-centre in `update`, which would
    // otherwise pull the offsets back to centre while fingers are still moving
    // them.
    this._dragging = 'look';
  }

  /**
   * Decide what a lifted finger meant, for the two interactions a touch screen
   * would otherwise have no way to reach.
   *
   * @returns {boolean} true when the press has been dealt with here and must not
   *   also be read as a single tap
   */
  _touchTapHandled(event) {
    if (this._pressHandled) {
      // The long press already answered this press with a menu. Forgetting the
      // previous tap too stops "tap, then hold" from being read as a double tap
      // when the second finger comes up.
      this._lastTapTime = 0;
      return true;
    }
    const now = performance.now();
    const near = Math.hypot(event.clientX - this._lastTapAt.x, event.clientY - this._lastTapAt.y);
    if (now - this._lastTapTime < DOUBLE_TAP_MS && near < DOUBLE_TAP_SLOP) {
      this._lastTapTime = 0;
      this._closeIn();
      return true;
    }
    this._lastTapTime = now;
    this._lastTapAt.set(event.clientX, event.clientY);
    return false;
  }

  /**
   * What a double tap does, and why it is not a second select-and-travel.
   *
   * A single tap here already picks whatever is under the finger and flies to
   * it, so the second tap of a double cannot sensibly mean "go there" — it has
   * been going there since the first one landed. What a touch screen has no way
   * to reach is the wheel, and the wheel means exactly one thing in this app:
   * close in. So that is what a double tap is, and it arrives two ways
   * depending on whether an approach is already running.
   *
   * Standing still, it is one wheel impulse, put through the same velocity the
   * wheel and the pinch use rather than setting the distance directly. That is
   * what makes it coast to a stop like every other zoom in the app, and what
   * makes it mean the right thing in the modes where closing in is not a
   * distance at all — a narrower field while stood on a surface, a higher speed
   * while roaming.
   *
   * Mid-approach it deepens the arrival instead. Cutting the flight short and
   * halving the distance from wherever the camera had got to is the obvious
   * reading and the wrong one: a double tap on a planet would abandon you in
   * the gap you were crossing. Editing where the flight is going keeps the one
   * movement, and makes the gesture mean the same thing either way — closer
   * than a single tap alone would have taken you.
   */
  _closeIn() {
    const flight = this._flight;
    if (flight) {
      // Not below a shade above the surface: the flight drives the distance
      // without clamping it, so a target inside the body would be flown into.
      flight.toDistance = Math.max(flight.toDistance * 0.5, 1.05);
      return;
    }
    this.cruise = 0;
    this.zoomVelocity += DOUBLE_TAP_ZOOM;
    this.zoomBy(DOUBLE_TAP_ZOOM * 0.35);
  }

  /**
   * Standing on the ground and riding a craft both pin the camera to something
   * and rebuild the distance from where that thing is, every frame, so changing
   * the distance in those modes writes to a value that is about to be
   * overwritten: the wheel does nothing at all. Narrow the field instead, which
   * is the zoom that means anything when you cannot move — a telescope.
   *
   * Widening past the widest field is then what lifts you off, so the gesture
   * stays one continuous motion: keep pulling back and eventually you leave.
   */
  zoomBy(amount) {
    if (this.mode === 'walk') {
      // On foot, zooming is rising off the ground and settling back to it, and
      // rising far enough is taking off: the camera goes back to orbiting
      // from where it is, up in the sky over the place it was standing.
      this.zoomVelocity = 0;
      const ceiling = Math.min(20, Math.max(this.targetRadius * 0.004, 0.5));
      this.walkEyeKm = clamp(this.walkEyeKm * Math.exp(amount * 1.6), 0.0017, ceiling);
      if (amount > 0 && this.walkEyeKm >= ceiling * (1 - 1e-6)) {
        this.stopWalk();
        this.lookPitch = 1.25;
      }
      return;
    }
    if (this.mode === 'roam' && this.pilot) {
      // A notch is a notch of throttle; coasting on would keep opening it.
      this.zoomVelocity = 0;
      this.pilot.wheel(amount);
      return;
    }
    if (this.mode === 'roam') {
      // Nothing to zoom towards: the distance to the target is not what put the
      // camera here, so moving it would be a lie. The wheel changes how fast
      // you are travelling instead, which is the control you actually want to
      // hand while flying and is otherwise buried in a slider.
      this.flySpeed = clamp(this.flySpeed * Math.exp(-amount * 0.6), 0.01, 600);
      return;
    }
    if (this.earthView || this.riding) {
      const wide = this.riding ? this._fovBeforeRide : this._fovBeforeGround;
      const atFloor = amount < 0 && this.fov <= this.minFov * (1 + 1e-9);
      const atCeiling = amount > 0 && this.fov >= this.maxFov * (1 - 1e-9);
      if (!atFloor && !atCeiling) {
        this.fov = clamp(this.fov * Math.exp(amount * this.fovZoomScale), this.minFov, this.maxFov);
        return;
      }
      // Out of field to give, so let go of the ground and let distance take
      // over. Zooming in at the floor is someone still trying to reach what
      // they are looking at, and the field they get back is a wide one, so the
      // distance moves in by however much the field just gave up: the subject
      // is the same size on screen either side of the handover and the only
      // thing that changed is that they are now travelling rather than
      // magnifying. Without that the view jumps by the whole magnification.
      if (atFloor) this.distanceRadii *= this.fov / Math.max(wide, 1e-6);
      if (this.riding) this.setRiding(false);
      else this.earthView = false;
    }
    // Capped in kilometres as well as radii. In radii alone a probe a few
    // metres across ran out of zoom a megaparsec from home, before the
    // universe had even begun to show.
    // Zooming on into ground already at the floor is asking to stand on it.
    // groundFloor says the floor came from real ground under the camera, and
    // canWalk says whether this target is a body that can be stood on at all.
    const ceiling = Math.max(this.minDistanceRadii, MAX_DISTANCE_KM / Math.max(this.targetRadius, 1e-9));
    if (this.groundFloor && this.mode === 'orbit') {
      // Over ground the wheel scales height above it, not distance from the
      // centre, so a notch a few kilometres up is not the whole way down.
      const above = Math.max(this.distanceRadii - this.minDistanceRadii, 0.001 / Math.max(this.targetRadius, 1e-9));
      if (amount < 0 && above * this.targetRadius < 0.02 && this.canWalk?.()) {
        if (this.onWalk) this.onWalk();
        else this.startWalk();
        return;
      }
      this.distanceRadii = clamp(this.minDistanceRadii + above * Math.exp(amount * 1.4), this.minDistanceRadii, ceiling);
      return;
    }
    this.distanceRadii = clamp(this.distanceRadii * Math.exp(amount), this.minDistanceRadii, ceiling);
  }

  get altitudeKm() {
    return (this.distanceRadii - 1) * this.targetRadius;
  }

  get distanceKm() {
    return this.distanceRadii * this.targetRadius;
  }

  /**
   * Retarget without moving the camera: yaw, pitch and distance are rebuilt
   * from the current world position so the view does not jump.
   */
  setTarget(key, position, radius, { distanceRadii, keepCamera = true } = {}) {
    this.targetKey = key;
    this.targetPosition.copy(position);
    this.targetRadius = radius;
    if (distanceRadii !== undefined) {
      this.distanceRadii = distanceRadii;
      return;
    }
    if (!keepCamera) return;
    const dx = this.worldPosition.x - position.x;
    const dy = this.worldPosition.y - position.y;
    const dz = this.worldPosition.z - position.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1e-9) return;
    this.distanceRadii = clamp(dist / Math.max(radius, 1e-6), this.minDistanceRadii, this.maxDistanceRadii);
    this._anglesFrom(dx, dy, dz);
  }

  /**
   * Store yaw and pitch for a world-space offset from the target, in whatever
   * frame the offset is currently expressed in.
   */
  _anglesFrom(x, y, z) {
    const v = this._lookAt.set(x, y, z);
    if (this.bodyFrame) v.applyQuaternion(this._quat.copy(this.bodyFrame).invert());
    const dist = v.length() || 1;
    this.pitch = Math.asin(clamp(v.y / dist, -1, 1));
    this.yaw = Math.atan2(v.x, v.z);
  }

  /**
   * Smooth approach. Distance interpolates geometrically.
   *
   * `startOffset` is the camera's offset from the new target where the caller
   * knows it exactly, as it does between two bodies of one system; otherwise
   * it is the difference of the two positions.
   */
  flyTo(key, { distanceRadii = 3.2, duration = 2800, worldFrom, targetFrom, radiusFrom, arriveFrom, startOffset, arriveMode = 'orbit', onArrive = null } = {}) {
    const from = worldFrom ?? this.worldPosition;
    // The view turns from where it was looking to face the way it is going,
    // whatever mode it set out in, rather than cutting to it.
    const fromView = this.camera.quaternion.clone();
    // A flight belongs to no mode; the one asked for starts on arrival. Left in
    // the one it set out from, the app went on treating it as roaming near the
    // body it was leaving, and handed the camera back to it.
    this.mode = 'orbit';
    this._descent = null;
    this.yawVelocity = 0;
    this.pitchVelocity = 0;
    this.zoomVelocity = 0;
    this.lookYaw = 0;
    this.lookPitch = 0;
    this._flight = {
      startOffset: startOffset?.clone() ?? new Vector3().subVectors(from, targetFrom ?? this.targetPosition),
      key,
      fromDistance: this.distanceRadii,
      toDistance: distanceRadii,
      fromYaw: this.yaw,
      fromPitch: this.pitch,
      fromLookYaw: this.lookYaw,
      fromLookPitch: this.lookPitch,
      worldFrom: worldFrom?.clone() ?? this.worldPosition.clone(),
      targetFrom: targetFrom?.clone() ?? this.targetPosition.clone(),
      radiusFrom: radiusFrom ?? this.targetRadius,
      arriveFrom: arriveFrom?.clone() ?? null,
      start: performance.now(),
      duration,
      fromView,
      arriveMode,
      onArrive,
    };
  }

  /** The mode the flight in progress will end in, or null when there is none. */
  get arriveMode() {
    return this._flight?.arriveMode ?? null;
  }

  /** Stop an approach where it is, in the mode it would have ended in. */
  _endFlight() {
    const flight = this._flight;
    if (!flight) return;
    this._flight = null;
    if (flight.arriveMode === 'roam') this.startRoam();
  }

  get flying() {
    return this._flight !== null;
  }

  /** Abandon an approach in progress and hold wherever the camera got to. */
  stopFlight() {
    this._endFlight();
    this.cruise = 0;
  }

  setFov(degrees) {
    this.fov = clamp(degrees, this.minFov, this.maxFov);
  }

  /**
   * The ground view needs a wider field than orbit does, and the field the user
   * chose has to come back when they leave it — so remember it on the way in
   * rather than restoring a hardcoded number on the way out.
   */
  /**
   * Holds an orbit around something on a surface above that surface's
   * horizon. Below it the camera is underground, where terrain is all back
   * faces: the planet vanishes and only the seams between patches show.
   *
   * The bearing is pushed up onto the cone and written back into yaw and
   * pitch, so a drag that keeps pulling downwards slides along the ground
   * instead of fighting a correction every frame.
   */
  _keepAboveHorizon() {
    const { up, minSin } = this.horizon;
    const s = this._offset.dot(up);
    if (s >= minSin) return;
    this._offset.addScaledVector(up, -s);
    const flat = this._offset.length();
    if (flat < 1e-9) {
      this._offset.copy(up);
    } else {
      this._offset.multiplyScalar(Math.sqrt(1 - minSin * minSin) / flat).addScaledVector(up, minSin);
    }
    const local = this._forward.copy(this._offset);
    if (this.bodyFrame) local.applyQuaternion(this._horizonInverse.copy(this.bodyFrame).invert());
    // Kept on whichever side of the pole the pitch was already on, so the
    // write-back never flips the up vector built from it.
    const over = Math.cos(this.pitch) < 0;
    const p = Math.asin(clamp(local.y, -1, 1));
    this.pitch = over ? (p >= 0 ? Math.PI - p : -Math.PI - p) : p;
    this.yaw = over ? Math.atan2(-local.x, -local.z) : Math.atan2(local.x, local.z);
    if (this.pitchVelocity * (over ? -1 : 1) < 0) this.pitchVelocity = 0;
  }

  setGroundView(enabled, groundFov = 58) {
    if (enabled && !this.earthView) this._fovBeforeGround = this.fov;
    this.earthView = enabled;
    this.fov = enabled ? groundFov : this._fovBeforeGround;
    if (enabled) this._lookFovReference = groundFov;
  }

  /**
   * Ride a spacecraft: the camera is pinned to it and turns with it, so what
   * you see is what the craft is pointed at rather than a view of the craft.
   *
   * The same shape as ground view, and for the same reason — the camera is
   * normally defined as a distance from a target, and both of these are cases
   * where it is instead attached to a moving thing and free to look around.
   */
  setRiding(enabled, riderFov = 62) {
    if (enabled && !this.riding) this._fovBeforeRide = this.fov;
    this.riding = enabled;
    this.fov = enabled ? riderFov : this._fovBeforeRide;
    if (enabled) this._lookFovReference = riderFov;
    if (enabled) {
      this.earthView = false;
      this._flight = null;
      this.cruise = 0;
      this.zoomVelocity = 0;
      this.lookYaw = 0;
      this.lookPitch = 0;
    }
  }

  /**
   * Drop to just above the surface and hand control to looking around, which is
   * what "surface camera" means when the camera is always a distance from a
   * body rather than parented to it.
   */
  descendToSurface({ altitudeFraction = 0.0008 } = {}) {
    this.earthView = false;
    this._flight = null;
    this.cruise = 0;
    this.zoomVelocity = 0;
    this.mode = 'orbit';
    this.distanceRadii = clamp(1 + altitudeFraction, this.minDistanceRadii, this.maxDistanceRadii);
    this.lookPitch = 0.35;
  }

  /**
   * One frame on foot: move over the ground, then place the camera on it.
   * Returns the view direction.
   */
  _stepWalk(dt) {
    const keys = this._keys;
    const thrust =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) +
      (keys.has('KeyS') || keys.has('ArrowDown') ? -1 : 0);
    const strafe =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) +
      (keys.has('KeyA') || keys.has('ArrowLeft') ? -1 : 0);
    const rise = (keys.has('KeyE') || keys.has('Space') ? 1 : 0) + (keys.has('KeyQ') ? -1 : 0);
    const run = keys.has('KeyZ') || keys.has('ShiftLeft') || keys.has('ShiftRight') ? 10 : 1;
    // Coming down, the keys only cut the descent short.
    if (this._descent) this._stepDescent(dt, Boolean(thrust || strafe || rise));
    if (this._descent) return this._walkView();
    // Holding a direction builds up over five seconds, so a short tap still
    // places you precisely and a long press covers real ground.
    this._walkBoost = thrust || strafe ? Math.min((this._walkBoost ?? 0) + dt * 0.2, 1) : 0;
    this.walkVelocity = 0;

    const upL = this.walkLocal;
    const headingL = this.walkHeadingLocal;
    // Right-handed with the view: heading x up points to the right.
    const rightL = this._walkRight.crossVectors(headingL, upL).normalize();
    if (rise) {
      this.walkEyeKm = clamp(this.walkEyeKm * Math.exp(rise * dt * 1.4) + rise * dt * 0.002, 0.0017, 40);
    }
    // Where you are going and how fast, eased, so setting off, turning and
    // stopping are all one glide rather than a switch being thrown.
    const boost = 1 + (WALK_BUILDUP - 1) * this._walkBoost ** 1.7;
    // Faster with height, so a hover over the plains is not a crawl.
    const wanted = this.walkSpeed * (this.flySpeed / 0.55) * run * boost * Math.max(1, this.walkEyeKm / 0.0017) ** 0.6;
    const move = this._walkMove.copy(headingL).multiplyScalar(thrust).addScaledVector(rightL, strafe);
    if (move.lengthSq() > 1) move.normalize();
    const glide = this._walkGlide;
    glide.addScaledVector(upL, -glide.dot(upL));
    glide.lerp(move.multiplyScalar(wanted), 1 - Math.exp(-(thrust || strafe ? WALK_START : WALK_STOP) * dt));
    if (!thrust && !strafe && glide.lengthSq() < WALK_STILL_KM ** 2) glide.set(0, 0, 0);
    const speed = glide.length();
    if (speed > 0) {
      const radiusKm = Math.max(this.targetRadius + this.walkGroundKm, 1e-6);
      this.walkVelocity = speed;
      const candidate = upL.clone().addScaledVector(glide, dt / radiusKm).normalize();
      const floor = this.walkGroundAt ? this.walkGroundAt(candidate) : this.walkGroundKm;
      // Without a measurement there: remain on verified ground until it comes.
      if (Number.isFinite(floor)) {
        upL.copy(candidate);
        this.walkGroundKm = Math.max(this.walkGroundKm, floor);
      }
      headingL.addScaledVector(upL, -headingL.dot(upL)).normalize();
    }
    return this._walkView(dt);
  }

  /** The eye and view direction for where the walker is standing now. */
  _walkView(dt = 0) {
    this._walkCameraHeight = smoothWalkHeight((this._walkHeight ??= createWalkHeight()), this.walkGroundKm, this.walkEyeKm + Math.max(this.walkVelocity - WALK_HOVER_FROM_KM, 0) * WALK_HOVER_SECONDS, dt);
    // Whatever the smoothing asks for, the eye stays clear of the slope beside
    // you as well as the ground under you.
    const beside = this.walkGroundAround?.(this.walkLocal);
    // And clear of the land as measured, where the ground drawn cuts across it.
    const land = this.walkLandAt?.(this.walkLocal);
    const least = Math.max(
      Number.isFinite(beside) ? beside + WALK_CLEARANCE_KM : -Infinity,
      Number.isFinite(land) ? land + WALK_CLEARANCE_KM : -Infinity,
    );
    // Up at once, but down gently, so clearing a ledge is not a bob.
    this._walkLift = Math.max(
      least - this._walkCameraHeight,
      (this._walkLift ?? 0) * Math.exp(-LIFT_SETTLE_PER_SECOND * dt),
      0,
    );
    this._walkCameraHeight += this._walkLift;
    const upL = this.walkLocal;
    const headingL = this.walkHeadingLocal;
    const up = this.groundUp.copy(upL);
    const heading = this._walkMove.copy(headingL);
    if (this.walkFrame) {
      up.applyQuaternion(this.walkFrame);
      heading.applyQuaternion(this.walkFrame);
    }
    // Ground point on the drawn figure, then the eye straight up from it.
    const eye = this._walkRight.copy(upL)
      .multiply(this.walkAxisScale)
      .multiplyScalar(this.targetRadius + this.walkGroundKm)
      .addScaledVector(upL, this._walkCameraHeight - this.walkGroundKm);
    if (this.walkFrame) eye.applyQuaternion(this.walkFrame);
    const distanceKm = eye.length();
    this.distanceRadii = distanceKm / Math.max(this.targetRadius, 1e-6);
    this._offset.copy(eye).multiplyScalar(1 / distanceKm);
    this._anglesFrom(this._offset.x, this._offset.y, this._offset.z);
    this.originKey = this.targetKey;
    this.originOffset.copy(eye);
    this.worldPosition.copy(this.targetPosition).add(this.originOffset);
    this.lookYaw = 0;
    this.lookPitch = 0;
    const cp = Math.cos(this.walkPitch);
    return this._forward.copy(heading).multiplyScalar(cp).addScaledVector(up, Math.sin(this.walkPitch));
  }

  /** Turn on the spot while walking: yaw about the local vertical, pitch up and down. */
  _walkLook(dx, dy) {
    if (this._descent) return;
    const s = this.lookSensitivity;
    const upL = this.walkLocal;
    this._quat.setFromAxisAngle(upL, -dx * s);
    this.walkHeadingLocal.applyQuaternion(this._quat);
    this.walkHeadingLocal.addScaledVector(upL, -this.walkHeadingLocal.dot(upL)).normalize();
    this.walkPitch = clamp(this.walkPitch - dy * s, -1.5, 1.5);
  }

  _applyKeys(dt) {
    // Flying the ship, the keys are the ship's and it has already read them.
    if (this.pilot && this.mode === 'roam') return;
    // On foot the keys walk, and _stepWalk has already read them.
    if (this.mode === 'walk' && !this._flight) return;
    const keys = this._keys;
    const thrust =
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) +
      (keys.has('KeyS') || keys.has('ArrowDown') ? -1 : 0);
    const strafe =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) +
      (keys.has('KeyA') || keys.has('ArrowLeft') ? -1 : 0);
    const rise = (keys.has('KeyE') || keys.has('Space') ? 1 : 0)
      + (keys.has('KeyQ') || keys.has('ShiftLeft') || keys.has('ShiftRight') ? -1 : 0);
    // Space and Shift are flying keys. In an orbit Space is the clock's and
    // Shift is held for looking around, so neither sets the camera off.
    if (this.mode === 'orbit' && !keys.has('KeyE') && !keys.has('KeyQ') && !thrust && !strafe) return;
    const pressed = Boolean(thrust || strafe || rise);
    const velocity = (this._flyVelocity ??= new Vector3());
    // Coasting only means something while flying freely; an orbit, a walk or
    // a flight to a target takes the camera over, and it stops dead.
    if (this._flight || (this.mode !== 'fly' && this.mode !== 'roam')) velocity.set(0, 0, 0);
    if (!pressed && velocity.lengthSq() === 0) {
      this._flyHold = 0;
      return;
    }

    if (pressed) {
      if (this.earthView) {
        this.earthView = false;
      }
      // Thrusting means you have left the craft, the same way it means you have
      // left the ground. The app notices by watching the flag.
      if (this.riding) this.setRiding(false);

      // Thrusting turns an orbit into free flight. Round a spacecraft it stays
      // tied to the craft, which is moving at kilometres a second.
      this._flight = null;
      if (this.mode !== 'roam') {
        if (this.bodyFrame) this.mode = 'fly';
        else this.startRoam();
      }
    }
    // Held, the thrust builds: a tap nudges, a few seconds' hold is ten times
    // the set pace, so one key crosses a room or a solar system alike.
    this._flyHold = pressed ? Math.min((this._flyHold ?? 0) + dt / 4, 1) : 0;
    // Out between the stars it goes on building after that, or the next arm of
    // the galaxy is ten minutes away.
    const open = this.mode === 'roam' && this.roamReferenceKm > 3e11;
    this._flyLong = pressed && open && this._flyHold >= 1 ? Math.min((this._flyLong ?? 0) + dt / 8, 1) : 0;
    const boost = (keys.has('KeyZ') ? 5 : 1) * (1 + 9 * this._flyHold * this._flyHold) * 40 ** this._flyLong;
    const scale =
      this.mode === 'roam'
        ? Math.max(this.roamReferenceKm, 0.3) * this.flySpeed
        : Math.max(this.altitudeKm, this.targetRadius * 0.002) * this.flySpeed;
    const wanted = this._flyWanted ??= new Vector3();
    wanted.set(0, 0, 0)
      .addScaledVector(this._forward, thrust)
      .addScaledVector(this._right, strafe)
      .addScaledVector(this._up, rise);
    if (wanted.lengthSq() > 1) wanted.normalize();
    wanted.multiplyScalar(scale * boost);
    // Speeding up takes a moment and so does gliding to a stop; turning while
    // moving swings the motion round rather than snapping it.
    velocity.lerp(wanted, 1 - Math.exp(-dt * (pressed ? 3.5 : 4)));
    if (!pressed && velocity.length() < scale * 0.01) {
      velocity.set(0, 0, 0);
      return;
    }
    if (this.mode === 'roam') {
      // Onto the offset from the anchor, not onto the absolute position, so a
      // small step stays a small step however far from the origin we are.
      this.roamOffset.addScaledVector(velocity, dt);
      this.originOffset.copy(this.roamOffset);
      this.worldPosition.copy(this.roamOriginPosition).add(this.roamOffset);
    } else {
      this.originOffset.addScaledVector(velocity, dt);
      this.worldPosition.copy(this.targetPosition).add(this.originOffset);
    }

    const dx = this.mode==='roam' ? this.worldPosition.x-this.targetPosition.x : this.originOffset.x;
    const dy = this.mode==='roam' ? this.worldPosition.y-this.targetPosition.y : this.originOffset.y;
    const dz = this.mode==='roam' ? this.worldPosition.z-this.targetPosition.z : this.originOffset.z;
    const dist = Math.hypot(dx, dy, dz);
    // Roaming, the distance to the target is a readout and nothing else: it is
    // not what put the camera where it is, so clamping it would silently move
    // the camera, and recovering the bearing from it would swing the view round
    // to face a body the user may have turned away from on purpose.
    if (this.mode === 'roam') {
      this.distanceRadii = dist / Math.max(this.targetRadius, 1e-6);
      return;
    }
    this.distanceRadii = clamp(dist / Math.max(this.targetRadius, 1e-6), this.minDistanceRadii, this.maxDistanceRadii);
    this.pitch = Math.asin(clamp(dy / Math.max(dist,1e-9), -1, 1));
    this.yaw = Math.atan2(dx, dz);
  }

  /**
   * @param {object} [station] if set, sit above this body and look at the target
   * @param {object} [rider] if set, ride this craft: `{ position, orientation,
   *   sizeKm }`, where the orientation's forward axis is where it is pointed
   */
  update(dt, targetPosition, targetRadius, station = null, rider = null) {
    this.targetPosition.copy(targetPosition);
    this.targetRadius = targetRadius;

    if (this.earthView && station) {
      this._flight = null;
      this.cruise = 0;
    }
    if (this.riding && rider) {
      this._flight = null;
      this.cruise = 0;
    }

    const flight = this._flight;
    if (flight) {
      const t = clamp((performance.now() - flight.start) / flight.duration, 0, 1);
      const ease = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.lookYaw = flight.fromLookYaw * (1 - ease);
      this.lookPitch = flight.fromLookPitch * (1 - ease);
      this.yaw = flight.fromYaw + (this.yaw - flight.fromYaw) * 0;
      // The whole approach is an offset from the target, which carries the
      // camera along as it moves: the start offset fading out and the arrival
      // one fading in. Never the difference of two absolute positions, because
      // ten megaparsecs out a double is 65,000 km coarse, and that difference
      // put the camera at the centre of any moon smaller than that — inside
      // it, looking at nothing.
      const start = flight.startOffset;
      const fromD = Math.max(start.length(), 1e-6);
      const toD = flight.toDistance * targetRadius;
      const distance = fromD * Math.pow(toD / fromD, ease);
      const dir = this._offset.copy(start);
      if (dir.lengthSq() < 1e-12) dir.set(0, 0.15, 1);
      dir.normalize();
      if (flight.arriveFrom && flight.arriveFrom.lengthSq() > 1e-12) {
        this._lookAt.copy(flight.arriveFrom).normalize();
        dir.lerp(this._lookAt, ease).normalize();
      }
      const offset = this._flightOffset.copy(start).multiplyScalar(1 - ease).addScaledVector(dir, distance * ease);
      this.worldPosition.copy(targetPosition).add(offset);
      const dist = offset.length() || 1;
      this.distanceRadii = dist / Math.max(targetRadius, 1e-6);
      this._anglesFrom(offset.x, offset.y, offset.z);
      if (t >= 1) {
        this._flight = null;
        this.mode = 'orbit';
        this._arrived = flight;
      }
    }

    if (this.cruise) {
      this.zoomBy(this.cruise * dt);
      if (this.distanceKm > 3.086e23) this.cruise = 0;
    }
    if (Math.abs(this.zoomVelocity) > 1e-7) {
      this.zoomBy(this.zoomVelocity * dt * 60);
      this.zoomVelocity *= Math.pow(this.zoomDamping, dt * 60);
      if (Math.abs(this.zoomVelocity) < 1e-6) this.zoomVelocity = 0;
    }

    this.yaw += this.yawVelocity;
    // Wrapped, not clamped. Orbit pitch used to stop 89 degrees up so the frame
    // below would not go singular at the pole; it now carries straight over the
    // top and down the far side, which is handled where the up vector is built.
    this.pitch = wrapAngle(this.pitch + this.pitchVelocity);
    const decay = Math.pow(this.damping, dt * 60);
    this.yawVelocity *= decay;
    this.pitchVelocity *= decay;
    if (Math.abs(this.yawVelocity) < 1e-7) this.yawVelocity = 0;
    if (Math.abs(this.pitchVelocity) < 1e-7) this.pitchVelocity = 0;

    const distanceKm = this.distanceRadii * this.targetRadius;
    const cp = Math.cos(this.pitch);
    this._offset.set(
      Math.sin(this.yaw) * cp,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cp,
    );
    // Orbiting something small and fast is only stable in that thing's own
    // frame: a world-frame offset slides around the hull as the craft turns,
    // and a spacecraft framed three-quarters on would end up edge-on within a
    // few minutes of flight. Rotating the offset by the target's attitude keeps
    // the view where it was put, and a drag still means what it looks like.
    if (this.bodyFrame) this._offset.applyQuaternion(this.bodyFrame);

    let forward;
    if (this.riding && rider && !flight) {
      // Sit a little back and above the craft's own origin, along its own axes,
      // so its dish or panels are in the bottom of the frame and you are looking
      // out past them. The offset scales with the craft: the same view of a
      // twelve-metre probe and a hundred-metre station.
      this._forward.set(0, 0, 1).applyQuaternion(rider.orientation);
      this._up.set(0, 1, 0).applyQuaternion(rider.orientation);
      const reach = Math.max(rider.sizeKm, 2e-6);
      this.originKey = rider.key ?? null;
      this.originOffset
        .set(0, 0, 0)
        .addScaledVector(this._forward, -reach * 0.55)
        .addScaledVector(this._up, reach * 0.28);
      this.worldPosition.copy(rider.position).add(this.originOffset);
      forward = this._forward;
      this._riderUp.copy(this._up);

      // Keep the distance readouts and the near plane honest: they are still
      // measured to whatever the target is, which is usually not this craft.
      const camDist = Math.max(this.worldPosition.distanceTo(targetPosition), 1e-9);
      this.distanceRadii = clamp(camDist / Math.max(targetRadius, 1e-6), this.minDistanceRadii, this.maxDistanceRadii);
      this._anglesFrom(
        this.worldPosition.x - targetPosition.x,
        this.worldPosition.y - targetPosition.y,
        this.worldPosition.z - targetPosition.z,
      );
    } else if (this.earthView && station && !flight) {
      const toTarget = this._forward.subVectors(targetPosition, station.position);
      const reach = toTarget.length() || 1;
      toTarget.multiplyScalar(1 / reach);
      if (station.sunPosition) {
        this._lookAt.subVectors(station.sunPosition, station.position).normalize();
        this._right.copy(toTarget).cross(this._lookAt);
        if (this._right.lengthSq() < 1e-10) this._right.set(0, 1, 0).cross(toTarget);
      } else {
        this._right.set(0, 1, 0).cross(toTarget);
      }
      if (this._right.lengthSq() < 1e-10) this._right.set(1, 0, 0);
      this._right.normalize();
      const tilt = 1.42;
      this.groundUp.copy(toTarget).applyAxisAngle(this._right, tilt);
      const sunlit = station.sunPosition ? this.groundUp.dot(this._lookAt) > 0 : true;
      if (station.night ? sunlit : !sunlit) {
        this.groundUp.copy(toTarget).applyAxisAngle(this._right, -tilt);
      }
      this.originKey = station.key ?? null;
      this.originOffset
        .copy(this.groundUp)
        .multiplyScalar(station.radius + (station.altitude ?? this.standHeightKm));
      this.worldPosition.copy(station.position).add(this.originOffset);
      forward = this._forward.subVectors(targetPosition, this.worldPosition);
      const camDist = forward.length() || 1;
      forward.multiplyScalar(1 / camDist);
      this.distanceRadii = clamp(camDist / Math.max(targetRadius, 1e-6), this.minDistanceRadii, this.maxDistanceRadii);
      this._anglesFrom(
        this.worldPosition.x - targetPosition.x,
        this.worldPosition.y - targetPosition.y,
        this.worldPosition.z - targetPosition.z,
      );
    } else if (this.mode === 'walk' && !flight) {
      forward = this._stepWalk(dt);
    } else if (this.mode === 'roam' && !flight) {
      // The one branch that does not rebuild the camera's position. Everywhere
      // else `worldPosition` is a derived quantity — target plus a bearing
      // times a distance — which is what makes those modes orbits even when
      // they are called flights: the target moves and the camera is carried
      // with it, and thrust only ever edits the bearing. Here the position is
      // the state, thrust is the only thing that changes it, and nothing is
      // recomputed from the target at all.
      //
      // The view direction is `_offset` used as an aim rather than negated into
      // a line back to the target, so yaw and pitch mean where you are looking.
      forward = this.pilot ? this._forward.copy(this._offset) : this._stepRoamFrame(dt);
      if (this.pilot) {
        this.pilot.step(dt, this);
        forward.copy(this.pilot.viewForward);
        this.lookYaw = 0;
        this.lookPitch = 0;
      }
      // The anchor moves — it is a planet on its orbit — so the absolute
      // position is rebuilt from it each frame while the offset stays put. That
      // is also what makes the offset handed out below an exact one rather than
      // the difference of two interstellar magnitudes.
      this.worldPosition.copy(this.roamOriginPosition).add(this.roamOffset);
      this.originKey = this.roamOriginKey;
      this.originOffset.copy(this.roamOffset);
      const camDist = Math.max(this.worldPosition.distanceTo(targetPosition), 1e-9);
      this.distanceRadii = camDist / Math.max(targetRadius, 1e-6);
    } else {
      if (!flight && this.horizon) this._keepAboveHorizon();
      if (!flight) {
        this.originKey = this.targetKey;
        this.originOffset.copy(this._offset).multiplyScalar(distanceKm);
        this.worldPosition.copy(this.targetPosition).add(this.originOffset);
      } else {
        // Held as an offset from the target the whole way, so the frames
        // closing in on something small are as exact as the orbit after.
        this.originKey = this.targetKey;
        this.originOffset.copy(this._flightOffset);
      }
      forward = this._forward.copy(this._offset).negate();
    }
    // Which way is up depends on which side of the pole the camera is on.
    //
    // Orbiting used to stop just short of straight overhead. The reason is
    // real: at the pole the view direction is parallel to world up, their cross
    // product is zero, and there is no way to say which way the horizon lies —
    // so the camera would snap to an arbitrary roll. Clamping avoided it by
    // making the top of the orbit unreachable.
    //
    // Carrying on over the top instead only needs the up vector to invert as
    // the camera passes the pole. Do that and the right vector coming out of
    // the cross product is continuous across the crossing rather than
    // reversing, so the horizon does not roll and the pass reads as one smooth
    // movement. Exactly at the pole the cross product is still degenerate, so
    // the fallback below is the limit the two sides agree on rather than a
    // fixed axis, which is what keeps that single frame from jumping.
    const piloting = Boolean(this.pilot) && this.mode === 'roam' && !flight;
    const freeFlying = !this.pilot && this.mode === 'roam' && !flight;
    const orbiting = !this.riding && !this.earthView && !piloting && !freeFlying && !(this.mode === 'walk' && !flight);
    if (orbiting) {
      // Take the horizon straight from the yaw instead of from a cross product.
      //
      // Crossing world up with the view direction is the usual way to do this
      // and it is exactly what forced the pitch clamp: at the pole the two are
      // parallel, the product is zero, and the frame is undefined. Working the
      // limit out by hand gives a horizon that depends only on the yaw and
      // agrees with the cross product to within rounding at every pitch away
      // from the pole — and unlike the cross product it is perfectly well
      // defined at the pole itself. So the singularity does not need avoiding,
      // guarding, or nudging past; it stops existing, and the camera can carry
      // on over the top and down the far side.
      //
      // Past vertical the up vector comes out below the horizon, which is
      // correct rather than a bug: you are looking at the underside of the
      // orbit, and the view is upside down in world terms because you are.
      this._right.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
      if (this.bodyFrame) this._right.applyQuaternion(this.bodyFrame);
      this._right.addScaledVector(forward, -this._right.dot(forward));
      if (this._right.lengthSq() < 1e-8) this._right.set(1, 0, 0);
    } else {
      const worldUp = piloting ? this.pilot.viewUp
        : freeFlying ? this.roamUp
          : this.riding && rider ? this._riderUp : this.groundUp;
      this._right.crossVectors(worldUp, forward);
      if (this._right.lengthSq() < 1e-8) this._right.set(1, 0, 0);
    }
    this._right.normalize();
    this._up.crossVectors(forward, this._right).normalize();

    // Free-look turns the whole frame, not just the view direction.
    //
    // This used to rotate the forward vector and then rebuild the horizon by
    // crossing it with world up again, which put the pole singularity back
    // right after the work above had removed it. Carrying all three axes
    // through the same two rotations keeps them orthonormal by construction,
    // needs no rebuild, and cannot go degenerate: each rotation leaves its own
    // axis alone and turns the other two.
    //
    // Pinned to the ground or to a craft, those two offsets are read as
    // fractions of the field rather than as angles. The subject then holds its
    // place on screen while the field narrows, and a drag moves the view by the
    // same number of pixels at any magnification. Held as angles they would do
    // neither: the three degrees this view opens with is a sixteenth of a wide
    // field and eight hundred fields at full magnification, so zooming in would
    // swing the subject off screen and a one-pixel drag would lose it.
    const lookScale = orbiting ? 1 : this.fov / Math.max(this._lookFovReference, 1e-6);
    const lookYaw = this.lookYaw * lookScale;
    const lookPitch = this.lookPitch * lookScale;
    if (lookYaw) {
      this._quat.setFromAxisAngle(this._up, lookYaw);
      forward.applyQuaternion(this._quat);
      this._right.applyQuaternion(this._quat);
    }
    if (lookPitch) {
      this._quat.setFromAxisAngle(this._right, lookPitch);
      forward.applyQuaternion(this._quat);
      this._up.applyQuaternion(this._quat);
    }

    this._applyKeys(dt);

    if (this.autoCenter && this.mode === 'orbit' && !flight && !this.earthView && !this.riding && !this._dragging) {
      // Ease the look offsets back to centre so an orbit view recovers from a
      // shift-drag instead of staying permanently askew.
      const pull = Math.pow(0.86, dt * 60);
      this.lookYaw *= pull;
      this.lookPitch *= pull;
      if (Math.abs(this.lookYaw) < 1e-4) this.lookYaw = 0;
      if (Math.abs(this.lookPitch) < 1e-4) this.lookPitch = 0;
    }

    if (this.camera.fov !== this.fov) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.set(0, 0, 0);
    this.camera.up.copy(this._up);
    this.camera.lookAt(this._lookAt.copy(forward));
    if (flight) {
      const turn = clamp((performance.now() - flight.start) / Math.min(flight.duration * 0.4, 1300), 0, 1);
      if (turn < 1) {
        const to = this._quat.copy(this.camera.quaternion);
        this.camera.quaternion.slerpQuaternions(flight.fromView, to, turn * turn * (3 - 2 * turn));
        // Whatever takes over mid-turn starts from the view as it was drawn.
        this._forward.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
        this._up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
      }
    }
    if (this._arrived) {
      const { arriveMode, onArrive } = this._arrived;
      this._arrived = null;
      if (arriveMode === 'roam') this.startRoam();
      onArrive?.();
    }
  }
}
