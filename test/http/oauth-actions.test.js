import assert from 'node:assert/strict';
import test from 'node:test';

import {createHash, randomBytes} from 'node:crypto';

import {GoogleIdentity} from '../../src/domain/google-identity.js';
import {GoogleLogin} from '../../src/app/google-login.js';
import {OAuthActions} from '../../src/http/oauth-actions.js';
import {Pkce} from '../../src/infra/crypto/pkce.js';
import {Result} from '../../src/domain/result.js';
import {SessionCookie} from '../../src/http/session-cookie.js';
import {Utilities} from '../../src/domain/utilities.js';

/** The client this application registered in Google. */
const CLIENT = 'client-1';
const REDIRECT = 'https://ludoteca.floyd303.com/auth/google/callback';

/** A moment in the life of these tests. */
const NOW = 1_000_000_000_000;

/** The claims of a good token. */
const CLAIMS = {
  iss: 'https://accounts.google.com',
  aud: CLIENT,
  sub: 'google-sub-1',
  email: 'ana@example.org',
  email_verified: true,
  exp: NOW / 1000 + 3600,
  given_name: 'Ana',
};

/** The check every factory asks about its dependencies. */
const requireAllStub = (name, needed, config) => {
  const missing = needed.filter((key) => config[key] === undefined);

  if (missing.length > 0) throw new Error(`${name} needs ${missing.join(', ')}`);

  return config;
};

/**
 * Builds a context as Hono hands it in, and remembers what the answer carried.
 *
 * @param {{query?: object, cookie?: string | null}} [input] What the request brings.
 * @returns {object} The context and its headers.
 */
const contextOf = ({query = {}, cookie = null} = {}) => {
  const headers = [];

  return {
    headers,
    c: {
      req: {
        query: () => query,
        header: (name) => (name === 'cookie' ? cookie : undefined),
      },
      header: (name, value, options) => headers.push({
        name, value, append: options?.append === true,
      }),
      redirect: (location, status) => ({location, status}),
    },
  };
};

/**
 * Builds the actions over a Google that answers what the test decides.
 *
 * @param {{accounts?: object[], exchanged?: *}} [input] What Google answers.
 * @returns {object} The actions and the log.
 */
const actionsOver = ({accounts = [], exchanged = {idToken: 'token-1'}} = {}) => {
  const rows = new Map(accounts.map((account) => [account.email, {...account}]));
  const logs = [];

  const login = GoogleLogin({
    dependencies: {requireAll: requireAllStub},
    users: {
      findByEmail: (email) => rows.get(email) ?? null,
      create: ({email}) => {
        if (rows.has(email)) return null;

        rows.set(email, {id: 'user-1', email, googleSub: 'google-sub-1'});

        return 'user-1';
      },
      setGoogleSub: () => true,
    },
    webSession: {open: (userId) => ({userId, token: 'session-token', maxAgeSeconds: 604_800})},
    result: Result(),
    clock: {toIso: (ms) => new Date(ms).toISOString()},
    identity: GoogleIdentity({utilities: Utilities()}),
    google: {exchange: async () => exchanged, claimsOf: async () => CLAIMS},
    pkce: Pkce({crypto: {randomBytes, createHash}}),
    clientId: CLIENT,
    redirectUri: REDIRECT,
  });

  const actions = OAuthActions({
    dependencies: {requireAll: requireAllStub},
    googleLogin: login,
    cookie: SessionCookie({name: 'ludoteca_session', secure: true}),
    attemptCookie: SessionCookie({name: 'ludoteca_oauth', secure: true}),
    clock: {nowMs: () => NOW},
    log: (event) => logs.push(event),
  });

  return {actions, logs};
};

/** Reads the value of a cookie out of the header the answer set. */
const cookieOf = (headers, name) => {
  const found = headers.find((header) => header.value.startsWith(`${name}=`));

  return found === undefined ? '' : found.value;
};

test('starting sends the person to Google and keeps what ties the answer to this browser', () => {
  const {actions} = actionsOver();
  const {c, headers} = contextOf();
  const answer = actions.handleGoogleStart(c);
  const cookie = cookieOf(headers, 'ludoteca_oauth');
  const [state, verifier] = cookie.split('=')[1].split(';')[0].split('.');

  assert.equal(answer.status, 303);
  assert.equal(new URL(answer.location).origin, 'https://accounts.google.com');
  assert.equal(new URL(answer.location).searchParams.get('state'), state);
  assert.match(verifier, /^[A-Za-z0-9\-_]{43}$/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Max-Age=600/);
});

test('the challenge that travels is the digest of the verifier in the cookie', () => {
  const {actions} = actionsOver();
  const {c, headers} = contextOf();
  const answer = actions.handleGoogleStart(c);
  const verifier = cookieOf(headers, 'ludoteca_oauth').split('=')[1].split(';')[0].split('.')[1];

  assert.equal(new URL(answer.location).searchParams.get('code_challenge'), createHash('sha256')
    .update(String(verifier), 'utf8').digest('base64url'));
});

