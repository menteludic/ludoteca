import assert from 'node:assert/strict';
import test from 'node:test';

import {CatalogueCopy} from '../../src/domain/catalogue-copy.js';

const {baseOf, nextCopyName} = CatalogueCopy();

test('the base of a name is the name without the number of its copy', () => {
  assert.equal(baseOf('Catan'), 'Catan');
  assert.equal(baseOf('Catan (2)'), 'Catan');
  assert.equal(baseOf('Catan (12)'), 'Catan');
});

test('a parenthesis that does not carry a number is part of the name', () => {
  assert.equal(baseOf('Catan (edición especial)'), 'Catan (edición especial)');
  assert.equal(baseOf('Catan 2'), 'Catan 2');
});

test('the first copy of a game is the second one of the catalogue', () => {
  assert.equal(nextCopyName('Catan', []), 'Catan (2)');
  assert.equal(nextCopyName('Catan', ['Catan']), 'Catan (2)');
});

test('a second copy of a game that already has one is the third', () => {
  assert.equal(nextCopyName('Catan', ['Catan', 'Catan (2)']), 'Catan (3)');
});

test('copying a copy names the next copy of the same game', () => {
  assert.equal(nextCopyName('Catan (2)', ['Catan', 'Catan (2)']), 'Catan (3)');
});

test('a number that is already taken is never given twice', () => {
  assert.equal(nextCopyName('Catan', ['Catan', 'Catan (3)']), 'Catan (4)');
});
