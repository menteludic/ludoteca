import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {ResetRules} from '../../src/domain/reset-rules.js';
import {JsDate} from '../../src/infra/time/js-date.js';

const dependencies = Dependencies();

const calendar = JsDate({Date, Intl});
const rules = ResetRules({dependencies, time: calendar});

/** Milliseconds in the units the rules speak in. */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Builds a stored token as the database hands it in.
 *
 * @param {object} [overrides] Fields to change.
 * @returns {object} Token row.
 */
const row = (overrides = {}) => ({
  id: 't1',
  userId: 'user-1',
  createdAt: '2026-11-28T10:00:00.000Z',
  expiresAt: '2026-11-28T10:30:00.000Z',
  usedAt: null,
  ...overrides,
});

test('a reset link lives thirty minutes', () => {
  assert.equal(rules.expiryOf('2026-11-28T10:00:00.000Z'), '2026-11-28T10:30:00.000Z');
});

test('a token is usable while it is unused and its half hour has not passed', () => {
  const at = (iso) => Date.parse(iso);

  assert.equal(rules.isUsable({row: row(), at: at('2026-11-28T10:29:59.000Z')}), true);
  assert.equal(rules.isUsable({row: row(), at: at('2026-11-28T10:30:01.000Z')}), false);
});

test('a token that was already used stops being usable', () => {
  const used = row({usedAt: '2026-11-28T10:10:00.000Z'});
  const at = Date.parse('2026-11-28T10:11:00.000Z');

  assert.equal(rules.isUsable({row: used, at}), false);
});

test('a broken row is not usable, and it does not throw', () => {
  const at = Date.parse('2026-11-28T10:11:00.000Z');

  assert.equal(rules.isUsable({row: row({expiresAt: 'ayer'}), at}), false);
  assert.equal(rules.isUsable({row: /** @type {any} */ (null), at}), false);
});

test('an account may ask three times in an hour, and not a fourth', () => {
  assert.equal(rules.isWithinLimit({recent: 0}), true);
  assert.equal(rules.isWithinLimit({recent: 2}), true);
  assert.equal(rules.isWithinLimit({recent: 3}), false);
});

test('the window of the limit is one hour, read from the instant handed in', () => {
  assert.equal(rules.windowStartOf(Date.parse('2026-11-28T10:00:00.000Z')),
    '2026-11-28T09:00:00.000Z');
  assert.equal(rules.windowMs(), HOUR);
});

test('the module refuses to be built without a calendar', () => {
  assert.throws(() => ResetRules({dependencies}), /needs time/);
  assert.throws(() => ResetRules(), /needs dependencies/);
});