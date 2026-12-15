import assert from 'node:assert/strict';
import test from 'node:test';

import {ImportCollectionCommand} from '../../src/bootstrap/import-collection.js';
import {CollectionEntry} from '../../src/domain/collection-entry.js';
import {Dependencies} from '../../src/domain/dependencies.js';

const dependencies = Dependencies();

/** One raw game, as the source serves it. */
const RAW = {id: 'ext-1', slug: 'catan', name: 'Catán', minPlayerCount: 3, maxPlayerCount: 4};

/**
 * Builds the command over doubles.
 *
 * @param {object} [over] What to change in the configuration.
 * @returns {{run: Function, stored: object[], written: object[], logged: object[]}} The
 *   command and what it did.
 */
const commandOver = (over) => {
  const stored = [];
  const written = [];
  const logged = [];

  const command = ImportCollectionCommand({
    dependencies,
    sourceOf: () => ({fetchPage: async () => ({total: 1, games: [RAW]})}),
    entry: CollectionEntry(),
    catalogue: {
      upsertMany: (entries, now) => {
        stored.push({entries, now});

        return {inserted: entries.length, updated: 0};
      },
    },
    option: (args, flag) => {
      const index = args.indexOf(flag);

      return index === -1 ? null : args[index + 1] ?? null;
    },
    clock: () => '2026-12-15T09:00:00.000Z',
    log: (event) => logged.push(event),
    write: (path, body) => written.push({path, body}),
    defaultUser: 'menteludic',
    indentSpaces: 2,
    ...over,
  });

  return {run: command.run, stored, written, logged};
};

test('without --store nothing is written to the catalogue', async () => {
  const {run, stored, logged} = commandOver();

  const code = await run([]);

  assert.equal(code, 0);
  assert.deepEqual(stored, []);
  assert.equal(logged[0].stored, null);
});

test('with --store the entries go to the catalogue with the instant of the run', async () => {
  const {run, stored, logged} = commandOver();

  await run(['--store']);

  assert.equal(stored.length, 1);
  assert.equal(stored[0].entries.length, 1);
  assert.equal(stored[0].now, '2026-12-15T09:00:00.000Z');
  assert.deepEqual(logged[0].stored, {inserted: 1, updated: 0});
});

test('the file and the catalogue can both be written in the same run', async () => {
  const {run, written, stored} = commandOver();

  await run(['--store', '--out', '/tmp/collection.json']);

  assert.equal(written.length, 1);
  assert.equal(written[0].path, '/tmp/collection.json');
  assert.equal(JSON.parse(written[0].body).entries[0].name, 'Catán');
  assert.equal(stored.length, 1);
});

test('storing without a catalogue says what is missing instead of writing nothing', async () => {
  const {run} = commandOver({catalogue: null});

  await assert.rejects(() => run(['--store']), /needs the catalogue to store/);
});

test('the command says what it needs when a dependency does not arrive', () => {
  assert.throws(() => ImportCollectionCommand({}), /ImportCollectionCommand needs dependencies/);
  assert.throws(() => ImportCollectionCommand({dependencies}),
    /ImportCollectionCommand needs sourceOf/);
});