/**
 * Signing up, signing in, signing out and the profile (RF-101, RF-104, RF-106).
 *
 * Every operation answers a `Result`: `{ok: true, value}` or
 * `{ok: false, error: {code, params}}`. The code is one of the catalogue, so the
 * person reads a sentence the interface owns and the test reads a stable name.
 *
 * The shapes are composed, not written in order: a table says which question
 * refuses the form, a table says whether the credentials are accepted, and each
 * step has a name. The two questions of the document read as themselves:
 *
 * - `mayReadWhole`: the owner, or an application administrator (RN-19).
 * - The unknown email pays for a hash too, so the time to say no says nothing.
 *
 * The profile, with the identifier and its mask, lives in `profile.js`: one file,
 * one subject, and both under the line the project allows.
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
  'passwords',
  'sessions',
  'result',
  'clock',
  'utilities',
]);

/** What the decoy hash is made of. It never matches a typed password. */
const DECOY_PASSWORD = 'no account behind this address';

/** Seconds in the units the cookie age speaks in. */
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const SECONDS_PER_HOUR = MINUTES_PER_HOUR * SECONDS_PER_MINUTE;
const SECONDS_PER_DAY = HOURS_PER_DAY * SECONDS_PER_HOUR;
/** A session opened from a browser lives the seven days of SEC-02. */
const WEB_LIFETIME_DAYS = 7;
const WEB_SESSION_SECONDS = WEB_LIFETIME_DAYS * SECONDS_PER_DAY;

/** Row of an account, and what a sign up writes.
 *
 * @typedef {import('../infra/sqlite/users.js').Account} Account
 * @typedef {import('../infra/sqlite/users.js').NewAccount} NewAccount
 */

/** Role that reads every profile whole (RN-19). */
/**
 * @typedef {object} Input
 * @property {*} [email] Address as typed, whatever it is.
 * @property {*} [password] Password as typed, whatever it is.
 * @property {*} [firstName] Name as typed.
 * @property {number} at Instant of the operation.
 * @property {string} [token] Token of a session.
 */

/**
 * @typedef {object} AuthConfig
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
  const {users, passwords, sessions, result, clock, utilities} = config ?? {};

  const missing = missingIn(config ?? {});
  if (missing.length > 0) throw new Error(`Auth needs ${missing.join(', ')}`);

  /**
   * The hash an unknown email is compared against, so saying "no" costs the same
   * as saying "the password is wrong". Drawn once, at construction.
   */
  const decoyHash = passwords.hash(DECOY_PASSWORD);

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

  const hasNoEmail = (/** @type {Input} */ input) => !utilities.isEmail(input.email);

  const hasNoName = (/** @type {Input} */ input) => !utilities.isString(input.firstName)
    || input.firstName.trim() === '';

  const hasWeakPassword = (/** @type {Input} */ input) =>
    passwords.validateLength(input.password) !== null;

  /**
   * Applies RF-101 to what the form sent.
   *
   * @type {(input: Input) => string | null}
   */
  const refuseOf = R.cond([
    [hasNoEmail, R.always('email')],
    [hasNoName, R.always('firstName')],
    [hasWeakPassword, R.always('password')],
    [R.T, R.always(null)],
  ]);

  const normalisedEmailOf = (/** @type {Input} */ input) => (utilities.isString(input.email)
    ? input.email.trim().toLowerCase()
    : null);

  const typedPasswordOf = (/** @type {Input} */ input) =>
    (utilities.isString(input.password) ? input.password : '');

  /**
   * Builds the row a sign up writes.
   *
   * @param {Input} input What the form sent.
   * @returns {NewAccount} The account.
   */
  const accountToWrite = (/** @type {Input} */ input) => ({
    email: normalisedEmailOf(input),
    passwordHash: passwords.hash(input.password),
    firstName: input.firstName.trim(),
    createdAt: clock.toIso(input.at),
  });

  /**
   * Opens a web session and answers what the interface needs to set the cookie.
   *
   * @param {string} userId Account identifier.
   * @param {number} at Instant of the sign in.
   * @returns {{userId: string, token: string, maxAgeSeconds: number}} The session.
   */
  /**
   * Opens a web session and answers what the interface needs to set the cookie.
   *
   * @param {string} userId Account identifier.
   * @param {number} at Instant of the sign in.
   * @returns {{userId: string, token: string, maxAgeSeconds: number}} The session.
   */
  const sessionFor = (userId, at) => {
    const session = sessions.start({userId, kind: sessions.kinds.WEB, at});

    return {userId, token: session.token, maxAgeSeconds: WEB_SESSION_SECONDS};
  };

  /**
   * Writes the account and opens its session, or says the email was taken.
   *
   * @type {(input: Input) => Outcome}
   */
  const signUp = (input) => {
    const userId = users.create(accountToWrite(input));

    return userId === null ? fail('EMAIL_TAKEN') : ok(sessionFor(userId, input.at));
  };

  /**
   * Signs an account up and opens its session (RF-101: immediate, no letter).
   *
   * @type {(input: Input) => Outcome}
   */
  const register = R.cond([
    [
      (/** @type {Input} */ input) => refuseOf(input) !== null,
      (/** @type {Input} */ input) => fail('VALIDATION', {field: refuseOf(input)}),
    ],
    [R.T, signUp],
  ]);

  const accountOfCredentials = (/** @type {Input} */ input) => {
    const email = normalisedEmailOf(input);

    return email === null ? null : users.findByEmail(email);
  };

  /**
   * Reads the hash a login is compared against: the stored one, or the decoy.
   *
   * @param {Account | null} account The account,
   *   or `null` when no address matched.
   * @returns {string} The stored hash, or the decoy.
   */
  const storedHashOf = (account) => account?.passwordHash ?? decoyHash;

  const isAccepted = (/** @type {Input} */ input) =>
    (/** @type {Account} */ account) => account !== null
    && passwords.matches(typedPasswordOf(input), storedHashOf(account));

  /**
   * Rewrites the hash when its factors are older, and answers the account either
   * way, so the session can be opened with it.
   *
   * @param {Input} input Credentials and the instant.
   * @param {Account} account The account that matched.
   * @returns {Account} The same account.
   */
  const withFreshFactors = (input, account) => R.ifElse(
    () => passwords.needsRehash(storedHashOf(account)),
    () => {
      users.setPasswordHash({
        userId: account.id,
        passwordHash: passwords.hash(typedPasswordOf(input)),
        updatedAt: clock.toIso(input.at),
      });

      return account;
    },
    R.always(account),
  )();

  /**
   * Signs an account in.
   *
   * @type {(input: Input) => Outcome}
   */
  const login = (input) => {
    const account = accountOfCredentials(input);

    return account !== null && isAccepted(input)(account)
      ? ok(sessionFor(withFreshFactors(input, account).id, input.at))
      : fail('INVALID_CREDENTIALS');
  };

  /**
   * Tells who is behind a token, for the routes that need a session.
   *
   * @type {(input: Input) => Outcome}
   */
  const session = (input) => {
    const found = sessions.identify({token: input.token ?? '', at: input.at});

    return found === null
      ? fail('UNAUTHENTICATED')
      : ok({userId: found.userId, kind: found.kind});
  };

  /**
   * Closes the session of one token. Doing it twice is not an error.
   *
   * @type {(input: Input) => Outcome}
   */
  const logout = (/** @type {Input} */ input) =>
    ok({closed: sessions.revoke({token: input.token ?? '', at: input.at})});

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