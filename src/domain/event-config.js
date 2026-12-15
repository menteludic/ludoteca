/**
 * What an event may be, before it is written (RF-301, RF-302, RF-309, RF-310).
 *
 * The form can be filled in any order and the answer has to name the field that
 * is wrong, so every question returns the name of the one it refuses or `null`.
 * The screen paints that name beside the input; the use case turns it into the
 * `VALIDATION` answer with its field.
 *
 * The two rules that are not obvious live here: at least one way of signing in
 * has to stay on (RN-28), and two slots of the same event cannot share a moment
 * (RF-302), though they may touch at the edge.
 */

import * as R from 'ramda';

/** Fewest and most minutes a request may wait before it closes (RN-29). */
const MIN_TTL = 1;
const MAX_TTL = 120;
/** Fewest and most items each list of the panel shows (RF-310). */
const MIN_PANEL = 1;
const MAX_PANEL = 20;
/** An instant that always exists, used only to ask whether a zone is known. */
const ANY_INSTANT = 0;

/**
 * @typedef {object} Draft
 * @property {*} name Name shown.
 * @property {*} description What the event is.
 * @property {*} instructions What the player has to do.
 * @property {*} privacyPolicy What is done with the personal data.
 * @property {*} startsAt First instant.
 * @property {*} endsAt Last instant.
 * @property {*} timezone Zone the times are read in.
 * @property {*} allowLocal True when an account of the app may sign in.
 * @property {*} allowGoogle True when Google may.
 * @property {*} allowFacebook True when Facebook may.
 * @property {*} requestTtlMinutes Minutes a request waits.
 * @property {*} panelLoansLimit Items in the loans list.
 * @property {*} panelRankingLimit Items in the ranking list.
 */

/**
 * Builds the rules of an event.
 *
 * @param {{time: import('../infra/time/js-date.js').Calendar}} config Calendar,
 *   injected so the comparisons do not name a global.
 * @returns {{refuseOf: (draft: *) => string | null,
 *   slotRefusal: (event: {startsAt: string, endsAt: string},
 *   slots: {startsAt: string, endsAt: string}[],
 *   candidate: {startsAt: string, endsAt: string}) => string | null}} Frozen module.
 */
