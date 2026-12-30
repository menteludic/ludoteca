/**
 * Sessions: opaque tokens, stored hashed, with the rules of SEC-02 and RN-27.
 *
 * This module owns the table and nothing else: it draws the token, stores its
 * hash, reads the row and asks `SessionRules` whether that row is still usable.
 * The lifetimes and the idle window live in the domain, where they are read once
 * and proved with data; here there is only the I/O around them.
 *
 * The person holds the token; the database holds its SHA-256. Whoever reads the
 * database cannot use what it finds, and a stolen copy of the file is not a set
 * of open doors.
 *
 * The instant always arrives as a parameter, so a test drives the clock.
 */

import * as R from 'ramda';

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
 * @typedef {object} SessionsConfig
 * @property {import('../sqlite/database.js').DatabaseShape} database Open database.
 * @property {{randomBytes: Function, createHash: Function}} crypto Hashing and
 *   randomness, injected.
 * @property {{toMs: (value: *) => number, toIso: (ms: number) => string}} clock
 *   Reads and writes instants.
 * @property {import('../../domain/utilities.js').UtilitiesShape} utilities
 *   Generic predicates.
 * @property {import('../../domain/session-rules.js').SessionRulesShape} rules
 *   The lifetimes and the idle window.
 */

/**
 * Reads how many rows a write touched.
 *
 * @param {*} result What the statement answered.
 * @returns {number} Rows touched, or zero when it said nothing.
 */
const changesOf = R.propOr(0, 'changes');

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
 *   kinds: Readonly<{WEB: string, COUNTER: string}>}} Frozen module.
 */
const Sessions = (config) => {
  if (config === undefined || config.database === undefined || config.crypto === undefined
    || config.clock === undefined || config.utilities === undefined || config.rules === undefined) {
    throw new Error('Sessions needs the database, the crypto, the clock, the utilities and the rules');
  }

  const {database, crypto, clock, utilities, rules} = config;
  const {randomBytes, createHash} = crypto;

  /**
   * Hashes a token to the value that is stored.
   *
   * @param {string} token Token the person holds.
   * @returns {Buffer} Its SHA-256.
   */
  const _hashOf = (token) => createHash('sha256').update(token).digest();

  /**
   * Tells whether a value can be a token at all.
   *
   * @param {*} token Token candidate.
   * @returns {boolean} True when it is text worth hashing.
   */
  const _isToken = (token) => utilities.isString(token) && token !== '';

  /**
   * Reads an instant the database may have left empty.
   *
   * @param {string | null} stored Instant as it is stored, or nothing.
   * @returns {number | null} The instant in milliseconds, or `null`.
   */
  const _instantOf = (stored) => (stored === null ? null : clock.toMs(stored));

  /**
   * Reads the row behind a token, with its instants already in milliseconds.
   *
   * @param {string} token Token the person holds.
   * @returns {{id: string, userId: string, kind: string, expiresAt: number,
   *   lastSeenAt: number | null, revokedAt: number | null} | null} The row, or
   *   `null` when no session carries that token.
   */
  const _rowOf = (token) => {
    const stored = /** @type {{id: string, user_id: string, kind: string, expires_at: string,
      last_seen_at: string | null, revoked_at: string | null} | undefined} */
      (database.prepare(SELECT_SESSION_BY_TOKEN).get(_hashOf(token)));

    if (stored === undefined) return null;

    return {
      id: stored.id,
      userId: stored.user_id,
      kind: stored.kind,
      expiresAt: clock.toMs(stored.expires_at),
      lastSeenAt: _instantOf(stored.last_seen_at),
      revokedAt: _instantOf(stored.revoked_at),
    };
  };

  /**
   * Opens a session for one account.
   *
   * @param {{userId: string, kind: string, at: number, userAgent?: string | null}} input
   *   Owner, kind, the instant and the user agent to record.
   * @returns {{token: string, sessionId: string, expiresAt: string}} What the
   *   caller has to hand to the person.
   */
  const start = ({userId, kind, at, userAgent = null}) => {
    const expiresAt = rules.expiryOf({kind, at});
    if (expiresAt === null) throw new Error(`unknown session kind: ${kind}`);

    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const sessionId = randomBytes(SESSION_ID_BYTES).toString('base64url');
    const isoExpiresAt = clock.toIso(expiresAt);

    database.prepare(INSERT_SESSION).run(sessionId, _hashOf(token), userId, clock.toIso(at),
      isoExpiresAt, kind, clock.toIso(at), userAgent);

    return {token, sessionId, expiresAt: isoExpiresAt};
  };

  /**
   * Counts the call as activity and says who is behind the token.
   *
   * @param {{id: string, userId: string, kind: string}} row The session found.
   * @param {number} at The instant.
   * @returns {{sessionId: string, userId: string, kind: string}} The owner.
   */
  const _touchAndAnswer = (row, at) => {
    database.prepare(TOUCH_SESSION).run(clock.toIso(at), row.id);

    return {sessionId: row.id, userId: row.userId, kind: row.kind};
  };

  /**
   * Tells who is behind a token, and counts the call as activity.
   *
   * @param {{token: string, at: number}} input Token and the instant.
   * @returns {{sessionId: string, userId: string, kind: string} | null} The
   *   owner, or `null` when the session is not there, was revoked or has died.
   */
  const identify = ({token, at}) => {
    const row = _isToken(token) ? _rowOf(token) : null;

    // The narrowing travels in the same expression: `rules.isUsable` cannot tell
    // the compiler that the row is there.
    return row !== null && rules.isUsable({row, at}) ? _touchAndAnswer(row, at) : null;
  };

  /**
   * Closes one session now.
   *
   * @param {{token: string, at: number}} input Token and the instant.
   * @returns {boolean} True when there was a session to close.
   */
  const revoke = ({token, at}) => _isToken(token)
    && changesOf(database.prepare(REVOKE_SESSION).run(clock.toIso(at), _hashOf(token))) > 0;

  /**
   * Closes every session of one account, which is what a password change does.
   *
   * @param {{userId: string, at: number}} input Owner and the instant.
   * @returns {number} How many sessions were closed.
   */
  const revokeAllFor = ({userId, at}) => changesOf(
    database.prepare(REVOKE_ALL_FOR_USER).run(clock.toIso(at), userId),
  );

  /**
   * Deletes the rows that cannot be used any more.
   *
   * @param {{at: number}} input The instant.
   * @returns {number} How many rows went away.
   */
  const purgeExpired = ({at}) => changesOf(database.prepare(DELETE_EXPIRED).run(clock.toIso(at)));

  return Object.freeze({
    start, identify, revoke, revokeAllFor, purgeExpired, kinds: rules.kinds,
  });
};

/**
 * @typedef {object} SessionsShape
 * @property {(input: {userId: string, kind: string, at: number,
 *   userAgent?: string | null}) => {token: string, sessionId: string,
 *   expiresAt: string}} start
 * @property {(input: {token: string, at: number})
 *   => {sessionId: string, userId: string, kind: string} | null} identify
 * @property {(input: {token: string, at: number}) => boolean} revoke
 * @property {(input: {userId: string, at: number}) => number} revokeAllFor
 * @property {(input: {at: number}) => number} purgeExpired
 * @property {Readonly<{WEB: string, COUNTER: string}>} kinds
 */

export {Sessions};