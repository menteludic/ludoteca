/**
 * The two routes of signing in with Google (RF-102, SEC-03).
 *
 * They are routes for a browser, not for a client: what arrives is a person
 * coming back from Google, so the answer is a redirect and a cookie, never a
 * JSON body. The start sets the cookie that ties the answer to this browser; the
 * callback spends it whatever happens, so a state that came back once cannot
 * come back again.
 */

/** What separates the state from the verifier inside the attempt cookie. */
const ATTEMPT_SEPARATOR = '.';

/** Where a person lands when the way in with Google does not work. */
const FAILED_PATH = '/login?google=failed';

/** Where a person lands when it works. */
const HOME_PATH = '/';

/** What a redirect answers with, so a reload does not repeat the request. */
const SEE_OTHER = 303;

/** The dependencies the two actions need. */
const NEEDED = ['googleLogin', 'cookie', 'attemptCookie', 'clock', 'log'];

/**
 * @typedef {object} OAuthActionsConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../app/google-login.js').GoogleLoginShape} googleLogin The two
 *   halves of the flow.
 * @property {import('./session-cookie.js').SessionCookieShape} cookie The session
 *   cookie.
 * @property {import('./session-cookie.js').SessionCookieShape} attemptCookie The
 *   cookie that carries the state and the verifier of the attempt in flight.
 * @property {{nowMs: () => number}} clock The instant, in milliseconds.
 * @property {(event: object) => void} log One line of the log.
 */

/**
 * Builds the actions of the routes of Google.
 *
 * @param {OAuthActionsConfig} config Dependencies, all of them injected.
 * @returns {OAuthActionsShape} Frozen module.
 */
const OAuthActions = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('OAuthActions needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('OAuthActions', NEEDED, config ?? {});
  const {googleLogin, cookie, attemptCookie, clock, log} = deps;

  /**
   * Reads the attempt this browser kept: the state and the verifier, or nothing
   * when the cookie is not there or does not carry both.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {{state: string, verifier: string} | null} The attempt.
   */
  const _attemptOf = (c) => {
    const kept = attemptCookie.read(c.req.header('cookie') ?? null);

    if (kept === null) return null;

    const [state, verifier] = kept.split(ATTEMPT_SEPARATOR);

    return verifier === undefined || verifier === '' ? null : {state: String(state), verifier};
  };

  /**
   * Sends the person to Google, keeping what ties the answer to this browser.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The redirect.
   */
  const handleGoogleStart = (c) => {
    const outcome = googleLogin.begin({at: clock.nowMs()});

    if (!outcome.ok) return c.redirect(FAILED_PATH, SEE_OTHER);

    const {url, state, verifier, maxAgeSeconds} = outcome.value;

    c.header('Set-Cookie', attemptCookie.build({
      token: `${state}${ATTEMPT_SEPARATOR}${verifier}`, maxAgeSeconds,
    }));

    return c.redirect(url, SEE_OTHER);
  };

  /**
   * Reads what Google sent back and opens the session, or sends the person back
   * to the form with the failure.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The redirect.
   */
  const handleGoogleCallback = async (c) => {
    const outcome = await googleLogin.complete({
      query: c.req.query(), attempt: _attemptOf(c), at: clock.nowMs(),
    });

    c.header('Set-Cookie', attemptCookie.clear());

    if (!outcome.ok) {
      log({event: 'oauth.refused', code: outcome.error.code});

      return c.redirect(FAILED_PATH, SEE_OTHER);
    }

    c.header('Set-Cookie', cookie.build({
      token: outcome.value.token, maxAgeSeconds: outcome.value.maxAgeSeconds,
    }), {append: true});

    return c.redirect(HOME_PATH, SEE_OTHER);
  };

  return Object.freeze({handleGoogleStart, handleGoogleCallback});
};

/**
 * @typedef {object} OAuthActionsShape
 * @property {(c: import('hono').Context) => Response} handleGoogleStart
 * @property {(c: import('hono').Context) => Promise<Response>} handleGoogleCallback
 */

export {OAuthActions};
