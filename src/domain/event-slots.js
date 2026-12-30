/**
 * When a window of an event fits (RF-302).
 *
 * A window sits inside the event and lasts a positive time; two windows of the
 * same event cannot share a moment, though they may touch at the edge. The
 * questions are pure: the calendar arrives injected so no comparison names a
 * global.
 */

import * as R from 'ramda';

/**
 * Builds the rules of the windows of an event.
 *
 * @param {{time: import('../infra/time/js-date.js').Calendar}} config Calendar,
 *   injected so the comparisons do not name a global.
 * @returns {{slotRefusal: (event: {startsAt: string, endsAt: string},
 *   slots: {startsAt: string, endsAt: string}[],
 *   candidate: {startsAt: string, endsAt: string}) => string | null}} Frozen module.
 */
const EventSlots = (config) => {
  if (config === undefined || config.time === undefined) {
    throw new Error('EventSlots needs the calendar');
  }

  const {time} = config;

  /**
   * Tells whether a slot sits inside an event and lasts a positive time.
   *
   * @param {{startsAt: *, endsAt: *}} event The event.
   * @param {{startsAt: *, endsAt: *}} candidate Slot to place.
   * @returns {boolean} True when it fits.
   */
  const _fitsInside = (event, candidate) => {
    const start = time.toMs(candidate?.startsAt);
    const end = time.toMs(candidate?.endsAt);

    return Number.isFinite(start) && Number.isFinite(end)
      && start < end
      && start >= time.toMs(event.startsAt)
      && end <= time.toMs(event.endsAt);
  };

  /**
   * Tells whether two slots share a moment. Touching at the edge is allowed.
   *
   * @param {{startsAt: *, endsAt: *}} a One slot.
   * @param {{startsAt: *, endsAt: *}} b The other.
   * @returns {boolean} True when they overlap.
   */
  const _overlaps = (a, b) => time.toMs(a.startsAt) < time.toMs(b.endsAt)
    && time.toMs(b.startsAt) < time.toMs(a.endsAt);

  /**
   * Tells whether a candidate slot overlaps any of the slots already placed.
   *
   * @param {{startsAt: *, endsAt: *}[]} slots The slots the event has.
   * @param {{startsAt: *, endsAt: *}} candidate Slot to place.
   * @returns {boolean} True when it shares a moment with one of them.
   */
  const _overlapsAny = (slots, candidate) => (slots ?? []).some((one) => _overlaps(one, candidate));

  /**
   * Refuses a slot, naming what is wrong with it, or accepts it.
   *
   * @param {{startsAt: string, endsAt: string}} event Event that owns the slot.
   * @param {{startsAt: string, endsAt: string}[]} slots The slots it already has.
   * @param {{startsAt: string, endsAt: string}} candidate Slot to place.
   * @returns {string | null} `slotOutside`, `slotOverlap` or `null`.
   */
  const slotRefusal = (event, slots, candidate) => R.cond([
    [R.always(!_fitsInside(event, candidate)), R.always('slotOutside')],
    [R.always(_overlapsAny(slots, candidate)), R.always('slotOverlap')],
    [R.T, R.always(null)],
  ])();

  return Object.freeze({slotRefusal});
};

/**
 * @typedef {object} EventSlotsShape
 * @property {(event: {startsAt: string, endsAt: string},
 *   slots: {startsAt: string, endsAt: string}[],
 *   candidate: {startsAt: string, endsAt: string}) => string | null} slotRefusal
 */

export {EventSlots};
