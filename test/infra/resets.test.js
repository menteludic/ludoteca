import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';
import {Resets} from '../../src/infra/auth/resets.js';
import {Users} from '../../src/infra/sqlite/users.js';

const dependencies = Dependencies();

/**
 * Builds the repository over a throwaway database with one account.
 *
 * @returns {{resets: object, users: object, database: object, close: () => void}} Fixture.
 */
const fixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-resets-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => '2026-11-28T08:00:00.000Z'}).apply();

  const users = Users({database, newId: () => 'user-1'});
  users.create({
    email: 'ana@example.org',
    passwordHash: 'scrypt$x',
    firstName: 'Ana',
    createdAt: '2026-11-28T08:00:00.000Z',
  });

  const resets = Resets({dependencies, database, crypto: {randomBytes, createHash}});

  return {resets, users, database, close: () => database.close()};
};

/** Instant the window starts, ISO. */
const CREATED = '2026-11-28T10:00:00.000Z';
/** Half an hour later, ISO. */
const EXPIRES = '2026-11-28T10:30:00.000Z';

test('a drawn token is long, opaque and never stored in clear', () => {
  const {resets, database, close} = fixture();
  const drawn = resets.draw();

  assert.equal(drawn.token.length >= 43, true);
  assert.equal(drawn.token.includes('='), false);

  resets.create({...drawn, userId: 'user-1', createdAt: CREATED, expiresAt: EXPIRES});

  const stored = database.prepare('SELECT token_hash FROM email_tokens').get();
  const asText = Buffer.from(stored.token_hash).toString('utf8');

  assert.equal(asText.includes(drawn.token), false);
  assert.equal(resets.findByHash(drawn.tokenHash)?.userId, 'user-1');
  close();
});

test('a token that nobody drew is not found', () => {
  const {resets, close} = fixture();

  assert.equal(resets.findByHash(resets.hashOf('inventado')), null);
  close();
});

test('a token is found by the hash of what the person brought', () => {
  const {resets, close} = fixture();
  const drawn = resets.draw();
  resets.create({...drawn, userId: 'user-1', createdAt: CREATED, expiresAt: EXPIRES});

  const found = resets.findByHash(resets.hashOf(drawn.token));

  assert.equal(found?.id, drawn.id);
  assert.equal(found?.usedAt, null);
  close();
});

test('a token can be spent once, and the second time it says so', () => {
  const {resets, close} = fixture();
  const drawn = resets.draw();
  resets.create({...drawn, userId: 'user-1', createdAt: CREATED, expiresAt: EXPIRES});

  assert.equal(resets.spend(drawn.id, '2026-11-28T10:05:00.000Z'), true);
  assert.equal(resets.spend(drawn.id, '2026-11-28T10:06:00.000Z'), false);
  assert.equal(resets.findByHash(drawn.tokenHash)?.usedAt, '2026-11-28T10:05:00.000Z');
  close();
});

test('the asks of an account are counted inside the window', () => {
  const {resets, close} = fixture();
  const ask = (at) => {
    const drawn = resets.draw();

    resets.create({...drawn, userId: 'user-1', createdAt: at, expiresAt: EXPIRES});
  };

  ask('2026-11-28T09:10:00.000Z');
  ask('2026-11-28T09:40:00.000Z');
  ask('2026-11-28T10:00:00.000Z');

  assert.equal(resets.countSince('user-1', '2026-11-28T09:00:00.000Z'), 3);
  assert.equal(resets.countSince('user-1', '2026-11-28T09:15:00.000Z'), 2);
  assert.equal(resets.countSince('otra', '2026-11-28T09:00:00.000Z'), 0);
  close();
});

test('changing the password closes every open token of that account', () => {
  const {resets, close} = fixture();
  const drawn = resets.draw();
  resets.create({...drawn, userId: 'user-1', createdAt: CREATED, expiresAt: EXPIRES});

  assert.equal(resets.spendAll('user-1', '2026-11-28T10:01:00.000Z'), 1);
  assert.equal(resets.findByHash(drawn.tokenHash)?.usedAt, '2026-11-28T10:01:00.000Z');
  close();
});

test('expired tokens are removed and the live ones are kept', () => {
  const {resets, database, close} = fixture();
  const old = resets.draw();
  const live = resets.draw();

  resets.create({...old, userId: 'user-1', createdAt: '2026-11-28T08:00:00.000Z',
    expiresAt: '2026-11-28T08:30:00.000Z'});
  resets.create({...live, userId: 'user-1', createdAt: CREATED, expiresAt: EXPIRES});

  assert.equal(resets.deleteExpired('2026-11-28T10:00:00.000Z'), 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM email_tokens').get().n, 1);
  close();
});

test('the repository refuses to be built without the table it writes', () => {
  assert.throws(() => Resets(), /Resets needs/);
});

test('Resets says it needs the dependency checks when they do not arrive', () => {
  assert.throws(() => Resets(), /Resets needs dependencies/);
});
