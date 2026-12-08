import assert from 'node:assert/strict';
import {createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';

import {Auth} from '../../src/app/auth.js';
import {Dni} from '../../src/domain/dni.js';
import {Problems} from '../../src/domain/problems.js';
import {Result} from '../../src/domain/result.js';
import {SessionRules} from '../../src/domain/session-rules.js';
import {Utilities} from '../../src/domain/utilities.js';
import {Passwords} from '../../src/infra/auth/passwords.js';
import {Sessions} from '../../src/infra/auth/sessions.js';
import {DniCipher} from '../../src/infra/crypto/dni-cipher.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';
import {Users} from '../../src/infra/sqlite/users.js';

/** Milliseconds in the units the lifetimes speak in. */
const MINUTE = 60_000;

const KEY = Buffer.alloc(32, 5);

/**
 * Builds the whole application core over a throwaway database.
 *
 * @returns {{auth: object, database: object, close: () => void}} Fixture.
 */
const fixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-auth-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => '2026-12-08T08:00:00.000Z'}).apply();

  const utilities = Utilities();
  const passwords = Passwords({crypto: {scryptSync, randomBytes, timingSafeEqual}, utilities});
  const rules = SessionRules({utilities});
  const clock = {
    nowMs: () => 0,
    toMs: (value) => (typeof value === 'number' ? value : Date.parse(String(value))),
    toIso: (value) => new Date(value).toISOString(),
  };

  let drawn = 0;
  const auth = Auth({
    users: Users({database, newId: () => `user-${++drawn}`}),
    passwords,
    sessions: Sessions({
      database, crypto: {randomBytes, createHash}, clock, utilities, rules,
    }),
    dni: Dni(),
    cipher: DniCipher({crypto: {createCipheriv, createDecipheriv, randomBytes}, key: KEY}),
    problems: Problems(),
    result: Result(),
    clock,
    utilities,
  });

  return {auth, database, close: () => database.close()};
};

test('a sign up answers with a session and stores the password hashed', () => {
  const {auth, database, close} = fixture();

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
  const {auth, close} = fixture();
  const input = {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0};
  auth.register(input);

  const again = auth.register(input);

  assert.equal(again.ok, false);
  assert.equal(again.error.code, 'EMAIL_TAKEN');
  close();
});

test('a short password and a broken address are refused before anything is written', () => {
  const {auth, database, close} = fixture();

  const short = auth.register({email: 'a@b.org', password: 'corta', firstName: 'A', at: 0});
  const broken = auth.register({email: 'sin arroba', password: 'una frase larga', firstName: 'A', at: 0});

  assert.equal(short.error.code, 'VALIDATION');
  assert.equal(broken.error.code, 'VALIDATION');
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
  close();
});

test('the right password opens a session', () => {
  const {auth, close} = fixture();
  auth.register({email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0});

  const outcome = auth.login({email: 'ana@example.org', password: 'una frase larga', at: MINUTE});

  assert.equal(outcome.ok, true);
  assert.equal(typeof outcome.value.token, 'string');
  close();
});

test('a wrong password and an unknown account answer the same', () => {
  const {auth, close} = fixture();
  auth.register({email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0});

  const wrong = auth.login({email: 'ana@example.org', password: 'otra cosa', at: MINUTE});
  const unknown = auth.login({email: 'nadie@example.org', password: 'otra cosa', at: MINUTE});

  assert.deepEqual(wrong.error, unknown.error);
  assert.equal(wrong.error.code, 'INVALID_CREDENTIALS');
  close();
});

test('logging out closes the session of that token at once', () => {
  const {auth, database, close} = fixture();
  const signed = auth.register({
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
  });

  assert.equal(auth.logout({token: signed.value.token, at: MINUTE}).ok, true);
  const row = database.prepare('SELECT revoked_at FROM sessions').get();
  assert.notEqual(row.revoked_at, null);
  close();
});

test('the owner reads the identifier whole and anyone else reads the mask', () => {
  const {auth, database, close} = fixture();
  const signed = auth.register({
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
  });
  const owner = signed.value.userId;

  auth.updateProfile({userId: owner, dni: '12345678Z', at: MINUTE});

  const mine = auth.profile({userId: owner, viewerId: owner});
  assert.equal(mine.ok, true);
  assert.equal(mine.value.dni, '12345678Z');

  const theirs = auth.profile({userId: owner, viewerId: 'otra-persona'});
  assert.equal(theirs.value.dni, '***678Z');

  const stored = database.prepare('SELECT dni_encrypted, dni_masked FROM users').get();
  assert.equal(Buffer.from(stored.dni_encrypted).toString('latin1').includes('12345678'), false);
  assert.equal(stored.dni_masked, '***678Z');
  close();
});

