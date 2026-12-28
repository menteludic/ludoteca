/**
 * When an event is open (section 9).
 *
 * The database stores instants; the event also carries the zone it is read in,
 * but nothing here needs it: a slot opens at its first millisecond and closes
 * at its last, and the manual close holds until the end of the slot in course.
 *
 * The instant always arrives as a parameter. This module never reads a clock,
 * so the same call with the same instant answers the same thing forever.
 *
 * Every step has a name: a question about one slot (`isInCourseAt`), a question
 * about one pair (`isOpenPairAt`), the instant a pair starts. The sorts and the
 * filters are given those names instead of an arrow written in place.
 *
 * Rules kept here: RN-10 (delivery with the event closed), RN-21 (only one
 * event open at a time) and RN-22 (open and close with the slots, manual close
 * until the end of the slot in course).
 */

import * as R from 'ramda';

/**
 * Builds the module over the calendar it is handed.
 *
 * @param {{time: import('../infra/time/js-date.js').Calendar}} config Calendar
 *   used to read instants, so this code names no global.
 * @returns {EventStateShape} Frozen module.
 */
const EventState = (config) => {
  if (config === undefined || config.time === undefined) {
    throw new Error('EventState needs the calendar');
  }

  const {time} = config;

  /**
   * Builds the facts of one slot in numbers, so the comparisons are one kind.
   *
   * @param {Slot} one Slot as stored.
   * @returns {{slot: Slot, start: number, end: number}} Slot and its bounds.
   */
  const _bounds = (one) => ({
    slot: one, start: time.toMs(one.startsAt), end: time.toMs(one.endsAt),
  });

  /**
   * Tells whether an instant falls inside a slot, both ends included: the event
   * opens in the first minute of the slot and closes in the last one.
   *
   * @param {number} start Slot start, in milliseconds.
   * @param {number} end Slot end, in milliseconds.
   * @param {number} instant Instant to place, in milliseconds.
   * @returns {boolean} True when the slot is in course.
   */
  const _contains = (start, end, instant) => instant >= start && instant <= end;

  /**
   * Tells whether a slot is in course at an instant.
   *
   * @param {number} instant Instant to place, in milliseconds.
   * @param {Slot} one Slot to ask about.
   * @returns {boolean} True when it is in course.
   */
  const _isInCourseAt = R.curry((instant, one) => {
    const {start, end} = _bounds(one);

    return _contains(start, end, instant);
  });

  /**
   * Tells whether a slot has not ended at an instant.
   *
   * @param {number} instant Instant to look from, in milliseconds.
   * @param {Slot} one Slot to ask about.
   * @returns {boolean} True when its end is still ahead.
   */
  const _hasNotEndedAt = R.curry((instant, one) => time.toMs(one.endsAt) >= instant);

  /**
   * Reads the first instant of a slot, in milliseconds.
   *
   * @param {Slot} one Slot as stored.
   * @returns {number} Its first millisecond.
   */
  const _startingAtOf = (one) => time.toMs(one.startsAt);

  /**
   * Returns the slot in course at an instant, or `null`.
   *
   * @param {Slot[]} slots Slots of one event, in any order.
   * @param {Instant} at Instant to place.
   * @returns {Slot | null} Slot in course.
   */
  const slotInCourse = (slots, at) => (slots ?? []).find(_isInCourseAt(time.toMs(at)))
    ?? null;

  /**
   * Returns the first slot that has not ended yet: the one on screen when the
   * event is closed, and the one in course when it is open.
   *
   * @param {Slot[]} slots Slots of one event, in any order.
   * @param {Instant} at Instant to look from.
   * @returns {Slot | null} Next slot.
   */
  const nextSlot = (slots, at) => {
    const pending = R.sortBy(_startingAtOf, (slots ?? []).filter(_hasNotEndedAt(time.toMs(at))));

    return /** @type {Slot | null} */ (pending [0] ?? null);
  };

  /**
   * Tells whether the event is open at an instant: a slot is in course and no
   * manual close is still holding.
   *
   * @param {OpenFacts} facts Event, its slots and the instant.
   * @returns {boolean} True when the event is open.
   */
  const isOpen = ({event, slots, at}) => {
    const until = event.manualClosedUntil;
    const closedManually = until !== undefined && until !== null;
    const stillClosed = closedManually && time.toMs(at) <= time.toMs(until);

    return slotInCourse(slots, at) !== null && !stillClosed;
  };

  /**
   * Reads the slot of a pair, when it has one.
   *
   * @param {{slot: Slot | null}} pair The pair.
   * @returns {Slot} The slot.
   */
  const _slotOf = (pair) => /** @type {Slot} */ (pair.slot);

  /**
   * Builds the question "which slot of this event is in course".
   *
   * @param {Instant} at Instant to place.
   * @returns {(event: EventWithSlots) => {event: EventWithSlots, slot: Slot | null}}
   *   The pair for one event.
   */
  const _pairWithSlotAt = (at) => (event) => ({event, slot: slotInCourse(event.slots, at)});

  /**
   * Tells whether the slot of a pair is in course and its event open.
   *
   * @param {Instant} at Instant to place.
   * @param {{event: EventWithSlots, slot: Slot | null}} pair The pair.
   * @returns {boolean} True when the event is open through that slot.
   */
  const _isOpenPairAt = R.curry((at, pair) => pair.slot !== null
    && isOpen({event: pair.event, slots: [_slotOf(pair)], at}));

  /**
   * Reads the first instant of the slot of a pair, in milliseconds.
   *
   * @param {{event: EventWithSlots, slot: Slot | null}} pair The pair.
   * @returns {number} Its first millisecond.
   */
  const _pairStartOf = (pair) => time.toMs(/** @type {Slot} */ (pair.slot).startsAt);

  /**
   * Reads when the event of a pair was created, or the instant it is looked from.
   *
   * @param {number} instant Instant to place, in milliseconds.
   * @param {{event: EventWithSlots}} pair The pair.
   * @returns {number} Milliseconds of the creation.
   */
  const _createdAtOrAt = R.curry((instant, pair) => time.toMs(pair.event.createdAt ?? instant));

  /**
   * Builds the question "when was this event created, or when are we looking".
   *
   * @param {number} instant Instant to place, in milliseconds.
   * @returns {(pair: {event: EventWithSlots}) => number} The question.
   */
  const _createdAtFrom = (instant) => (pair) => _createdAtOrAt(instant, pair);

  /**
   * Reads the identifier of the event of a pair.
   *
   * @param {{event: EventWithSlots}} pair The pair.
   * @returns {string} The identifier.
   */
  const _eventIdOf = (pair) => pair.event.id;

  /**
   * Returns the single event that may be open at an instant (RN-21): of the
   * events with a slot in course, the one whose slot started first; if two
   * start together, the older event; and if they were created together, the
   * lower identifier, so the answer never depends on the order of the list.
   *
   * @param {EventWithSlots[]} events Events, each one with its slots.
   * @param {Instant} at Instant to place.
   * @returns {EventWithSlots | null} Event that opens, if any.
   */
  const openEventOf = (events, at) => {
    const instant = time.toMs(at);
    const inCourse = (events ?? []).map(_pairWithSlotAt(at)).filter(_isOpenPairAt(at));

    if (inCourse.length === 0) return null;

    const ranked = R.sortWith([
      R.ascend(_pairStartOf),
      R.ascend(_createdAtFrom(instant)),
      R.ascend(_eventIdOf),
    ], inCourse);

    const winner = /** @type {{event: EventWithSlots}} */ (ranked[0]);

    return winner.event;
  };

  /**
   * Tells whether two slots share a moment. Touching at the edge is not an
   * overlap: a slot may end exactly when the next one starts.
   *
   * @param {Slot} a One slot.
   * @param {Slot} b The other slot.
   * @returns {boolean} True when they overlap.
   */
  const slotsOverlap = (a, b) => {
    const first = _bounds(a);
    const second = _bounds(b);

    return first.start < second.end && second.start < first.end;
  };

  /**
   * Tells whether a slot sits inside its event and lasts a positive time.
   *
   * @param {EventRow} event Event that owns the slot.
   * @param {Slot} candidate Slot to place.
   * @returns {boolean} True when the slot fits.
   */
  const slotFits = (event, candidate) => {
    const start = time.toMs(candidate.startsAt);
    const end = time.toMs(candidate.endsAt);

    return start < end && start >= time.toMs(event.startsAt) && end <= time.toMs(event.endsAt);
  };

  return Object.freeze({isOpen, slotInCourse, nextSlot, openEventOf, slotsOverlap, slotFits});
};

