/**
 * The actions of the authentication routes (RF-101, RF-104, RF-106).
 *
 * Every action has a name, receives the Hono context and answers a `Response`.
 * The routes file only wires them to paths, which means each one can be tested
 * on its own, with a fake context, without a server in between.
 *
 * The session travels in an `HttpOnly` cookie and nowhere else: no tokens in the
 * body, no tokens in the URL. Validation happens in the frontier; the case of use
 * receives clean values or it does not receive anything.
 */

import {CREATED, FORGOT, NO_CONTENT, OK, PROFILE, RESET, SIGN_IN, SIGN_UP} from './auth-forms.js';

/** The dependencies every action needs. */
const NEEDED = ['auth', 'profile', 'recovery', 'cookie', 'clock', 'problem', 'messages'];

/**
 * @typedef {object} AuthActionsConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../app/auth.js').AuthShape} auth The authentication cases.
 * @property {import('../app/profile.js').ProfileShape} profile The profile cases.
 * @property {import('../app/recovery.js').RecoveryShape} recovery Password recovery.
 * @property {import('./session-cookie.js').SessionCookieShape} cookie The cookie.
 * @property {{nowMs: () => number}} clock The instant, in milliseconds.
 * @property {{build: (code: string, detail: string) => {status: number}}} problem
 *   Builds a problem body.
 * @property {{problems: {details: Record<string, string>}}} messages Catalogue.
 */

/**
 * Builds the actions of the authentication routes.
 *
 * @param {AuthActionsConfig} config Dependencies, all of them injected.
 * @returns {AuthActionsShape} Frozen module.
 */
