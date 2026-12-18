import assert from 'node:assert/strict';
import test from 'node:test';

import {CreateEventCommand} from '../../src/bootstrap/create-event.js';
import {Dependencies} from '../../src/domain/dependencies.js';

/** Reads a flag as `--name value`. */
const option = (args, flag) => {
  const index = args.indexOf(flag);

  return index === -1 ? null : args[index + 1] ?? null;
};

/**
 * Builds the command with doubles that remember what they were asked.
 *
 * @param {{create?: object, addSlot?: object, account?: object | null}} [over] Answers.
 * @returns {{run: (args: string[]) => number, seen: {drafts: object[], slots: object[],
 *   logged: object[]}}} The command and what it was asked.
 */
const fixture = (over = {}) => {
  const seen = {drafts: [], slots: [], logged: []};

  const command = CreateEventCommand({
    dependencies: Dependencies(),
    events: {
      create: (draft, createdBy) => {
        seen.drafts.push({draft, createdBy});

        return over.create ?? {ok: true, value: {id: 'event-1'}};
      },
      addSlot: (eventId, slot) => {
        seen.slots.push({eventId, slot});

        return over.addSlot ?? {ok: true, value: {id: 'slot-1'}};
      },
    },
    accountOf: (email) => ('account' in over ? over.account : {id: `user-${email}`}),
    option,
    clock: () => '2026-12-18T10:00:00.000Z',
    log: (event) => seen.logged.push(event),
    zone: 'Europe/Madrid',
  });

  return {run: command.run, seen};
};

const FULL = [
  '--name', 'Feria del juego',
  '--description', 'Una tarde de juegos',
  '--instructions', 'Trae tu carné',
  '--privacy', 'Solo el DNI para prestar',
  '--starts', '2026-12-19T10:00:00.000Z',
  '--ends', '2026-12-19T21:00:00.000Z',
];

test('the flags become the draft the use case expects', () => {
  const {run, seen} = fixture();

  assert.equal(run([...FULL, '--admin', 'ana@example.org']), 0);
  assert.equal(seen.drafts[0].draft.name, 'Feria del juego');
  assert.equal(seen.drafts[0].draft.startsAt, '2026-12-19T10:00:00.000Z');
  assert.equal(seen.drafts[0].createdBy, 'user-ana@example.org');
});

test('what the command does not ask for takes the default of the association', () => {
  const {run, seen} = fixture();

  run(FULL);

  assert.equal(seen.drafts[0].draft.timezone, 'Europe/Madrid');
  assert.equal(seen.drafts[0].draft.requestTtlMinutes, 15);
  assert.equal(seen.drafts[0].draft.panelLoansLimit, 5);
  assert.equal(seen.drafts[0].draft.allowLocal, true);
  assert.equal(seen.drafts[0].draft.allowGoogle, false);
});

test('the numbers can be changed from the line', () => {
  const {run, seen} = fixture();

  run([...FULL, '--ttl', '30', '--panel', '8', '--ranking', '3']);

  assert.equal(seen.drafts[0].draft.requestTtlMinutes, 30);
  assert.equal(seen.drafts[0].draft.panelLoansLimit, 8);
  assert.equal(seen.drafts[0].draft.panelRankingLimit, 3);
});

test('the first window is created with the event when both ends are given', () => {
  const {run, seen} = fixture();

  run([...FULL, '--slot-start', '2026-12-19T10:00:00.000Z',
    '--slot-end', '2026-12-19T14:00:00.000Z']);

  assert.equal(seen.slots.length, 1);
  assert.deepEqual(seen.slots[0], {
    eventId: 'event-1',
    slot: {startsAt: '2026-12-19T10:00:00.000Z', endsAt: '2026-12-19T14:00:00.000Z'},
  });
});

test('a window with only one end is not created', () => {
  const {run, seen} = fixture();

  run([...FULL, '--slot-start', '2026-12-19T10:00:00.000Z']);

  assert.equal(seen.slots.length, 0);
});

test('a draft the rules refuse exits with a code and names the field', () => {
  const {run, seen} = fixture({
    create: {ok: false, error: {code: 'VALIDATION', params: {field: 'name'}}},
  });

  assert.equal(run(FULL), 2);
  assert.equal(seen.logged[0].error, 'VALIDATION');
  assert.equal(seen.logged[0].field, 'name');
  assert.equal(seen.slots.length, 0);
});

test('without an administrator the event is created with nobody behind it', () => {
  const {run, seen} = fixture();

  run(FULL);

  assert.equal(seen.drafts[0].createdBy, null);
});

test('an address that is not an account still lets the event be written', () => {
  const {run, seen} = fixture({account: null});

  assert.equal(run([...FULL, '--admin', 'nadie@example.org']), 0);
  assert.equal(seen.drafts[0].createdBy, null);
});

test('the line it logs carries the identifier and what became of the window', () => {
  const {run, seen} = fixture();

  run(FULL);

  assert.equal(seen.logged[0].command, 'event:create');
  assert.equal(seen.logged[0].id, 'event-1');
  assert.equal(seen.logged[0].slot, null);
  assert.equal(seen.logged[0].at, '2026-12-18T10:00:00.000Z');
});

test('a refused window is logged by its code, not swallowed', () => {
  const {run, seen} = fixture({
    addSlot: {ok: false, error: {code: 'VALIDATION', params: {field: 'slotOverlap'}}},
  });

  run([...FULL, '--slot-start', '2026-12-19T10:00:00.000Z',
    '--slot-end', '2026-12-19T14:00:00.000Z']);

  assert.equal(seen.logged[0].slot, 'VALIDATION');
});