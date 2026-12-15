import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Events} from '../../src/infra/sqlite/events.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';

const dependencies = Dependencies();
const NOW = '2026-12-15T09:00:00.000Z';

/**
 * Builds a database with the schema applied and the event repository over it.
 *
 * @returns {{events: object, close: () => void}} Fixture.
 */
const fixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-events-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => NOW}).apply();

  let drawn = 0;

  return {
    events: Events({dependencies, database, newId: () => `id-${++drawn}`}),
    close: () => database.close(),
  };
};

/** A draft an administrator would save. */
const DRAFT = {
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
};

/** A slot inside the draft event. */
const SLOT = {startsAt: '2026-12-19T10:00:00.000Z', endsAt: '2026-12-19T14:00:00.000Z'};

test('an event is created and read back with every field the screen needs', () => {
  const {events, close} = fixture();

  const id = events.create(DRAFT, NOW);
  const found = events.findById(id);

  assert.equal(found?.name, 'Feria del juego 2026');
  assert.equal(found?.requestTtlMinutes, 15);
  assert.equal(found?.panelRankingLimit, 5);
  assert.equal(found?.allowLocal, true);
  assert.equal(found?.allowGoogle, false);
  assert.deepEqual(found?.slots, []);
  close();
});

test('an event that is not there answers null', () => {
  const {events, close} = fixture();

  assert.equal(events.findById('no-such-event'), null);
  close();
});

test('editing an event changes it and says so', () => {
  const {events, close} = fixture();

  const id = events.create(DRAFT, NOW);

  assert.equal(events.update(id, {...DRAFT, name: 'Feria 2026', requestTtlMinutes: 30}), true);
  assert.equal(events.findById(id)?.name, 'Feria 2026');
  assert.equal(events.findById(id)?.requestTtlMinutes, 30);
  close();
});

test('editing an event that is not there answers false', () => {
  const {events, close} = fixture();

  assert.equal(events.update('no-such-event', DRAFT), false);
  close();
});

test('a slot belongs to its event and comes out ordered', () => {
  const {events, close} = fixture();

  const id = events.create(DRAFT, NOW);
  events.addSlot(id, {startsAt: '2026-12-19T17:00:00.000Z', endsAt: '2026-12-19T21:00:00.000Z'});
  events.addSlot(id, SLOT);

  const found = events.findById(id);
  assert.deepEqual(found?.slots.map((slot) => slot.startsAt),
    ['2026-12-19T10:00:00.000Z', '2026-12-19T17:00:00.000Z']);
  close();
});

test('a slot is removed by its identifier', () => {
  const {events, close} = fixture();

  const id = events.create(DRAFT, NOW);
  const slotId = events.addSlot(id, SLOT);

  assert.equal(events.removeSlot(slotId), true);
  assert.deepEqual(events.findById(id)?.slots, []);
  assert.equal(events.removeSlot(slotId), false);
  close();
});

test('the manual close is written and lifted', () => {
  const {events, close} = fixture();

  const id = events.create(DRAFT, NOW);

  assert.equal(events.closeUntil(id, '2026-12-19T14:00:00.000Z'), true);
  assert.equal(events.findById(id)?.manualClosedUntil, '2026-12-19T14:00:00.000Z');

  assert.equal(events.reopen(id), true);
  assert.equal(events.findById(id)?.manualClosedUntil, null);
  close();
});

test('the events come out newest first, each one with its slots', () => {
  const {events, close} = fixture();

  events.create({...DRAFT, name: 'Uno', startsAt: '2026-12-19T10:00:00.000Z',
    endsAt: '2026-12-19T12:00:00.000Z'}, NOW);
  const later = events.create({...DRAFT, name: 'Dos', startsAt: '2027-01-10T10:00:00.000Z',
    endsAt: '2027-01-10T20:00:00.000Z'}, NOW);
  events.addSlot(later, SLOT);

  const all = events.all();
  assert.deepEqual(all.map((event) => event.name), ['Dos', 'Uno']);
  assert.equal(all[0].slots.length, 1);
  close();
});

test('the module says what it needs when a dependency does not arrive', () => {
  assert.throws(() => Events({}), /Events needs dependencies/);
  assert.throws(() => Events({dependencies}), /Events needs database, newId/);
});

test('a row written without the optional texts reads as empty, not as undefined', () => {
  const {events, close} = fixture();

  const id = events.create({...DRAFT, description: null, instructions: null,
    privacyPolicy: null}, NOW);

  const found = events.findById(id);
  assert.equal(found?.description, '');
  assert.equal(found?.instructions, '');
  assert.equal(found?.privacyPolicy, '');
  assert.equal(found?.createdBy, null);
  close();
});
