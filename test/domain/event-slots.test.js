import assert from 'node:assert/strict';
import test from 'node:test';

import {EventSlots} from '../../src/domain/event-slots.js';
import {JsDate} from '../../src/infra/time/js-date.js';

const time = JsDate({Date, Intl});
const {slotRefusal} = EventSlots({time});

/** The event row the slot is placed in. */
const EVENT = {id: 'e1', startsAt: '2026-12-19T10:00:00.000Z', endsAt: '2026-12-19T21:00:00.000Z'};

/** A slot inside the event. */
const slotOf = (startsAt, endsAt) => ({id: 's1', startsAt, endsAt});

test('a slot inside the event, and a positive duration, is accepted', () => {
  assert.equal(slotRefusal(EVENT, [], slotOf('2026-12-19T11:00:00.000Z',
    '2026-12-19T14:00:00.000Z')), null);
});

test('a slot outside the event is refused', () => {
  assert.equal(slotRefusal(EVENT, [], slotOf('2026-12-19T09:00:00.000Z',
    '2026-12-19T12:00:00.000Z')), 'slotOutside');
  assert.equal(slotRefusal(EVENT, [], slotOf('2026-12-19T20:00:00.000Z',
    '2026-12-19T22:00:00.000Z')), 'slotOutside');
});

test('a slot that ends before it starts, or lasts nothing, is refused', () => {
  assert.equal(slotRefusal(EVENT, [], slotOf('2026-12-19T15:00:00.000Z',
    '2026-12-19T15:00:00.000Z')), 'slotOutside');
});

test('two slots that share a moment are refused; touching at the edge is not', () => {
  const taken = [slotOf('2026-12-19T10:00:00.000Z', '2026-12-19T14:00:00.000Z')];

  assert.equal(slotRefusal(EVENT, taken, slotOf('2026-12-19T13:00:00.000Z',
    '2026-12-19T16:00:00.000Z')), 'slotOverlap');
  assert.equal(slotRefusal(EVENT, taken, slotOf('2026-12-19T14:00:00.000Z',
    '2026-12-19T18:00:00.000Z')), null);
});

test('a slot placed on an event that has no slots yet is accepted', () => {
  assert.equal(slotRefusal(EVENT, undefined, slotOf('2026-12-19T11:00:00.000Z',
    '2026-12-19T14:00:00.000Z')), null);
});

test('the module refuses to be built without a calendar', () => {
  assert.throws(() => EventSlots(/** @type {any} */ ({})), /needs the calendar/);
});
