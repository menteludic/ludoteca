import assert from 'node:assert/strict';
import test from 'node:test';

import {GameSearch} from '../../src/domain/game-search.js';

const {normalize, matches} = GameSearch();

test('the search text drops capitals, accents and the marks above the letters', () => {
  assert.equal(normalize('Catán'), 'catan');
  assert.equal(normalize('Puerto Rico'), 'puerto rico');
  assert.equal(normalize('CÓRCEGA'), 'corcega');
  assert.equal(normalize('Año de la Perdiz'), 'ano de la perdiz');
});

test('the spaces around a name are not part of it', () => {
  assert.equal(normalize('  Catan   Junior  '), 'catan junior');
});

test('a term finds the name whatever the accents or the capitals', () => {
  assert.equal(matches('catan', 'Catán'), true);
  assert.equal(matches('CATÁN', 'catan'), true);
  assert.equal(matches('perdiz', 'Año de la Perdiz'), true);
});

test('a term finds a word inside the name, not only the beginning', () => {
  assert.equal(matches('rico', 'Puerto Rico'), true);
});

test('a term that is not there does not match', () => {
  assert.equal(matches('carcassonne', 'Catán'), false);
});

test('an empty answer from the player matches everything, so the list is not empty', () => {
  assert.equal(matches('', 'Catán'), true);
  assert.equal(matches('   ', 'Catán'), true);
});

test('a name that is not text does not match anything', () => {
  assert.equal(matches('catan', null), false);
  assert.equal(matches('catan', 42), false);
});