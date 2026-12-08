/**
 * Encryption of the identity document at rest (SEC-13, RF-107).
 *
 * AES-256-GCM: it encrypts and authenticates in one step, so a byte changed in
 * the database is a failed read, not a wrong identifier. The key never appears
 * in this file: it arrives from the environment through the edge, and the module
 * refuses to be built with anything but 32 bytes.
 *
 * What is stored is one blob: nonce, authentication tag and ciphertext. The
 * nonce is drawn per write, so the same identifier twice gives two different
 * blobs and the database cannot be searched by it.
 */

/** Bytes of the nonce. Twelve is what GCM expects. */
const IV_BYTES = 12;
/** Bytes of the authentication tag. */
const TAG_BYTES = 16;
/** Bytes of an AES-256 key. */
const KEY_BYTES = 32;

/**
 * @typedef {object} DniCipherConfig
 * @property {{createCipheriv: Function, createDecipheriv: Function,
 *   randomBytes: Function}} crypto Primitives, injected.
 * @property {Buffer} key 32 bytes from the environment.
 */

/**
 * Builds the module.
 *
 * @param {DniCipherConfig} config Primitives and key, both injected.
 * @returns {{encrypt: (identifier: string) => Buffer,
 *   decrypt: (stored: Buffer | *) => string | null}} Frozen module.
 */
const DniCipher = (config) => {
  if (config === undefined || !Buffer.isBuffer(config.key) || config.key.length !== KEY_BYTES) {
    throw new Error(`DniCipher needs a key of ${KEY_BYTES} bytes`);
  }

  const {crypto, key} = config;
  const {createCipheriv, createDecipheriv, randomBytes} = crypto;

  /**
   * Encrypts one identifier.
   *
   * @param {string} identifier Normalised identifier.
   * @returns {Buffer} Nonce, tag and ciphertext, in that order.
   */
  const encrypt = (identifier) => {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(identifier, 'utf8'), cipher.final()]);

    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  };

  /**
   * Reads one stored identifier.
   *
   * @param {Buffer | *} stored What the column carries.
   * @returns {string | null} The identifier, or `null` when the value is not
   *   there, is damaged or was written with another key.
   */
  const decrypt = (stored) => {
    if (!Buffer.isBuffer(stored) || stored.length <= IV_BYTES + TAG_BYTES) return null;

    try {
      const iv = stored.subarray(0, IV_BYTES);
      const tag = stored.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
      const body = stored.subarray(IV_BYTES + TAG_BYTES);
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);

      return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
    } catch {
      return null;
    }
  };

  return Object.freeze({encrypt, decrypt});
};

/**
 * @typedef {object} DniCipherShape
 * @property {(identifier: string) => Buffer} encrypt
 * @property {(stored: Buffer | *) => string | null} decrypt
 */

export {DniCipher};