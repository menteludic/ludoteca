import assert from 'node:assert/strict';
import test from 'node:test';

import {EventConfig} from '../../src/domain/event-config.js';
import {JsDate} from '../../src/infra/time/js-date.js';

const time = JsDate({Date, Intl});
const {refusals} = EventConfig({time});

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

test('a complete draft is accepted', () => {
  assert.deepEqual(refusals(draftOf({})), []);
});

test('an event needs its four texts, each named after its input', () => {
  assert.deepEqual(refusals(draftOf({name: '   '})), [{field: 'name', code: 'REQUIRED'}]);
  assert.deepEqual(refusals(draftOf({name: null})), [{field: 'name', code: 'REQUIRED'}]);
  assert.deepEqual(refusals(draftOf({description: ''})),
    [{field: 'description', code: 'REQUIRED'}]);
  assert.deepEqual(refusals(draftOf({instructions: ''})),
    [{field: 'instructions', code: 'REQUIRED'}]);
  assert.deepEqual(refusals(draftOf({privacyPolicy: null})),
    [{field: 'privacyPolicy', code: 'REQUIRED'}]);
});

test('an instant that does not read as a date is named where it is', () => {
  assert.deepEqual(refusals(draftOf({startsAt: 'ayer'})),
    [{field: 'startsAt', code: 'NOT_A_DATE'}]);
  assert.deepEqual(refusals(draftOf({endsAt: ''})), [{field: 'endsAt', code: 'NOT_A_DATE'}]);
});

test('the event has to end after it starts', () => {
  assert.deepEqual(refusals(draftOf({endsAt: '2026-12-19T10:00:00.000Z'})),
    [{field: 'endsAt', code: 'ENDS_BEFORE_START'}]);
});

test('at least one way of signing in has to stay on (RN-28)', () => {
  assert.deepEqual(
    refusals(draftOf({allowLocal: false, allowGoogle: false, allowFacebook: false})),
    [{field: 'access', code: 'NO_ACCESS'}]);
});

test('the blocking time goes from one minute to two hours (RN-29)', () => {
  assert.deepEqual(refusals(draftOf({requestTtlMinutes: 0})),
    [{field: 'requestTtlMinutes', code: 'OUT_OF_RANGE', params: {min: 1, max: 120}}]);
  assert.deepEqual(refusals(draftOf({requestTtlMinutes: 121})),
    [{field: 'requestTtlMinutes', code: 'OUT_OF_RANGE', params: {min: 1, max: 120}}]);
  assert.deepEqual(refusals(draftOf({requestTtlMinutes: 1})), []);
  assert.deepEqual(refusals(draftOf({requestTtlMinutes: 120})), []);
});

test('the panel shows between one and twenty items per list (RF-310)', () => {
  assert.deepEqual(refusals(draftOf({panelLoansLimit: 0})),
    [{field: 'panelLoansLimit', code: 'OUT_OF_RANGE', params: {min: 1, max: 20}}]);
  assert.deepEqual(refusals(draftOf({panelRankingLimit: 21})),
    [{field: 'panelRankingLimit', code: 'OUT_OF_RANGE', params: {min: 1, max: 20}}]);
  assert.deepEqual(refusals(draftOf({panelRankingLimit: 1, panelLoansLimit: 20})), []);
});

test('a time zone that the calendar does not know is not a zone', () => {
  assert.deepEqual(refusals(draftOf({timezone: 'Marte/Olympus'})),
    [{field: 'timezone', code: 'UNKNOWN_ZONE'}]);
  assert.deepEqual(refusals(draftOf({timezone: 'Europe/Madrid'})), []);
});

test('an empty draft is refused field by field, in the order of the form', () => {
  const empty = refusals(draftOf({
    name: '', description: '', instructions: '', privacyPolicy: '',
    startsAt: '', endsAt: '', timezone: '',
    allowLocal: false, allowGoogle: false, allowFacebook: false,
    requestTtlMinutes: 0, panelLoansLimit: 0, panelRankingLimit: 0,
  }));

  assert.deepEqual(empty.map((refusal) => refusal.field), ['name', 'description', 'instructions',
    'privacyPolicy', 'startsAt', 'endsAt', 'timezone', 'access', 'requestTtlMinutes',
    'panelLoansLimit', 'panelRankingLimit']);
});

test('a draft that never arrived is refused like an empty one', () => {
  assert.equal(refusals(undefined).length, 11);
  assert.equal(refusals(null).length, 11);
});

test('the module refuses to be built without a calendar', () => {
  assert.throws(() => EventConfig(/** @type {any} */ ({})), /needs the calendar/);
});
