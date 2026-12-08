import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';

import {Database} from '../../src/infra/sqlite/database.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';
import {Users} from '../../src/infra/sqlite/users.js';

/**
 * Builds a database with the schema applied.
 *
 * @returns {{database: object, users: object, close: () => void}} Fixture.
 */
const fixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-users-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => '2026-12-08T08:00:00.000Z'}).apply();

  let drawn = 0;

  return {
    database,
    users: Users({database, newId: () => `user-${++drawn}`}),
    close: () => database.close(),
  };
};

/** What a register form hands in, already hashed. */
const ACCOUNT = {
  email: 'ana@example.org',
  passwordHash: 'scrypt$131072$8$1$c2FsdA==$aGFzaA==',
  firstName: 'Ana',
  createdAt: '2026-12-08T08:00:00.000Z',
};

test('an account is created once and read back by its email', () => {
  const {users, close} = fixture();

  const id = users.create(ACCOUNT);
  assert.equal(id, 'user-1');

  const found = users.findByEmail('ana@example.org');
  assert.equal(found?.id, id);
  assert.equal(found?.firstName, 'Ana');
  assert.equal(found?.passwordHash, ACCOUNT.passwordHash);
  assert.equal(found?.dniEncrypted, null);
  close();
});

test('the email is unique and the answer says so instead of throwing', () => {
  const {users, close} = fixture();
  assert.equal(typeof users.create(ACCOUNT), 'string');

  assert.equal(users.create({...ACCOUNT, firstName: 'Otra'}), null);
  assert.equal(users.findByEmail('ana@example.org')?.firstName, 'Ana');
  close();
});

test('the email is found whatever its capitals', () => {
  const {users, close} = fixture();
  users.create(ACCOUNT);

  assert.equal(users.findByEmail('ANA@Example.ORG')?.email, 'ana@example.org');
  close();
});

test('an account that is not there is null, not an exception', () => {
  const {users, close} = fixture();

  assert.equal(users.findByEmail('nadie@example.org'), null);
  assert.equal(users.findById('no-existe'), null);
  close();
});

test('a new account is a player and nobody else', () => {
  const {users, close} = fixture();
  const id = users.create(ACCOUNT);

  assert.deepEqual(users.rolesOf(/** @type {string} */ (id)), ['player']);
  close();
});

test('roles are read in a stable order and several fit at once', () => {
  const {database, users, close} = fixture();
  const id = /** @type {string} */ (users.create(ACCOUNT));
  database.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(id, 'event_admin');
  database.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(id, 'controller');

  assert.deepEqual(users.rolesOf(id), ['controller', 'event_admin', 'player']);
  close();
});

test('the profile carries the identifier encrypted and its mask, and both are set', () => {
  const {users, close} = fixture();
  const id = /** @type {string} */ (users.create(ACCOUNT));

  assert.equal(users.setDni({userId: id, encrypted: Buffer.from([1, 2, 3]), masked: '***678Z',
    updatedAt: '2026-12-08T09:00:00.000Z'}), true);

  const found = users.findById(id);
  assert.equal(found?.dniMasked, '***678Z');
  assert.equal(Buffer.isBuffer(found?.dniEncrypted), true);
  assert.equal(found?.updatedAt, '2026-12-08T09:00:00.000Z');
  close();
});

test('updating an account that is not there answers false, not an exception', () => {
  const {users, close} = fixture();

  assert.equal(users.setDni({userId: 'no-existe', encrypted: Buffer.alloc(4), masked: '***',
    updatedAt: '2026-12-08T09:00:00.000Z'}), false);
  close();
});

test('the password hash can be rewritten when its factors are old', () => {
  const {users, close} = fixture();
  const id = /** @type {string} */ (users.create(ACCOUNT));

  assert.equal(users.setPasswordHash({userId: id, passwordHash: 'scrypt$nuevo',
    updatedAt: '2026-12-08T10:00:00.000Z'}), true);
  assert.equal(users.findById(id)?.passwordHash, 'scrypt$nuevo');
  close();
});

test('the module refuses to be built without the database', () => {
  assert.throws(() => Users(/** @type {any} */ ({})), /database/);
});

test('an identifier handed in is the one used, not a fresh one', () => {
  const {users, close} = fixture();

  const id = users.create({...ACCOUNT, id: 'elegido-a-mano'});

  assert.equal(id, 'elegido-a-mano');
  assert.equal(users.findById('elegido-a-mano')?.email, 'ana@example.org');
  close();
});
