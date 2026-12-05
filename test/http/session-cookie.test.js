import assert from 'node:assert/strict';
import test from 'node:test';

import {SessionCookie} from '../../src/http/session-cookie.js';

const cookie = SessionCookie({name: 'ludoteca_session', secure: true});

/** Seconds in the lifetimes of RN-27, written here so the test says them. */
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_DAY = 24 * 60 * SECONDS_PER_MINUTE;
const WEB_MAX_AGE = 7 * SECONDS_PER_DAY;

test('the cookie carries the three attributes SEC-02 asks for', () => {
  const value = cookie.build({token: 'abc123', maxAgeSeconds: WEB_MAX_AGE});

  assert.equal(value, 'ludoteca_session=abc123; Path=/; HttpOnly; Secure; SameSite=Lax; '
    + `Max-Age=${WEB_MAX_AGE}`);
  assert.match(value, /HttpOnly/);
  assert.match(value, /Secure/);
  assert.match(value, /SameSite=Lax/);
});

test('a session that has to end is written with no age left', () => {
  assert.match(cookie.clear(), /Max-Age=0/);
  assert.match(cookie.clear(), /HttpOnly/);
});

test('the token is read back from a header that carries other cookies', () => {
  assert.equal(cookie.read('a=1; ludoteca_session=xyz; b=2'), 'xyz');
  assert.equal(cookie.read('ludoteca_session=xyz'), 'xyz');
  assert.equal(cookie.read('ludoteca_session='), null);
  assert.equal(cookie.read('otra=1'), null);
  assert.equal(cookie.read(''), null);
  assert.equal(cookie.read(/** @type {any} */ (undefined)), null);
});

test('without Secure the attribute is gone, for a plain http test server only', () => {
  const local = SessionCookie({name: 'ludoteca_session', secure: false});

  assert.equal(local.build({token: 'abc', maxAgeSeconds: WEB_MAX_AGE}).includes('Secure'), false);
  assert.match(local.build({token: 'abc', maxAgeSeconds: WEB_MAX_AGE}), /HttpOnly/);
});

test('the module refuses to be built without a name or a decision on Secure', () => {
  assert.throws(() => SessionCookie(/** @type {any} */ ({})), /name/);
  assert.throws(() => SessionCookie({name: 'ludoteca_session'}), /secure/);
});