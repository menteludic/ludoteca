/**
 * Asking for a new password and spending the link that arrives (P15, SEC-05).
 *
 * Two questions keep this honest:
 *
 * - The answer is the same whether the address is registered or not, so the form
 *   is not a way of asking "does Ana have an account here?".
 * - The token is spent before the password is written, so two clicks on the same
 *   link cannot both succeed and the second one finds nothing to use.
 *
 * The letter leaves through a `mail` port: the bounce and the template are a
 * matter of the edge, and the test reads what would have been sent.
 */

import * as R from 'ramda';

/** The dependencies every case of use needs. */
const NEEDED = ['resets', 'rules', 'users', 'passwords', 'mail', 'letter', 'result', 'clock',
  'utilities'];

/**
 * @typedef {object} RecoveryConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../infra/auth/resets.js').ResetsShape} resets Reset tokens.
 * @property {import('../domain/reset-rules.js').ResetRulesShape} rules Life, use and limit.
 * @property {import('../infra/sqlite/users.js').UsersShape} users Account repository.
 * @property {import('../infra/auth/passwords.js').PasswordsShape} passwords Password hash
 *   and policy.
 * @property {{send: (letter: {to: string, subject: string, text: string}) => *}} mail
 *   Where the letter goes.
 * @property {import('./reset-letter.js').ResetLetterShape} letter Subject, body and
 *   the address the link points at.
 * @property {import('../domain/result.js').ResultShape} result Builders of `{ok}` and
 *   `{fail}`.
 * @property {{toIso: (ms: number) => string, toMs: (value: *) => number}} clock Instants.
 * @property {import('../domain/utilities.js').UtilitiesShape} utilities Predicates.
 */

/**
 * @typedef {object} Account
 * @property {string} id Account identifier.
 * @property {string} email Where the letter goes.
 */

/**
 * @typedef {object} Ask
 * @property {Account} account Account asking.
 * @property {number} at Instant of the ask, in milliseconds.
 */

/**
 * @typedef {object} Write
 * @property {import('../domain/reset-rules.js').ResetRow} row Token row that was spent.
 * @property {*} password New password as typed.
 * @property {number} at Instant of the change, in milliseconds.
 */

/**
 * @typedef {object} RecoveryInput
 * @property {*} [email] Address as typed.
 * @property {*} [token] Token the link carried.
 * @property {*} [password] New password as typed.
 * @property {number} at Instant of the operation.
 */

/**
 * Builds the recovery cases.
 *
 * @param {RecoveryConfig} config Dependencies, all of them injected.
 * @returns {RecoveryShape} Frozen module.
 */
