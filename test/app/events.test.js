import assert from 'node:assert/strict';
import test from 'node:test';

import {Events as EventsUse} from '../../src/app/events.js';
import {Dependencies} from '../../src/domain/dependencies.js';
import {EventConfig} from '../../src/domain/event-config.js';
import {EventSlots} from '../../src/domain/event-slots.js';
import {EventState} from '../../src/domain/event-state.js';
import {Result} from '../../src/domain/result.js';
import {JsDate} from '../../src/infra/time/js-date.js';

const dependencies = Dependencies();
const time = JsDate({Date, Intl});

/** The event an administrator saved. */
const SAVED = {
  id: 'e1',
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
  manualClosedUntil: null,
  createdAt: '2026-12-01T09:00:00.000Z',
  slots: [{id: 's1', startsAt: '2026-12-19T10:00:00.000Z', endsAt: '2026-12-19T14:00:00.000Z'}],
};

/** A draft that passes the rules. */
const DRAFT = Object.fromEntries(Object.entries(SAVED)
  .filter(([key]) => !['id', 'manualClosedUntil', 'createdAt', 'slots'].includes(key)));

/**
 * Builds the use cases over a repository that keeps what it is given.
 *
 * @param {object[]} [events] Events the repository already has.
 * @returns {{use: object, stored: object[], closed: object[]}} Fixture.
 */
const fixture = (events = [SAVED]) => {
  const stored = [];
  const closed = [];
  let drawn = 0;

  const repository = {
    create: (draft, now) => {
      stored.push({draft, now});
      drawn += 1;

      return `new-${drawn}`;
    },
    update: (id, draft) => {
      const found = events.some((one) => one.id === id);
      if (found) stored.push({id, draft});

      return found;
    },
    findById: (id) => events.find((one) => one.id === id) ?? null,
    all: () => events,
    addSlot: (eventId, slot) => {
      stored.push({eventId, slot});

      return `slot-${++drawn}`;
    },
    removeSlot: (slotId) => slotId === 's1',
    closeUntil: (id, until) => {
      closed.push({id, until});

      return id === 'e1';
    },
    reopen: (id) => id === 'e1',
  };

  return {
    stored,
    closed,
    use: EventsUse({
      dependencies,
      events: repository,
      config: EventConfig({time}),
      slots: EventSlots({time}),
      state: EventState({time}),
      result: Result(),
      clock: () => '2026-12-15T09:00:00.000Z',
    }),
  };
};

test('the screen of one event carries its settings, its windows and its state', () => {
  const {use} = fixture();

  const outcome = use.adminView('e1', '2026-12-19T11:00:00.000Z');

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.name, 'Feria del juego 2026');
  assert.equal(outcome.value.allowLocal, true);
  assert.equal(outcome.value.state, 'open');
  assert.equal(outcome.value.closedByHand, false);
  assert.deepEqual(outcome.value.slots, [{id: 's1', startsAt: '2026-12-19T10:00:00.000Z',
    endsAt: '2026-12-19T14:00:00.000Z'}]);
});

test('the screen of an event that is not there answers not found', () => {
  const {use} = fixture();

  const outcome = use.adminView('nope', '2026-12-19T11:00:00.000Z');

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'NOT_FOUND');
});

test('a complete draft is created and answered with its identifier', () => {
  const {use, stored} = fixture();

  const outcome = use.create(DRAFT);

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.id, 'new-1');
  assert.equal(stored[0].now, '2026-12-15T09:00:00.000Z');
});

test('a draft with an empty name is refused naming the field', () => {
  const {use} = fixture();

  const outcome = use.create({...DRAFT, name: ' '});

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'VALIDATION');
  assert.equal(outcome.error.params.field, 'name');
  assert.deepEqual(outcome.error.params.fields, [{field: 'name', code: 'REQUIRED'}]);
});

test('editing an event that is not there answers not found', () => {
  const {use} = fixture();

  assert.equal(use.update('no-such', DRAFT).error.code, 'NOT_FOUND');
});

test('a slot outside the event is refused naming the slot', () => {
  const {use} = fixture();

  const outcome = use.addSlot('e1', {startsAt: '2026-12-19T09:00:00.000Z',
    endsAt: '2026-12-19T11:00:00.000Z'});

  assert.equal(outcome.error.code, 'VALIDATION');
  assert.equal(outcome.error.params.field, 'slotOutside');
});

test('a slot that overlaps one of the event is refused', () => {
  const {use} = fixture();

  const outcome = use.addSlot('e1', {startsAt: '2026-12-19T13:00:00.000Z',
    endsAt: '2026-12-19T16:00:00.000Z'});

  assert.equal(outcome.error.params.field, 'slotOverlap');
});

test('a slot that fits is added', () => {
  const {use, stored} = fixture();

  const outcome = use.addSlot('e1', {startsAt: '2026-12-19T17:00:00.000Z',
    endsAt: '2026-12-19T21:00:00.000Z'});

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.id, 'slot-1');
  assert.equal(stored[0].eventId, 'e1');
});

