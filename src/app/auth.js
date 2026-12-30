/**
 * Signing up, signing in, signing out (RF-101, RF-104).
 *
 * Every operation answers a `Result`: `{ok: true, value}` or
 * `{ok: false, error: {code, params}}`. The code is one of the catalogue, so the
 * person reads a sentence the interface owns and the test reads a stable name.
 *
 * Every step has a name and its own line: a question (`isRefused`), a refusal
 * (`refusedForm`), a write (`rewriteFactors`). No arrow is written inside a call,
 * so the tables below read as sentences.
 *
 * Two questions of the document read as themselves:
 *
 * - The unknown email pays for a hash too, so the time to say no says nothing.
 * - A stored hash with older factors is rewritten on the next good sign in.
 *
 * The profile, with the identifier and its mask, lives in `profile.js`; the life
 * of a web session, in `web-session.js`; the questions of the form, in
 * `domain/account-form.js`, where the factory lives.
 */

import * as R from 'ramda';

/** The dependencies every case of use needs. */
const NEEDED = ['form', 'webSession', 'users', 'passwords', 'sessions', 'result', 'clock',
  'utilities'];

/** What the decoy hash is made of. It never matches a typed password. */
const DECOY_PASSWORD = 'no account behind this address';

/** Row of an account, and what a sign up writes.
 *
 * @typedef {import('../infra/sqlite/users.js').Account} Account
 * @typedef {import('../infra/sqlite/users.js').NewAccount} NewAccount
 */

/**
 * @typedef {object} Input
 * @property {*} [email] Address as typed, whatever it is.
 * @property {*} [password] Password as typed, whatever it is.
 * @property {*} [firstName] Name as typed.
 * @property {string} [token] Token of a session.
 * @property {number} at Instant of the operation.
 */

/**
 * @typedef {object} AuthConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../domain/account-form.js').AccountFormShape} form Questions of
 *   the sign up form.
 * @property {import('./web-session.js').WebSessionShape} webSession Life of a browser
 *   session.
 * @property {import('../infra/sqlite/users.js').UsersShape} users Account repository.
 * @property {import('../infra/auth/passwords.js').PasswordsShape} passwords Password hash
 *   and policy.
 * @property {import('../infra/auth/sessions.js').SessionsShape} sessions Opaque sessions.
 * @property {import('../domain/result.js').ResultShape} result Builders of `{ok}` and
 *   `{fail}`.
 * @property {{toIso: (ms: number) => string}} clock Writes instants.
 * @property {import('../domain/utilities.js').UtilitiesShape} utilities Predicates.
 */

/**
 * Builds the authentication cases.
 *
 * @param {AuthConfig} config Dependencies, all of them injected.
 * @returns {AuthShape} Frozen module.
 */