const EventConfig = (config) => {
  if (config === undefined || config.time === undefined) {
    throw new Error('EventConfig needs the calendar');
  }

  const {time} = config;

  /**
   * Reads a text that has to exist.
   *
   * @param {*} value Anything.
   * @returns {boolean} True when it is a text with something inside.
   */
  const isText = (value) => typeof value === 'string' && value.trim() !== '';

  /**
   * Reads a whole number inside its bounds.
   *
   * @param {number} least Smallest accepted.
   * @param {number} most Largest accepted.
   * @param {*} value Anything.
   * @returns {boolean} True when it is a whole number within bounds.
   */
  const isBetween = (least, most, value) => Number.isInteger(value)
    && value >= least && value <= most;

  /**
   * Tells whether a value is an instant the calendar can read.
   *
   * @param {*} value Anything.
   * @returns {boolean} True when it reads as a date.
   */
  const isInstant = (value) => Number.isFinite(time.toMs(value));

  /**
   * Tells whether the calendar knows a time zone.
   *
   * The only way to ask is to format something in it: an unknown zone makes the
   * formatter throw, and that throw is the answer.
   *
   * @param {*} zone Anything.
   * @returns {boolean} True when the zone is known.
   */
  const isZone = (zone) => {
    if (!isText(zone)) return false;

    try {
      time.formatParts(ANY_INSTANT, zone);

      return true;
    } catch {
      return false;
    }
  };

  /**
   * Tells whether the event ends after it starts.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when both read as instants and the order is right.
   */
  const datesAreOrdered = (draft) => isInstant(draft.startsAt)
    && isInstant(draft.endsAt)
    && time.toMs(draft.endsAt) > time.toMs(draft.startsAt);

  /**
   * Tells whether some way of signing in is on (RN-28).
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when at least one way in is on.
   */
  const hasAnAccess = (draft) => draft.allowLocal === true
    || draft.allowGoogle === true
    || draft.allowFacebook === true;

  /**
   * Tells whether a draft came without a name.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when there is nothing to show.
   */
  const hasNoName = (draft) => !isText(draft.name);

  /**
   * Tells whether a draft came without a description.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when there is nothing to show.
   */
  const hasNoDescription = (draft) => !isText(draft.description);

  /**
   * Tells whether a draft came without instructions.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when there is nothing to show.
   */
  const hasNoInstructions = (draft) => !isText(draft.instructions);

  /**
   * Tells whether a draft came without a privacy policy.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when there is nothing to show.
   */
  const hasNoPrivacyPolicy = (draft) => !isText(draft.privacyPolicy);

  /**
   * The questions a draft is asked, in the order the form shows them.
   *
   * Each one has a name, and each one answers the field it refuses: this is the
   * table the screen reads, read from top to bottom.
   *
   * @type {Array<[(draft: Draft) => boolean, (draft: Draft) => string | null]>}
   */
  const REFUSALS = [
    [hasNoName, R.always('name')],
    [hasNoDescription, R.always('description')],
    [hasNoInstructions, R.always('instructions')],
    [hasNoPrivacyPolicy, R.always('privacyPolicy')],
    [(draft) => !datesAreOrdered(draft), R.always('dates')],
    [(draft) => !isZone(draft.timezone), R.always('timezone')],
    [(draft) => !hasAnAccess(draft), R.always('access')],
    [(draft) => !isBetween(MIN_TTL, MAX_TTL, draft.requestTtlMinutes), R.always('requestTtl')],
    [(draft) => !isBetween(MIN_PANEL, MAX_PANEL, draft.panelLoansLimit), R.always('panelLoans')],
    [(draft) => !isBetween(MIN_PANEL, MAX_PANEL, draft.panelRankingLimit),
      R.always('panelRanking')],
    [R.T, R.always(null)],
  ];

  /**
   * Refuses a draft, naming the field, or says it is fine.
   *
   * @param {*} draft Anything that arrived from the form.
   * @returns {string | null} The field, or `null`.
   */
  const refuseOf = (draft) => /** @type {string | null} */ (
    R.cond(REFUSALS)(/** @type {Draft} */ (draft ?? {})));

  /**
   * Tells whether a slot sits inside an event and lasts a positive time.
   *
   * @param {{startsAt: *, endsAt: *}} event The event.
   * @param {{startsAt: *, endsAt: *}} candidate Slot to place.
   * @returns {boolean} True when it fits.
   */
  const fitsInside = (event, candidate) => {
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
  const overlaps = (a, b) => time.toMs(a.startsAt) < time.toMs(b.endsAt)
    && time.toMs(b.startsAt) < time.toMs(a.endsAt);

  /**
   * Refuses a slot, naming what is wrong with it, or accepts it.
   *
   * @param {{startsAt: string, endsAt: string}} event Event that owns the slot.
   * @param {{startsAt: string, endsAt: string}[]} slots The slots it already has.
   * @param {{startsAt: string, endsAt: string}} candidate Slot to place.
   * @returns {string | null} `slotOutside`, `slotOverlap` or `null`.
   */
  const slotRefusal = (event, slots, candidate) => R.cond([
    [() => !fitsInside(event, candidate), R.always('slotOutside')],
    [() => (slots ?? []).some((one) => overlaps(one, candidate)), R.always('slotOverlap')],
    [R.T, R.always(null)],
  ])();

  return Object.freeze({refuseOf, slotRefusal});
};

/**
 * @typedef {object} EventConfigShape
 * @property {(draft: *) => string | null} refuseOf
 * @property {(event: {startsAt: string, endsAt: string},
 *   slots: {startsAt: string, endsAt: string}[],
 *   candidate: {startsAt: string, endsAt: string}) => string | null} slotRefusal
 */

export {EventConfig};