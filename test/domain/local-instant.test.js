import assert from 'node:assert/strict';
import test from 'node:test';

import {LocalInstant} from '../../src/domain/local-instant.js';
import {JsDate} from '../../src/infra/time/js-date.js';

const {toIso, toWritten} = LocalInstant({time: JsDate({Date, Intl})});

test('nine in the morning of Madrid in winter is eight in UTC', () => {
  assert.equal(toIso('2026-12-19T09:00', 'Europe/Madrid'), '2026-12-19T08:00:00.000Z');
});

test('nine in the morning of Madrid in summer is seven in UTC', () => {
  assert.equal(toIso('2026-07-19T09:00', 'Europe/Madrid'), '2026-07-19T07:00:00.000Z');
});

test('another zone reads its own morning', () => {
  assert.equal(toIso('2026-12-19T09:00', 'UTC'), '2026-12-19T09:00:00.000Z');
  assert.equal(toIso('2026-12-19T09:00', 'America/New_York'), '2026-12-19T14:00:00.000Z');
});

test('a time the clocks skip lands after the jump, never before it', () => {
  // Two in the morning does not exist that night: it answers the same as three.
  assert.equal(toIso('2026-03-29T02:30', 'Europe/Madrid'), '2026-03-29T01:30:00.000Z');
  assert.equal(toIso('2026-03-29T03:30', 'Europe/Madrid'), '2026-03-29T01:30:00.000Z');
});

test('a time that reads twice, the night the clocks go back, lands on the first', () => {
  assert.equal(toIso('2026-10-25T02:30', 'Europe/Madrid'), '2026-10-25T00:30:00.000Z');
});

test('a text that is not an instant answers nothing, not a made up date', () => {
  assert.equal(toIso('mañana', 'Europe/Madrid'), null);
  assert.equal(toIso('', 'Europe/Madrid'), null);
});

test('an instant is written as the wall clock of its zone, the way the form reads it', () => {
  assert.equal(toWritten('2026-12-19T08:00:00.000Z', 'Europe/Madrid'), '2026-12-19T09:00');
  assert.equal(toWritten('2026-07-19T07:00:00.000Z', 'Europe/Madrid'), '2026-07-19T09:00');
  assert.equal(toWritten('2026-12-19T09:00:00.000Z', 'UTC'), '2026-12-19T09:00');
});

test('a text that is not an instant is not written as a wall clock either', () => {
  assert.equal(toWritten('mañana', 'Europe/Madrid'), null);
});

test('the module says what it needs when the calendar does not arrive', () => {
  assert.throws(() => LocalInstant(/** @type {any} */ ({})), /needs the calendar/);
});