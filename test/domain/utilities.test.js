import assert from 'node:assert/strict';
import test from 'node:test';

import {Utilities} from '../../src/domain/utilities.js';

const {isString, hasLengthAtLeast, isPositiveWholeNumber, isEmail} = Utilities();

test('isString answers true only for text', () => {
  assert.equal(isString('hola'), true);
  assert.equal(isString(''), true);
  assert.equal(isString(42), false);
  assert.equal(isString(null), false);
  assert.equal(isString(undefined), false);
  assert.equal(isString({}), false);
  assert.equal(isString(['a']), false);
});

test('hasLengthAtLeast answers by length, and does not break on a non-string', () => {
  const hasThree = hasLengthAtLeast(3);

  assert.equal(hasThree('abcd'), true);
  assert.equal(hasThree('abc'), true);
  assert.equal(hasThree('ab'), false);
  assert.equal(hasLengthAtLeast(0)(''), true);
  assert.equal(hasLengthAtLeast(1)(null), false);
});

test('hasLengthAtLeast is curried, so the rule reads as a predicate', () => {
  const isLongEnough = hasLengthAtLeast(12);

  assert.equal(typeof isLongEnough, 'function');
  assert.equal(isLongEnough('doce letras!'), true);
  assert.equal(isLongEnough('corta'), false);
});

test('isPositiveWholeNumber answers for text that carries a whole number above zero', () => {
  assert.equal(isPositiveWholeNumber('42'), true);
  assert.equal(isPositiveWholeNumber('131072'), true);
  assert.equal(isPositiveWholeNumber('0'), false);
  assert.equal(isPositiveWholeNumber('-1'), false);
  assert.equal(isPositiveWholeNumber('4.2'), false);
  assert.equal(isPositiveWholeNumber(''), false);
  assert.equal(isPositiveWholeNumber('hola'), false);
  assert.equal(isPositiveWholeNumber(null), false);
});

test('the module cannot be swapped from outside', () => {
  const utilities = Utilities();

  assert.throws(() => {
    /** @type {any} */ (utilities).isString = () => true;
  }, TypeError);
  assert.equal(utilities.isString(1), false);
  assert.equal(Object.isFrozen(utilities), true);
});

test('isEmail asks for the shape of an address, nothing more', () => {
  assert.equal(isEmail('ana@example.org'), true);
  assert.equal(isEmail('ana.perez+lista@sub.example.co.uk'), true);
  assert.equal(isEmail('ana@example'), false);
  assert.equal(isEmail('ana example@org'), false);
  assert.equal(isEmail('@example.org'), false);
  assert.equal(isEmail('ana@'), false);
  assert.equal(isEmail(''), false);
  assert.equal(isEmail(null), false);
});