test('an identifier whose letter does not fit is refused, not stored', () => {
  const {auth, database, close} = fixture();
  const signed = auth.register({
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
  });

  const outcome = auth.updateProfile({userId: signed.value.userId, dni: '12345678A', at: MINUTE});

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'VALIDATION');
  assert.equal(database.prepare('SELECT dni_encrypted FROM users').get().dni_encrypted, null);
  close();
});

test('a profile that is not there is a not found', () => {
  const {auth, close} = fixture();

  const outcome = auth.profile({userId: 'no-existe', viewerId: 'no-existe'});

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'NOT_FOUND');
  close();
});

test('a token identifies its owner, and a revoked one stops doing it', () => {
  const {auth, close} = fixture();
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
  const {auth, close} = fixture();

  assert.equal(auth.session({token: 'inventado', at: 0}).error.code, 'UNAUTHENTICATED');
  assert.equal(auth.session({token: '', at: 0}).error.code, 'UNAUTHENTICATED');
  close();
});

test('the sign up form names the field it refuses', () => {
  const {auth, close} = fixture();

  assert.equal(auth.register({email: 'a@b.org', password: 'una frase larga', firstName: '',
    at: 0}).error.params.field, 'firstName');
  assert.equal(auth.register({email: 42, password: 'una frase larga', firstName: 'Ana',
    at: 0}).error.params.field, 'email');
  close();
});

test('a login that is not made of strings is a failed login, not a crash', () => {
  const {auth, close} = fixture();

  assert.equal(auth.login({email: null, password: 'x', at: 0}).error.code, 'INVALID_CREDENTIALS');
  assert.equal(auth.login({email: 'a@b.org', password: null, at: 0}).error.code,
    'INVALID_CREDENTIALS');
  close();
});

test('a stored hash with old factors is rewritten on the next good login', () => {
  const {auth, database, close} = fixture();
  const OLD_N = 16384;
  const salt = Buffer.alloc(32, 9);
  const key = scryptSync('una frase larga', salt, 64, {N: OLD_N, r: 8, p: 1});
  const old = ['scrypt', OLD_N, 8, 1, salt.toString('base64'), key.toString('base64')].join('$');

  database.prepare(`INSERT INTO users (id, email, password_hash, first_name, created_at)
    VALUES (?, ?, ?, ?, ?)`).run('user-old', 'ana@example.org', old, 'Ana', '2026-12-08T08:00:00.000Z');

  const outcome = auth.login({email: 'ana@example.org', password: 'una frase larga', at: MINUTE});

  assert.equal(outcome.ok, true);
  const stored = database.prepare('SELECT password_hash FROM users WHERE id = ?').get('user-old');
  assert.equal(stored.password_hash.startsWith('scrypt$131072$'), true);
  close();
});

test('an identifier for an account that is not there is a not found', () => {
  const {auth, close} = fixture();

  const outcome = auth.updateProfile({userId: 'no-existe', dni: '12345678Z', at: MINUTE});

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'NOT_FOUND');
  close();
});

test('an application administrator reads any profile whole', () => {
  const {auth, database, close} = fixture();
  const signed = auth.register({
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
  });
  auth.updateProfile({userId: signed.value.userId, dni: '12345678Z', at: MINUTE});

  database.prepare('INSERT INTO users (id, email, password_hash, first_name, created_at) ' +
    'VALUES (?, ?, ?, ?, ?)').run('admin-1', 'jefa@example.org', 'scrypt$x', 'Jefa',
    '2026-12-08T08:00:00.000Z');
  database.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run('admin-1', 'app_admin');

  const outcome = auth.profile({userId: signed.value.userId, viewerId: 'admin-1'});

  assert.equal(outcome.value.dni, '12345678Z');
  close();
});

test('a profile without an identifier answers null, not a broken mask', () => {
  const {auth, close} = fixture();
  const signed = auth.register({
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
  });

  const outcome = auth.profile({userId: signed.value.userId, viewerId: signed.value.userId});

  assert.equal(outcome.value.dni, null);
  close();
});
