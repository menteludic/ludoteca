import assert from 'node:assert/strict';
import test from 'node:test';

import {EventConfig} from '../../src/domain/event-config.js';
import {JsDate} from '../../src/infra/time/js-date.js';

const time = JsDate({Date, Intl});
const {refuseOf, slotRefusal} = EventConfig({time});

/** A draft that passes, so each test changes one thing. */
const draftOf = (over) => ({
  name: 'Feria del juego 2026',
  description: 'Una tarde de juegos',
  instructions: 'Trae tu carné',
  privacyPolicy: 'Solo usamos tu DNI para prestar',
  startsAt: '2026-12-19T10:00:00.000Z',
  endsAt: '2026-12-19T21:00:00.000Z',
  timezone: 'Europe/Madrid',
  allowLocal: true,
  allowGoogle: false,
  allowFacebook: false,
  requestTtlMinutes: 15,
  panelLoansLimit: 5,
  panelRankingLimit: 5,
  ...over,
});

/** The event row the slot is placed in. */
const EVENT = {id: 'e1', startsAt: '2026-12-19T10:00:00.000Z', endsAt: '2026-12-19T21:00:00.000Z'};

/** A slot inside the event. */
const slotOf = (startsAt, endsAt) => ({id: 's1', startsAt, endsAt});

test('a complete draft is accepted', () => {
  assert.equal(refuseOf(draftOf({})), null);
});

test('an event needs a name and a description to show', () => {
  assert.equal(refuseOf(draftOf({name: '   '})), 'name');
  assert.equal(refuseOf(draftOf({name: null})), 'name');
  assert.equal(refuseOf(draftOf({instructions: ''})), 'instructions');
  assert.equal(refuseOf(draftOf({privacyPolicy: null})), 'privacyPolicy');
});

test('the event has to end after it starts', () => {
  assert.equal(refuseOf(draftOf({endsAt: '2026-12-19T10:00:00.000Z'})), 'dates');
  assert.equal(refuseOf(draftOf({startsAt: 'ayer'})), 'dates');
});

test('at least one way of signing in has to stay on (RN-28)', () => {
  assert.equal(refuseOf(draftOf({allowLocal: false, allowGoogle: false})), 'access');
});

test('the blocking time goes from one minute to two hours (RN-29)', () => {
  assert.equal(refuseOf(draftOf({requestTtlMinutes: 0})), 'requestTtl');
  assert.equal(refuseOf(draftOf({requestTtlMinutes: 121})), 'requestTtl');
  assert.equal(refuseOf(draftOf({requestTtlMinutes: 1})), null);
  assert.equal(refuseOf(draftOf({requestTtlMinutes: 120})), null);
});

test('the panel shows between one and twenty items per list (RF-310)', () => {
  assert.equal(refuseOf(draftOf({panelLoansLimit: 0})), 'panelLoans');
  assert.equal(refuseOf(draftOf({panelLoansLimit: 21})), 'panelLoans');
  assert.equal(refuseOf(draftOf({panelRankingLimit: 0})), 'panelRanking');
  assert.equal(refuseOf(draftOf({panelRankingLimit: 21})), 'panelRanking');
  assert.equal(refuseOf(draftOf({panelRankingLimit: 1, panelLoansLimit: 20})), null);
});

test('a time zone that the calendar does not know is not a zone', () => {
  assert.equal(refuseOf(draftOf({timezone: 'Marte/Olympus'})), 'timezone');
  assert.equal(refuseOf(draftOf({timezone: 'Europe/Madrid'})), null);
});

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

test('the module refuses to be built without a calendar', () => {
  assert.throws(() => EventConfig(/** @type {any} */ ({})), /needs the calendar/);
});