const AuthActions = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('AuthActions needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('AuthActions', NEEDED, config ?? {});
  const {auth, profile, recovery, cookie, clock, problem, messages} = deps;

  /**
   * Writes one problem body with the sentence of the catalogue.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {string} code Stable code of the catalogue.
   * @param {{field?: string}} [params] Values the sentence may need.
   * @returns {Response} Problem response.
   */
  const _answerProblem = (c, code, params) => {
    const detail = messages.problems.details[code] ?? 'Algo ha fallado.';
    const body = problem.build(code, detail);

    c.header('X-Request-Code', code);
    if (params?.field !== undefined) c.header('X-Request-Field', String(params.field));

    return c.body(JSON.stringify(body), /** @type {any} */ (body.status),
      {'content-type': 'application/problem+json'});
  };

  /**
   * Answers a form that did not pass the schema.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The refusal.
   */
  const _answerValidation = (c) => _answerProblem(c, 'VALIDATION');

  /**
   * Sets the session cookie when the outcome opened one.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {*} value What the case of use answered.
   */
  const _setSessionCookie = (c, value) => {
    const session = /** @type {{token?: string, maxAgeSeconds?: number}} */ (value);

    if (session.token !== undefined) {
      c.header('Set-Cookie', cookie.build({
        token: session.token,
        maxAgeSeconds: /** @type {number} */ (session.maxAgeSeconds),
      }));
    }
  };

  /**
   * Reads the body of the request, or an empty object when it is not JSON.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<*>} The body.
   */
  const _bodyOf = async (c) => c.req.json().catch(() => ({}));

  /**
   * Answers the outcome of a case of use, setting the cookie when it opens one.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {import('../domain/result.js').Outcome} outcome The outcome.
   * @param {number} status What to answer when it went well.
   * @returns {Response} The answer.
   */
  const _answerOutcome = (c, outcome, status) => {
    if (!outcome.ok) return _answerProblem(c, outcome.error.code, outcome.error.params);

    _setSessionCookie(c, outcome.value);

    const value = /** @type {{userId?: string}} */ (outcome.value);
    const body = value.userId === undefined ? {} : {user: {id: value.userId}};

    return c.json(body, /** @type {any} */ (status));
  };

  /**
   * Reads the session of the request.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {{userId: string} | {refusal: Response}} Who it is, or the answer.
   */
  const _sessionOf = (c) => {
    const token = cookie.read(c.req.header('cookie') ?? null);
    const outcome = auth.session({token: token ?? '', at: clock.nowMs()});

    return outcome.ok
      ? {userId: outcome.value.userId}
      : {refusal: _answerProblem(c, outcome.error.code)};
  };

  /**
   * Tells whether a session was found, narrowing the union.
   *
   * @param {{userId: string} | {refusal: Response}} found What the session gave.
   * @returns {found is {userId: string}} True when there is a user behind it.
   */
  const _hasUser = (found) => 'userId' in found;

  /**
   * Signs an account up and opens its session (RF-101: immediate, no letter).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} Created, with the cookie set.
   */
  const handleSignUp = async (c) => {
    const parsed = SIGN_UP.safeParse(await _bodyOf(c));

    if (!parsed.success) return _answerValidation(c);

    return _answerOutcome(c, auth.register({...parsed.data, at: clock.nowMs()}), CREATED);
  };

  /**
   * Signs an account in.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The session, or the refusal.
   */
  const handleSignIn = async (c) => {
    const parsed = SIGN_IN.safeParse(await _bodyOf(c));

    if (!parsed.success) return _answerValidation(c);

    return _answerOutcome(c, auth.login({...parsed.data, at: clock.nowMs()}), OK);
  };

  /**
   * Closes the session of the token the request carries, and clears the cookie.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} No content.
   */
  const handleSignOut = async (c) => {
    const token = cookie.read(c.req.header('cookie') ?? null);

    await auth.logout({token: token ?? '', at: clock.nowMs()});
    c.header('Set-Cookie', cookie.clear());

    return c.body(null, /** @type {any} */ (NO_CONTENT));
  };

  /**
   * Reads the profile of the person asking.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The profile, or the refusal.
   */
  const handleReadProfile = async (c) => {
    const found = _sessionOf(c);

    if (!_hasUser(found)) return found.refusal;

    const outcome = profile.profile({userId: found.userId, viewerId: found.userId});

    return outcome.ok
      ? c.json(outcome.value, OK)
      : _answerProblem(c, outcome.error.code, outcome.error.params);
  };

  /**
   * Writes the identifier of the person asking.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The mask, or the refusal.
   */
  const handleUpdateProfile = async (c) => {
    const found = _sessionOf(c);

    if (!_hasUser(found)) return found.refusal;

    const parsed = PROFILE.safeParse(await _bodyOf(c));

    if (!parsed.success) return _answerValidation(c);

    const outcome = profile.updateProfile({
      userId: found.userId, dni: parsed.data.dni, at: clock.nowMs(),
    });

    return outcome.ok
      ? c.json(outcome.value, OK)
      : _answerProblem(c, outcome.error.code, outcome.error.params);
  };

  /**
   * Sends the link that lets a person choose a new password. The answer says the
   * same whether the address is registered or not.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} Accepted.
   */
  const handleForgotPassword = async (c) => {
    const parsed = FORGOT.safeParse(await _bodyOf(c));

    if (!parsed.success) return _answerValidation(c);

    return _answerOutcome(c, recovery.requestReset({...parsed.data, at: clock.nowMs()}), OK);
  };

  /**
   * Changes the password with the token the link carried.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The account, or the refusal.
   */
  const handleResetPassword = async (c) => {
    const parsed = RESET.safeParse(await _bodyOf(c));

    if (!parsed.success) return _answerValidation(c);

    return _answerOutcome(c, recovery.resetPassword({...parsed.data, at: clock.nowMs()}), OK);
  };

  return Object.freeze({
    handleSignUp,
    handleSignIn,
    handleSignOut,
    handleReadProfile,
    handleUpdateProfile,
    handleForgotPassword,
    handleResetPassword,
  });
};

/**
 * @typedef {object} AuthActionsShape
 * @property {(c: import('hono').Context) => Promise<Response>} handleSignUp
 * @property {(c: import('hono').Context) => Promise<Response>} handleSignIn
 * @property {(c: import('hono').Context) => Promise<Response>} handleSignOut
 * @property {(c: import('hono').Context) => Promise<Response>} handleReadProfile
 * @property {(c: import('hono').Context) => Promise<Response>} handleUpdateProfile
 * @property {(c: import('hono').Context) => Promise<Response>} handleForgotPassword
 * @property {(c: import('hono').Context) => Promise<Response>} handleResetPassword
 */

export {AuthActions};