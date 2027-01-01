/**
 * The token a QR carries and the short code that goes with it (P22, SEC-12,
 * ADR-010, ADR-029).
 *
 * The token is 128 random bits and never comes back from the database: what is
 * written down is its SHA-256, and the clear value exists only in the answer to
 * the request that drew it. The code is a second secret, six characters long,
 * from an alphabet with no vowels and with nothing that is read as something
 * else —it is said out loud and typed on a tablet, and a `0` taken for an `O` is
 * a person at the counter who cannot deliver a game.
 *
 * This file does not read the environment: the random source and the digest
 * arrive in `config`, as everywhere outside `src/bootstrap/`.
 */

/** Bytes of the token: 128 bits, as SEC-12 fixes. */
const TOKEN_BYTES = 16;

/** Characters of the code, as RF-401 fixes. */
const CODE_LENGTH = 6;

/** The characters a code is made of: no vowels, and no `0`, `1`, `I`, `L` or `O`. */
const CODE_ALPHABET = '23456789BCDFGHJKMNPQRSTVWXYZ';

/** Values one byte can take. */
const BYTE_RANGE = 256;

/**
 * Bytes that keep the draw even. The ones above this would fall on the first
 * characters of the alphabet more often than on the last ones.
 */
const USABLE_BYTES = Math.floor(BYTE_RANGE / CODE_ALPHABET.length) * CODE_ALPHABET.length;

/** The only digest the project writes down. */
const DIGEST = 'sha256';

/**
 * Builds the module.
 *
 * @param {{crypto: {randomBytes: Function, createHash: Function}}} config Random
 *   source and digest, injected so a test can make them predictable.
 * @returns {QrTokenShape} Frozen module.
 */
const QrToken = (config) => {
  if (config === undefined || config.crypto === undefined) {
    throw new Error('QrToken needs the crypto');
  }

  const {randomBytes, createHash} = config.crypto;

  /**
   * Reads the digest of a secret, which is the only thing that is written down.
   *
   * @param {string} secret Token or code, in clear.
   * @returns {Buffer} SHA-256 of it, for the `BLOB` column.
   */
  const digestOf = (secret) => createHash(DIGEST).update(secret, 'utf8').digest();

  // Reads one character from a byte, or nothing when that byte would tilt the
  // draw: the caller asks for another one.
  const _characterIn = (/** @type {number} */ byte) => (byte < USABLE_BYTES
    ? /** @type {string} */ (CODE_ALPHABET[byte % CODE_ALPHABET.length])
    : null);

  // Draws the six characters of the code. The loop is the price of an even draw,
  // and the only reason this file is not a composition.
  const _code = () => {
    /** @type {string[]} */
    const drawn = [];

    while (drawn.length < CODE_LENGTH) {
      const character = _characterIn(randomBytes(1).readUInt8(0));

      if (character !== null) drawn.push(character);
    }

    return drawn.join('');
  };

  /**
   * Draws what one request shows: the token of the QR and the code beside it.
   *
   * @returns {{token: string, code: string}} Both secrets, in clear, for the
   *   answer to the person who asked. Only their digests are stored.
   */
  const draw = () => ({
    token: randomBytes(TOKEN_BYTES).toString('base64url'),
    code: _code(),
  });

  return Object.freeze({draw, digestOf});
};

/**
 * @typedef {object} QrTokenShape
 * @property {() => {token: string, code: string}} draw
 * @property {(secret: string) => Buffer} digestOf
 */

export {QrToken};
