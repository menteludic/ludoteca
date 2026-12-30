/**
 * The routes of signing up, in, out and the profile (RF-101, RF-104, RF-106).
 *
 * They are a mount: the application hands its `Hono` and these register on it,
 * so the HTTP surface stays one composition and not two servers glued together.
 *
 * This file only wires names to paths. What each answer does lives in
 * `auth-actions.js`, where it is tested on its own.
 */

import {AuthActions} from './auth-actions.js';
import {OAuthActions} from './oauth-actions.js';

/**
 * Builds the mount of the authentication routes.
 *
 * @param {import('./auth-actions.js').AuthActionsConfig
 *   & import('./oauth-actions.js').OAuthActionsConfig} config Dependencies.
 * @returns {{mount: (app: import('hono').Hono) => import('hono').Hono}} Frozen mount.
 */
const AuthRoutes = (config) => {
  const actions = AuthActions(config);
  const oauth = OAuthActions(config);

  /**
   * Registers the routes on the application.
   *
   * @param {import('hono').Hono} app Application.
   * @returns {import('hono').Hono} The same application, with the routes.
   */
  const mount = (app) => {
    app.post('/auth/register', actions.handleSignUp);
    app.post('/auth/login', actions.handleSignIn);
    app.post('/auth/logout', actions.handleSignOut);
    app.get('/auth/google', oauth.handleGoogleStart);
    app.get('/auth/google/callback', oauth.handleGoogleCallback);
    app.get('/me', actions.handleReadProfile);
    app.patch('/me', actions.handleUpdateProfile);
    app.post('/auth/forgot', actions.handleForgotPassword);
    app.post('/auth/reset', actions.handleResetPassword);

    return app;
  };

  return Object.freeze({mount});
};

export {AuthRoutes};