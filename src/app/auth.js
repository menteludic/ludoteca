/**
 * Signing up, signing in, signing out and the profile (RF-101, RF-104, RF-106).
 *
 * Every operation answers a `Result`: `{ok: true, value}` or
 * `{ok: false, error: {code, params}}`. The code is one of the catalogue, so the
 * person reads a sentence the interface owns and the test reads a stable name.
 *
 * Two rules that are easy to lose and expensive to forget:
 *
 * - An unknown email and a wrong password answer the same, and the unknown one
 *   still pays for a hash. The time it takes to say no is information too.
 * - The identifier is never stored in clear: the encrypted bytes and the mask
 *   are written together, and only the owner (or an application administrator)
 *   reads it whole.
 */

/**
 * This module is orchestration: it asks the repository, the hasher and the
 * sessions, and the only question it decides is which code to answer. There is no
 * rule to compose here, so it is written in order.
 */

/** Seconds in the units the cookie age speaks in. */
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const SECONDS_PER_HOUR = MINUTES_PER_HOUR * SECONDS_PER_MINUTE;
const SECONDS_PER_DAY = HOURS_PER_DAY * SECONDS_PER_HOUR;
/** A session opened from a browser lives the seven days of SEC-02. */
const WEB_LIFETIME_DAYS = 7;
const WEB_SESSION_SECONDS = WEB_LIFETIME_DAYS * SECONDS_PER_DAY;

