import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {CollectionImport} from '../../src/app/collection-import.js';
import {CollectionEntry} from '../../src/domain/collection-entry.js';

const dependencies = Dependencies();

/**
 * Builds a source over a fixed collection, served in pages.
 *
 * @param {object[]} games Every game of the collection.
 * @param {number} [size] Games per page.
 * @returns {{source: object, asked: number[]}} Source and the pages asked for.
 */
const sourceOver = (games, size = 2) => {
  const asked = [];
  const source = {
    fetchPage: async (index) => {
      asked.push(index);

      return {total: games.length, games: games.slice(index * size, (index + 1) * size)};
    },
  };

  return {source, asked};
};

/**
 * Builds a small game as the collection hands it in.
 *
 * @param {number} n Number of the game.
 * @returns {object} Raw game.
 */
const game = (n) => ({id: `id-${n}`, slug: `juego-${n}`, name: `Juego ${n}`});

test('the import reads every page and stops when the collection ends', async () => {
  const {source, asked} = sourceOver([game(1), game(2), game(3), game(4), game(5)]);
  const importer = CollectionImport({dependencies, source, entry: CollectionEntry()});

  const result = await importer.run();

  assert.deepEqual(asked, [0, 1, 2]);
  assert.equal(result.entries.length, 5);
  assert.equal(result.total, 5);
});

test('the import does not ask for a page past the total it was told', async () => {
  const {source, asked} = sourceOver([game(1), game(2), game(3), game(4)]);
  const importer = CollectionImport({dependencies, source, entry: CollectionEntry()});

  await importer.run();

  assert.deepEqual(asked, [0, 1]);
});

test('a source that promises more than it serves stops on the first empty page', async () => {
  const asked = [];
  const lying = {
    fetchPage: async (index) => {
      asked.push(index);

      return index === 0 ? {total: 99, games: [game(1), game(2)]} : {total: 99, games: []};
    },
  };
  const importer = CollectionImport({dependencies, source: lying, entry: CollectionEntry()});

  const result = await importer.run();

  assert.deepEqual(asked, [0, 1]);
  assert.equal(result.entries.length, 2);
});

test('a game that is not one is left out and counted', async () => {
  const {source} = sourceOver([game(1), {id: '', name: 'sin id'}, game(3)]);
  const importer = CollectionImport({dependencies, source, entry: CollectionEntry()});

  const result = await importer.run();

  assert.equal(result.entries.length, 2);
  assert.equal(result.skipped, 1);
});

test('an empty collection is an empty import, not an endless one', async () => {
  const {source, asked} = sourceOver([]);
  const importer = CollectionImport({dependencies, source, entry: CollectionEntry()});

  const result = await importer.run();

  assert.deepEqual(result.entries, []);
  assert.deepEqual(asked, [0]);
});

test('the entries come out in the order the source served them', async () => {
  const {source} = sourceOver([game(3), game(1), game(2)], 1);
  const importer = CollectionImport({dependencies, source, entry: CollectionEntry()});

  const result = await importer.run();

  assert.deepEqual(result.entries.map((one) => one.name), ['Juego 3', 'Juego 1', 'Juego 2']);
});

test('the importer refuses to be built without a source and a reader', () => {
  assert.throws(() => CollectionImport(), /CollectionImport needs/);
  assert.throws(() => CollectionImport({dependencies, source: {fetchPage: async () => ({})}}),
    /CollectionImport needs/);
});

test('CollectionImport says it needs the dependency checks when they do not arrive', () => {
  assert.throws(() => CollectionImport(), /CollectionImport needs dependencies/);
});
