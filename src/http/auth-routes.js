/**
 * The routes of signing up, in, out and the profile (RF-101, RF-104, RF-106).
 *
 * They are a mount: the application hands its `Hono` and these register on it,
 * so the HTTP surface stays one composition and not two servers glued together.
 *
 * Validation happens here, in the frontier: the case of use receives clean values
 * or it does not receive anything. The session travels in an `HttpOnly` cookie
 * and nowhere else — no tokens in the body, no tokens in the URL.
 */

import {z} from 'zod';

/** Shortest address that could exist: `a@b`. */
const MIN_EMAIL_LENGTH = 3;
/** A field that has to carry something carries at least one character. */
const MIN_FIELD_LENGTH = 1;
/** Longest name the sign up form accepts. */
const MAX_NAME_LENGTH = 60;

/** What the sign up form sends. */
const SIGN_UP = z.object({
  email: z.string().min(MIN_EMAIL_LENGTH),
  password: z.string().min(MIN_FIELD_LENGTH),
  firstName: z.string().min(MIN_FIELD_LENGTH).max(MAX_NAME_LENGTH),
});

/** What the sign in form sends. */
const SIGN_IN = z.object({
  email: z.string().min(MIN_EMAIL_LENGTH),
  password: z.string().min(MIN_FIELD_LENGTH),
});

/** What the profile form sends. */
const PROFILE = z.object({
  dni: z.string().min(MIN_FIELD_LENGTH),
});

/** Status the answers use. */
const CREATED = 201;
const OK = 200;
const NO_CONTENT = 204;

/**
 * @typedef {object} AuthRoutesConfig
 * @property {import('../app/auth.js').AuthShape} auth The cases of use.
 * @property {import('../app/profile.js').ProfileShape} profile The profile cases.
 * @property {import('./session-cookie.js').SessionCookieShape} cookie The cookie.
 * @property {{nowMs: () => number}} clock The instant, in milliseconds.
 * @property {{build: (code: string, detail: string) => {status: number}}} problem
 *   Builds a problem body.
 * @property {{problems: {details: Record<string, string>}}} messages Catalogue.
 */

/**
 * Builds the mount of the authentication routes.
 *
 * @param {AuthRoutesConfig} config Dependencies, all of them injected.
 * @returns {{mount: (app: import('hono').Hono) => import('hono').Hono}} Frozen mount.
 */
const AuthRoutes = (config) => {
  const {auth, profile, cookie, clock, problem, messages} = config ?? {};

  const missing = [['auth', auth], ['cookie', cookie], ['clock', clock],
    ['problem', problem], ['messages', messages]].filter(([, value]) => value === undefined);
  if (missing.length > 0) {
    throw new Error(`AuthRoutes needs ${missing.map(([name]) => name).join(', ')}`);
  }

  /**
   * Writes one problem body with the sentence of the catalogue.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {string} code Stable code of the catalogue.
   * @param {{field?: string}} [params] Values the sentence may need.
   * @returns {Response} Problem response.
   */
  const answer = (c, code, params) => {
    const detail = messages.problems.details[code] ?? 'Algo ha fallado.';
    const body = problem.build(code, detail);
    const status = /** @type {any} */ (body.status);

    c.header('X-Request-Code', code);
    if (params?.field !== undefined) c.header('X-Request-Field', String(params.field));

    return c.body(JSON.stringify(body), status,
      {'content-type': 'application/problem+json'});
  };

  /**
   * Answers the outcome of a case of use, setting the cookie when it opens one.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {import('../domain/result.js').Outcome} outcome The outcome.
   * @param {number} status What to answer when it went well.
   * @returns {Response} The answer.
   */
  const answerOutcome = (c, outcome, status) => {
    if (!outcome.ok) {
      return answer(c, outcome.error.code, outcome.error.params);
    }

    const value = /** @type {{token?: string, maxAgeSeconds?: number,
      userId?: string}} */ (outcome.value);

    if (value.token !== undefined) {
      c.header('Set-Cookie', cookie.build({
        token: value.token,
        maxAgeSeconds: /** @type {number} */ (value.maxAgeSeconds),
      }));
    }

    const body = value.userId === undefined ? {} : {user: {id: value.userId}};

    return c.json(body, /** @type {any} */ (status || OK));
  };

  /**
   * Reads the session of the request, or answers 401.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<{userId: string} | Response>} The session, or the answer.
   */
  const sessionOf = async (c) => {
    const token = cookie.read(c.req.header('cookie') ?? null);
    const outcome = auth.session({token: token ?? '', at: clock.nowMs()});

    return outcome.ok ? {userId: outcome.value.userId} : answer(c, outcome.error.code);
  };

  /**
   * Registers the routes on the application.
   *
   * @param {import('hono').Hono} app Application.
   * @returns {import('hono').Hono} The same application, with the routes.
   */
  const mount = (app) => {
    app.post('/auth/register', async (/** @type {import('hono').Context} */ c) => {
      const parsed = SIGN_UP.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) return answer(c, 'VALIDATION');

      return answerOutcome(c, auth.register({...parsed.data, at: clock.nowMs()}), CREATED);
    });

    app.post('/auth/login', async (/** @type {import('hono').Context} */ c) => {
      const parsed = SIGN_IN.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) return answer(c, 'VALIDATION');

      return answerOutcome(c, auth.login({...parsed.data, at: clock.nowMs()}), OK);
    });

    app.post('/auth/logout', async (/** @type {import('hono').Context} */ c) => {
      const token = cookie.read(c.req.header('cookie') ?? null);

      await auth.logout({token: token ?? '', at: clock.nowMs()});
      c.header('Set-Cookie', cookie.clear());

      return c.body(null, /** @type {any} */ (NO_CONTENT));
    });

    app.get('/me', async (/** @type {import('hono').Context} */ c) => {
      const found = await sessionOf(c);
      if (found instanceof Response) return found;

      const outcome = profile.profile({userId: found.userId, viewerId: found.userId});

      return outcome.ok
        ? c.json(outcome.value, OK)
        : answer(c, outcome.error.code, outcome.error.params);
    });

    app.patch('/me', async (/** @type {import('hono').Context} */ c) => {
      const found = await sessionOf(c);
      if (found instanceof Response) return found;

      const parsed = PROFILE.safeParse(await c.req.json().catch(() => ({})));
      if (!parsed.success) return answer(c, 'VALIDATION');

      const outcome = profile.updateProfile({
        userId: found.userId, dni: parsed.data.dni, at: clock.nowMs(),
      });

      return outcome.ok
        ? c.json(outcome.value, OK)
        : answer(c, outcome.error.code, outcome.error.params);
    });

    return app;
  };

  return Object.freeze({mount});
};

export {AuthRoutes};