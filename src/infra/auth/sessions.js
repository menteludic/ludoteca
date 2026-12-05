/**
 * Sessions: opaque tokens, stored hashed, with the lifetimes of SEC-02 and RN-27.
 *
 * The person holds the token; the database holds its SHA-256. Whoever reads the
 * database cannot use what it finds, and a stolen copy of the file is not a set
 * of open doors.
 *
 * Two kinds of session:
 *
 * - `web` lasts seven days from the moment it starts.
 * - `counter` is the tablet of the desk: it dies at twelve hours, or after
 *   thirty minutes without a single request. Every successful `identify` counts
 *   as activity and pushes that idle window forward.
 *
 * The instant always arrives as a parameter, so a test drives the clock and the
 * rule is read once, here.
 */

/** Milliseconds in the units the rules speak in. */
const MILLIS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const MILLIS_PER_HOUR = MINUTES_PER_HOUR * MILLIS_PER_MINUTE;
const MILLIS_PER_DAY = HOURS_PER_DAY * MILLIS_PER_HOUR;

/** Lifetimes of each kind (SEC-02, RN-27). */
const WEB_LIFETIME_DAYS = 7;
const COUNTER_LIFETIME_HOURS = 12;
const COUNTER_IDLE_MINUTES = 30;

/** The two kinds of session the application opens. */
const KINDS = Object.freeze({WEB: 'web', COUNTER: 'counter'});

/** The statements, named once so the code reads as what it does. */
const INSERT_SESSION = `
  INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, kind, last_seen_at, user_agent)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`;
const SELECT_SESSION_BY_TOKEN = `
  SELECT id, user_id, kind, expires_at, last_seen_at, revoked_at
  FROM sessions WHERE token_hash = ?
`;
const TOUCH_SESSION = 'UPDATE sessions SET last_seen_at = ? WHERE id = ?';
const REVOKE_SESSION = 'UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL';
const REVOKE_ALL_FOR_USER = 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL';
const DELETE_EXPIRED = 'DELETE FROM sessions WHERE expires_at <= ?';

/** 256 bits of entropy for the token (SEC-02). */
const TOKEN_BYTES = 32;
/** Identifier of the row, so the token is never the primary key. */
const SESSION_ID_BYTES = 16;

/**
 * @typedef {object} Statement
 * @property {(...params: *) => *} get First row, or `undefined`.
 * @property {(...params: *) => *[]} all Every row.
 * @property {(...params: *) => {changes: number}} run Writes and says how many rows.
 */

/**
 * @typedef {object} Database
 * @property {(sql: string) => Statement} prepare Compiles one statement.
 */

/**
 * @typedef {object} SessionsConfig
 * @property {Database} database Open database.
 * @property {{randomBytes: Function, createHash: Function}} crypto Hashing and
 *   randomness, injected.
 * @property {{toMs: (value: *) => number, toIso: (ms: number) => string}} clock
 *   Reads and writes instants.
 * @property {import('../../domain/utilities.js').UtilitiesShape} utilities Generic
 *   predicates.
 */

/**
 * Builds the sessions module.
 *
 * @param {SessionsConfig} config Dependencies, all of them injected.
 * @returns {{start: (input: {userId: string, kind: string, at: number,
 *     userAgent?: string | null}) => {token: string, sessionId: string,
 *     expiresAt: string},
 *   identify: (input: {token: string, at: number}) =>
 *     {sessionId: string, userId: string, kind: string} | null,
 *   revoke: (input: {token: string, at: number}) => boolean,
 *   revokeAllFor: (input: {userId: string, at: number}) => number,
 *   purgeExpired: (input: {at: number}) => number,
 *   kinds: Readonly<Record<string, string>>}} Frozen module.
 */
