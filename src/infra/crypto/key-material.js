/**
 * The key the encryption at rest is built with, read from its written form.
 *
 * A key of 32 bytes can be written in two ways and both are correct:
 * `openssl rand -hex 32` writes 64 hexadecimal characters, `openssl rand
 * -base64 32` writes 44 characters of base64. The first runbook of this project
 * said base64 while the code asked for hexadecimal, so a correct secret stopped
 * the container at start-up. They are the same 32 bytes: read both.
 *
 * The module exposes one operation and nothing else: `keyFrom`. Anything that is
 * not exactly 32 bytes is `null`; the caller decides whether that stops the
 * process.
 */

import * as R from 'ramda';

/** Bytes of an AES-256 key. */
const KEY_BYTES = 32;
/** A byte written in hexadecimal takes two characters. */
const HEX_CHARS_PER_BYTE = 2;
/** Characters of a key of 32 bytes written in hexadecimal. */
const HEX_LENGTH = KEY_BYTES * HEX_CHARS_PER_BYTE;
/** A key written in hexadecimal carries nothing but hexadecimal digits. */
const HEX_DIGITS = /^[0-9a-fA-F]+$/;

/**
 * Builds the reader of key material.
 *
 * @returns {{keyFrom: (text: *) => Buffer | null}} Frozen module.
 */
const KeyMaterial = () => {
  /**
   * Tells whether a text is a key written in hexadecimal.
   *
   * @param {string} text The value as it arrived.
   * @returns {boolean} True when it is 64 hexadecimal characters.
   */
  const _isHexKey = (text) => text.length === HEX_LENGTH && HEX_DIGITS.test(text);

  /**
   * Tells whether a text is a key written in base64.
   *
   * The check decodes and writes it back: a text that does not survive the round
   * trip is not a base64 key, it is a text that happens to decode to 32 bytes.
   *
   * @param {string} text The value as it arrived.
   * @returns {boolean} True when it is 32 bytes of canonical base64.
   */
  const _isBase64Key = (text) => {
    const bytes = Buffer.from(text, 'base64');

    return bytes.length === KEY_BYTES && bytes.toString('base64') === text;
  };

  /**
   * Reads a key written in hexadecimal.
   *
   * @param {string} text 64 hexadecimal characters.
   * @returns {Buffer} The 32 bytes.
   */
  const _hexKeyOf = (text) => Buffer.from(text, 'hex');

  /**
   * Reads a key written in base64.
   *
   * @param {string} text 44 characters of base64.
   * @returns {Buffer} The 32 bytes.
   */
  const _base64KeyOf = (text) => Buffer.from(text, 'base64');

  /**
   * Answers that a text is not a key.
   *
   * @returns {null} Nothing.
   */
  const _noKey = () => null;

  /**
   * Reads the value in the way it is written: hexadecimal, base64, or nothing.
   */
  const readKey = R.cond([
    [_isHexKey, _hexKeyOf],
    [_isBase64Key, _base64KeyOf],
    [R.T, _noKey],
  ]);

  /**
   * Reads a key from the way it is written.
   *
   * @param {*} text The value as it arrived, whatever it is.
   * @returns {Buffer | null} The 32 bytes, or `null` when it is not a key.
   */
  const keyFrom = (text) => {
    const value = typeof text === 'string' ? text.trim() : '';

    return readKey(value);
  };

  return Object.freeze({keyFrom});
};

export {KeyMaterial};