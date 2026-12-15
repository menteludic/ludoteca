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

test('a value that is not text normalises to nothing', () => {
  assert.equal(normalise(42), null);
  assert.equal(normalise(undefined), null);
  assert.equal(normalise({}), null);
  assert.equal(normalise(['12345678Z']), null);
});

test('spaces and dashes alone are not an identifier', () => {
  assert.equal(normalise('   '), null);
  assert.equal(normalise('--'), null);
  assert.equal(isValid('   '), false);
});

test('nine characters that follow no shape are not an identifier', () => {
  assert.equal(isValid('1234ABCDE'), false);
  assert.equal(isValid('A2345678Z'), false);
  assert.equal(mask('1234ABCDE'), '***BCDE');
});

test('a mask of a short text keeps nothing, even when it has characters', () => {
  assert.equal(mask('12345678'), '***');
});

test('a lowercase identifier is the same identifier', () => {
  assert.equal(isValid('12345678z'), true);
  assert.equal(mask('12345678z'), '***678Z');
});