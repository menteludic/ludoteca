import assert from 'node:assert/strict';
import test from 'node:test';

import {GoogleIdentity} from '../../src/domain/google-identity.js';
import {Utilities} from '../../src/domain/utilities.js';

const identity = GoogleIdentity({utilities: Utilities()});

/** The client this application registered in Google. */
const CLIENT = 'ludoteca.apps.googleusercontent.com';

/** Seconds in an hour, for the life of a token. */
const HOUR_SECONDS = 3600;

/** A moment in the life of these tests. */
const NOW = 1_000_000_000_000;

/**
 * Builds claims as Google hands them in.
 *
 * @param {object} [overrides] Fields to change.
 * @returns {object} Claims.
 */
const claims = (overrides = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENT,
  sub: 'google-sub-1',
  email: 'Ana@Example.org',
  email_verified: true,
  exp: NOW / 1000 + HOUR_SECONDS,
  given_name: 'Ana',
  family_name: 'Ruiz',
  ...overrides,
});

/** Reads whether the claims pass. */
const areOurs = (overrides = {}) => identity.claimsAreOurs({
  claims: claims(overrides), clientId: CLIENT, at: NOW,
});

test('a token from Google, for this client, verified and alive is ours', () => {
  assert.equal(areOurs(), true);
});

test('a token that says it comes from another issuer is not ours', () => {
  assert.equal(areOurs({iss: 'https://accounts.evil.example'}), false);
});

test('a token made for another client is not ours', () => {
  assert.equal(areOurs({aud: 'another.apps.googleusercontent.com'}), false);
});

test('a token whose address Google did not verify is not ours', () => {
  assert.equal(areOurs({email_verified: false}), false);
  assert.equal(areOurs({email_verified: undefined}), false);
});

test('the address counts as verified when it arrives as text, as a form sends it', () => {
  assert.equal(areOurs({email_verified: 'true'}), true);
});

test('a token that has already expired is not ours', () => {
  assert.equal(areOurs({exp: NOW / 1000 - 1}), false);
});

test('a token that names nobody is not ours', () => {
  assert.equal(areOurs({sub: undefined}), false);
  assert.equal(areOurs({sub: ''}), false);
  assert.equal(areOurs({email: undefined}), false);
  assert.equal(areOurs({email: ''}), false);
});

test('the person is read with the address normalised', () => {
  assert.deepEqual(identity.identityOf(claims()), {
    subject: 'google-sub-1',
    email: 'ana@example.org',
    firstName: 'Ana',
    lastName: 'Ruiz',
  });
});

test('a person Google named without a surname is read with nothing there', () => {
  assert.deepEqual(identity.identityOf(claims({given_name: undefined, family_name: '  '})), {
    subject: 'google-sub-1',
    email: 'ana@example.org',
    firstName: null,
    lastName: null,
  });
});

test('the address the person is sent to carries the state and the challenge', () => {
  const url = identity.authorizeUrl({
    clientId: CLIENT,
    redirectUri: 'https://ludoteca.floyd303.com/auth/google/callback',
    state: 'state-1',
    challenge: 'challenge-1',
  });
  const parsed = new URL(url);

  assert.equal(parsed.origin + parsed.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(parsed.searchParams.get('client_id'), CLIENT);
  assert.equal(parsed.searchParams.get('redirect_uri'),
    'https://ludoteca.floyd303.com/auth/google/callback');
  assert.equal(parsed.searchParams.get('response_type'), 'code');
  assert.equal(parsed.searchParams.get('scope'), 'openid email profile');
  assert.equal(parsed.searchParams.get('state'), 'state-1');
  assert.equal(parsed.searchParams.get('code_challenge'), 'challenge-1');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
});

test('an address nobody holds is a new account', () => {
  assert.equal(identity.linkageOf({identity: identity.identityOf(claims()), account: null}),
    identity.LINKAGE.CREATE);
});

test('an account with a password and no Google behind it is linked', () => {
  const account = {googleSub: null};

  assert.equal(identity.linkageOf({identity: identity.identityOf(claims()), account}),
    identity.LINKAGE.LINK);
});

test('the same Google account coming back signs in', () => {
  const account = {googleSub: 'google-sub-1'};

  assert.equal(identity.linkageOf({identity: identity.identityOf(claims()), account}),
    identity.LINKAGE.SIGN_IN);
});

test('another Google account claiming a taken address is a conflict', () => {
  const account = {googleSub: 'google-sub-other'};

  assert.equal(identity.linkageOf({identity: identity.identityOf(claims()), account}),
    identity.LINKAGE.CONFLICT);
});

test('the module refuses to be built without the utilities', () => {
  assert.throws(() => GoogleIdentity(/** @type {any} */ ({})), /utilities/);
});
