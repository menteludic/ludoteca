/**
 * The life of a password reset token (P15, SEC-05).
 *
 * The token is asked for by an address and used once, half an hour later at
 * most. Three asks an hour is what an account may make: enough for a person who
 * mistyped their email, not enough for someone to fill an inbox.
 *
 * The instant arrives as a parameter, as everywhere in the domain: the same row
 * and the same instant answer the same thing forever.
 */

/** The dependencies the rules need. */
const NEEDED = ['time'];

/** Minutes a reset token lives. */
const LIFE_MINUTES = 30;
/** Milliseconds in a minute. */
const MILLIS_PER_MINUTE = 60_000;
/** Milliseconds a reset token lives. */
const LIFE_MS = LIFE_MINUTES * MILLIS_PER_MINUTE;

/** Asks an account may make inside the window. */
const ASKS_PER_WINDOW = 3;
/** Minutes the window of the asks lasts. */
const WINDOW_MINUTES = 60;
/** Milliseconds the window of the asks lasts. */
const WINDOW_MS = WINDOW_MINUTES * MILLIS_PER_MINUTE;

/**
 * @typedef {object} ResetRow
 * @property {string} id Token identifier.
 * @property {string} userId Account the token belongs to.
 * @property {string} createdAt When it was asked for, ISO.
 * @property {string} expiresAt When it stops being usable, ISO.
 * @property {string | null} usedAt When it was spent, ISO, or `null`.
 */

/**
 * Builds the reset rules.
 *
 * @param {{time: import('../infra/time/js-date.js').Calendar,
 *   dependencies: import('./dependencies.js').DependenciesShape}} config Calendar,
 *   injected so this file names no global, and the dependency checks.
 * @returns {{expiryOf: (createdAt: string) => string,
 *   windowStartOf: (at: number) => string, windowMs: () => number,
 *   isUsable: (input: {row: ResetRow | null, at: number}) => boolean,
 *   isWithinLimit: (input: {recent: number}) => boolean}} Frozen module.
 */
const ResetRules = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('ResetRules needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('ResetRules', NEEDED, config ?? {});
  const {time} = deps;

  /**
   * Reads when a token stops being usable.
   *
   * @param {string} createdAt When it was asked for, ISO.
   * @returns {string} Half an hour later, ISO.
   */
  const expiryOf = (createdAt) => time.toIso(time.toMs(createdAt) + LIFE_MS);

  /**
   * Reads the first instant of the window the asks are counted in.
   *
   * @param {number} at Instant of the ask, in milliseconds.
   * @returns {string} An hour before, ISO.
   */
  const windowStartOf = (at) => time.toIso(at - WINDOW_MS);

  /**
   * Reads how long the window of the asks lasts.
   *
   * @returns {number} Milliseconds of the window.
   */
  const windowMs = () => WINDOW_MS;

  /**
   * Tells whether a token was already spent.
   *
   * @param {ResetRow} row Token as stored.
   * @returns {boolean} True when it has a use.
   */
  const _isSpent = (row) => row.usedAt !== null;

  /**
   * Tells whether a token has not expired at an instant.
   *
   * @param {ResetRow} row Token as stored.
   * @param {number} at Instant to place, in milliseconds.
   * @returns {boolean} True when its half hour has not passed.
   */
  const _hasNotExpired = (row, at) => time.toMs(row.expiresAt) >= at;

  /**
   * Tells whether a token can be used.
   *
   * @param {{row: ResetRow | null, at: number}} input Token and instant.
   * @returns {boolean} True when it has not been spent and has not expired.
   */
  const isUsable = ({row, at}) => row !== null
    && !_isSpent(row)
    && _hasNotExpired(row, at);

  /**
   * Tells whether an account may ask for another token.
   *
   * @param {{recent: number}} input How many tokens were asked for inside the window.
   * @returns {boolean} True when the limit leaves room.
   */
  const isWithinLimit = (input) => input.recent < ASKS_PER_WINDOW;

  return Object.freeze({expiryOf, windowStartOf, windowMs, isUsable, isWithinLimit});
};

/**
 * @typedef {object} ResetRulesShape
 * @property {(createdAt: string) => string} expiryOf
 * @property {(at: number) => string} windowStartOf
 * @property {() => number} windowMs
 * @property {(input: {row: ResetRow | null, at: number}) => boolean} isUsable
 * @property {(input: {recent: number}) => boolean} isWithinLimit
 */

export {ResetRules};