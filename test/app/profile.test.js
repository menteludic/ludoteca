import assert from 'node:assert/strict';
import test from 'node:test';

import {Profile} from '../../src/app/profile.js';
import {coreFixture} from '../helpers/core-fixture.js';

/** Milliseconds in the units the lifetimes speak in. */
const MINUTE = 60_000;

/**
 * Signs an account up and answers its identifier.
 *
 * @param {object} auth The cases.
 * @returns {string} Account identifier.
 */
const accountOf = (auth) => auth.register({
  email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 0,
}).value.userId;

test('the owner reads the identifier whole and anyone else reads the mask', () => {
  const {auth, profile, database, close} = coreFixture();
  const owner = accountOf(auth);

  profile.updateProfile({userId: owner, dni: '12345678Z', at: MINUTE});

  const mine = profile.profile({userId: owner, viewerId: owner});
  assert.equal(mine.ok, true);
  assert.equal(mine.value.dni, '12345678Z');

  const theirs = profile.profile({userId: owner, viewerId: 'otra-persona'});
  assert.equal(theirs.value.dni, '***678Z');

  const stored = database.prepare('SELECT dni_encrypted, dni_masked FROM users').get();
  assert.equal(Buffer.from(stored.dni_encrypted).toString('latin1').includes('12345678'), false);
  assert.equal(stored.dni_masked, '***678Z');
  close();
});

test('an anonymous reader sees the mask, never the identifier', () => {
  const {auth, profile, close} = coreFixture();
  const owner = accountOf(auth);
  profile.updateProfile({userId: owner, dni: '12345678Z', at: MINUTE});

  const outcome = profile.profile({userId: owner, viewerId: null});

  assert.equal(outcome.value.dni, '***678Z');
  close();
});

test('an identifier whose letter does not fit is refused, not stored', () => {
  const {auth, profile, database, close} = coreFixture();
  const owner = accountOf(auth);

  const outcome = profile.updateProfile({userId: owner, dni: '12345678A', at: MINUTE});

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'VALIDATION');
  assert.equal(database.prepare('SELECT dni_encrypted FROM users').get().dni_encrypted, null);
  close();
});

test('a profile that is not there is a not found', () => {
  const {profile, close} = coreFixture();

  const outcome = profile.profile({userId: 'no-existe', viewerId: 'no-existe'});

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'NOT_FOUND');
  close();
});

test('an identifier for an account that is not there is a not found', () => {
  const {profile, close} = coreFixture();

  const outcome = profile.updateProfile({userId: 'no-existe', dni: '12345678Z', at: MINUTE});

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'NOT_FOUND');
  close();
});

test('an application administrator reads any profile whole', () => {
  const {auth, profile, database, close} = coreFixture();
  const owner = accountOf(auth);
  profile.updateProfile({userId: owner, dni: '12345678Z', at: MINUTE});

  database.prepare('INSERT INTO users (id, email, password_hash, first_name, created_at) ' +
    'VALUES (?, ?, ?, ?, ?)').run('admin-1', 'jefa@example.org', 'scrypt$x', 'Jefa',
    '2026-12-08T08:00:00.000Z');
  database.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run('admin-1', 'app_admin');

  const outcome = profile.profile({userId: owner, viewerId: 'admin-1'});

  assert.equal(outcome.value.dni, '12345678Z');
  close();
});

test('a profile without an identifier answers null, not a broken mask', () => {
  const {auth, profile, close} = coreFixture();
  const owner = accountOf(auth);

  const outcome = profile.profile({userId: owner, viewerId: owner});

  assert.equal(outcome.value.dni, null);
  close();
});

test('the identifier is written masked beside its encrypted bytes', () => {
  const {auth, profile, database, close} = coreFixture();
  const owner = accountOf(auth);

  const outcome = profile.updateProfile({userId: owner, dni: 'X1234567L', at: MINUTE});

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.masked, '***567L');
  const row = database.prepare('SELECT dni_encrypted, dni_masked, updated_at FROM users').get();
  assert.equal(row.dni_masked, '***567L');
  assert.equal(row.dni_encrypted instanceof Uint8Array || Buffer.isBuffer(row.dni_encrypted),
    true);
  assert.equal(row.updated_at, new Date(MINUTE).toISOString());
  close();
});

test('the module is frozen and refuses to be built without its dependencies', () => {
  const {profile} = coreFixture();

  assert.equal(Object.isFrozen(profile), true);
  assert.throws(() => Profile(), /Profile needs/);
});

test('Profile says it needs the dependency checks when they do not arrive', () => {
  assert.throws(() => Profile(), /Profile needs dependencies/);
});
