import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {GameSearch} from '../../src/domain/game-search.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Games} from '../../src/infra/sqlite/games.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';

const dependencies = Dependencies();
const {normalize} = GameSearch();

/** One instant, so the rows do not depend on the wall clock. */
const NOW = '2026-12-15T09:00:00.000Z';

/**
 * Builds a database with the catalogue schema applied.
 *
 * @returns {{games: object, database: object, close: () => void}} Fixture.
 */
const fixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-games-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => NOW}).apply();

  let drawn = 0;

  return {
    database,
    games: Games({dependencies, database, newId: () => `game-${++drawn}`}),
    close: () => database.close(),
  };
};

/**
 * One entry as the importer produces it.
 *
 * @param {object} [over] Fields to change.
 * @returns {object} The entry.
 */
const entryOf = (over) => ({
  externalId: 'ext-1',
  slug: 'catan',
  name: 'Catán',
  yearPublished: 1995,
  minPlayers: 3,
  maxPlayers: 4,
  minMinutes: 60,
  maxMinutes: 120,
  imageUrl: 'https://images.example/catan.jpg',
  isExpansion: false,
  baseExternalId: null,
  ...over,
});

test('the entries of the collection are stored once and read back whole', () => {
  const {games, close} = fixture();

  const stored = games.upsertMany([entryOf({})], NOW);

  assert.deepEqual(stored, {inserted: 1, updated: 0});

  const found = games.findByExternalId('ext-1');
  assert.equal(found?.name, 'Catán');
  assert.equal(found?.minPlayers, 3);
  assert.equal(found?.maxMinutes, 120);
  assert.equal(found?.isExpansion, false);
  assert.equal(found?.imageUrl, 'https://images.example/catan.jpg');
  assert.equal(found?.createdAt, NOW);
  close();
});

test('importing twice leaves the same catalogue instead of a second copy', () => {
  const {games, close} = fixture();

  games.upsertMany([entryOf({}), entryOf({externalId: 'ext-2', slug: 'uno', name: 'Uno'})], NOW);
  const second = games.upsertMany([
    entryOf({}),
    entryOf({externalId: 'ext-2', slug: 'uno', name: 'Uno'}, NOW),
  ], NOW);

  assert.deepEqual(second, {inserted: 0, updated: 2});
  assert.equal(games.all().length, 2);
  close();
});

test('a game that changed in the source is updated, not duplicated', () => {
  const {games, close} = fixture();

  games.upsertMany([entryOf({})], NOW);
  games.upsertMany([entryOf({name: 'Catan', maxPlayers: 6})], NOW);

  const found = games.findByExternalId('ext-1');
  assert.equal(found?.name, 'Catan');
  assert.equal(found?.maxPlayers, 6);
  assert.equal(games.all().length, 1);
  close();
});

test('the search finds a name without accents and without capitals', () => {
  const {games, close} = fixture();

  games.upsertMany([
    entryOf({}),
    entryOf({externalId: 'ext-2', slug: 'perdiz', name: 'Año de la Perdiz'}),
    entryOf({externalId: 'ext-3', slug: 'rico', name: 'Puerto Rico'}),
  ], NOW);

  assert.deepEqual(games.search('catan').map((game) => game.name), ['Catán']);
  assert.deepEqual(games.search('ANO').map((game) => game.name), ['Año de la Perdiz']);
  assert.deepEqual(games.search('perdiz').map((game) => game.name), ['Año de la Perdiz']);
  assert.deepEqual(games.search('rico').map((game) => game.name), ['Puerto Rico']);
  close();
});

test('the search leaves out what is retired', () => {
  const {games, close} = fixture();

  const id = games.findByExternalId('ext-1')?.id ?? 'none';
  games.upsertMany([entryOf({})], NOW);
  const stored = games.findByExternalId('ext-1');

  assert.notEqual(stored, null);
  assert.equal(games.setRetired({id: stored?.id ?? id, retired: true}), true);
  assert.deepEqual(games.search('catan'), []);
  assert.equal(games.all().length, 1);
  close();
});

test('an empty search answers the whole catalogue, ordered by name', () => {
  const {games, close} = fixture();

  games.upsertMany([
    entryOf({externalId: 'b', slug: 'zeta', name: 'Zeta'}),
    entryOf({externalId: 'a', slug: 'alfa', name: 'Alfa'}),
  ], NOW);

  assert.deepEqual(games.search('').map((game) => game.name), ['Alfa', 'Zeta']);
  assert.deepEqual(games.search('   ').map((game) => game.name), ['Alfa', 'Zeta']);
  close();
});

test('the entries are counted by what they were, not by what they are called', () => {
  const {games, close} = fixture();

  const stored = games.upsertMany([
    entryOf({}),
    entryOf({externalId: 'ext-9', slug: 'uno', name: 'Uno'}),
    entryOf({externalId: 'ext-9', slug: 'uno-copia', name: 'Uno (copia)'}),
  ], NOW);

  assert.deepEqual(stored, {inserted: 2, updated: 1});
  assert.equal(games.all().length, 2);
  close();
});

test('the module says what it needs when a dependency does not arrive', () => {
  assert.throws(() => Games({}), /Games needs dependencies/);
  assert.throws(() => Games({dependencies}), /Games needs database, newId/);
});

test('the search text of a game is the normalised name', () => {
  const {games, close} = fixture();

  games.upsertMany([entryOf({})], NOW);

  assert.equal(normalize('Catán'), 'catan');
  assert.equal(games.findByExternalId('ext-1')?.searchName, 'catan');
  close();
});

test('an entry that brings nothing but its name and its identifier is stored empty', () => {
  const {games, close} = fixture();

  games.upsertMany([{
    externalId: 'ext-min', slug: null, name: 'Mínimo', yearPublished: null,
    minPlayers: null, maxPlayers: null, minMinutes: null, maxMinutes: null,
    imageUrl: null, isExpansion: false, baseExternalId: null,
  }], NOW);

  const found = games.findByExternalId('ext-min');
  assert.equal(found?.name, 'Mínimo');
  assert.equal(found?.year, null);
  assert.equal(found?.minPlayers, null);
  assert.equal(found?.imageUrl, null);
  assert.equal(found?.searchName, 'minimo');
  close();
});

test('an entry that cannot be written leaves the catalogue as it was', () => {
  const {games, close} = fixture();

  games.upsertMany([entryOf({})], NOW);

  assert.throws(() => games.upsertMany([
    entryOf({externalId: 'ext-2', slug: 'dos', name: 'Dos'}),
    // The name is what makes a game; without it the row cannot exist.
    /** @type {*} */ ({externalId: 'ext-3', name: null}),
  ], NOW));

  assert.equal(games.all().length, 1);
  assert.equal(games.findByExternalId('ext-2'), null);
  close();
});

test('taking out a game that is not there answers false', () => {
  const {games, close} = fixture();

  assert.equal(games.setRetired({id: 'no-such-game', retired: true}), false);
  close();
});
