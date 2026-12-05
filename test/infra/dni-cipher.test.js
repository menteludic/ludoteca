import assert from 'node:assert/strict';
import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';
import test from 'node:test';

import {DniCipher} from '../../src/infra/crypto/dni-cipher.js';

/** 32 bytes of key, as `DNI_KEY` carries them. */
const KEY = Buffer.alloc(32, 7);
const cipher = DniCipher({crypto: {createCipheriv, createDecipheriv, randomBytes}, key: KEY});

test('the identifier comes back exactly as it went in', () => {
  assert.equal(cipher.decrypt(cipher.encrypt('12345678Z')), '12345678Z');
  assert.equal(cipher.decrypt(cipher.encrypt('X1234567L')), 'X1234567L');
});

test('two encryptions of the same identifier differ, because the nonce does', () => {
  const first = cipher.encrypt('12345678Z');
  const second = cipher.encrypt('12345678Z');

  assert.equal(first.equals(second), false);
  assert.equal(cipher.decrypt(first), cipher.decrypt(second));
});

test('the stored bytes carry no readable identifier', () => {
  const stored = cipher.encrypt('12345678Z');

  assert.equal(stored.toString('latin1').includes('12345678'), false);
  assert.equal(stored.toString('base64').includes('12345678'), false);
});

test('another key cannot read it, and it says so instead of throwing', () => {
  const other = DniCipher({
    crypto: {createCipheriv, createDecipheriv, randomBytes},
    key: Buffer.alloc(32, 9),
  });

  assert.equal(other.decrypt(cipher.encrypt('12345678Z')), null);
});

test('a damaged or truncated value is a failed read, not a crash', () => {
  const stored = cipher.encrypt('12345678Z');

  assert.equal(cipher.decrypt(stored.subarray(0, 10)), null);
  assert.equal(cipher.decrypt(Buffer.alloc(0)), null);
  assert.equal(cipher.decrypt(/** @type {any} */ (null)), null);
  assert.equal(cipher.decrypt(/** @type {any} */ ('no soy bytes')), null);
});

test('the module refuses a key that is not 32 bytes', () => {
  assert.throws(() => DniCipher({
    crypto: {createCipheriv, createDecipheriv, randomBytes},
    key: Buffer.alloc(16, 1),
  }), /32 bytes/);
  assert.throws(() => DniCipher({
    crypto: {createCipheriv, createDecipheriv, randomBytes},
  }), /32 bytes/);
});