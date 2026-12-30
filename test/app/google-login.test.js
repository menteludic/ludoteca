import assert from 'node:assert/strict';
import test from 'node:test';

import {createHash, randomBytes} from 'node:crypto';

import {GoogleLogin} from '../../src/app/google-login.js';
import {GoogleIdentity} from '../../src/domain/google-identity.js';
import {Pkce} from '../../src/infra/crypto/pkce.js';
import {Result} from '../../src/domain/result.js';
import {Utilities} from '../../src/domain/utilities.js';

/** The client this application registered in Google. */
const CLIENT = 'client-1';
const REDIRECT = 'https://ludoteca.floyd303.com/auth/google/callback';

/** A moment in the life of these tests. */
const NOW = 1_000_000_000_000;

/** Seconds in an hour, for the life of a token. */
const HOUR_SECONDS = 3600;

/** A session opened, as the cookie needs it. */
const SESSION = {token: 'token-1', maxAgeSeconds: 604_800};

/** The claims of a good token. */
const CLAIMS = {
  iss: 'https://accounts.google.com',
  aud: CLIENT,
  sub: 'google-sub-1',
  email: 'ana@example.org',
  email_verified: true,
  exp: NOW / 1000 + HOUR_SECONDS,
  given_name: 'Ana',
};

/**
 * Builds a repository of accounts over a map.
 *
 * @param {object[]} [accounts] Accounts that are already there.
 * @returns {object} The double and its rows.
 */
const usersStub = (accounts = []) => {
  const rows = new Map(accounts.map((account) => [account.email, {...account}]));

  const create = ({email, passwordHash, googleSub, firstName, createdAt}) => {
    if (rows.has(email)) return null;

    const id = `user-${rows.size + 1}`;

    rows.set(email, {id, email, passwordHash, googleSub: googleSub ?? null, firstName, createdAt});

    return id;
  };

  const setGoogleSub = ({userId, googleSub}) => {
    for (const account of rows.values()) {
      if (account.id === userId) {
        account.googleSub = googleSub;

        return true;
      }
    }

    return false;
  };

  return {rows, findByEmail: (email) => rows.get(email) ?? null, create, setGoogleSub};
};

/**
 * Builds the case of use over doubles at the edges.
 *
 * @param {object} [options] What the doubles answer.
 * @param {object[]} [options.accounts] Accounts already there.
 * @param {*} [options.exchanged] What the exchange answers.
 * @param {*} [options.claims] What the claims of the token are.
 * @returns {object} The case of use, the repository and what was opened.
 */
const loginOver = ({accounts = [], exchanged = {idToken: 'token-1'}, claims = CLAIMS} = {}) => {
  const users = usersStub(accounts);
  const opened = [];

  const login = GoogleLogin({
    dependencies: {requireAll: (name, needed, config) => {
      const missing = needed.filter((key) => config[key] === undefined);

      if (missing.length > 0) throw new Error(`${name} needs ${missing.join(', ')}`);

      return config;
    }},
    users,
    webSession: {open: (userId) => {
      opened.push(userId);

      return {...SESSION, userId};
    }},
    result: Result(),
    clock: {toIso: (ms) => new Date(ms).toISOString()},
    identity: GoogleIdentity({utilities: Utilities()}),
    google: {exchange: async () => exchanged, claimsOf: async () => claims},
    pkce: Pkce({crypto: {randomBytes, createHash}}),
    clientId: CLIENT,
    redirectUri: REDIRECT,
  });

  return {login, users, opened};
};

/** Reads the outcome of a callback that carries the state the browser kept. */
const completeWith = (login, {query = {}, attempt = null} = {}) => login.complete({
  query, attempt, at: NOW,
});

test('starting a sign in answers the address, the state and the verifier', () => {
  const {login} = loginOver();
  const outcome = login.begin({at: NOW});
  const url = new URL(outcome.value.url);

  assert.equal(outcome.ok, true);
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('state'), outcome.value.state);
  assert.equal(url.searchParams.get('client_id'), CLIENT);
  assert.equal(url.searchParams.get('redirect_uri'), REDIRECT);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.notEqual(outcome.value.verifier, '');
  assert.equal(outcome.value.maxAgeSeconds, 600);
});

