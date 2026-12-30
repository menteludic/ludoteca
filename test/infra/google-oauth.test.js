import assert from 'node:assert/strict';
import test from 'node:test';

import {createPublicKey, generateKeyPairSync, sign, verify} from 'node:crypto';

import {GoogleOAuth} from '../../src/infra/google/oauth.js';

/** A key pair of the test, so the signature path is the real one. */
const {privateKey, publicKey} = generateKeyPairSync('rsa', {modulusLength: 2048});

/** The published key, as Google publishes it. */
const JWK = /** @type {Record<string, string>} */ (publicKey.export({format: 'jwk'}));
const KID = 'key-1';
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** A moment in the life of these tests. */
const NOW = 1_000_000_000_000;

/** Writes text as the token writes it. */
const base64url = (text) => Buffer.from(text, 'utf8').toString('base64url');

/**
 * Builds a signed token, as Google hands one back.
 *
 * @param {object} claims Claims to carry.
 * @param {object} [options] Signature to use.
 * @param {string} [options.kid] Identifier of the key that signs.
 * @param {*} [options.key] Private key that signs.
 * @returns {string} The token.
 */
const tokenOf = (claims, {kid = KID, key = privateKey} = {}) => {
  const header = base64url(JSON.stringify({alg: 'RS256', kid, typ: 'JWT'}));
  const payload = base64url(JSON.stringify(claims));
  const signingInput = `${header}.${payload}`;

  return `${signingInput}.${sign('RSA-SHA256', Buffer.from(signingInput), key).toString('base64url')}`;
};

/** The claims a good token carries. */
const CLAIMS = {iss: 'https://accounts.google.com', aud: 'client-1', sub: 'sub-1', exp: 9_999_999_999};

/**
 * Builds a fetch that answers what the test decides, and counts the calls.
 *
 * @param {{token?: {status: number, body: *}, keys?: {status: number, body: *}}} answers
 *   What each address answers.
 * @returns {{fetch: Function, calls: object[]}} The double and its log.
 */
const fetchStub = (answers) => {
  const calls = [];
  const fetch = async (url, options) => {
    calls.push({url, options});

    const answer = url === KEYS_URL ? answers.keys : answers.token;

    return {
      ok: answer.status === 200,
      status: answer.status,
      json: async () => answer.body,
    };
  };

  return {fetch, calls};
};

/** Builds the module over a fetch that answers what the test decides. */
const oauthOver = (answers) => {
  const stub = fetchStub(answers);
  const oauth = GoogleOAuth({
    crypto: {createPublicKey, verify},
    fetch: stub.fetch,
    clock: {nowMs: () => NOW},
    clientId: 'client-1',
    clientSecret: 'secret-1',
    redirectUri: 'https://ludoteca.floyd303.com/auth/google/callback',
  });

  return {oauth, calls: stub.calls};
};

const GOOD = {
  keys: {status: 200, body: {keys: [{...JWK, kid: KID, alg: 'RS256', use: 'sig'}]}},
  token: {status: 200, body: {id_token: tokenOf(CLAIMS)}},
};

test('the code is exchanged for the token, with the verifier and the secret', async () => {
  const {oauth, calls} = oauthOver(GOOD);

  const answer = await oauth.exchange({code: 'code-1', verifier: 'verifier-1'});

  assert.equal(answer.idToken, tokenOf(CLAIMS));

  const sent = calls.find((call) => call.url === TOKEN_URL);
  const body = new URLSearchParams(String(sent.options.body));

  assert.equal(sent.options.method, 'POST');
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code'), 'code-1');
  assert.equal(body.get('code_verifier'), 'verifier-1');
  assert.equal(body.get('client_id'), 'client-1');
  assert.equal(body.get('client_secret'), 'secret-1');
  assert.equal(body.get('redirect_uri'), 'https://ludoteca.floyd303.com/auth/google/callback');
});

test('a refused code answers nothing instead of throwing', async () => {
  const {oauth} = oauthOver({...GOOD, token: {status: 400, body: {error: 'invalid_grant'}}});

  assert.equal(await oauth.exchange({code: 'code-1', verifier: 'verifier-1'}), null);
});

test('an answer that carries no token answers nothing', async () => {
  const {oauth} = oauthOver({...GOOD, token: {status: 200, body: {access_token: 'a'}}});

  assert.equal(await oauth.exchange({code: 'code-1', verifier: 'verifier-1'}), null);
});

test('the claims are read when the signature is the one Google published', async () => {
  const {oauth} = oauthOver(GOOD);

  assert.deepEqual(await oauth.claimsOf(tokenOf(CLAIMS)), CLAIMS);
});

test('the published keys are read once and remembered', async () => {
  const {oauth, calls} = oauthOver(GOOD);

  await oauth.claimsOf(tokenOf(CLAIMS));
  await oauth.claimsOf(tokenOf(CLAIMS));

  assert.equal(calls.filter((call) => call.url === KEYS_URL).length, 1);
});

test('a token whose signature does not verify answers nothing', async () => {
  const {oauth} = oauthOver(GOOD);
  const [header, , signature] = tokenOf(CLAIMS).split('.');
  const forged = `${header}.${base64url(JSON.stringify({...CLAIMS, sub: 'somebody-else'}))}.${signature}`;

  assert.equal(await oauth.claimsOf(forged), null);
});

test('a token signed with another key answers nothing', async () => {
  const other = generateKeyPairSync('rsa', {modulusLength: 2048});
  const {oauth} = oauthOver(GOOD);

  assert.equal(await oauth.claimsOf(tokenOf(CLAIMS, {key: other.privateKey})), null);
});

test('a token that names a key nobody published answers nothing', async () => {
  const {oauth} = oauthOver(GOOD);

  assert.equal(await oauth.claimsOf(tokenOf(CLAIMS, {kid: 'gone'})), null);
});

test('something that is not a token answers nothing, and does not throw', async () => {
  const {oauth} = oauthOver(GOOD);

  assert.equal(await oauth.claimsOf('not.a.token'), null);
  assert.equal(await oauth.claimsOf(''), null);
  assert.equal(await oauth.claimsOf(/** @type {any} */ (null)), null);
});

test('a keys answer that is not the shape expected answers nothing', async () => {
  const {oauth} = oauthOver({...GOOD, keys: {status: 200, body: {nope: true}}});

  assert.equal(await oauth.claimsOf(tokenOf(CLAIMS)), null);
});

test('the module refuses to be built without what it needs', () => {
  assert.throws(() => GoogleOAuth(/** @type {any} */ ({})), /needs/);
  assert.throws(() => GoogleOAuth(/** @type {any} */ ({crypto: {}, fetch: () => {}})), /needs/);
});
