import assert from 'node:assert/strict';
import test from 'node:test';

import {Dni} from '../../src/domain/dni.js';

const {mask, isValid, normalise} = Dni();

test('a valid identifier is written with eight digits and its control letter', () => {
  assert.equal(normalise(' 12345678 z '), '12345678Z');
  assert.equal(normalise('12345678-Z'), '12345678Z');
  assert.equal(normalise('X1234567L'), 'X1234567L');
});

test('the control letter is checked, not assumed', () => {
  assert.equal(isValid('12345678Z'), true);
  assert.equal(isValid('12345678A'), false);
  assert.equal(isValid('1234567'), false);
  assert.equal(isValid('123456789'), false);
  assert.equal(isValid('ABCDEFGHZ'), false);
  assert.equal(isValid(''), false);
  assert.equal(isValid(null), false);
});

test('a foreigner identifier keeps its leading letter and passes the same check', () => {
  assert.equal(isValid('X1234567L'), true);
  assert.equal(isValid('X1234567T'), false);
  assert.equal(isValid('Y1234567X'), true);
  assert.equal(isValid('Z1234567R'), true);
});

test('the mask keeps the four characters a person needs and hides the rest', () => {
  assert.equal(mask('12345678Z'), '***678Z');
  assert.equal(mask('X1234567L'), '***567L');
});

test('a mask of something that is not an identifier hides everything', () => {
  assert.equal(mask(''), '***');
  assert.equal(mask(null), '***');
  assert.equal(mask('123'), '***');
});