import assert from 'node:assert/strict';
import test from 'node:test';

import {SessionRules} from '../../src/domain/session-rules.js';
import {Utilities} from '../../src/domain/utilities.js';

const rules = SessionRules({utilities: Utilities()});

/** Milliseconds in the units the rules speak in. */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Builds a row as the database hands it in.
 *
 * @param {object} [overrides] Fields to change.
 * @returns {object} Session row.
 */
const row = (overrides = {}) => ({
  id: 's1',
  kind: 'web',
  expiresAt: 7 * DAY,
  lastSeenAt: 0,
  revokedAt: null,
  ...overrides,
});

test('the rule knows how long each kind of session lives', () => {
  assert.equal(rules.lifetimeOf('web'), 7 * DAY);
  assert.equal(rules.lifetimeOf('counter'), 12 * HOUR);
  assert.equal(rules.lifetimeOf('invented'), null);
});

test('every kind the module offers has a lifetime', () => {
  for (const kind of Object.values(rules.kinds)) {
    assert.equal(typeof rules.lifetimeOf(kind), 'number', `${kind} has no lifetime`);
  }
});

test('the expiry of a session is its start plus its life', () => {
  assert.equal(rules.expiryOf({kind: 'web', at: 1000}), 1000 + 7 * DAY);
  assert.equal(rules.expiryOf({kind: 'counter', at: 1000}), 1000 + 12 * HOUR);
  assert.equal(rules.expiryOf({kind: 'invented', at: 1000}), null);
});

test('a session is usable while nobody revoked it and its life has not ended', () => {
  assert.equal(rules.isUsable({row: row(), at: 0}), true);
  assert.equal(rules.isUsable({row: row(), at: 7 * DAY}), true);
  assert.equal(rules.isUsable({row: row(), at: 7 * DAY + 1}), false);
});

test('a revoked session stops being usable at once', () => {
  assert.equal(rules.isUsable({row: row({revokedAt: 5}), at: 10}), false);
});

test('a counter session dies after thirty minutes without activity', () => {
  const counter = row({kind: 'counter', expiresAt: 12 * HOUR, lastSeenAt: 0});

  assert.equal(rules.isUsable({row: counter, at: 30 * MINUTE}), true);
  assert.equal(rules.isUsable({row: counter, at: 30 * MINUTE + 1}), false);
});

test('the idle window of a counter moves with the last request', () => {
  const counter = row({kind: 'counter', expiresAt: 12 * HOUR, lastSeenAt: 20 * MINUTE});

  assert.equal(rules.isUsable({row: counter, at: 50 * MINUTE}), true);
  assert.equal(rules.isUsable({row: counter, at: 51 * MINUTE}), false);
});

test('the idle rule does not apply to a web session', () => {
  const web = row({lastSeenAt: 0});

  assert.equal(rules.isUsable({row: web, at: 6 * DAY}), true);
});

test('a row without a last seen instant counts from the instant it is asked about', () => {
  const counter = row({kind: 'counter', expiresAt: 12 * HOUR, lastSeenAt: null});

  assert.equal(rules.isUsable({row: counter, at: HOUR}), true);
});

test('a broken row is not usable, and it does not throw', () => {
  assert.equal(rules.isUsable({row: null, at: 0}), false);
  assert.equal(rules.isUsable({row: row({kind: 'invented'}), at: 0}), false);
});

test('the module refuses to be built without the utilities', () => {
  assert.throws(() => SessionRules(/** @type {any} */ ({})), /utilities/);
});

test('a kind that is not even text has no lifetime, and does not throw', () => {
  assert.equal(rules.lifetimeOf(42), null);
  assert.equal(rules.lifetimeOf(null), null);
  assert.equal(rules.lifetimeOf(undefined), null);
});

test('a session whose kind is not text is not usable', () => {
  assert.equal(rules.isUsable({row: row({kind: 42}), at: 0}), false);
});
