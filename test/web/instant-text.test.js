import assert from 'node:assert/strict';
import test from 'node:test';

import {JsDate} from '../../src/infra/time/js-date.js';
import {InstantText} from '../../src/web/instant-text.js';

const time = JsDate({Date, Intl});
const {textOf} = InstantText({time});

test('an instant is written as the day and the hour of its zone', () => {
  assert.equal(textOf('2026-12-19T10:00:00.000Z', 'Europe/Madrid'), '19 dic, 11:00');
});

test('the same instant reads differently in another zone', () => {
  assert.equal(textOf('2026-12-19T10:00:00.000Z', 'UTC'), '19 dic, 10:00');
});

test('the night the clocks move, the hour jumps forward by one', () => {
  assert.equal(textOf('2026-03-29T00:59:00.000Z', 'Europe/Madrid'), '29 mar, 01:59');
  assert.equal(textOf('2026-03-29T01:00:00.000Z', 'Europe/Madrid'), '29 mar, 03:00');
});

test('the night the clocks go back, the same hour reads twice', () => {
  assert.equal(textOf('2026-10-25T00:59:00.000Z', 'Europe/Madrid'), '25 oct, 02:59');
  assert.equal(textOf('2026-10-25T01:00:00.000Z', 'Europe/Madrid'), '25 oct, 02:00');
});

test('a day without a leading zero is written as a person writes it', () => {
  assert.equal(textOf('2026-01-05T09:00:00.000Z', 'Europe/Madrid'), '5 ene, 10:00');
});

test('the module says what it needs when the calendar does not arrive', () => {
  assert.throws(() => InstantText(/** @type {any} */ ({})), /needs the calendar/);
});