/**
 * @typedef {string | number | Date} Instant Any instant the module accepts.
 */

/**
 * @typedef {object} Slot
 * @property {string} id Slot identifier.
 * @property {string} startsAt Start instant, ISO.
 * @property {string} endsAt End instant, ISO.
 */

/**
 * @typedef {object} EventRow
 * @property {string} id Event identifier.
 * @property {string} startsAt First instant of the event, ISO.
 * @property {string} endsAt Last instant of the event, ISO.
 * @property {string | null} [manualClosedUntil] End of the manual close, ISO.
 * @property {string} [createdAt] When the event was created, ISO.
 */

/**
 * @typedef {EventRow & {slots: Slot[]}} EventWithSlots
 */

/**
 * @typedef {object} EventStateShape
 * @property {(facts: OpenFacts) => boolean} isOpen
 * @property {(slots: Slot[], at: Instant) => Slot | null} slotInCourse
 * @property {(slots: Slot[], at: Instant) => Slot | null} nextSlot
 * @property {(events: EventWithSlots[], at: Instant) => EventWithSlots | null} openEventOf
 * @property {(a: Slot, b: Slot) => boolean} slotsOverlap
 * @property {(event: EventRow, candidate: Slot) => boolean} slotFits
 */

/**
 * @typedef {object} OpenFacts
 * @property {EventRow} event Event being asked about.
 * @property {Slot[]} slots Its slots.
 * @property {Instant} at Instant to place.
 */

export {EventState};