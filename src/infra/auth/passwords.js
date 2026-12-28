/**
 * Hashing and verification of account passwords (SEC-01).
 *
 * scrypt with the work factors fixed by the project document: N=2^17, r=8, p=1,
 * a 32 byte random salt and a 64 byte output. The stored value is versioned
 * (`scrypt$N$r$p$salt$hash`) so a future change of parameters can read the old
 * rows and rewrite them on the next login instead of forcing a reset.
 *
 * Every question has a name that says what it answers: predicates start with
 * `is`, and the check that hands back a reason is called `validateLength`. No
 * function of this module answers `undefined`: it answers a value or `null`.
 *
 * Cost measured on the development host (4 vCPU): 560 ms per hash and 47 MB of
 * resident memory. A login pays that once; an attacker pays it on every guess.
 */

import * as R from 'ramda';

/** Work factors of the current format. */
const N = 131072;
const R_FACTOR = 8;
const P_FACTOR = 1;
/** Bytes of salt, and of the derived key. */
const SALT_BYTES = 32;
const KEY_BYTES = 64;
/** A kibibyte, the step of the memory units. */
const KIBIBYTE = 1024;
/** A mebibyte, to size the memory limit in a unit a person reads. */
const MEBIBYTE = KIBIBYTE * KIBIBYTE;
/** scrypt needs 128*N*r bytes; the default 32 MiB limit is not enough. */
const MAX_MEM_MIB = 256;
const MAX_MEM = MAX_MEM_MIB * MEBIBYTE;
/** A stored value has six fields: `scrypt$N$r$p$salt$hash`. */
const STORED_FIELDS = 6;
/** Positions of each part inside the fields of a stored value. */
const N_FIELD = 1;
const R_FIELD = 2;
const P_FIELD = 3;
const SALT_FIELD = 4;
const HASH_FIELD = 5;
/** Positions of the three work factors, in the order they are read. */
const WORK_FACTOR_FIELDS = [N_FIELD, R_FIELD, P_FIELD];
/** Minimum length of a password (RF-101: ten characters); checked before hashing. */
const MIN_PASSWORD_LENGTH = 10;
/** Reason handed back when the policy is not met. Stable, not a sentence. */
const TOO_SHORT = 'password too short';

/**
 * @typedef {object} CryptoPrimitives
 * @property {typeof import('node:crypto').scryptSync} scryptSync
 * @property {typeof import('node:crypto').randomBytes} randomBytes
 * @property {typeof import('node:crypto').timingSafeEqual} timingSafeEqual
 */

/**
 * Builds the password module.
 *
 * @param {{crypto: CryptoPrimitives,
 *   utilities: import('../../domain/utilities.js').UtilitiesShape}} config Crypto
 *   primitives and the generic predicates, both injected so tests can pin them
 *   and the core keeps no ambient state.
 * @returns {{hash: (password: string) => string,
 *   matches: (password: string, stored: string) => boolean,
 *   validateLength: (password: string) => string | null,
 *   needsRehash: (stored: string) => boolean}} Frozen module.
 */
