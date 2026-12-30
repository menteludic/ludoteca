import assert from 'node:assert/strict';
import test from 'node:test';

import {createHash, randomBytes} from 'node:crypto';

import {Pkce} from '../../src/infra/crypto/pkce.js';

const pkce = Pkce({crypto: {randomBytes, createHash}});

/** What the RFC asks a verifier to be: 43 to 128 URL-safe characters. */
const VERIFIER_SHAPE = /^[A-Za-z0-9\-._~]{43,128}$/;

test('a verifier has the shape the RFC asks for', () => {
  assert.match(pkce.newVerifier(), VERIFIER_SHAPE);
});

test('two verifiers are never the same', () => {
  assert.notEqual(pkce.newVerifier(), pkce.newVerifier());
});

test('a state is a long, URL-safe secret', () => {
  assert.match(pkce.newState(), /^[A-Za-z0-9\-_]{43}$/);
  assert.notEqual(pkce.newState(), pkce.newState());
});

test('the challenge is the SHA-256 of the verifier, in base64url and without padding', () => {
  // Known answer, computed outside this module:
  // printf 'abc' | openssl dgst -sha256 -binary | basenc --base64url | tr -d '='
  assert.equal(pkce.challengeOf('abc'), 'ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0');
  assert.equal(pkce.challengeOf('verifier-1'), 'xTYRBLTDt1gS3-rw_3FBVafZ0iNg9bZYBbG8fRPvkEs');
});

test('the same verifier always gives the same challenge', () => {
  const verifier = pkce.newVerifier();

  assert.equal(pkce.challengeOf(verifier), pkce.challengeOf(verifier));
  assert.notEqual(pkce.challengeOf(verifier), pkce.challengeOf(pkce.newVerifier()));
});

test('the challenge carries no padding, so it survives an address', () => {
  const challenge = pkce.challengeOf(pkce.newVerifier());

  assert.equal(challenge.includes('='), false);
  assert.equal(encodeURIComponent(challenge), challenge);
});

test('the module refuses to be built without the crypto', () => {
  assert.throws(() => Pkce(/** @type {any} */ ({})), /crypto/);
});