const Recovery = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Recovery needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Recovery', NEEDED, config ?? {});
  const {resets, rules, users, passwords, mail, letter, result, clock, utilities} = deps;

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
   * Reads the address as typed, normalised.
   *
   * @param {RecoveryInput} input What the form sent.
   * @returns {string | null} The address, or `null` when it is not one.
   */
  const _emailOf = (input) => (utilities.isString(input.email)
    ? /** @type {string} */ (input.email).trim().toLowerCase()
    : null);

  /**
   * Reads whether the account may still ask inside the hour.
   *
   * @param {string} userId Account asking.
   * @param {number} at Instant of the ask, in milliseconds.
   * @returns {boolean} True when the limit leaves room.
   */
  const _mayAskNow = (userId, at) => rules.isWithinLimit({
    recent: resets.countSince(userId, rules.windowStartOf(at)),
  });

  // Draws a token and stores its hash, for an account that may still ask.
  const _drawAndStore = (/** @type {string} */ userId, /** @type {number} */ at) => {
    const drawn = resets.draw();
    const createdAt = clock.toIso(at);

    resets.create({
      ...drawn, userId, createdAt, expiresAt: rules.expiryOf(createdAt),
    });

    return drawn.token;
  };

  /**
   * Draws a token and stores its hash, or answers nothing when the limit is full.
   *
   * @param {string} userId Account asking.
   * @param {number} at Instant of the ask, in milliseconds.
   * @returns {string | null} The token in clear, or `null`.
   */
  const _issueToken = (userId, at) => (_mayAskNow(userId, at)
    ? _drawAndStore(userId, at)
    : null);

  // Tells whether a token was drawn.
  const _wasDrawn = (/** @type {string | null} */ token) => token !== null;

  // Builds the step that sends the letter to one address, and answers the token
  // it was given, so it can sit in the middle of a chain.
  const _sendLetterFor = (/** @type {string} */ email) => (/** @type {string} */ token) => {
    mail.send({to: email, ...letter.of(token)});

    return token;
  };

  /**
   * Sends the link to one account, if the account exists and may ask.
   *
   * @param {Ask} input Account and instant.
   * @returns {string | null} The token that was drawn, or `null`.
   */
  const _sendToKnownAccount = (input) => R.ifElse(
    _wasDrawn,
    _sendLetterFor(input.account.email),
    R.identity,
  )(_issueToken(input.account.id, input.at));

  // Tells whether the address has an account behind it.
  const _hasAccount = (/** @type {{account: Account | null}} */ {account}) => account !== null;

  // Asks the account for a link, and answers what it was given.
  const _askKnownAccount = (/** @type {{account: Account | null, at: number}} */ input) => {
    _sendToKnownAccount({account: /** @type {Account} */ (input.account), at: input.at});

    return input;
  };

  /**
   * Asks for a new password. The answer never says whether the address exists.
   *
   * @type {(input: RecoveryInput) => Outcome}
   */
  const requestReset = (input) => {
    const email = _emailOf(input);
    const account = email === null ? null : users.findByEmail(email);

    R.when(_hasAccount, _askKnownAccount)({account, at: input.at});

    return _ok({sent: true});
  };

  /**
   * Reads the token row the letter carried.
   *
   * @param {RecoveryInput} input Token as typed.
   * @returns {import('../domain/reset-rules.js').ResetRow | null} The row, or `null`.
   */
  const _rowOf = (input) => (utilities.isString(input.token)
    ? resets.findByHash(resets.hashOf(/** @type {string} */ (input.token)))
    : null);

  /**
   * Tells whether the new password is one RF-101 allows.
   *
   * @param {RecoveryInput} input What the form sent.
   * @returns {boolean} True when it is too short.
   */
  const _hasWeakPassword = (input) => passwords.validateLength(input.password) !== null;

  /**
   * Writes the new password and closes every open token of the account.
   *
   * @param {Write} input Row that was spent and the new password.
   * @returns {Outcome} What the account asks for.
   */
  const _writePassword = (input) => {
    users.setPasswordHash({
      userId: input.row.userId,
      passwordHash: passwords.hash(/** @type {string} */ (input.password)),
      updatedAt: clock.toIso(input.at),
    });
    resets.spendAll(input.row.userId, clock.toIso(input.at));

    return _ok({userId: input.row.userId});
  };

  // Answers a token that cannot be used: not there, used, or already expired.
  const _refuseTheToken = () => _fail('RESET_TOKEN_INVALID');

  /**
   * Spends the token and changes the password. The token is spent before the
   * password is written, so two clicks on the same link cannot both succeed and
   * the second one finds nothing to spend.
   *
   * @param {RecoveryInput} input Token and the new password.
   * @returns {Outcome} The account, or the refusal.
   */
  const _spendAndWrite = (input) => {
    const row = _rowOf(input);

    if (row === null || !rules.isUsable({row, at: input.at})) return _refuseTheToken();

    return resets.spend(row.id, clock.toIso(input.at))
      ? _writePassword({row, password: input.password, at: input.at})
      : _refuseTheToken();
  };

  /**
   * Answers a password the policy does not allow.
   *
   * @returns {Outcome} The refusal, naming the field.
   */
  const _refusePassword = () => _fail('VALIDATION', {field: 'password'});

  /**
   * Changes the password with the link the person brought.
   *
   * @type {(input: RecoveryInput) => Outcome}
   */
  const resetPassword = R.cond([
    [_hasWeakPassword, _refusePassword],
    [R.T, _spendAndWrite],
  ]);

  return Object.freeze({requestReset, resetPassword});
};

/** The outcome every case of use answers.
 *
 * @typedef {import('../domain/result.js').Outcome} Outcome
 */

/**
 * @typedef {object} RecoveryShape
 * @property {(input: RecoveryInput) => Outcome} requestReset
 * @property {(input: RecoveryInput) => Outcome} resetPassword
 */

export {Recovery};