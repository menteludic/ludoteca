/**
 * The rules of a session, with no database in sight (SEC-02, RN-27).
 *
 * They live in the domain because they are pure arithmetic over two instants and
 * two facts: when the session ends, and when it was last used. Put here, they are
 * read once and proved with data; the module that owns the table only has to ask
 * "is this row still usable at this instant?".
 *
 * Two kinds of session:
 *
 * - `web` lasts seven days from the moment it starts.
 * - `counter` is the tablet of the desk: it dies at twelve hours, or after
 *   thirty minutes without a single request.
 */

import * as R from 'ramda';

/** Milliseconds in the units the rules speak in. */
const MILLIS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const MILLIS_PER_HOUR = MINUTES_PER_HOUR * MILLIS_PER_MINUTE;
const MILLIS_PER_DAY = HOURS_PER_DAY * MILLIS_PER_HOUR;

/** The two kinds of session the application opens.
 *
 * @type {Readonly<{WEB: string, COUNTER: string}>}
 */
const KINDS = Object.freeze({WEB: 'web', COUNTER: 'counter'});

/** Seven days for the browser session (SEC-02). */
const WEB_LIFETIME_DAYS = 7;
/** Twelve hours for the tablet of the desk, however much it is used (RN-27). */
const COUNTER_LIFETIME_HOURS = 12;
/** Thirty minutes without a request close the tablet session (RN-27). */
const COUNTER_IDLE_MINUTES = 30;

/** Lifetimes of each kind, in milliseconds.
 *
 * @type {Readonly<Record<string, number>>}
 */
const LIFETIMES = Object.freeze({
  web: WEB_LIFETIME_DAYS * MILLIS_PER_DAY,
  counter: COUNTER_LIFETIME_HOURS * MILLIS_PER_HOUR,
});

/** A counter session with no request for this long is closed. */
const COUNTER_IDLE_MILLIS = COUNTER_IDLE_MINUTES * MILLIS_PER_MINUTE;

/**
 * @typedef {object} SessionRow
 * @property {string} id Row identifier.
 * @property {string} kind `web` or `counter`.
 * @property {number} expiresAt When the session ends, in milliseconds.
 * @property {number | null} lastSeenAt Last request, in milliseconds.
 * @property {number | null} revokedAt When it was revoked, in milliseconds.
 */

/**
 * @typedef {object} SessionRulesShape
 * @property {Readonly<{WEB: string, COUNTER: string}>} kinds The kinds of session.
 * @property {(kind: string) => number | null} lifetimeOf Milliseconds of one kind.
 * @property {(input: {kind: string, at: number}) => number | null} expiryOf When it ends.
 * @property {(input: {row: SessionRow | null, at: number}) => boolean} isUsable
 *   Whether a row still serves a request.
 */

/**
 * Builds the module.
 *
 * @param {{utilities: import('./utilities.js').UtilitiesShape}} config Generic
 *   predicates, injected like everywhere else.
 * @returns {{kinds: Readonly<{WEB: string, COUNTER: string}>,
 *   lifetimeOf: (kind: string) => number | null,
 *   expiryOf: (input: {kind: string, at: number}) => number | null,
 *   isUsable: (input: {row: SessionRow | null, at: number}) => boolean}}
 *   Frozen module.
 */
const SessionRules = (config) => {
  if (config === undefined || config.utilities === undefined) {
    throw new Error('SessionRules needs the utilities');
  }

  const {utilities} = config;

  /**
   * Tells how long a session of one kind lives.
   *
   * @param {string} kind `web` or `counter`.
   * @returns {number | null} Milliseconds, or `null` for a kind nobody defined.
   */
  const lifetimeOf = (kind) => (utilities.isString(kind) ? LIFETIMES[kind] ?? null : null);

  /**
   * Tells when a session that starts now ends.
   *
   * @param {{kind: string, at: number}} input Kind and start instant.
   * @returns {number | null} Milliseconds, or `null` for an unknown kind.
   */
  const expiryOf = ({kind, at}) => {
    const lifetime = lifetimeOf(kind);

    return lifetime === null ? null : at + lifetime;
  };

  /**
   * Tells whether the row is there at all.
   *
   * @param {{row: SessionRow | null}} input The row.
   * @returns {boolean} True when there is a row.
   */
  const _isPresent = ({row}) => row !== null && utilities.isString(row.id);

  /**
   * Tells whether the row can be used, whatever the instant.
   *
   * @param {{row: SessionRow | null}} input The row.
   * @returns {boolean} True when it was not revoked and its kind is known.
   */
  const _isSound = ({row}) => row !== null && row.revokedAt === null
    && lifetimeOf(row.kind) !== null;

  /**
   * Tells whether the life of the session has ended.
   *
   * @param {{row: SessionRow | null, at: number}} input Row and instant.
   * @returns {boolean} True when it is past its end, or there is no row.
   */
  const _isExpired = ({row, at}) => row === null || at > row.expiresAt;

  /**
   * Tells whether a counter session has been idle too long. A web session is
   * never idle: that rule belongs to the tablet of the desk.
   *
   * @param {{row: SessionRow | null, at: number}} input Row and instant.
   * @returns {boolean} True when the idle window has passed.
   */
  const _isIdle = ({row, at}) => row !== null && row.kind === KINDS.COUNTER
    && at > (row.lastSeenAt ?? at) + COUNTER_IDLE_MILLIS;

  /**
   * Tells whether a session can be used at an instant.
   *
   * Reads as the document does: there is a row, nobody revoked it, its life has
   * not ended and, if it is the tablet, it has been used recently.
   *
   * @param {{row: SessionRow | null, at: number}} input Row and instant.
   * @returns {boolean} True when the session is still good for a request.
   */
  const isUsable = (input) => R.allPass([
    _isPresent,
    _isSound,
    R.complement(_isExpired),
    R.complement(_isIdle),
  ])(input);

  return Object.freeze({kinds: KINDS, lifetimeOf, expiryOf, isUsable});
};

export {SessionRules};