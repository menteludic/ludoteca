/**
 * The profile: the identifier of an account, how it is kept and who reads it
 * (RF-106, RF-107, RN-19).
 *
 * The identifier is never stored in clear: the encrypted bytes and the mask are
 * written together, and only the owner or an application administrator reads it
 * whole. The rest of the world reads `***678Z`.
 *
 * The two questions of the document are a table here: `mayReadWhole` is the
 * owner, or an application administrator.
 */

import * as R from 'ramda';

/**
 * Says which dependencies did not arrive. An empty object would answer nothing:
 * the names come from this list, which is the contract of the factory.
 *
 * @param {Record<string, *>} deps What the caller handed in.
 * @returns {string[]} The names that are missing.
 */
const missingIn = (deps) => R.filter((needed) => deps[needed] === undefined, [
  'users',
  'dni',
  'cipher',
  'result',
  'clock',
]);

/** Role that reads every profile whole (RN-19). */
const APP_ADMIN = 'app_admin';

/** @typedef {import('../infra/sqlite/users.js').Account} Account */

/**
 * @typedef {object} ProfileConfig
 * @property {import('../infra/sqlite/users.js').UsersShape} users Account repository.
 * @property {import('../domain/dni.js').DniShape} dni Shape, checksum and mask.
 * @property {import('../infra/crypto/dni-cipher.js').DniCipherShape} cipher Encryption
 *   at rest of the identifier.
 * @property {import('../domain/result.js').ResultShape} result Builders of `{ok}` and
 *   `{fail}`.
 * @property {{toIso: (ms: number) => string}} clock Writes instants.
 */

/**
 * @typedef {object} ProfileInput
 * @property {string} userId Account being read or written.
 * @property {string | null} [viewerId] Who is asking.
 * @property {*} [dni] Identifier as typed.
 * @property {number} [at] Instant of the operation.
 */

/**
 * Builds the profile cases.
 *
 * @param {ProfileConfig} config Dependencies, all of them injected.
 * @returns {ProfileShape} Frozen module.
 */
const Profile = (config) => {
  const {users, dni, cipher, result, clock} = config ?? {};

  const missing = missingIn(config ?? {});
  if (missing.length > 0) throw new Error(`Profile needs ${missing.join(', ')}`);

  /**
   * Builds a successful outcome.
   *
   * @type {(value: *) => Outcome}
   */
  const ok = (value) => result.ok(value);

  /**
   * Builds a failed outcome with a stable code.
   *
   * @type {(code: string, params?: object) => Outcome}
   */
  const fail = (code, params) => result.fail(code, params);

  /**
   * Encrypts the identifier and keeps its mask beside it.
   *
   * @param {ProfileInput} input Account, identifier as typed and the instant.
   * @returns {{masked: string, updated: boolean}} What was written.
   */
  const saveIdentifier = (input) => {
    const identifier = /** @type {string} */ (dni.normalise(input.dni));
    const masked = dni.mask(identifier);

    return {
      masked,
      updated: users.setDni({
        userId: input.userId,
        encrypted: cipher.encrypt(identifier),
        masked,
        updatedAt: clock.toIso(/** @type {number} */ (input.at)),
      }),
    };
  };

  /**
   * Saves the identifier of an account.
   *
   * @type {(input: ProfileInput) => Outcome}
   */
  /**
   * Tells whether the identifier was written.
   *
   * @param {{masked: string, updated: boolean}} saved What the write produced.
   * @returns {boolean} True when there was an account to update.
   */
  const wasSaved = (saved) => saved.updated;

  const updateProfile = R.cond([
    [
      (/** @type {ProfileInput} */ input) => !dni.isValid(input.dni),
      R.always(fail('VALIDATION', {field: 'dni'})),
    ],
    [
      R.T,
      (/** @type {ProfileInput} */ input) => R.ifElse(
        wasSaved,
        (saved) => ok({masked: saved.masked}),
        R.always(fail('NOT_FOUND')),
      )(saveIdentifier(input)),
    ],
  ]);

  /**
   * Tells whether the person asking is the owner of the profile.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @returns {boolean} True when it is their own.
   */
  const isOwner = (input) => input.viewerId === input.userId;

  /**
   * Tells whether the person asking is an application administrator.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @returns {boolean} True when they hold the role.
   */
  const isAppAdmin = (input) => input.viewerId !== null
    && input.viewerId !== undefined
    && users.rolesOf(input.viewerId).includes(APP_ADMIN);

  /** Tells whether the person looking may read the identifier whole (RN-19). */
  const mayReadWhole = R.either(isOwner, isAppAdmin);

  /**
   * Reads the identifier the viewer is allowed to see.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @param {Account} account The account being read.
   * @returns {string | null} The identifier whole, its mask, or `null`.
   */
  const identifierOf = (input, account) => R.cond([
    [() => !mayReadWhole(input) || account.dniEncrypted === null, R.always(account.dniMasked)],
    [R.T, () => cipher.decrypt(account.dniEncrypted) ?? account.dniMasked],
  ])();

  /**
   * Builds the shape the interface reads of one account.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @param {Account} account The account being read.
   * @returns {{id: string, email: string, firstName: string | null,
   *   dni: string | null, adultConfirmedAt: string | null}} The profile.
   */
  const profileOf = (input, account) => ({
    id: account.id,
    email: account.email,
    firstName: account.firstName,
    dni: identifierOf(input, account),
    adultConfirmedAt: account.adultConfirmedAt,
  });

  /**
   * Reads a profile with the identifier the viewer is allowed to see.
   *
   * @type {(input: ProfileInput) => Outcome}
   */
  const profile = (input) => {
    const account = users.findById(input.userId);

    return account === null ? fail('NOT_FOUND') : ok(profileOf(input, account));
  };

  return Object.freeze({updateProfile, profile});
};

/** The outcome every case of use answers.
 *
 * @typedef {import('../domain/result.js').Outcome} Outcome
 */

/**
 * @typedef {object} ProfileShape
 * @property {(input: ProfileInput) => Outcome} updateProfile
 * @property {(input: ProfileInput) => Outcome} profile
 */

export {Profile};