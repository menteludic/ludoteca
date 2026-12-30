/**
 * The pieces of the way in with Google, built here so the start-up file keeps
 * to reading the environment and composing.
 *
 * The two cookies are the same shape on purpose: an opaque value, `HttpOnly`,
 * `SameSite=Lax` and `Secure` where the deployment says so. One carries the
 * session, the other the state and the verifier of the attempt in flight, which
 * live ten minutes and are read by nothing else.
 */

import {createHash, createPublicKey, randomBytes, verify} from 'node:crypto';

import {GoogleIdentity} from '../domain/google-identity.js';
import {GoogleLogin} from '../app/google-login.js';
import {GoogleOAuth} from '../infra/google/oauth.js';
import {Pkce} from '../infra/crypto/pkce.js';
import {Result} from '../domain/result.js';
import {SessionCookie} from '../http/session-cookie.js';

/** Name of the cookie that carries the attempt in flight. */
const ATTEMPT_COOKIE = 'ludoteca_oauth';

/**
 * Builds the case of use of the way in with Google and the cookie of the
 * attempt, which are the two pieces the mounts need.
 *
 * @param {{dependencies: import('../domain/dependencies.js').DependenciesShape,
 *   users: import('../infra/sqlite/users.js').UsersShape,
 *   webSession: import('../app/web-session.js').WebSessionShape,
 *   clock: *, utilities: import('../domain/utilities.js').UtilitiesShape,
 *   fetch: Function, baseUrl: string, clientId: string, clientSecret: string,
 *   secure: boolean}} config Everything already built, injected.
 * @returns {{googleLogin: import('../app/google-login.js').GoogleLoginShape,
 *   attemptCookie: import('../http/session-cookie.js').SessionCookieShape}} Wiring.
 */
const GoogleWiring = ({dependencies, users, webSession, clock, utilities, fetch, baseUrl,
  clientId, clientSecret, secure}) => {
  /** Where Google sends the person back, built from the address of the app. */
  const redirectUri = `${baseUrl}/auth/google/callback`;

  const googleLogin = GoogleLogin({
    dependencies,
    users,
    webSession,
    result: Result(),
    clock,
    identity: GoogleIdentity({utilities}),
    google: GoogleOAuth({
      crypto: {createPublicKey, verify},
      fetch,
      clock,
      clientId,
      clientSecret,
      redirectUri,
    }),
    pkce: Pkce({crypto: {randomBytes, createHash}}),
    clientId,
    redirectUri,
  });

  return {
    googleLogin,
    attemptCookie: SessionCookie({name: ATTEMPT_COOKIE, secure}),
  };
};

export {GoogleWiring};
