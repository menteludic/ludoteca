/**
 * The token of a QR and the code beside it (P22, SEC-12, ADR-010, ADR-029).
 *
 * What matters here is that the clear value is not what is written down, and
 * that the code is something a person can read out without being asked twice.
 */

import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import test from 'node:test';

import {QrToken} from '../../src/infra/crypto/qr-token.js';

const build = () => QrToken({crypto: {randomBytes, createHash}});

test('the token is 128 bits (SEC-12)', () => {
  const {token} = build().draw();

  assert.equal(Buffer.from(token, 'base64url').length, 16);
});

test('what is written down is the digest, not the token', () => {
  const qr = build();
  const {token} = qr.draw();
  const stored = qr.digestOf(token);

  assert.equal(stored.length, 32);
  assert.deepEqual(stored, createHash('sha256').update(token, 'utf8').digest());
  assert.equal(stored.includes(token), false);
});

test('two requests never draw the same token', () => {
  const qr = build();
  const tokens = new Set(Array.from({length: 20}, () => qr.draw().token));

  assert.equal(tokens.size, 20);
});

test('the code is six characters (RF-401)', () => {
  const {code} = build().draw();

  assert.match(code, /^[23456789BCDFGHJKMNPQRSTVWXYZ]{6}$/);
});

test('the code has no vowels and nothing that is read as something else', () => {
  const qr = build();
  const drawn = Array.from({length: 50}, () => qr.draw().code).join('');

  assert.equal(/[AEIOU01IL]/.test(drawn), false);
});

test('the code changes from one request to the next', () => {
  const qr = build();
  const codes = new Set(Array.from({length: 20}, () => qr.draw().code));

  assert.ok(codes.size > 15);
});

test('the code is stored as a digest too, and it is not the token', () => {
  const qr = build();
  const {token, code} = qr.draw();

  assert.notDeepEqual(qr.digestOf(code), qr.digestOf(token));
  assert.equal(qr.digestOf(code).length, 32);
});

test('the module refuses to be built without the crypto', () => {
  assert.throws(() => QrToken({}), {message: 'QrToken needs the crypto'});
});
