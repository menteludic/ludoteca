/**
 * What an event may be, before it is written (RF-301, RF-309, RF-310).
 *
 * The form can be filled in any order, so the rules answer with every field
 * that is wrong and the code of the reason, in the order the form shows them:
 * the screen paints each sentence next to its input and lists them all in the
 * summary above the form. A refusal names the input (`startsAt`, `access`,
 * `requestTtlMinutes`), never an internal rule, so the screen never has to map
 * one name to another.
 *
 * The rule that is not obvious lives here: at least one way of signing in has
 * to stay on (RN-28). When a window fits is a separate question, in
 * `event-slots.js`.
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

/** The codes of the reasons a draft is refused for; the screen has one sentence each. */
const REQUIRED = 'REQUIRED';
const NOT_A_DATE = 'NOT_A_DATE';
const ENDS_BEFORE_START = 'ENDS_BEFORE_START';
const UNKNOWN_ZONE = 'UNKNOWN_ZONE';
const NO_ACCESS = 'NO_ACCESS';
const OUT_OF_RANGE = 'OUT_OF_RANGE';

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
 * @typedef {object} Refusal
 * @property {string} field Input that has to be corrected.
 * @property {string} code Reason, key of the sentence the screen paints.
 * @property {{min?: number, max?: number}} [params] Values the sentence needs.
 */

/**
 * @typedef {[holds: (draft: Draft) => boolean, refusal: (draft: Draft) => Refusal]} Rule
 */

/**
 * Builds the rules of an event.
 *
 * @param {{time: import('../infra/time/js-date.js').Calendar}} config Calendar,
 *   injected so the comparisons do not name a global.
 * @returns {{refusals: (draft: *) => Refusal[]}} Frozen module.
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
  const _isText = (value) => typeof value === 'string' && value.trim() !== '';

  /**
   * Reads a whole number inside its bounds.
   *
   * @param {number} least Smallest accepted.
   * @param {number} most Largest accepted.
   * @param {*} value Anything.
   * @returns {boolean} True when it is a whole number within bounds.
   */
  const _isBetween = (least, most, value) => Number.isInteger(value)
    && value >= least && value <= most;

  /**
   * Tells whether a value is an instant the calendar can read.
   *
   * @param {*} value Anything.
   * @returns {boolean} True when it reads as a date.
   */
  const _isInstant = (value) => Number.isFinite(time.toMs(value));

  /**
   * Tells whether the calendar knows a time zone.
   *
   * The only way to ask is to format something in it: an unknown zone makes the
   * formatter throw, and that throw is the answer.
   *
   * @param {*} zone Anything.
   * @returns {boolean} True when the zone is known.
   */
  const _isZone = (zone) => {
    if (!_isText(zone)) return false;

    try {
      time.formatParts(ANY_INSTANT, zone);

      return true;
    } catch {
      return false;
    }
  };

  const _hasNoName = (/** @type {Draft} */ draft) => !_isText(draft.name);
  const _hasNoDescription = (/** @type {Draft} */ draft) => !_isText(draft.description);
  const _hasNoInstructions = (/** @type {Draft} */ draft) => !_isText(draft.instructions);
  const _hasNoPrivacyPolicy = (/** @type {Draft} */ draft) => !_isText(draft.privacyPolicy);

  /**
   * Tells whether the start does not read as a date.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when it is not an instant.
   */
  const _startsAtIsNotADate = (draft) => !_isInstant(draft.startsAt);

  /**
   * Tells whether the end does not read as a date.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when it is not an instant.
   */
  const _endsAtIsNotADate = (draft) => !_isInstant(draft.endsAt);

  /**
   * Tells whether the event ends at or before it starts, both being dates.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when the order is wrong.
   */
  const _endsAtIsNotAfterStartsAt = (draft) => _isInstant(draft.startsAt)
    && _isInstant(draft.endsAt)
    && time.toMs(draft.endsAt) <= time.toMs(draft.startsAt);

  /**
   * Tells whether the calendar does not know the zone.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when the zone is unknown.
   */
  const _timezoneIsUnknown = (draft) => !_isZone(draft.timezone);

  /**
   * Tells whether no way of signing in is left on (RN-28).
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when every way in is off.
   */
  const _hasNoAccess = (draft) => draft.allowLocal !== true && draft.allowGoogle !== true
    && draft.allowFacebook !== true;

  /**
   * Tells whether the blocking time is outside its range.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when it is out of range.
   */
  const _ttlIsOutOfRange = (draft) => !_isBetween(MIN_TTL, MAX_TTL, draft.requestTtlMinutes);

  /**
   * Tells whether the loans limit of the panel is outside its range.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when it is out of range.
   */
  const _loansLimitIsOutOfRange = (draft) => !_isBetween(MIN_PANEL, MAX_PANEL,
    draft.panelLoansLimit);

  /**
   * Tells whether the ranking limit of the panel is outside its range.
   *
   * @param {Draft} draft Fields of the event.
   * @returns {boolean} True when it is out of range.
   */
  const _rankingLimitIsOutOfRange = (draft) => !_isBetween(MIN_PANEL, MAX_PANEL,
    draft.panelRankingLimit);

  /**
   * The rules a draft is asked, in the order the form shows them.
   *
   * Each one is a question and the refusal it answers when the question is
   * true: the screen reads the list top to bottom, so the summary and the form
   * agree on the order.
   *
   * @type {Rule[]}
   */
  const RULES = [
    [_hasNoName, R.always({field: 'name', code: REQUIRED})],
    [_hasNoDescription, R.always({field: 'description', code: REQUIRED})],
    [_hasNoInstructions, R.always({field: 'instructions', code: REQUIRED})],
    [_hasNoPrivacyPolicy, R.always({field: 'privacyPolicy', code: REQUIRED})],
    [_startsAtIsNotADate, R.always({field: 'startsAt', code: NOT_A_DATE})],
    [_endsAtIsNotADate, R.always({field: 'endsAt', code: NOT_A_DATE})],
    [_endsAtIsNotAfterStartsAt, R.always({field: 'endsAt', code: ENDS_BEFORE_START})],
    [_timezoneIsUnknown, R.always({field: 'timezone', code: UNKNOWN_ZONE})],
    [_hasNoAccess, R.always({field: 'access', code: NO_ACCESS})],
    [_ttlIsOutOfRange, R.always({field: 'requestTtlMinutes', code: OUT_OF_RANGE,
      params: {min: MIN_TTL, max: MAX_TTL}})],
    [_loansLimitIsOutOfRange, R.always({field: 'panelLoansLimit', code: OUT_OF_RANGE,
      params: {min: MIN_PANEL, max: MAX_PANEL}})],
    [_rankingLimitIsOutOfRange, R.always({field: 'panelRankingLimit', code: OUT_OF_RANGE,
      params: {min: MIN_PANEL, max: MAX_PANEL}})],
  ];

  /**
   * Refuses a draft, field by field, or says it is fine.
   *
   * @param {*} draft Anything that arrived from the form.
   * @returns {Refusal[]} One refusal per field that is wrong, in form order.
   */
  const refusals = (draft) => {
    const given = /** @type {Draft} */ (draft ?? {});
    const _holds = (/** @type {Rule} */ rule) => rule[0](given);
    const _asRefusal = (/** @type {Rule} */ rule) => rule[1](given);

    return R.map(_asRefusal, R.filter(_holds, RULES));
  };

  return Object.freeze({refusals});
};

/**
 * @typedef {object} EventConfigShape
 * @property {(draft: *) => Refusal[]} refusals
 */

export {EventConfig};
