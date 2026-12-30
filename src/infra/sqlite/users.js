/**
 * The account table: reads and the few writes the application needs.
 *
 * Rows come out in one shape, with the same names in every method, so a caller
 * never has to know whether the column is `password_hash` or `passwordHash`.
 *
 * A write that cannot happen answers with a value the caller can read — `null`
 * for a taken email, `false` for a row that is not there — instead of throwing a
 * database error at the edge of a form.
 */

/** The columns of an account, as the module hands them out. */
const SELECT_USER = `
  SELECT id, email, password_hash, google_sub, first_name, last_name, dni_encrypted, dni_masked,
         adult_confirmed_at, created_at, updated_at
  FROM users
`;
const SELECT_BY_EMAIL = `${SELECT_USER} WHERE email = ?`;
const SELECT_BY_ID = `${SELECT_USER} WHERE id = ?`;
const INSERT_USER = `
  INSERT INTO users (id, email, password_hash, google_sub, first_name, last_name, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`;
const INSERT_ROLE = 'INSERT INTO user_roles (user_id, role) VALUES (?, ?)';
const SELECT_ROLES = 'SELECT role FROM user_roles WHERE user_id = ? ORDER BY role';
const UPDATE_DNI = 'UPDATE users SET dni_encrypted = ?, dni_masked = ?, updated_at = ? WHERE id = ?';
const UPDATE_PASSWORD = 'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?';
const UPDATE_GOOGLE = 'UPDATE users SET google_sub = ?, updated_at = ? WHERE id = ?';

/** Role every account starts with. */
const PLAYER = 'player';

/**
 * @typedef {object} Account
 * @property {string} id Row identifier.
 * @property {string} email Address, as stored.
 * @property {string | null} passwordHash Stored hash, or `null` for OAuth only.
 * @property {string | null} googleSub Identifier in Google, or `null` while the
 *   account has no Google behind it.
 * @property {string | null} firstName Name, if the person wrote it.
 * @property {string | null} lastName Surname, if the person wrote it.
 * @property {Buffer | null} dniEncrypted Identifier, encrypted (SEC-13).
 * @property {string | null} dniMasked `***678Z`.
 * @property {string | null} adultConfirmedAt When the person said they are an adult.
 * @property {string} createdAt When the account was created.
 * @property {string | null} updatedAt Last change.
 */

/**
 * @typedef {object} NewAccount
 * @property {string} email Address.
 * @property {string | null} passwordHash Hash of the password, or `null` when the
 *   account arrives with Google.
 * @property {string | null} firstName Name, when there is one.
 * @property {string} createdAt Instant of the sign up.
 * @property {string | null} [googleSub] Identifier in Google, when there is one.
 * @property {string} [id] Identifier, drawn here when it is not given.
 */

/**
 * Builds the users module.
 *
 * @param {{database: import('./database.js').DatabaseShape, newId: () => string}} config
 *   Open database and the generator of identifiers, injected so a test can make
 *   them predictable.
 * @returns {{create: (input: NewAccount) => string | null,
 *   findByEmail: (email: string) => Account | null,
 *   findById: (id: string) => Account | null,
 *   rolesOf: (userId: string) => string[],
 *   setDni: (input: {userId: string, encrypted: Buffer, masked: string,
 *     updatedAt: string}) => boolean,
 *   setPasswordHash: (input: {userId: string, passwordHash: string,
 *     updatedAt: string}) => boolean,
 *   setGoogleSub: (input: {userId: string, googleSub: string,
 *     updatedAt: string}) => boolean}} Frozen module.
 */