test('the challenge that travels is the digest of the verifier that stays', () => {
  const {login} = loginOver();
  const outcome = login.begin({at: NOW});
  const url = new URL(outcome.value.url);

  assert.equal(url.searchParams.get('code_challenge'), createHash('sha256')
    .update(outcome.value.verifier, 'utf8').digest('base64url'));
});

test('an answer with another state is refused', async () => {
  const {login} = loginOver();
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-2'}, attempt});

  assert.equal(outcome.error.code, 'OAUTH_STATE');
});

test('an answer without the cookie this browser kept is refused', async () => {
  const {login} = loginOver();
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-1'}});

  assert.equal(outcome.error.code, 'OAUTH_STATE');
});

test('an answer without a code is refused', async () => {
  const {login} = loginOver();
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {state: 'state-1'}, attempt});

  assert.equal(outcome.error.code, 'OAUTH_STATE');
});

test('a person who says no to Google is told apart from a broken answer', async () => {
  const {login} = loginOver();
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {
    query: {error: 'access_denied', state: 'state-1'}, attempt,
  });

  assert.equal(outcome.error.code, 'OAUTH_REFUSED');
});

test('a code Google does not exchange for a token is refused', async () => {
  const {login} = loginOver({exchanged: null});
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-1'}, attempt});

  assert.equal(outcome.error.code, 'OAUTH_IDENTITY');
});

test('a token for another client is refused, even if it is signed', async () => {
  const {login} = loginOver({claims: {...CLAIMS, aud: 'another-client'}});
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-1'}, attempt});

  assert.equal(outcome.error.code, 'OAUTH_IDENTITY');
});

test('a token whose address Google did not verify is refused', async () => {
  const {login} = loginOver({claims: {...CLAIMS, email_verified: false}});
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-1'}, attempt});

  assert.equal(outcome.error.code, 'OAUTH_IDENTITY');
});

test('somebody who arrives with Google and had no account gets one, without a password', async () => {
  const {login, users} = loginOver();
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-1'}, attempt});

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.token, SESSION.token);
  assert.deepEqual(users.rows.get('ana@example.org'), {
    id: 'user-1',
    email: 'ana@example.org',
    passwordHash: null,
    googleSub: 'google-sub-1',
    firstName: 'Ana',
    createdAt: new Date(NOW).toISOString(),
  });
});

test('an account with a password and that address is linked, not duplicated', async () => {
  const {login, users} = loginOver({
    accounts: [{id: 'user-9', email: 'ana@example.org', passwordHash: 'hash', googleSub: null}],
  });
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-1'}, attempt});

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.userId, 'user-9');
  assert.equal(users.rows.size, 1);
  assert.equal(users.rows.get('ana@example.org').googleSub, 'google-sub-1');
  assert.equal(users.rows.get('ana@example.org').passwordHash, 'hash');
});

test('the same Google account coming back signs in and changes nothing', async () => {
  const {login, users} = loginOver({
    accounts: [{id: 'user-9', email: 'ana@example.org', passwordHash: null, googleSub: 'google-sub-1'}],
  });
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-1'}, attempt});

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.userId, 'user-9');
  assert.equal(users.rows.size, 1);
});

test('an address linked to another Google account is a conflict', async () => {
  const {login, users} = loginOver({
    accounts: [{id: 'user-9', email: 'ana@example.org', passwordHash: null, googleSub: 'other-sub'}],
  });
  const attempt = {state: 'state-1', verifier: 'verifier-1'};
  const outcome = await completeWith(login, {query: {code: 'code-1', state: 'state-1'}, attempt});

  assert.equal(outcome.error.code, 'OAUTH_CONFLICT');
  assert.equal(users.rows.get('ana@example.org').googleSub, 'other-sub');
});

test('the module refuses to be built without dependencies', () => {
  assert.throws(() => GoogleLogin(/** @type {any} */ ({})), /needs dependencies/);
});
