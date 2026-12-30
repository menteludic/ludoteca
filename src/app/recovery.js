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
const NEEDED = ['resets', 'rules', 'users', 'passwords', 'mail', 'messages', 'result', 'clock',
  'utilities', 'baseUrl'];

/** Path the letter links to. */
const RESET_PATH = '/reset';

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
 * @property {{mail: {reset: {subject: string, body: string}}}} messages Texts the
 *   person reads.
 * @property {import('../domain/result.js').ResultShape} result Builders of `{ok}` and
 *   `{fail}`.
 * @property {{toIso: (ms: number) => string, toMs: (value: *) => number}} clock Instants.
 * @property {import('../domain/utilities.js').UtilitiesShape} utilities Predicates.
 * @property {string} baseUrl Public address of the application, for the link.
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
  const {resets, rules, users, passwords, mail, messages, result, clock, utilities, baseUrl} = deps;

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
   * Builds the link the letter carries.
   *
   * @param {string} token Token in clear.
   * @returns {string} Absolute address of the form.
   */
  const _linkOf = (token) => `${baseUrl}${RESET_PATH}?token=${token}`;

  /**
   * Writes the letter that carries a link.
   *
   * @param {string} email Where it goes.
   * @param {string} token Token in clear.
   * @returns {*} Whatever the transport answered.
   */
  const _sendLetter = (email, token) => mail.send({
    to: email,
    subject: messages.mail.reset.subject,
    text: messages.mail.reset.body.replace('{link}', _linkOf(token)),
  });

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

  /**
   * Draws a token and stores its hash, or answers nothing when the limit is full.
   *
   * @param {string} userId Account asking.
   * @param {number} at Instant of the ask, in milliseconds.
   * @returns {string | null} The token in clear, or `null`.
   */
  const _issueToken = (userId, at) => {
    if (!_mayAskNow(userId, at)) return null;

    const drawn = resets.draw();
    const createdAt = clock.toIso(at);

    resets.create({
      ...drawn, userId, createdAt, expiresAt: rules.expiryOf(createdAt),
    });

    return drawn.token;
  };

  /**
   * Sends the link to one account, if the account exists and may ask.
   *
   * @param {Ask} input Account and instant.
   * @returns {void}
   */
  const _sendToKnownAccount = (input) => {
    const token = _issueToken(input.account.id, input.at);

    if (token !== null) _sendLetter(input.account.email, token);
  };

  /**
   * Asks for a new password. The answer never says whether the address exists.
   *
   * @type {(input: RecoveryInput) => Outcome}
   */
  const requestReset = (input) => {
    const email = _emailOf(input);
    const account = email === null ? null : users.findByEmail(email);

    if (account !== null) _sendToKnownAccount({account, at: input.at});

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

  /**
   * Spends the token and changes the password.
   *
   * @param {RecoveryInput} input Token and the new password.
   * @returns {Outcome} The account, or the refusal.
   */
  const _spendAndWrite = (input) => {
    const row = _rowOf(input);

    if (row === null || !rules.isUsable({row, at: input.at})) return _fail('RESET_TOKEN_INVALID');

    const spent = resets.spend(row.id, clock.toIso(input.at));

    return spent
      ? _writePassword({row, password: input.password, at: input.at})
      : _fail('RESET_TOKEN_INVALID');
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