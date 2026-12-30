/**
 * The two secrets a PKCE flow needs, and the challenge that proves one of them
 * (SEC-03, RFC 7636).
 *
 * The verifier never leaves the server: what travels to Google is its SHA-256 in
 * base64url. Whoever reads the authorization request cannot finish the flow with
 * the challenge alone, so a code copied from the address bar is worth nothing
 * without the verifier that is still in this process.
 */

/** Bytes of a verifier. 32 gives the 43 characters the RFC asks for at least. */
const VERIFIER_BYTES = 32;

/** Bytes of a state. It only has to be unguessable, not long. */
const STATE_BYTES = 32;

/** How both secrets travel: URL-safe, and with no padding to escape. */
const BASE64URL = 'base64url';

/** The only digest the challenge method allows. */
const DIGEST = 'sha256';

/**
 * Builds the module.
 *
 * @param {{crypto: {randomBytes: Function, createHash: Function}}} config Random
 *   source and digest, injected so a test can make them predictable.
 * @returns {{newState: () => string, newVerifier: () => string,
 *   challengeOf: (verifier: string) => string}} Frozen module.
 */
const Pkce = (config) => {
  if (config === undefined || config.crypto === undefined) {
    throw new Error('Pkce needs the crypto');
  }

  const {randomBytes, createHash} = config.crypto;

  /**
   * Draws the state that ties the answer from Google to this request.
   *
   * @returns {string} A fresh state.
   */
  const newState = () => randomBytes(STATE_BYTES).toString(BASE64URL);

  /**
   * Draws the verifier the challenge is made of.
   *
   * @returns {string} A fresh verifier.
   */
  const newVerifier = () => randomBytes(VERIFIER_BYTES).toString(BASE64URL);

  /**
   * Reads the challenge that travels to Google: the digest of the verifier.
   *
   * @param {string} verifier Verifier kept here.
   * @returns {string} The challenge, in base64url.
   */
  const challengeOf = (verifier) => createHash(DIGEST).update(verifier, 'utf8').digest(BASE64URL);

  return Object.freeze({newState, newVerifier, challengeOf});
};

/**
 * @typedef {object} PkceShape
 * @property {() => string} newState
 * @property {() => string} newVerifier
 * @property {(verifier: string) => string} challengeOf
 */

export {Pkce};