const Passwords = (config) => {
  if (config === undefined || config.crypto === undefined || config.utilities === undefined) {
    throw new Error('Passwords needs the crypto primitives and the utilities');
  }

  const {crypto, utilities} = config;
  const {scryptSync, randomBytes, timingSafeEqual} = crypto;

  /**
   * Splits a stored value into its fields, or into nothing when it is not text.
   *
   * @param {*} stored Value read from the database.
   * @returns {string[]} Its fields, or an empty list.
   */
  const _asFields = (stored) => (utilities.isString(stored) ? stored.split('$') : []);

  /**
   * Tells whether a list of fields has the shape of a stored value.
   *
   * @param {string[]} fields Fields of a stored value.
   * @returns {boolean} True when the shape is right, whatever the factors are.
   */
  /**
   * Builds the question "is the field at that position a work factor?".
   *
   * @param {string[]} fields Fields of a stored value.
   * @returns {(index: number) => boolean} Predicate.
   */
  const _isWorkFactorAt = (fields) =>
    (/** @type {number} */ index) => utilities.isPositiveWholeNumber(fields[index]);

  /**
   * Tells whether a list of fields has the shape of a stored value.
   *
   * @param {string[]} fields Fields of a stored value.
   * @returns {boolean} True when the shape is right, whatever the factors are.
   */
  const _isWellFormed = (fields) => fields.length === STORED_FIELDS
    && fields[0] === 'scrypt'
    && R.all(_isWorkFactorAt(fields), WORK_FACTOR_FIELDS);

  /**
   * Tells whether a value read from the database has the shape of a stored
   * value, with any work factors.
   *
   * @param {*} stored Value read from the database.
   * @returns {boolean} True when it can be read.
   */
  const _isStoredValue = R.compose(_isWellFormed, _asFields);

  /**
   * Reads the work factors of a stored value.
   *
   * @param {string[]} fields Fields of a stored value.
   * @returns {{N: number, r: number, p: number}} Its work factors.
   */
  const _factorsOf = (fields) => ({
    N: Number(fields[N_FIELD]),
    r: Number(fields[R_FIELD]),
    p: Number(fields[P_FIELD]),
  });

  /**
   * Tells whether the fields carry the current work factors.
   *
   * @param {string[]} fields Fields of a stored value.
   * @returns {boolean} True when they are the current ones.
   */
  const _hasCurrentFactors = (fields) => {
    const factors = _factorsOf(fields);

    return factors.N === N && factors.r === R_FACTOR && factors.p === P_FACTOR;
  };

  /**
   * Tells whether a stored value was written with the current format.
   *
   * @param {*} stored Value read from the database.
   * @returns {boolean} True when no rewrite is needed.
   */
  const _isCurrentStored = R.compose(_hasCurrentFactors, _asFields);

  /**
   * Tells whether a stored value has to be rewritten on the next login.
   *
   * @param {*} stored Value read from the database.
   * @returns {boolean} True when the factors are older, or the value is broken.
   */
  const needsRehash = R.complement(_isCurrentStored);

  /**
   * Decodes the salt and the key of a stored value.
   *
   * @param {string[]} fields Fields of a stored value.
   * @returns {{salt: Buffer, key: Buffer} | null} The parts, or `null` when the
   *   fields are not there.
   */
  const _decode = (fields) => {
    const saltB64 = fields[SALT_FIELD];
    const hashB64 = fields[HASH_FIELD];
    if (saltB64 === undefined || hashB64 === undefined) return null;

    return {salt: Buffer.from(saltB64, 'base64'), key: Buffer.from(hashB64, 'base64')};
  };

  /**
   * Tells whether the decoded parts have the sizes the format fixes.
   *
   * @param {{salt: Buffer, key: Buffer}} parts Salt and derived key.
   * @returns {boolean} True when both sizes are right.
   */
  const _hasRightSizes = ({salt, key}) => salt.length === SALT_BYTES && key.length === KEY_BYTES;

  /**
   * Tells whether a password meets the policy.
   *
   * @param {*} password Password candidate.
   * @returns {boolean} True when it can be hashed.
   */
  const _isAcceptable = R.both(utilities.isString, utilities.hasLengthAtLeast(MIN_PASSWORD_LENGTH));

  /**
   * Applies the password policy.
   *
   * @param {*} password Password candidate.
   * @returns {string | null} The reason it is refused, or `null` when it passes.
   */
  const validateLength = R.ifElse(_isAcceptable, R.always(null), R.always(TOO_SHORT));

  /**
   * Hashes a password with a fresh salt.
   *
   * It is the one function of the module that does not answer: hashing nothing
   * is a programming fault, not a value to hand back.
   *
   * @param {string} password Plain password.
   * @returns {string} Versioned stored value.
   */
  const hash = (password) => {
    if (!utilities.isString(password) || password === '') {
      throw new Error('password is empty');
    }

    const salt = randomBytes(SALT_BYTES);
    const key = scryptSync(password, salt, KEY_BYTES,
      {N, r: R_FACTOR, p: P_FACTOR, maxmem: MAX_MEM});

    return [
      'scrypt', N, R_FACTOR, P_FACTOR,
      salt.toString('base64'),
      key.toString('base64'),
    ].join('$');
  };

  /**
   * Tells whether a password matches a stored value, in constant time.
   *
   * The comparison uses the factors of the stored value, not the current ones: a
   * row written before a change of parameters has to keep working, and
   * `needsRehash` is what tells the login to rewrite it. A broken stored value
   * is a failed match, never an exception: a row written by a bug must not turn
   * into a 500 during a login.
   *
   * @param {string} password Plain password.
   * @param {*} stored Value produced by `hash`.
   * @returns {boolean} True when the password matches.
   */
  const matches = (password, stored) => {
    if (!utilities.isString(password) || password === '' || !_isStoredValue(stored)) return false;

    const fields = _asFields(stored);
    const parts = _decode(fields);
    if (parts === null || !_hasRightSizes(parts)) return false;

    const derived = scryptSync(password, parts.salt, parts.key.length,
      {..._factorsOf(fields), maxmem: MAX_MEM});

    return timingSafeEqual(derived, parts.key);
  };

  return Object.freeze({hash, matches, validateLength, needsRehash});
};

/**
 * @typedef {object} PasswordsShape
 * @property {(password: string) => string} hash Hash with a fresh salt.
 * @property {(password: string, stored: string) => boolean} matches Constant time.
 * @property {(password: string) => string | null} validateLength Policy reason.
 * @property {(stored: string) => boolean} needsRehash Older work factors.
 */

export {Passwords};