const Users = (config) => {
  if (config === undefined || config.database === undefined || config.newId === undefined) {
    throw new Error('Users needs the database and the identifier generator');
  }

  const {database, newId} = config;

  /**
   * Turns one row into the shape the module hands out.
   *
   * @param {object} row Row as the database returns it.
   * @returns {Account} Account.
   */
  const _toAccount = (row) => {
    const stored = /** @type {{id: string, email: string, password_hash: string | null,
      google_sub: string | null, first_name: string | null, last_name: string | null,
      dni_encrypted: Uint8Array | null, dni_masked: string | null,
      adult_confirmed_at: string | null, created_at: string,
      updated_at: string | null}} */ (row);

    return {
      id: stored.id,
      email: stored.email,
      passwordHash: stored.password_hash,
      googleSub: stored.google_sub,
      firstName: stored.first_name,
      lastName: stored.last_name,
      // `node:sqlite` hands a BLOB back as a Uint8Array; the cipher wants a
      // Buffer, and normalising here keeps that detail out of every caller.
      dniEncrypted: stored.dni_encrypted === null ? null : Buffer.from(stored.dni_encrypted),
      dniMasked: stored.dni_masked,
      adultConfirmedAt: stored.adult_confirmed_at,
      createdAt: stored.created_at,
      updatedAt: stored.updated_at,
    };
  };

  /**
   * Reads the account behind an email, whatever its capitals.
   *
   * @param {string} email Address.
   * @returns {Account | null} The account, or `null`.
   */
  const findByEmail = (email) => {
    const row = database.prepare(SELECT_BY_EMAIL).get(email);

    return row === undefined ? null : _toAccount(row);
  };

  /**
   * Reads one account.
   *
   * @param {string} id Account identifier.
   * @returns {Account | null} The account, or `null`.
   */
  const findById = (id) => {
    const row = database.prepare(SELECT_BY_ID).get(id);

    return row === undefined ? null : _toAccount(row);
  };

  /**
   * Creates an account with the player role.
   *
   * @param {NewAccount} input What the sign up form produced.
   * @returns {string | null} The new identifier, or `null` when the email was
   *   already taken.
   */
  const create = ({email, passwordHash, googleSub, firstName, createdAt, id}) => {
    if (findByEmail(email) !== null) return null;

    const identifier = id ?? newId();

    const result = /** @type {{changes: number}} */ (database.prepare(INSERT_USER).run(
      identifier, email, passwordHash, googleSub ?? null, firstName, null, createdAt,
    ));

    if (result.changes === 0) return null;

    database.prepare(INSERT_ROLE).run(identifier, PLAYER);

    return identifier;
  };

  /**
   * Reads the roles of one account, in a stable order.
   *
   * @param {string} userId Account identifier.
   * @returns {string[]} Its roles.
   */
  const rolesOf = (userId) => /** @type {string[]} */ (database.prepare(SELECT_ROLES)
    .all(userId).map((row) => /** @type {{role: string}} */ (row).role));

  /**
   * Saves the identifier of an account: encrypted bytes and the mask beside it.
   *
   * @param {{userId: string, encrypted: Buffer, masked: string, updatedAt: string}} input
   *   Account, the encrypted bytes, the mask and the instant.
   * @returns {boolean} True when there was an account to update.
   */
  const setDni = ({userId, encrypted, masked, updatedAt}) => {
    const result = /** @type {{changes: number}} */ (
      database.prepare(UPDATE_DNI).run(encrypted, masked, updatedAt, userId));

    return result.changes > 0;
  };

  /**
   * Rewrites the stored hash, for when its work factors have moved on.
   *
   * @param {{userId: string, passwordHash: string, updatedAt: string}} input
   *   Account, the new hash and the instant.
   * @returns {boolean} True when there was an account to update.
   */
  const setPasswordHash = ({userId, passwordHash, updatedAt}) => {
    const result = /** @type {{changes: number}} */ (
      database.prepare(UPDATE_PASSWORD).run(passwordHash, updatedAt, userId));

    return result.changes > 0;
  };

  /**
   * Saves the identifier of an account in Google, which links it to that
   * account for the next time (RF-102).
   *
   * @param {{userId: string, googleSub: string, updatedAt: string}} input Account,
   *   its identifier in Google and the instant.
   * @returns {boolean} True when there was an account to update.
   */
  const setGoogleSub = ({userId, googleSub, updatedAt}) => {
    const result = /** @type {{changes: number}} */ (
      database.prepare(UPDATE_GOOGLE).run(googleSub, updatedAt, userId));

    return result.changes > 0;
  };

  return Object.freeze({
    create, findByEmail, findById, rolesOf, setDni, setPasswordHash, setGoogleSub,
  });
};

/**
 * @typedef {object} UsersShape
 * @property {(input: NewAccount) => string | null} create
 * @property {(email: string) => Account | null} findByEmail
 * @property {(id: string) => Account | null} findById
 * @property {(userId: string) => string[]} rolesOf
 * @property {(input: {userId: string, encrypted: Buffer, masked: string,
 *   updatedAt: string}) => boolean} setDni
 * @property {(input: {userId: string, passwordHash: string,
 *   updatedAt: string}) => boolean} setPasswordHash
 * @property {(input: {userId: string, googleSub: string,
 *   updatedAt: string}) => boolean} setGoogleSub
 */

export {Users};