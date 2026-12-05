import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';

import {SessionRules} from '../../src/domain/session-rules.js';
import {Utilities} from '../../src/domain/utilities.js';
import {Sessions} from '../../src/infra/auth/sessions.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';

/** Milliseconds in the units the rules speak in. */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Builds a database with the schema applied and one account.
 *
 * @returns {{database: object, userId: string, close: () => void}} Fixture.
 */
const fixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-sessions-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => '2026-11-28T08:00:00.000Z'}).apply();

  const userId = 'user-1';
  database.prepare(`INSERT INTO users (id, email, password_hash, created_at)
    VALUES (?, ?, ?, ?)`).run(userId, 'ana@example.org', 'scrypt$x', '2026-11-01T00:00:00.000Z');

  return {database, userId, close: () => database.close()};
};

/**
 * Builds a clock that answers the instant the test hands it.
 *
 * @param {number} ms Current instant.
 * @returns {{nowMs: () => number, toMs: (value: *) => number, toIso: (value: number) => string}}
 *   Clock double.
 */
const clockAt = (ms) => ({
  nowMs: () => ms,
  toMs: (value) => (typeof value === 'number' ? value : Date.parse(String(value))),
  toIso: (value) => new Date(value).toISOString(),
});

const crypto = {randomBytes, createHash};
const utilities = Utilities();
const rules = SessionRules({utilities});

test('a session is started with a 256 bit token that only exists in the answer', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});

  const started = sessions.start({
    userId, kind: 'web', at: 0, userAgent: 'Mozilla/5.0',
  });

  assert.equal(typeof started.token, 'string');
  assert.equal(Buffer.from(started.token, 'base64url').length, 32);

  const rows = database.prepare('SELECT token_hash, expires_at, kind FROM sessions').all();
  assert.equal(rows.length, 1);
  assert.equal(typeof rows[0].token_hash, 'object');
  assert.equal(Buffer.from(rows[0].token_hash).equals(
    createHash('sha256').update(started.token).digest(),
  ), true);
  assert.equal(new TextDecoder().decode(rows[0].token_hash).includes(started.token), false);
  assert.equal(rows[0].expires_at, new Date(7 * DAY).toISOString());
  assert.equal(rows[0].kind, 'web');
  close();
});

test('a good token identifies its owner and a stranger token does not', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});
  const {token} = sessions.start({userId, kind: 'web', at: 0});

  const found = sessions.identify({token, at: HOUR});

  assert.deepEqual(found, {sessionId: found?.sessionId, userId, kind: 'web'});
  assert.equal(typeof found?.sessionId, 'string');
  assert.equal(sessions.identify({token: 'no-existe', at: HOUR}), null);
  assert.equal(sessions.identify({token: '', at: HOUR}), null);
  close();
});

test('a revoked session stops working at once', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});
  const {token} = sessions.start({userId, kind: 'web', at: 0});

  assert.equal(sessions.revoke({token, at: HOUR}), true);
  assert.equal(sessions.identify({token, at: HOUR + 1}), null);
  assert.equal(sessions.revoke({token: 'no-existe', at: HOUR}), false);
  close();
});

test('a web session lasts seven days and not one minute more', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});
  const {token} = sessions.start({userId, kind: 'web', at: 0});

  assert.notEqual(sessions.identify({token, at: 7 * DAY}), null);
  assert.equal(sessions.identify({token, at: 7 * DAY + MINUTE}), null);
  close();
});

test('a counter session dies at twelve hours even with someone using it', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});
  const {token} = sessions.start({userId, kind: 'counter', at: 0});

  // Someone at the desk, a request every twenty-nine minutes.
  for (let instant = 29 * MINUTE; instant <= 11 * HOUR; instant += 29 * MINUTE) {
    assert.notEqual(sessions.identify({token, at: instant}), null);
  }

  assert.notEqual(sessions.identify({token, at: 11 * HOUR}), null);
  assert.notEqual(sessions.identify({token, at: 11 * HOUR + 29 * MINUTE}), null);
  assert.equal(sessions.identify({token, at: 12 * HOUR + MINUTE}), null);
  close();
});

test('a counter session dies after thirty minutes without activity', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});
  const {token} = sessions.start({userId, kind: 'counter', at: 0});

  assert.notEqual(sessions.identify({token, at: 20 * MINUTE}), null);
  assert.notEqual(sessions.identify({token, at: 50 * MINUTE}), null);
  assert.notEqual(sessions.identify({token, at: 75 * MINUTE}), null);
  assert.equal(sessions.identify({token, at: 106 * MINUTE}), null);
  close();
});

test('the same token cannot be used to open a second session', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});

  const first = sessions.start({userId, kind: 'web', at: 0});
  const second = sessions.start({userId, kind: 'web', at: 0});

  assert.notEqual(first.token, second.token);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 2);
  close();
});

test('every session of one account can be revoked together', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});
  const one = sessions.start({userId, kind: 'web', at: 0});
  const two = sessions.start({userId, kind: 'counter', at: 0});

  assert.equal(sessions.revokeAllFor({userId, at: MINUTE}), 2);
  assert.equal(sessions.identify({token: one.token, at: 2 * MINUTE}), null);
  assert.equal(sessions.identify({token: two.token, at: 2 * MINUTE}), null);
  close();
});

test('expired sessions are swept and counted', () => {
  const {database, userId, close} = fixture();
  const sessions = Sessions({database, crypto, clock: clockAt(0), utilities, rules});
  sessions.start({userId, kind: 'web', at: 0});
  sessions.start({userId, kind: 'counter', at: 0});

  assert.equal(sessions.purgeExpired({at: 2 * DAY}), 1);
  assert.equal(sessions.purgeExpired({at: 8 * DAY}), 1);
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  close();
});

test('the module refuses to be built without its dependencies', () => {
  assert.throws(() => Sessions(/** @type {any} */ ({})), /database/);
});