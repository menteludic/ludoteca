import assert from 'node:assert/strict';
import test from 'node:test';

import {KeyMaterial} from '../../src/infra/crypto/key-material.js';

const {keyFrom} = KeyMaterial();

/** A key of 32 bytes, written the way `openssl rand -hex 32` writes it. */
const HEX_KEY = '7f3a9c0d5e1b2846a4c6f80e2b9d1375cd46e08fb1a27953746e8f0a2c5d9b31';

/** The same 32 bytes, written the way `openssl rand -base64 32` writes them. */
const BASE64_KEY = Buffer.from(HEX_KEY, 'hex').toString('base64');

test('a key written in hexadecimal is read as 32 bytes', () => {
  const key = keyFrom(HEX_KEY);

  assert.notEqual(key, null);
  assert.equal(key.length, 32);
  assert.equal(key.toString('hex'), HEX_KEY);
});

test('a key written in base64 is read as the same 32 bytes', () => {
  const key = keyFrom(BASE64_KEY);

  assert.notEqual(key, null);
  assert.equal(key.length, 32);
  assert.equal(key.toString('hex'), HEX_KEY);
});

test('the two ways of writing the same key give the same bytes', () => {
  assert.deepEqual(keyFrom(HEX_KEY), keyFrom(BASE64_KEY));
});

test('a key in capital letters is the same key', () => {
  assert.deepEqual(keyFrom(HEX_KEY.toUpperCase()), keyFrom(HEX_KEY));
});

test('the spaces a .env leaves around the value are not part of the key', () => {
  assert.deepEqual(keyFrom(`  ${BASE64_KEY}  `), keyFrom(BASE64_KEY));
});

test('a key that is not 32 bytes is not a key', () => {
  assert.equal(keyFrom('7f3a9c'), null);
  assert.equal(keyFrom(Buffer.from('0123456789abcdef', 'hex').toString('base64')), null);
  assert.equal(keyFrom(Buffer.from(Array.from({length: 48}, (_, i) => i + 1)).toString('base64')),
    null);
});

test('a shorter hexadecimal string is not a key, even when it decodes', () => {
  assert.equal(keyFrom(HEX_KEY.slice(0, 62)), null);
});

test('text that is neither hexadecimal nor base64 is not a key', () => {
  assert.equal(keyFrom('una frase que nadie deberia usar como clave'), null);
  assert.equal(keyFrom('zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz'), null);
});

test('an empty or missing value is not a key', () => {
  assert.equal(keyFrom(''), null);
  assert.equal(keyFrom('   '), null);
  assert.equal(keyFrom(null), null);
  assert.equal(keyFrom(undefined), null);
  assert.equal(keyFrom(42), null);
});

test('base64 with a trailing character changed is refused, not decoded', () => {
  const tampered = `${BASE64_KEY.slice(0, 42)}${BASE64_KEY.slice(42) === '==' ? '!' : '!'}=`;

  assert.equal(keyFrom(tampered), null);
});

test('the module exposes one operation and cannot be extended from outside', () => {
  const material = KeyMaterial();

  assert.deepEqual(Object.keys(material), ['keyFrom']);
  assert.equal(Object.isFrozen(material), true);
});