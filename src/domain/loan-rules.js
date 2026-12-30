/**
 * The rules of asking for a game (P22, RN-01..05, SEC-12).
 *
 * A request is a person, an event and a game meeting at an instant, and five
 * things have to be true at once. Each one that is not has a code of its own
 * (appendix D) and, when the reason matters, a parameter that says which one it
 * was: a blocked game and one that is already out are both
 * `GAME_NOT_AVAILABLE`, and whoever is at the counter needs to know which.
 *
 * The questions are asked in the order the document lists them, so the answer
 * is always the first thing the person can fix.
 *
 * The instant arrives as a parameter, as everywhere in the domain: the same
 * facts and the same instant answer the same thing forever.
 */

import * as R from 'ramda';

/** The dependencies the rules need. */
const NEEDED = ['time', 'eventState', 'gameState'];

/** Milliseconds in a minute. */
const MILLIS_PER_MINUTE = 60_000;

/** The codes this module answers with, in the order they are asked (RN-01..05). */
const REFUSALS = Object.freeze({
  ADULT_REQUIRED: 'ADULT_REQUIRED',
  PROFILE_INCOMPLETE: 'PROFILE_INCOMPLETE',
  LOAN_ALREADY_ACTIVE: 'LOAN_ALREADY_ACTIVE',
  EVENT_CLOSED: 'EVENT_CLOSED',
  GAME_NOT_AVAILABLE: 'GAME_NOT_AVAILABLE',
});

/**
 * @typedef {object} Requester
 * @property {string | null} firstName Name, if the person wrote it.
 * @property {string | null} lastName Surname, if the person wrote it.
 * @property {string | null} dniMasked Identifier, masked, if there is one.
 * @property {string | null} adultConfirmedAt When being of age was declared, ISO.
 */

/**
 * @typedef {object} RequestEvent
 * @property {string} startsAt First instant of the event, ISO.
 * @property {string} endsAt Last instant of the event, ISO.
 * @property {number} requestTtlMinutes Minutes a request holds the game apart (RN-29).
 * @property {string | null} [manualClosedUntil] End of a manual close, ISO.
 * @property {string} [createdAt] When the event was created, ISO.
 */

/**
 * @typedef {object} RequestFacts
 * @property {Requester} account Who is asking.
 * @property {RequestEvent} event Event the request belongs to.
 * @property {Array<{id: string, startsAt: string, endsAt: string}>} slots Opening
 *   hours of the event.
 * @property {import('./game-state.js').GameFacts} game Game being asked for.
 * @property {{id: string, gameId: string} | null} activeLoan Loan the person has
 *   open, or `null`.
 * @property {number} at Instant of the request, in milliseconds.
 */

/**
 * Builds the rules.
 *
 * @param {{dependencies: import('./dependencies.js').DependenciesShape,
 *   time: import('../infra/time/js-date.js').Calendar,
 *   eventState: import('./event-state.js').EventStateShape,
 *   gameState: import('./game-state.js').GameStateShape}} config Checks, calendar
 *   and the two readers of state the rules lean on.
 * @returns {{refusalOf: (facts: RequestFacts) => {code: string, params?: *} | null,
 *   expiryOf: (input: {event: RequestEvent, requestedAt: string}) => string,
 *   refusals: Readonly<Record<string, string>>}} Frozen module.
 */
const LoanRules = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('LoanRules needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('LoanRules', NEEDED, config ?? {});
  const {time, eventState, gameState} = deps;

  /**
   * Reads a refusal, built once: the codes are data, and nothing downstream
   * should be able to edit what it was handed.
   *
   * @param {string} code Code of appendix D.
   * @param {*} [params] What the refusal carries, when the reason matters.
   * @returns {{code: string, params?: *}} The refusal.
   */
  const _refusalOf = (code, params) => Object.freeze(params === undefined
    ? {code}
    : {code, params});

  // Tells whether the person has declared being of age (RN-01).
  const _isAdultConfirmed = (/** @type {RequestFacts} */ {account}) =>
    account.adultConfirmedAt !== null;

  // Tells whether the profile has the three fields the association needs (RN-02).
  const _hasFullProfile = (/** @type {RequestFacts} */ {account}) => account.firstName !== null
    && account.lastName !== null && account.dniMasked !== null;

  // Tells whether the person already has a loan open (RN-03).
  const _hasLoanOpen = (/** @type {RequestFacts} */ {activeLoan}) => activeLoan !== null;

  // Tells whether the event is closed at the instant of the request (RN-04).
  const _isEventClosed = (/** @type {RequestFacts} */ {event, slots, at}) =>
    !eventState.isOpen({event, slots, at});

  // Tells whether the game cannot be lent right now (RN-05).
  const _isGameTaken = (/** @type {RequestFacts} */ {game}) =>
    gameState.calculate(game) !== gameState.states.AVAILABLE;

  // Refuses with the state of the game, so the counter knows which one it was.
  const _refuseTakenGame = (/** @type {RequestFacts} */ facts) => _refusalOf(
    REFUSALS.GAME_NOT_AVAILABLE,
    {reason: gameState.calculate(facts.game)},
  );

  /**
   * Reads why a request cannot be made, or `null` when it can.
   *
   * @type {(facts: RequestFacts) => {code: string, params?: *} | null}
   */
  const refusalOf = R.cond([
    [R.complement(_isAdultConfirmed), R.always(_refusalOf(REFUSALS.ADULT_REQUIRED))],
    [R.complement(_hasFullProfile), R.always(_refusalOf(REFUSALS.PROFILE_INCOMPLETE))],
    [_hasLoanOpen, R.always(_refusalOf(REFUSALS.LOAN_ALREADY_ACTIVE))],
    [_isEventClosed, R.always(_refusalOf(REFUSALS.EVENT_CLOSED))],
    [_isGameTaken, _refuseTakenGame],
    [R.T, R.always(null)],
  ]);

  /**
   * Reads when the request stops holding the game apart (SEC-12, RN-29).
   *
   * @param {{event: RequestEvent, requestedAt: string}} input Event and when the
   *   request was made, ISO.
   * @returns {string} Instant the request expires, ISO.
   */
  const expiryOf = ({event, requestedAt}) => time.toIso(
    time.toMs(requestedAt) + event.requestTtlMinutes * MILLIS_PER_MINUTE,
  );

  return Object.freeze({refusalOf, expiryOf, refusals: REFUSALS});
};

export {LoanRules};