const Auth = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Auth needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Auth', NEEDED, config ?? {});
  const {form, webSession, users, passwords, sessions, result, clock, utilities} = deps;

  /** The hash an unknown email is compared against. Drawn once, at construction. */
  const decoyHash = passwords.hash(DECOY_PASSWORD);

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
   * Tells whether the form is refused by RF-101.
   *
   * @param {Input} input What the form sent.
   * @returns {boolean} True when something is not right.
   */
  const _isRefused = (input) => form.refuseOf(input) !== null;

  /**
   * Answers the refusal of a form, naming the field.
   *
   * @param {Input} input What the form sent.
   * @returns {Outcome} The refusal.
   */
  const _refusedForm = (input) => _fail('VALIDATION', {field: form.refuseOf(input)});

  /**
   * Reads the address as typed, normalised.
   *
   * @param {Input} input What the form sent.
   * @returns {string} The address, trimmed and lowered.
   */
  const _typedEmailOf = (input) => /** @type {string} */ (input.email).trim().toLowerCase();

  /**
   * Reads the address when it is a string.
   *
   * @param {Input} input What the form sent.
   * @returns {string | null} The address, or `null` when it is not one.
   */
  const _normalisedEmailOf = (input) => (utilities.isString(input.email)
    ? _typedEmailOf(input)
    : null);

  /**
   * Reads the password as typed.
   *
   * @param {Input} input Credentials as typed.
   * @returns {string} The password, or the empty string when it is not one.
   */
  const _typedPasswordOf = (input) => (utilities.isString(input.password)
    ? /** @type {string} */ (input.password)
    : '');

  /**
   * Builds the row a sign up writes.
   *
   * @param {Input} input What the form sent.
   * @returns {NewAccount} The account.
   */
  const _accountToWrite = (input) => ({
    email: /** @type {string} */ (_normalisedEmailOf(input)),
    passwordHash: passwords.hash(_typedPasswordOf(input)),
    firstName: /** @type {string} */ (input.firstName).trim(),
    createdAt: clock.toIso(input.at),
  });

  /**
   * Writes the account and opens its session, or says the email was taken.
   *
   * @type {(input: Input) => Outcome}
   */
  const _signUp = (input) => {
    const userId = users.create(_accountToWrite(input));

    return userId === null
      ? _fail('EMAIL_TAKEN')
      : _ok(webSession.open(userId, input.at));
  };

  /**
   * Signs an account up and opens its session (RF-101: immediate, no letter).
   *
   * @type {(input: Input) => Outcome}
   */
  const register = R.cond([
    [_isRefused, _refusedForm],
    [R.T, _signUp],
  ]);

  /**
   * Reads the account behind the credentials.
   *
   * @param {Input} input Credentials as typed.
   * @returns {Account | null} The account, or `null` when nothing matched.
   */
  const _accountOfCredentials = (input) => {
    const email = _normalisedEmailOf(input);

    return email === null ? null : users.findByEmail(email);
  };

  /**
   * Reads the hash a login is compared against: the stored one, or the decoy.
   *
   * @param {Account | null} account The account, or `null` when nothing matched.
   * @returns {string} The stored hash, or the decoy.
   */
  const _storedHashOf = (account) => account?.passwordHash ?? decoyHash;

  /**
   * Tells whether the typed password matches the account, decoy included.
   *
   * @param {Input} input Credentials as typed.
   * @param {Account | null} account The account behind the address.
   * @returns {boolean} True when it matches.
   */
  const _matchesPassword = (input, account) => passwords.matches(
    _typedPasswordOf(input), _storedHashOf(account),
  );

  /**
   * Tells whether the stored factors of an account are older than the current ones.
   *
   * @param {Account} account The account that matched.
   * @returns {boolean} True when it has to be rewritten.
   */
  const _needsFreshFactors = (account) => passwords.needsRehash(_storedHashOf(account));

  /**
   * Rewrites the hash of an account with the current factors.
   *
   * @param {Input} input Credentials and the instant.
   * @param {Account} account The account that matched.
   * @returns {Account} The same account, now stored with current factors.
   */
  const _rewriteFactors = (input, account) => {
    users.setPasswordHash({
      userId: account.id,
      passwordHash: passwords.hash(_typedPasswordOf(input)),
      updatedAt: clock.toIso(input.at),
    });

    return account;
  };

  /**
   * Rewrites the hash when its factors are older, and answers the account either way.
   *
   * @param {Input} input Credentials and the instant.
   * @param {Account} account The account that matched.
   * @returns {Account} The account, with current factors or as it was.
   */
  const _withFreshFactors = (input, account) => (_needsFreshFactors(account)
    ? _rewriteFactors(input, account)
    : account);

  /**
   * Signs an account in.
   *
   * @type {(input: Input) => Outcome}
   */
  const login = (input) => {
    const account = _accountOfCredentials(input);

    return account !== null && _matchesPassword(input, account)
      ? _ok(webSession.open(_withFreshFactors(input, account).id, input.at))
      : _fail('INVALID_CREDENTIALS');
  };

  /**
   * Tells who is behind a token, for the routes that need a session.
   *
   * @type {(input: Input) => Outcome}
   */
  const session = (input) => {
    const found = sessions.identify({token: input.token ?? '', at: input.at});

    return found === null
      ? _fail('UNAUTHENTICATED')
      : _ok({userId: found.userId, kind: found.kind});
  };

  /**
   * Closes the session of one token. Doing it twice is not an error.
   *
   * @type {(input: Input) => Outcome}
   */
  const logout = (input) => _ok({
    closed: sessions.revoke({token: input.token ?? '', at: input.at}),
  });

  return Object.freeze({register, login, session, logout});
};

/** The outcome every case of use answers.
 *
 * @typedef {import('../domain/result.js').Outcome} Outcome
 */

/**
 * @typedef {object} AuthShape
 * @property {(input: {email: string, password: string, firstName: string, at: number})
 *   => Outcome} register
 * @property {(input: {email: string, password: string, at: number}) => Outcome} login
 * @property {(input: {token: string, at: number}) => Outcome} session
 * @property {(input: {token: string, at: number}) => Outcome} logout
 */

export {Auth};