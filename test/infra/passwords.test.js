import assert from 'node:assert/strict';
import {scryptSync, randomBytes, timingSafeEqual} from 'node:crypto';
import test from 'node:test';

import {Passwords} from '../../src/infra/auth/passwords.js';

const passwords = Passwords({crypto: {scryptSync, randomBytes, timingSafeEqual}});

test('a hash verifies against its own password', () => {
  const stored = passwords.hash('correct horse battery staple');

  assert.equal(passwords.verify('correct horse battery staple', stored), true);
});

test('a hash rejects any other password', () => {
  const stored = passwords.hash('correct horse battery staple');

  assert.equal(passwords.verify('correct horse battery stapl', stored), false);
  assert.equal(passwords.verify('', stored), false);
});

test('the stored value never carries the password', () => {
  const stored = passwords.hash('correct horse battery staple');

  assert.equal(stored.includes('correct horse'), false);
  assert.match(stored, /^scrypt\$131072\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
});

test('two hashes of the same password differ, because the salt does', () => {
  const first = passwords.hash('correct horse battery staple');
  const second = passwords.hash('correct horse battery staple');

  assert.notEqual(first, second);
  assert.equal(passwords.verify('correct horse battery staple', second), true);
});

test('a damaged stored value is a failed verification, not a crash', () => {
  assert.equal(passwords.verify('anything', 'not-a-hash'), false);
  assert.equal(passwords.verify('anything', 'scrypt$131072$8$1$only-four-fields'), false);
  assert.equal(passwords.verify('anything', ''), false);
});
test('an empty password is refused, not hashed', () => {
  assert.throws(() => passwords.hash(''), /password is empty/);
  assert.throws(() => passwords.hash(/** @type {any} */ (undefined)), /password is empty/);
});

test('a stored value with other work factors is refused', () => {
  const stored = passwords.hash('correct horse battery staple');
  const cheaper = stored.replace('$131072$', '$16384$');

  assert.equal(passwords.verify('correct horse battery staple', cheaper), false);
});

test('a stored value whose key is too short is refused', () => {
  const stored = passwords.hash('correct horse battery staple');
  const fields = stored.split('$');
  fields[5] = Buffer.alloc(8).toString('base64');

  assert.equal(passwords.verify('correct horse battery staple', fields.join('$')), false);
});

test('the stored value carries exactly 32 salt bytes and 64 key bytes', () => {
  const [, , , , salt, key] = passwords.hash('correct horse battery staple').split('$');

  assert.equal(Buffer.from(/** @type {string} */ (salt), 'base64').length, 32);
  assert.equal(Buffer.from(/** @type {string} */ (key), 'base64').length, 64);
});

test('a password shorter than the policy is refused before hashing', () => {
  assert.equal(passwords.validate('corta'), 'password too short');
  assert.equal(passwords.validate(''), 'password too short');
  assert.equal(passwords.validate(/** @type {any} */ (undefined)), 'password too short');
  assert.equal(passwords.validate('doce letras!'), undefined);
  assert.equal(passwords.validate('una frase larga de verdad'), undefined);
});

test('a stored value with other work factors asks to be rewritten', () => {
  const stored = passwords.hash('correct horse battery staple');
  const older = stored.replace('$131072$', '$16384$');

  assert.equal(passwords.needsRehash(stored), false);
  assert.equal(passwords.needsRehash(older), true);
  assert.equal(passwords.needsRehash('not-a-hash'), true);
  assert.equal(passwords.needsRehash(''), true);
});

test('the seed of a hash is never the same twice, so two accounts do not share it', () => {
  const first = passwords.hash('una frase larga de verdad').split('$');
  const second = passwords.hash('una frase larga de verdad').split('$');

  assert.notEqual(first[4], second[4]);
  assert.notEqual(first[5], second[5]);
});
