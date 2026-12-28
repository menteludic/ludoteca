/**
 * The profile: the identifier of an account, how it is kept and who reads it
 * (RF-106, RF-107, RN-19).
 *
 * The identifier is never stored in clear: the encrypted bytes and the mask are
 * written together, and only the owner or an application administrator reads it
 * whole. The rest of the world reads `***678Z`.
 *
 * Every step has a name and its own line. The three questions of the document
 * read as themselves: is the identifier one, may the viewer read it whole, did
 * the write find an account.
 */

import * as R from 'ramda';

/** The dependencies every case of use needs. */
const NEEDED = ['users', 'dni', 'cipher', 'result', 'clock'];

/** Role that reads every profile whole (RN-19). */
const APP_ADMIN = 'app_admin';

/** @typedef {import('../infra/sqlite/users.js').Account} Account */

/**
 * @typedef {object} ProfileConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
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
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Profile needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Profile', NEEDED, config ?? {});
  const {users, dni, cipher, result, clock} = deps;

  /**
   * Builds a successful outcome.
   *
   * @type {(value: *) => Outcome}
   */
  const _ok = (value) => result.ok(value);

  /**
   * Builds a failed outcome with a stable code.
   *
   * @type {(code: string, params?: object) => Outcome}
   */
  const _fail = (code, params) => result.fail(code, params);

  /**
   * Tells whether the identifier as typed has a valid letter.
   *
   * @param {ProfileInput} input The form.
   * @returns {boolean} True when it is not an identifier.
   */
  const _isNotIdentifier = (input) => !dni.isValid(input.dni);

  /**
   * Encrypts the identifier and keeps its mask beside it.
   *
   * @param {ProfileInput} input Account, identifier as typed and the instant.
   * @returns {{masked: string, updated: boolean}} What was written.
   */
  const _saveIdentifier = (input) => {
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
   * Tells whether the identifier was written.
   *
   * @param {{masked: string, updated: boolean}} saved What the write produced.
   * @returns {boolean} True when there was an account to update.
   */
  const _wasSaved = (saved) => saved.updated;

  /**
   * Answers the mask of a write that found its account.
   *
   * @param {{masked: string, updated: boolean}} saved What the write produced.
   * @returns {Outcome} The mask.
   */
  const _answerMask = (saved) => _ok({masked: saved.masked});

  /**
   * Answers the refusal of a write with no account behind it.
   *
   * @returns {Outcome} The refusal.
   */
  const _accountNotFound = () => _fail('NOT_FOUND');

  /**
   * Saves the identifier of an account.
   *
   * @param {ProfileInput} input Account and identifier as typed.
   * @returns {Outcome} The mask, or the refusal.
   */
  const _storeIdentifier = (input) => {
    const saved = _saveIdentifier(input);

    return _wasSaved(saved) ? _answerMask(saved) : _accountNotFound();
  };

  /**
   * Saves the identifier of an account.
   *
   * @type {(input: ProfileInput) => Outcome}
   */
  const updateProfile = R.cond([
    [_isNotIdentifier, R.always(_fail('VALIDATION', {field: 'dni'}))],
    [R.T, _storeIdentifier],
  ]);

  /**
   * Tells whether the person asking is the owner of the profile.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @returns {boolean} True when it is their own.
   */
  const _isOwner = (input) => input.viewerId === input.userId;

  /**
   * Tells whether the person asking is an application administrator.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @returns {boolean} True when they hold the role.
   */
  const _isAppAdmin = (input) => input.viewerId !== null
    && input.viewerId !== undefined
    && users.rolesOf(input.viewerId).includes(APP_ADMIN);

  /**
   * Tells whether the person looking may read the identifier whole (RN-19).
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @returns {boolean} True when they may.
   */
  const _mayReadWhole = R.either(_isOwner, _isAppAdmin);

  /**
   * Tells whether the identifier of the account has to stay masked.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @param {Account} account The account being read.
   * @returns {boolean} True when the viewer sees the mask and nothing else.
   */
  const _mustHideIdentifier = (input, account) => !_mayReadWhole(input)
    || account.dniEncrypted === null;

  /**
   * Reads the identifier of an account whole.
   *
   * @param {Account} account The account being read.
   * @returns {string | null} The identifier, or its mask when decryption leaves nothing.
   */
  const _wholeIdentifierOf = (account) => cipher.decrypt(account.dniEncrypted)
    ?? account.dniMasked;

  /**
   * Reads the identifier the viewer is allowed to see.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @param {Account} account The account being read.
   * @returns {string | null} The identifier whole, its mask, or `null`.
   */
  const _identifierOf = (input, account) => (_mustHideIdentifier(input, account)
    ? account.dniMasked
    : _wholeIdentifierOf(account));

  /**
   * Builds the shape the interface reads of one account.
   *
   * @param {ProfileInput} input Whose profile, and who is asking.
   * @param {Account} account The account being read.
   * @returns {{id: string, email: string, firstName: string | null,
   *   dni: string | null, adultConfirmedAt: string | null}} The profile.
   */
  const _profileOf = (input, account) => ({
    id: account.id,
    email: account.email,
    firstName: account.firstName,
    dni: _identifierOf(input, account),
    adultConfirmedAt: account.adultConfirmedAt,
  });

  /**
   * Reads a profile with the identifier the viewer is allowed to see.
   *
   * @type {(input: ProfileInput) => Outcome}
   */
  const profile = (input) => {
    const account = users.findById(input.userId);

    return account === null ? _fail('NOT_FOUND') : _ok(_profileOf(input, account));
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