const Sessions = (config) => {
  if (config === undefined || config.database === undefined || config.crypto === undefined
    || config.clock === undefined || config.utilities === undefined) {
    throw new Error('Sessions needs the database, the crypto primitives, the clock and the utilities');
  }

  const {database, crypto, clock, utilities} = config;
  const {randomBytes, createHash} = crypto;

  /**
   * Hashes a token to the value that is stored.
   *
   * @param {string} token Token the person holds.
   * @returns {Buffer} Its SHA-256.
   */
  const hashOf = (token) => createHash('sha256').update(token).digest();

  /**
   * Draws a fresh token.
   *
   * @returns {string} 256 bits in base64url.
   */
  const newToken = () => randomBytes(TOKEN_BYTES).toString('base64url');

  /**
   * Draws a fresh identifier for the row.
   *
   * @returns {string} 128 bits in base64url.
   */
  const newSessionId = () => randomBytes(SESSION_ID_BYTES).toString('base64url');

  /**
   * Tells how long a session of one kind lives, from its start.
   *
   * @param {string} kind `web` or `counter`.
   * @returns {number} Milliseconds.
   */
  const lifetimeOf = (kind) => (kind === KINDS.COUNTER
    ? COUNTER_LIFETIME_HOURS * MILLIS_PER_HOUR
    : WEB_LIFETIME_DAYS * MILLIS_PER_DAY);

  /**
   * Opens a session for one account.
   *
   * @param {{userId: string, kind: string, at: number, userAgent?: string | null}} input
   *   Owner, kind, the instant and the user agent to record.
   * @returns {{token: string, sessionId: string, expiresAt: string}} What the
   *   caller has to hand to the person. The token never comes back from here.
   */
  const start = ({userId, kind, at, userAgent = null}) => {
    const token = newToken();
    const sessionId = newSessionId();
    const expiresAt = clock.toIso(at + lifetimeOf(kind));

    database.prepare(INSERT_SESSION).run(sessionId, hashOf(token), userId, clock.toIso(at),
      expiresAt, kind, clock.toIso(at), userAgent);

    return {token, sessionId, expiresAt};
  };

  /**
   * Tells who is behind a token, and counts the call as activity.
   *
   * @param {{token: string, at: number}} input Token and the instant.
   * @returns {{sessionId: string, userId: string, kind: string} | null} The
   *   owner, or `null` when the session is not there, was revoked or has died.
   */
  const identify = ({token, at}) => {
    if (!utilities.isString(token) || token === '') return null;

    /** @type {{id: string, user_id: string, kind: string, expires_at: string,
      last_seen_at: string | null, revoked_at: string | null} | undefined} */
    const row = database.prepare(SELECT_SESSION_BY_TOKEN).get(hashOf(token));

    if (row === undefined || row.revoked_at !== null) return null;
    if (at > clock.toMs(row.expires_at)) return null;

    const idleSince = row.last_seen_at === null ? at : clock.toMs(row.last_seen_at);
    if (row.kind === KINDS.COUNTER && at > idleSince + COUNTER_IDLE_MINUTES * MILLIS_PER_MINUTE) {
      return null;
    }

    database.prepare(TOUCH_SESSION).run(clock.toIso(at), row.id);

    return {sessionId: row.id, userId: row.user_id, kind: row.kind};
  };

  /**
   * Closes one session now.
   *
   * @param {{token: string, at: number}} input Token and the instant.
   * @returns {boolean} True when there was a session to close.
   */
  const revoke = ({token, at}) => {
    if (!utilities.isString(token) || token === '') return false;

    const result = /** @type {{changes: number}} */ (
      database.prepare(REVOKE_SESSION).run(clock.toIso(at), hashOf(token)));

    return result.changes > 0;
  };

  /**
   * Closes every session of one account, which is what a password change does.
   *
   * @param {{userId: string, at: number}} input Owner and the instant.
   * @returns {number} How many sessions were closed.
   */
  const revokeAllFor = ({userId, at}) => {
    const result = /** @type {{changes: number}} */ (
      database.prepare(REVOKE_ALL_FOR_USER).run(clock.toIso(at), userId));

    return result.changes;
  };

  /**
   * Deletes the rows that cannot be used any more.
   *
   * @param {{at: number}} input The instant.
   * @returns {number} How many rows went away.
   */
  const purgeExpired = ({at}) => {
    const result = /** @type {{changes: number}} */ (
      database.prepare(DELETE_EXPIRED).run(clock.toIso(at)));

    return result.changes;
  };

  return Object.freeze({
    start, identify, revoke, revokeAllFor, purgeExpired, kinds: KINDS,
  });
};

export {Sessions};