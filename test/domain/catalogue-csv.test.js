import assert from 'node:assert/strict';
import test from 'node:test';

import {CatalogueCsv} from '../../src/domain/catalogue-csv.js';

const {render} = CatalogueCsv();

/** The rows of a table, without the line that names the columns. */
const rowsOf = (games) => render(games).split('\r\n').slice(1);

test('the catalogue leaves as a table with the columns it has', () => {
  const text = render([{id: 'g1', name: 'Catan', year: 1995, retired: false}]);

  assert.equal(text.split('\r\n')[0],
    'id,name,year,minPlayers,maxPlayers,minMinutes,maxMinutes,retired');
  assert.equal(rowsOf([{id: 'g1', name: 'Catan', year: 1995, retired: false}])[0],
    'g1,Catan,1995,,,,,0');
});

test('what the catalogue does not know leaves as an empty cell, not as a zero', () => {
  assert.equal(rowsOf([{id: 'g1', name: 'Catan', retired: false}])[0], 'g1,Catan,,,,,,0');
});

test('a game that is out of the catalogue says so', () => {
  assert.equal(rowsOf([{id: 'g1', name: 'Catan', retired: true}])[0], 'g1,Catan,,,,,,1');
});

test('a comma, a quote or a line break inside a name does not break the table', () => {
  const text = render([{id: 'g1', name: 'Catan, "el juego"\nsegunda línea', retired: false}]);

  assert.equal(text, 'id,name,year,minPlayers,maxPlayers,minMinutes,maxMinutes,retired\r\n'
    + 'g1,"Catan, ""el juego""\nsegunda línea",,,,,,0\r\n');
});

test('a catalogue with nothing in it still carries its columns', () => {
  assert.equal(render([]), 'id,name,year,minPlayers,maxPlayers,minMinutes,maxMinutes,retired\r\n');
});
