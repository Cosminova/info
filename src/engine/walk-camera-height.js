/**
 * How high a walker's eye rides, in kilometres.
 *
 * Legs take up the bumps. The eye follows the lie of the land, not each stone
 * and facet of it: a critically damped follower that keeps the ground's rate of
 * climb as well as its height, so a steady slope is followed with no lag while
 * a bump a stride across hardly moves it. Whatever it leaves out is squeezed
 * into part of the eye's own height, so it never goes through the ground.
 */
const FOLLOW_PER_SECOND = 1.5;
/** How much of the eye's height the smoothing may use on the way down. */
const GIVE = 0.55;
/** Above the usual height there is nothing to hit, so it may ride higher. */
const GIVE_ABOVE = 1.1;

export function createWalkHeight() {
  return { floor: NaN, climb: 0 };
}

/** Advances the follower and returns the eye's height above the datum. */
export function smoothWalkHeight(state, floor, eye, dt) {
  const give = eye * GIVE;
  if (!Number.isFinite(state.floor) || Math.abs(floor - state.floor) > give * 40) {
    state.floor = floor;
    state.climb = 0;
    return floor + eye;
  }
  if (dt > 0) {
    const step = Math.min(dt, 0.1);
    const keep = Math.exp(-FOLLOW_PER_SECOND * step);
    const ahead = state.floor + state.climb * step;
    const miss = floor - ahead;
    state.floor = ahead + miss * (1 - keep * keep);
    state.climb += (miss * (1 - keep) ** 2) / step;
  }
  const off = state.floor - floor;
  const room = off > 0 ? eye * GIVE_ABOVE : give;
  return floor + eye + room * Math.tanh(off / room);
}
