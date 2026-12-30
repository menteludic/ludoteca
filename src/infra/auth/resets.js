/**
 * Password reset tokens: drawn here, stored hashed, spent once (P15, SEC-05).
 *
 * The person receives a token in a letter; the database keeps its SHA-256. A
 * copy of the database is not a set of links that work. The rules — half an hour,
 * one use, three asks an hour — live in `domain/reset-rules.js`; this module is
 * the table and nothing else.
 *
 * The instant always arrives as a parameter, so a test drives the clock.
 */

/** The statements, named once so the code reads as what it does. */
const INSERT_TOKEN = `
  INSERT INTO email_tokens (id, user_id, token_hash, purpose, expires_at, created_at)
  VALUES (?, ?, ?, 'reset', ?, ?)
`;
const SELECT_BY_HASH = `
  SELECT id, user_id, created_at, expires_at, used_at
  FROM email_tokens WHERE token_hash = ?
`;
const COUNT_SINCE = `
  SELECT COUNT(*) AS n FROM email_tokens
  WHERE user_id = ? AND purpose = 'reset' AND created_at >= ?
`;
const SPEND_TOKEN = 'UPDATE email_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL';
const SPEND_ALL_FOR_USER = `
  UPDATE email_tokens SET used_at = ?
  WHERE user_id = ? AND purpose = 'reset' AND used_at IS NULL
`;
const DELETE_EXPIRED = 'DELETE FROM email_tokens WHERE expires_at <= ?';

/** 256 bits of entropy for the token (SEC-05). */
const TOKEN_BYTES = 32;
/** Identifier of the row, so the token is never the primary key. */
const ROW_ID_BYTES = 16;
/** Purpose a token carries in the table. */
const PURPOSE = 'reset';

/** The dependencies the repository needs. */
const NEEDED = ['database', 'crypto'];

/**
 * @typedef {{id: string, user_id: string, created_at: string, expires_at: string,
 *   used_at: string | null}} Row
 */

/**
 * @typedef {object} ResetsConfig
 * @property {import('../../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../sqlite/database.js').DatabaseShape} database Open database.
 * @property {{randomBytes: Function, createHash: Function}} crypto Hashing and
 *   randomness, injected.
 */

/**
 * Builds the repository of reset tokens.
 *
 * @param {ResetsConfig} config Dependencies, all of them injected.
 * @returns {ResetsShape} Frozen module.
 */
const Resets = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Resets needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Resets', NEEDED, config ?? {});
  const {database, crypto} = deps;

  /**
   * Reads how many rows a write touched.
   *
   * @param {*} result What the statement answered.
   * @returns {number} The count, as a number.
   */
  const _changesOf = (result) => Number(result?.changes ?? 0);

  /**
   * Turns a stored row into the shape the rules read.
   *
   * @param {Row} row Row as the driver hands it in.
   * @returns {import('../../domain/reset-rules.js').ResetRow} The same row, in camelCase.
   */
  const _toResetRow = (row) => ({
    id: row.id,
    userId: row.user_id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at ?? null,
  });

  /**
   * Hashes a token the way it is stored.
   *
   * @param {string} token Token in clear.
   * @returns {Buffer} Its SHA-256.
   */
  const hashOf = (token) => crypto.createHash('sha256').update(token).digest();

  /**
   * Draws a token nobody can guess, and the row identifier beside it.
   *
   * @returns {{token: string, tokenHash: Buffer, id: string}} What to send and
   *   what to store.
   */
  const draw = () => {
    const token = crypto.randomBytes(TOKEN_BYTES).toString('base64url');

    return {
      token,
      tokenHash: hashOf(token),
      id: crypto.randomBytes(ROW_ID_BYTES).toString('hex'),
    };
  };

  /**
   * Stores a token for an account.
   *
   * @param {{userId: string, tokenHash: Buffer, id: string, createdAt: string,
   *   expiresAt: string}} row What to write.
   * @returns {boolean} True when the row was written.
   */
  const create = (row) => _changesOf(database.prepare(INSERT_TOKEN).run(
    row.id, row.userId, row.tokenHash, row.expiresAt, row.createdAt,
  )) === 1;

  /**
   * Reads the row of a token.
   *
   * @param {Buffer} tokenHash Hash of the token the person brought.
   * @returns {import('../../domain/reset-rules.js').ResetRow | null} The row, or `null`.
   */
  const findByHash = (tokenHash) => {
    const row = database.prepare(SELECT_BY_HASH).get(tokenHash);

    return row === undefined ? null : _toResetRow(row);
  };

  /**
   * Counts the tokens an account asked for since an instant.
   *
   * @param {string} userId Account.
   * @param {string} since First instant of the window, ISO.
   * @returns {number} How many.
   */
  const countSince = (userId, since) => {
    const row = database.prepare(COUNT_SINCE).get(userId, since);

    return Number(row?.n ?? 0);
  };

  /**
   * Spends one token, so a second use finds nothing.
   *
   * @param {string} id Row identifier.
   * @param {string} at Instant of the use, ISO.
   * @returns {boolean} True when this call was the one that spent it.
   */
  const spend = (id, at) => _changesOf(database.prepare(SPEND_TOKEN).run(at, id)) === 1;

  /**
   * Spends every token of an account, after the password changed.
   *
   * @param {string} userId Account.
   * @param {string} at Instant of the change, ISO.
   * @returns {number} How many tokens were closed.
   */
  const spendAll = (userId, at) => _changesOf(database.prepare(SPEND_ALL_FOR_USER).run(at, userId));

  /**
   * Removes the tokens that have already expired.
   *
   * @param {string} at Instant of the cleanup, ISO.
   * @returns {number} How many were removed.
   */
  const deleteExpired = (at) => _changesOf(database.prepare(DELETE_EXPIRED).run(at));

  return Object.freeze({
    draw, create, findByHash, countSince, spend, spendAll, deleteExpired, hashOf, purpose: PURPOSE,
  });
};

/**
 * @typedef {object} ResetsShape
 * @property {() => {token: string, tokenHash: Buffer, id: string}} draw
 * @property {(row: {userId: string, tokenHash: Buffer, id: string, createdAt: string,
 *   expiresAt: string}) => boolean} create
 * @property {(tokenHash: Buffer) => import('../../domain/reset-rules.js').ResetRow | null}
 *   findByHash
 * @property {(userId: string, since: string) => number} countSince
 * @property {(id: string, at: string) => boolean} spend
 * @property {(userId: string, at: string) => number} spendAll
 * @property {(at: string) => number} deleteExpired
 * @property {(token: string) => Buffer} hashOf
 * @property {string} purpose
 */

export {Resets};