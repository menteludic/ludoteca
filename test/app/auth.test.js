import assert from 'node:assert/strict';
import {scryptSync} from 'node:crypto';
import test from 'node:test';

import {Auth} from '../../src/app/auth.js';
import {coreFixture} from '../helpers/core-fixture.js';

/** Milliseconds in the units the lifetimes speak in. */
const MINUTE = 60_000;

test('a sign up answers with a session and stores the password hashed', () => {
  const {auth, database, close} = coreFixture();

  const outcome = auth.register({
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
  });

  assert.equal(outcome.ok, true);
  assert.equal(typeof outcome.value.token, 'string');
  const row = database.prepare('SELECT password_hash FROM users WHERE email = ?')
    .get('ana@example.org');
  assert.equal(row.password_hash.startsWith('scrypt$'), true);
  assert.equal(row.password_hash.includes('una frase larga'), false);
  close();
});

test('the same email cannot sign up twice', () => {
  const {auth, close} = coreFixture();
  const input = {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0};
  auth.register(input);

  const again = auth.register(input);

  assert.equal(again.ok, false);
  assert.equal(again.error.code, 'EMAIL_TAKEN');
  close();
});

test('a short password and a broken address are refused before anything is written', () => {
  const {auth, database, close} = coreFixture();

  const short = auth.register({email: 'a@b.org', password: 'corta', firstName: 'A', at: 0});
  const broken = auth.register({email: 'sin arroba', password: 'una frase larga', firstName: 'A',
    at: 0});

  assert.equal(short.error.code, 'VALIDATION');
  assert.equal(broken.error.code, 'VALIDATION');
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  close();
});

test('the right password opens a session', () => {
  const {auth, close} = coreFixture();
  auth.register({email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0});

  const outcome = auth.login({email: 'ana@example.org', password: 'una frase larga', at: MINUTE});

  assert.equal(outcome.ok, true);
  assert.equal(typeof outcome.value.token, 'string');
  close();
});

test('a wrong password and an unknown account answer the same', () => {
  const {auth, close} = coreFixture();
  auth.register({email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0});

  const wrong = auth.login({email: 'ana@example.org', password: 'otra cosa', at: MINUTE});
  const unknown = auth.login({email: 'nadie@example.org', password: 'otra cosa', at: MINUTE});

  assert.deepEqual(wrong.error, unknown.error);
  assert.equal(wrong.error.code, 'INVALID_CREDENTIALS');
  close();
});

test('logging out closes the session of that token at once', () => {
  const {auth, database, close} = coreFixture();
  const signed = auth.register({
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
  });

  assert.equal(auth.logout({token: signed.value.token, at: MINUTE}).ok, true);
  const row = database.prepare('SELECT revoked_at FROM sessions').get();
  assert.notEqual(row.revoked_at, null);
  close();
});

test('a token identifies its owner, and a revoked one stops doing it', () => {
  const {auth, close} = coreFixture();
  const signed = auth.register({
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
  });

  const mine = auth.session({token: signed.value.token, at: MINUTE});
  assert.equal(mine.ok, true);
  assert.equal(mine.value.userId, signed.value.userId);

  auth.logout({token: signed.value.token, at: MINUTE});
  const after = auth.session({token: signed.value.token, at: 2 * MINUTE});
  assert.equal(after.ok, false);
  assert.equal(after.error.code, 'UNAUTHENTICATED');
  close();
});

test('a token nobody issued is not a session', () => {
  const {auth, close} = coreFixture();

  assert.equal(auth.session({token: 'inventado', at: 0}).error.code, 'UNAUTHENTICATED');
  assert.equal(auth.session({token: '', at: 0}).error.code, 'UNAUTHENTICATED');
  close();
});

test('the sign up form names the field it refuses', () => {
  const {auth, close} = coreFixture();

  assert.equal(auth.register({email: 'a@b.org', password: 'una frase larga', firstName: '',
    at: 0}).error.params.field, 'firstName');
  assert.equal(auth.register({email: 42, password: 'una frase larga', firstName: 'Ana',
    at: 0}).error.params.field, 'email');
  close();
});

test('a login that is not made of strings is a failed login, not a crash', () => {
  const {auth, close} = coreFixture();

  assert.equal(auth.login({email: null, password: 'x', at: 0}).error.code, 'INVALID_CREDENTIALS');
  assert.equal(auth.login({email: 'a@b.org', password: null, at: 0}).error.code,
    'INVALID_CREDENTIALS');
  close();
});

test('a stored hash with old factors is rewritten on the next good login', () => {
  const {auth, database, close} = coreFixture();
  const OLD_N = 16384;
  const salt = Buffer.alloc(32, 9);
  const key = scryptSync('una frase larga', salt, 64, {N: OLD_N, r: 8, p: 1});
  const old = ['scrypt', OLD_N, 8, 1, salt.toString('base64'), key.toString('base64')].join('$');

  database.prepare(`INSERT INTO users (id, email, password_hash, first_name, created_at)
    VALUES (?, ?, ?, ?, ?)`).run('user-old', 'ana@example.org', old, 'Ana',
    '2026-12-08T08:00:00.000Z');

  const outcome = auth.login({email: 'ana@example.org', password: 'una frase larga', at: MINUTE});

  assert.equal(outcome.ok, true);
  const stored = database.prepare('SELECT password_hash FROM users WHERE id = ?').get('user-old');
  assert.equal(stored.password_hash.startsWith('scrypt$131072$'), true);
  close();
});

test('a login does not rewrite a hash that is already current', () => {
  const {auth, database, close} = coreFixture();
  auth.register({email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0});
  const before = database.prepare('SELECT password_hash FROM users').get().password_hash;

  auth.login({email: 'ana@example.org', password: 'una frase larga', at: MINUTE});

  assert.equal(database.prepare('SELECT password_hash FROM users').get().password_hash, before);
  close();
});

test('the module is frozen and refuses to be built without its dependencies', () => {
  const {auth} = coreFixture();

  assert.equal(Object.isFrozen(auth), true);
  assert.throws(() => Auth(), /Auth needs/);
});

test('a session asked without a token is not a session, and logging out does not crash', () => {
  const {auth, close} = coreFixture();

  assert.equal(auth.session({at: 0}).error.code, 'UNAUTHENTICATED');
  assert.equal(auth.logout({at: 0}).ok, true);
  close();
});
