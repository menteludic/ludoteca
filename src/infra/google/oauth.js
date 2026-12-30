/**
 * The two calls to Google: exchange the code for a token, and read the claims
 * of that token once its signature is proved (SEC-03).
 *
 * Everything that can go wrong answers `null` instead of throwing: a code
 * Google refuses, an answer that is not the shape expected, a signature that
 * does not verify, a key that is not the one Google published. The caller
 * decides what to tell the person; this module only answers whether there is an
 * identity behind the token.
 *
 * The published keys are read once and kept for an hour: they rotate, and a
 * process that never looked again would start refusing valid tokens.
 */

/** The form the token endpoint reads. */
const FORM_TYPE = 'application/x-www-form-urlencoded';

/** What the code that came back from an authorization is exchanged for. */
const GRANT_TYPE = 'authorization_code';

/** Where the code is exchanged. */
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** Where the keys that sign the tokens are published. */
const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs';

/** How long the published keys are trusted before they are read again. */
const KEYS_TTL_MS = 3_600_000;

/** The algorithm every Google token uses. */
const TOKEN_ALGORITHM = 'RS256';

/** The same algorithm, as `node:crypto` names it. */
const CRYPTO_ALGORITHM = 'RSA-SHA256';

/** What a token is made of: header, claims, signature. */
const TOKEN_PARTS = 3;

/**
 * Builds the module.
 *
 * @param {{crypto: {createPublicKey: Function, verify: Function}, fetch: Function,
 *   clock: {nowMs: () => number}, clientId: string, clientSecret: string,
 *   redirectUri: string}} config The network, the crypto and who we are.
 * @returns {{exchange: (input: {code: string, verifier: string}) =>
 *   Promise<{idToken: string} | null>,
 *   claimsOf: (idToken: string) => Promise<object | null>}} Frozen module.
 */
const GoogleOAuth = (config) => {
  if (config === undefined || config.crypto === undefined || config.fetch === undefined
    || config.clock === undefined || config.clientId === undefined
    || config.clientSecret === undefined || config.redirectUri === undefined) {
    throw new Error('GoogleOAuth needs the crypto, the fetch, the clock and who we are');
  }

  const {createPublicKey, verify} = config.crypto;
  const {fetch, clock, clientId, clientSecret, redirectUri} = config;

  /** What was last read from the address of the keys, and when.
   * @type {{at: number, keys: object[]} | null} */
  let published = null;

  // Reads a part of a token as JSON, or nothing when it is not JSON.
  const _partOf = (/** @type {string} */ text) => {
    try {
      return JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
  };

  // Reads a token as its three parts, or nothing when it does not have three.
  const _partsOf = (/** @type {*} */ idToken) => {
    if (typeof idToken !== 'string' || idToken === '') return null;

    const parts = idToken.split('.');

    return parts.length === TOKEN_PARTS ? parts : null;
  };

  /**
   * Calls an address, and answers nothing when the network does not answer.
   *
   * @param {string} url Address to call.
   * @param {*} [options] What the call carries, when it carries anything.
   * @returns {Promise<*>} The answer, or `null` when there is none.
   */
  const _fetchOrNull = async (url, options) => {
    try {
      return await fetch(url, options);
    } catch {
      return null;
    }
  };

  // Reads the body of an answer as JSON, or nothing when it is not JSON.
  const _jsonOf = async (/** @type {*} */ answer) => {
    try {
      return await answer.json();
    } catch {
      return null;
    }
  };

  // Tells whether the keys that were read are still fresh.
  const _keysAreFresh = () => published !== null && clock.nowMs() - published.at < KEYS_TTL_MS;

  // Tells whether a published key is the one that signed a token.
  const _isTheSigningKey = (/** @type {*} */ key, /** @type {string} */ kid) =>
    /** @type {{kid: string}} */ (key).kid === kid;

  /**
   * Reads the keys Google publishes, from the cache when they are fresh.
   *
   * @returns {Promise<object[]>} The published keys, empty when none could be read.
   */
  const _publishedKeys = async () => {
    if (_keysAreFresh()) return /** @type {{keys: object[]}} */ (published).keys;

    const answer = await _fetchOrNull(KEYS_URL);
    const body = answer === null ? null : await _jsonOf(answer);
    const keys = /** @type {{keys?: object[]}} */ (body)?.keys;

    if (Array.isArray(keys) && keys.length > 0) published = {at: clock.nowMs(), keys};

    return published === null ? [] : published.keys;
  };

  // Reads the published key that signed a token, or nothing when it is gone.
  const _keyFor = async (/** @type {string} */ kid) => {
    const keys = await _publishedKeys();

    for (const key of keys) {
      if (_isTheSigningKey(key, kid)) return key;
    }

    return null;
  };

  // Tells whether the signature of a token holds under a published key.
  const _signatureHolds = (/** @type {{key: *, signingInput: string,
    signaturePart: string}} */ {key, signingInput, signaturePart}) => {
    try {
      return verify(CRYPTO_ALGORITHM, Buffer.from(signingInput, 'utf8'),
        createPublicKey({key, format: 'jwk'}), Buffer.from(signaturePart, 'base64url'));
    } catch {
      return false;
    }
  };

  /**
   * Exchanges the code that came back for the token Google signs.
   *
   * @param {{code: string, verifier: string}} input Code and the verifier of the
   *   challenge that was sent.
   * @returns {Promise<{idToken: string} | null>} The token, or `null` when Google
   *   did not hand one over.
   */
  const exchange = async ({code, verifier}) => {
    const form = new URLSearchParams({
      grant_type: GRANT_TYPE,
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
      code_verifier: verifier,
    });

    const answer = await _fetchOrNull(TOKEN_URL, {
      method: 'POST', headers: {'content-type': FORM_TYPE}, body: form.toString(),
    });

    if (answer === null || !answer.ok) return null;

    const idToken = /** @type {{id_token?: string}} */ (await _jsonOf(answer))?.id_token;

    return typeof idToken === 'string' && idToken !== '' ? {idToken} : null;
  };

  /**
   * Reads the claims of a token, once its signature is proved against the keys
   * Google publishes.
   *
   * @param {string} idToken Token that came with the answer.
   * @returns {Promise<object | null>} The claims, or `null` when the token is not
   *   one Google signed.
   */
  const claimsOf = async (idToken) => {
    const parts = _partsOf(idToken);

    if (parts === null) return null;

    const headerPart = /** @type {string} */ (parts[0]);
    const payloadPart = /** @type {string} */ (parts[1]);
    const signaturePart = /** @type {string} */ (parts[2]);
    const header = /** @type {{alg?: string, kid?: string}} */ (_partOf(headerPart));
    const claims = _partOf(payloadPart);

    if (header === null || claims === null || header.alg !== TOKEN_ALGORITHM) return null;

    const key = await _keyFor(String(header.kid));

    if (key === null) return null;

    const signingInput = `${headerPart}.${payloadPart}`;

    return _signatureHolds({key, signingInput, signaturePart}) ? claims : null;
  };

  return Object.freeze({exchange, claimsOf});
};

/**
 * @typedef {object} GoogleOAuthShape
 * @property {(input: {code: string, verifier: string}) =>
 *   Promise<{idToken: string} | null>} exchange
 * @property {(idToken: string) => Promise<object | null>} claimsOf
 */

export {GoogleOAuth};