test('closing holds until the end of the slot in course (RN-22)', () => {
  const {use, closed} = fixture();

  const outcome = use.close('e1', '2026-12-19T11:00:00.000Z');

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.until, '2026-12-19T14:00:00.000Z');
  assert.deepEqual(closed, [{id: 'e1', until: '2026-12-19T14:00:00.000Z'}]);
});

test('closing while no slot is in course is refused', () => {
  const {use} = fixture();

  const outcome = use.close('e1', '2026-12-19T23:00:00.000Z');

  assert.equal(outcome.error.code, 'EVENT_CLOSED');
});

test('the event in course is open, and the public view says so', () => {
  const {use} = fixture();

  const view = use.publicView('e1', '2026-12-19T11:00:00.000Z');

  assert.equal(view.ok, true);
  assert.equal(view.value.name, 'Feria del juego 2026');
  assert.equal(view.value.state, 'open');
  assert.equal(view.value.nextSlot?.id, 's1');
});

test('the public view of an event without a slot in course says it is closed', () => {
  const {use} = fixture();

  const view = use.publicView('e1', '2026-12-19T16:00:00.000Z');

  assert.equal(view.value.state, 'closed');
  assert.equal(view.value.nextSlot, null);
});

test('the public view never carries the panel limits nor who created it', () => {
  const {use} = fixture();

  const view = use.publicView('e1', '2026-12-19T11:00:00.000Z');

  assert.equal('panelLoansLimit' in view.value, false);
  assert.equal('requestTtlMinutes' in view.value, false);
  assert.equal('createdBy' in view.value, false);
});

test('a manually closed event is closed even with a slot in course', () => {
  const {use} = fixture([{...SAVED, manualClosedUntil: '2026-12-19T14:00:00.000Z'}]);

  const view = use.publicView('e1', '2026-12-19T11:00:00.000Z');

  assert.equal(view.value.state, 'closed');
});

test('the public view of an event that is not there answers not found', () => {
  const {use} = fixture();

  assert.equal(use.publicView('no-such', '2026-12-19T11:00:00.000Z').error.code, 'NOT_FOUND');
});

test('two events with a slot in course: one opens and the fact is reported (RF-305)', () => {
  const second = {
    ...SAVED,
    id: 'e2',
    startsAt: '2026-12-19T10:00:00.000Z',
    endsAt: '2026-12-19T20:00:00.000Z',
    slots: [{id: 's2', startsAt: '2026-12-19T11:00:00.000Z',
      endsAt: '2026-12-19T15:00:00.000Z'}],
  };
  const {use} = fixture([SAVED, second]);

  const state = use.stateAt('2026-12-19T11:00:00.000Z');

  assert.equal(state.open?.id, 'e1');
  assert.equal(state.contenders, 2);
  assert.equal(state.needsAttention, true);
});

test('with a single event in course there is nothing to report', () => {
  const {use} = fixture();

  const state = use.stateAt('2026-12-19T11:00:00.000Z');

  assert.equal(state.open?.id, 'e1');
  assert.equal(state.needsAttention, false);
});

test('with no slot in course nothing is open', () => {
  const {use} = fixture();

  assert.equal(use.stateAt('2026-12-20T11:00:00.000Z').open, null);
});

test('reopening lifts the manual close', () => {
  const {use} = fixture([{...SAVED, manualClosedUntil: '2026-12-19T14:00:00.000Z'}]);

  assert.equal(use.reopen('e1').ok, true);
  assert.equal(use.reopen('no-such').error.code, 'NOT_FOUND');
});

test('the use cases say what they need when a dependency does not arrive', () => {
  assert.throws(() => EventsUse({}), /Events needs dependencies/);
  assert.throws(() => EventsUse({dependencies}), /Events needs events/);
});

test('every use case answers not found when the event is not there', () => {
  const {use} = fixture();

  assert.equal(use.addSlot('no-such', {startsAt: '2026-12-19T10:00:00.000Z',
    endsAt: '2026-12-19T11:00:00.000Z'}).error.code, 'NOT_FOUND');
  assert.equal(use.removeSlot('no-such', 's1').error.code, 'NOT_FOUND');
  assert.equal(use.close('no-such', '2026-12-19T11:00:00.000Z').error.code, 'NOT_FOUND');
});

test('editing with a draft that is refused names the field before looking for it', () => {
  const {use} = fixture();

  const outcome = use.update('e1', {...DRAFT, requestTtlMinutes: 500});

  assert.equal(outcome.error.code, 'VALIDATION');
  assert.equal(outcome.error.params.field, 'requestTtlMinutes');
});

test('the actor of a new event travels with it', () => {
  const {use, stored} = fixture();

  use.create(DRAFT, 'user-7');

  assert.equal(stored[0].draft.createdBy, 'user-7');
});
