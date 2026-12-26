import assert from 'node:assert/strict';
import test from 'node:test';

import {Catalogue} from '../../src/app/catalogue.js';
import {CatalogueCopy} from '../../src/domain/catalogue-copy.js';
import {CatalogueCsv} from '../../src/domain/catalogue-csv.js';
import {CatalogueForm} from '../../src/domain/catalogue-form.js';
import {Dependencies} from '../../src/domain/dependencies.js';
import {Result} from '../../src/domain/result.js';
import {Utilities} from '../../src/domain/utilities.js';

/** One instant, so nothing depends on the wall clock. */
const NOW = '2026-12-15T09:00:00.000Z';

/**
 * One game as the repository hands it out.
 *
 * @param {object} [over] Fields to change.
 * @returns {object} The game.
 */
const gameOf = (over) => ({
  id: 'g1', externalId: null, slug: null, name: 'Catan', searchName: 'catan',
  year: 1995, minPlayers: 3, maxPlayers: 4, minMinutes: 60, maxMinutes: 120,
  imageUrl: null, imagePath: null, imageStatus: 'none', isExpansion: false,
  baseExternalId: null, retired: false, createdAt: NOW, ...over,
});

/**
 * Builds the use cases over a repository that remembers what it was asked.
 *
 * The rules are the real ones: only the storage is a double.
 *
 * @param {{games?: object[], onLoan?: string[]}} [over] What the repository holds.
 * @returns {{catalogue: object, seen: object}} The use cases and what they did.
 */
const fixture = (over = {}) => {
  const seen = {inserted: [], retired: []};
  const games = over.games ?? [gameOf({})];
  const onLoan = over.onLoan ?? [];

  const catalogue = Catalogue({
    dependencies: Dependencies(),
    admin: {
      findById: (id) => games.find((game) => game.id === id) ?? null,
      searchAll: (term) => games.filter((game) => game.name.toLowerCase()
        .includes(term.toLowerCase())),
      all: () => games,
      insertOne: (game, now) => {
        seen.inserted.push({game, now});

        return `new-${seen.inserted.length}`;
      },
      setRetired: ({id, retired}) => {
        seen.retired.push({id, retired});

        return games.some((game) => game.id === id);
      },
      isOnLoan: (id) => onLoan.includes(id),
      namesLike: (base) => games.map((game) => game.name)
        .filter((name) => name === base || name.startsWith(`${base} (`)),
    },
    form: CatalogueForm({utilities: Utilities()}),
    copy: CatalogueCopy(),
    csv: CatalogueCsv(),
    result: Result(),
    clock: () => NOW,
  });

  return {catalogue, seen};
};

test('the list carries what stops a game from being taken out', () => {
  const {catalogue} = fixture({
    games: [gameOf({}), gameOf({id: 'g2', name: 'Uno', retired: true})],
    onLoan: ['g1'],
  });

  assert.deepEqual(catalogue.list(''), [
    {id: 'g1', name: 'Catan', year: 1995, isExpansion: false, retired: false, onLoan: true},
    {id: 'g2', name: 'Uno', year: 1995, isExpansion: false, retired: true, onLoan: false},
  ]);
});

test('the search of the administration reads what left the catalogue too', () => {
  const {catalogue} = fixture({games: [gameOf({}), gameOf({id: 'g2', name: 'Uno', retired: true})]});

  assert.deepEqual(catalogue.list('uno').map((line) => line.id), ['g2']);
});

test('a game written by hand is written with what the form sent', () => {
  const {catalogue, seen} = fixture();

  const outcome = catalogue.create({name: ' Catan ', year: '1995', minPlayers: '3'});

  assert.equal(outcome.ok, true);
  assert.equal(seen.inserted[0].game.name, 'Catan');
  assert.equal(seen.inserted[0].game.year, 1995);
  assert.equal(seen.inserted[0].game.minPlayers, 3);
  assert.equal(seen.inserted[0].game.maxMinutes, null);
  assert.equal(seen.inserted[0].now, NOW);
});

test('a game without a name is refused, naming the field and the whole list', () => {
  const {catalogue, seen} = fixture();

  const outcome = catalogue.create({name: '', year: 'mil'});

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'VALIDATION');
  assert.equal(outcome.error.params.field, 'name');
  assert.deepEqual(outcome.error.params.fields, [
    {field: 'name', code: 'REQUIRED'},
    {field: 'year', code: 'NOT_A_NUMBER'},
  ]);
  assert.equal(seen.inserted.length, 0);
});

test('a copy of a game is the next one, with the numbers of the original', () => {
  const {catalogue, seen} = fixture({
    games: [gameOf({}), gameOf({id: 'g2', name: 'Catan (2)'})],
  });

  const outcome = catalogue.duplicate('g1');

  assert.equal(outcome.ok, true);
  assert.equal(seen.inserted[0].game.name, 'Catan (3)');
  assert.equal(seen.inserted[0].game.minPlayers, 3);
  assert.equal(seen.inserted[0].game.year, 1995);
});

test('copying a game that is not there answers not found', () => {
  const {catalogue, seen} = fixture();

  const outcome = catalogue.duplicate('no-such-game');

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'NOT_FOUND');
  assert.equal(seen.inserted.length, 0);
});

test('a game that is in somebody hands is not taken out of the catalogue', () => {
  const {catalogue, seen} = fixture({onLoan: ['g1']});

  const outcome = catalogue.setRetired('g1', true);

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'GAME_ON_LOAN');
  assert.equal(seen.retired.length, 0);
});

test('a game that came back is taken out, and put back', () => {
  const {catalogue, seen} = fixture();

  assert.equal(catalogue.setRetired('g1', true).ok, true);
  assert.deepEqual(seen.retired[0], {id: 'g1', retired: true});
  assert.equal(catalogue.setRetired('g1', false).ok, true);
  assert.deepEqual(seen.retired[1], {id: 'g1', retired: false});
});

test('taking out a game that is not there answers not found', () => {
  const {catalogue} = fixture();

  const outcome = catalogue.setRetired('no-such-game', true);

  assert.equal(outcome.ok, false);
  assert.equal(outcome.error.code, 'NOT_FOUND');
});

test('the file carries the whole catalogue, what left included', () => {
  const {catalogue} = fixture({
    games: [gameOf({}), gameOf({id: 'g2', name: 'Uno', retired: true})],
  });

  const text = catalogue.exportCsv();

  assert.equal(text.split('\r\n').length, 4);
  assert.match(text, /Catan/);
  assert.match(text, /Uno/);
});

test('the module says what it needs when a dependency does not arrive', () => {
  assert.throws(() => Catalogue({}), /Catalogue needs dependencies/);
  assert.throws(() => Catalogue({dependencies: Dependencies()}), /needs admin/);
});
