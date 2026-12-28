import assert from 'node:assert/strict';
import test from 'node:test';

import {CatalogueForm} from '../../src/domain/catalogue-form.js';
import {Utilities} from '../../src/domain/utilities.js';

const {refusals, entryOf} = CatalogueForm({utilities: Utilities()});

/** A draft with a name, so the numbers are what is being asked about. */
const withName = (over) => ({name: 'Catan', ...over});

test('a game without a name is refused, naming the field', () => {
  assert.deepEqual(refusals({name: '   '}), [{field: 'name', code: 'REQUIRED'}]);
  assert.deepEqual(refusals({}), [{field: 'name', code: 'REQUIRED'}]);
});

test('a complete draft is not refused', () => {
  assert.deepEqual(refusals(withName({
    year: '1995', minPlayers: '3', maxPlayers: '4', minMinutes: '60', maxMinutes: '120',
  })), []);
});

test('a draft that left the numbers empty is not refused', () => {
  assert.deepEqual(refusals(withName({})), []);
});

test('a number that is not a whole number above zero is refused where it was written', () => {
  assert.deepEqual(refusals(withName({year: 'mil'})), [{field: 'year', code: 'NOT_A_NUMBER'}]);
  assert.deepEqual(refusals(withName({minPlayers: '3,5'})),
    [{field: 'minPlayers', code: 'NOT_A_NUMBER'}]);
  assert.deepEqual(refusals(withName({maxMinutes: '0'})),
    [{field: 'maxMinutes', code: 'NOT_A_NUMBER'}]);
});

test('every field that is wrong is named, not only the first', () => {
  assert.deepEqual(refusals({name: '', year: 'mil', maxMinutes: 'x'}), [
    {field: 'name', code: 'REQUIRED'},
    {field: 'year', code: 'NOT_A_NUMBER'},
    {field: 'maxMinutes', code: 'NOT_A_NUMBER'},
  ]);
});

test('a draft that left the numbers empty brings no numbers at all', () => {
  assert.deepEqual(entryOf({name: ' Catan ', year: '', minPlayers: '', maxPlayers: '',
    minMinutes: '', maxMinutes: ''}), {
    name: 'Catan', year: null, minPlayers: null, maxPlayers: null, minMinutes: null,
    maxMinutes: null, isExpansion: false,
  });
});

test('a draft with numbers brings them as numbers', () => {
  assert.deepEqual(entryOf({name: 'Catan', year: '1995', minPlayers: '3', maxPlayers: '4',
    minMinutes: '60', maxMinutes: '120', isExpansion: 'on'}), {
    name: 'Catan', year: 1995, minPlayers: 3, maxPlayers: 4, minMinutes: 60, maxMinutes: 120,
    isExpansion: true,
  });
});