/**
 * @typedef {object} AuthConfig
 * @property {import('../infra/sqlite/users.js').UsersShape} users Account repository.
 * @property {import('../infra/auth/passwords.js').PasswordsShape} passwords Password hash
 *   and policy.
 * @property {import('../infra/auth/sessions.js').SessionsShape} sessions Opaque sessions.
 * @property {import('../domain/dni.js').DniShape} dni Shape, checksum and mask.
 * @property {import('../infra/crypto/dni-cipher.js').DniCipherShape} cipher Encryption at
 *   rest of the identifier.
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
  const {users, passwords, sessions, dni, cipher, result, clock, utilities} = config ?? {};

  const missing = [['users', users], ['passwords', passwords], ['sessions', sessions],
    ['dni', dni], ['cipher', cipher], ['result', result], ['clock', clock],
    ['utilities', utilities]].filter(([, value]) => value === undefined);
  if (missing.length > 0) {
    throw new Error(`Auth needs ${missing.map(([name]) => name).join(', ')}`);
  }

  /**
   * The hash an unknown email is compared against, so saying "no" costs the same
   * as saying "the password is wrong". Drawn once, at construction.
   */
  const decoyHash = passwords.hash(sessions.kinds.WEB);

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
   * Tells whether the sign up form carries what RF-101 asks for.
   *
   * @param {{email: *, password: *, firstName: *}} input What the form sent.
   * @returns {string | null} The reason it is refused, or `null`.
   */
  const refuseOf = (input) => {
    if (!utilities.isEmail(input.email)) return 'email';
    if (!utilities.isString(input.firstName) || input.firstName.trim() === '') return 'firstName';
    if (passwords.validateLength(input.password) !== null) return 'password';

    return null;
  };

  /**
   * Signs an account up and opens its session (RF-101: immediate, no letter).
   *
   * @param {{email: string, password: string, firstName: string, at: number}} input
   *   What the form sent and the instant.
   * @returns {Outcome} `{ok, value: {userId, token, maxAgeSeconds}}`, or the reason.
   */
  const register = (input) => {
    const refused = refuseOf(input);
    if (refused !== null) return fail('VALIDATION', {field: refused});

    const userId = users.create({
      email: input.email.trim().toLowerCase(),
      passwordHash: passwords.hash(input.password),
      firstName: input.firstName.trim(),
      createdAt: clock.toIso(input.at),
    });

    if (userId === null) return fail('EMAIL_TAKEN');

    const session = sessions.start({userId, kind: sessions.kinds.WEB, at: input.at});

    return ok({userId, token: session.token, maxAgeSeconds: WEB_SESSION_SECONDS});
  };

  /**
   * Signs an account in.
   *
   * @param {{email: string, password: string, at: number}} input Credentials and
   *   the instant.
   * @returns {Outcome} `{ok, value: {userId, token, maxAgeSeconds}}`, or
   *   `INVALID_CREDENTIALS` for both a wrong password and an unknown address.
   */
  const login = (input) => {
    const account = utilities.isString(input.email)
      ? users.findByEmail(input.email.trim().toLowerCase())
      : null;
    const stored = account?.passwordHash ?? decoyHash;
    const password = utilities.isString(input.password) ? input.password : '';

    if (!passwords.matches(password, stored) || account === null) {
      return fail('INVALID_CREDENTIALS');
    }

    if (passwords.needsRehash(stored)) {
      users.setPasswordHash({
        userId: account.id,
        passwordHash: passwords.hash(password),
        updatedAt: clock.toIso(input.at),
      });
    }

    const session = sessions.start({userId: account.id, kind: sessions.kinds.WEB, at: input.at});

    return ok({userId: account.id, token: session.token, maxAgeSeconds: WEB_SESSION_SECONDS});
  };

  /**
   * Tells who is behind a token, for the routes that need a session.
   *
   * @param {{token: string, at: number}} input Token and the instant.
   * @returns {Outcome} `{ok, value: {userId, kind}}`, or `UNAUTHENTICATED`.
   */
  const session = (input) => {
    const found = sessions.identify({token: input.token, at: input.at});

    return found === null
      ? fail('UNAUTHENTICATED')
      : ok({userId: found.userId, kind: found.kind});
  };

  /**
   * Closes the session of one token. Doing it twice is not an error.
   *
   * @param {{token: string, at: number}} input Token and the instant.
   * @returns {Outcome} `{ok, value: {closed: boolean}}`.
   */
  const logout = (input) => ok({closed: sessions.revoke({token: input.token, at: input.at})});

  /**
   * Saves the identifier of an account: encrypted bytes and its mask, together.
   *
   * @param {{userId: string, dni: string, at: number}} input Account, identifier
   *   as typed and the instant.
   * @returns {Outcome} `{ok, value: {masked}}`, or `VALIDATION`.
   */
  const updateProfile = (input) => {
    if (!dni.isValid(input.dni)) return fail('VALIDATION', {field: 'dni'});

    const identifier = /** @type {string} */ (dni.normalise(input.dni));
    const masked = dni.mask(identifier);
    const updated = users.setDni({
      userId: input.userId,
      encrypted: cipher.encrypt(identifier),
      masked,
      updatedAt: clock.toIso(input.at),
    });

    return updated ? ok({masked}) : fail('NOT_FOUND');
  };

  /**
   * Tells whether the person looking may read the identifier whole (RN-19).
   *
   * @param {{userId: string, viewerId: string | null}} input Whose profile, and
   *   who is asking.
   * @returns {boolean} True for the owner and for an application administrator.
   */
  const mayReadWhole = ({userId, viewerId}) => viewerId === userId
    || (viewerId !== null && users.rolesOf(viewerId).includes('app_admin'));

  /**
   * Reads a profile with the identifier the viewer is allowed to see.
   *
   * @param {{userId: string, viewerId: string | null}} input Whose profile, and
   *   who is asking.
   * @returns {Outcome} `{ok, value: {id, email, firstName, dni, adultConfirmedAt}}`,
   *   or `NOT_FOUND`.
   */
  const profile = ({userId, viewerId}) => {
    const account = users.findById(userId);
    if (account === null) return fail('NOT_FOUND');

    const whole = mayReadWhole({userId, viewerId}) && account.dniEncrypted !== null
      ? cipher.decrypt(account.dniEncrypted)
      : null;

    return ok({
      id: account.id,
      email: account.email,
      firstName: account.firstName,
      dni: whole ?? account.dniMasked,
      adultConfirmedAt: account.adultConfirmedAt,
    });
  };

  return Object.freeze({register, login, session, logout, updateProfile, profile});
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
 * @property {(input: {userId: string, dni: string, at: number}) => Outcome} updateProfile
 * @property {(input: {userId: string, viewerId: string | null}) => Outcome} profile
 */

export {Auth};