test('the callback with the attempt of this browser opens the session and sends home', async () => {
  const {actions, logs} = actionsOver();
  const start = contextOf();
  const started = actions.handleGoogleStart(start.c);
  const state = new URL(started.location).searchParams.get('state');
  const kept = cookieOf(start.headers, 'ludoteca_oauth').split(';')[0];
  const {c, headers} = contextOf({query: {code: 'code-1', state: String(state)}, cookie: kept});
  const answer = await actions.handleGoogleCallback(c);

  assert.equal(answer.location, '/');
  assert.equal(answer.status, 303);
  assert.equal(cookieOf(headers, 'ludoteca_oauth').startsWith('ludoteca_oauth=;'), true);
  assert.match(cookieOf(headers, 'ludoteca_session'), /ludoteca_session=session-token/);
  assert.deepEqual(logs, []);
});

test('a state that is not the one this browser kept is refused, and the attempt is spent', async () => {
  const {actions, logs} = actionsOver();
  const start = contextOf();
  actions.handleGoogleStart(start.c);
  const kept = cookieOf(start.headers, 'ludoteca_oauth').split(';')[0];
  const {c, headers} = contextOf({query: {code: 'code-1', state: 'another-state'}, cookie: kept});
  const answer = await actions.handleGoogleCallback(c);

  assert.equal(answer.location, '/login?google=failed');
  assert.equal(cookieOf(headers, 'ludoteca_oauth').startsWith('ludoteca_oauth=;'), true);
  assert.equal(headers.some((header) => header.value.startsWith('ludoteca_session=')), false);
  assert.deepEqual(logs, [{event: 'oauth.refused', code: 'OAUTH_STATE'}]);
});

test('a callback without the cookie of the attempt is refused: a state is spent once', async () => {
  const {actions, logs} = actionsOver();
  const {c, headers} = contextOf({query: {code: 'code-1', state: 'state-1'}});
  const answer = await actions.handleGoogleCallback(c);

  assert.equal(answer.location, '/login?google=failed');
  assert.equal(headers.some((header) => header.value.startsWith('ludoteca_session=')), false);
  assert.deepEqual(logs, [{event: 'oauth.refused', code: 'OAUTH_STATE'}]);
});

test('a person who says no to Google lands back on the form, told apart from a broken answer', async () => {
  const {actions, logs} = actionsOver();
  const {c} = contextOf({query: {error: 'access_denied'}});
  const answer = await actions.handleGoogleCallback(c);

  assert.equal(answer.location, '/login?google=failed');
  assert.deepEqual(logs, [{event: 'oauth.refused', code: 'OAUTH_REFUSED'}]);
});

test('a code Google does not exchange for a token is refused', async () => {
  const {actions, logs} = actionsOver({exchanged: null});
  const start = contextOf();
  const started = actions.handleGoogleStart(start.c);
  const state = new URL(started.location).searchParams.get('state');
  const kept = cookieOf(start.headers, 'ludoteca_oauth').split(';')[0];
  const {c} = contextOf({query: {code: 'code-1', state: String(state)}, cookie: kept});
  const answer = await actions.handleGoogleCallback(c);

  assert.equal(answer.location, '/login?google=failed');
  assert.deepEqual(logs, [{event: 'oauth.refused', code: 'OAUTH_IDENTITY'}]);
});

test('an attempt cookie that carries no verifier is refused', async () => {
  const {actions, logs} = actionsOver();
  const {c} = contextOf({
    query: {code: 'code-1', state: 'state-1'}, cookie: 'ludoteca_oauth=state-only',
  });
  const answer = await actions.handleGoogleCallback(c);

  assert.equal(answer.location, '/login?google=failed');
  assert.deepEqual(logs, [{event: 'oauth.refused', code: 'OAUTH_STATE'}]);
});

test('an attempt that cannot even start lands back on the form', () => {
  const actions = OAuthActions({
    dependencies: {requireAll: requireAllStub},
    googleLogin: {
      begin: () => ({ok: false, error: {code: 'INTERNAL'}}),
      complete: async () => ({ok: false, error: {code: 'OAUTH_STATE'}}),
    },
    cookie: SessionCookie({name: 'ludoteca_session', secure: true}),
    attemptCookie: SessionCookie({name: 'ludoteca_oauth', secure: true}),
    clock: {nowMs: () => NOW},
    log: () => {},
  });
  const {c} = contextOf();
  const answer = actions.handleGoogleStart(c);

  assert.equal(answer.location, '/login?google=failed');
});

test('the module refuses to be built without dependencies', () => {
  assert.throws(() => OAuthActions(/** @type {any} */ ({})), /needs dependencies/);
});
