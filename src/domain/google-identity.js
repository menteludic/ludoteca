/**
 * Who is behind a Google account, and what to do with the account it names
 * (RF-102, SEC-03).
 *
 * Three questions, each with its name:
 *
 * - `claimsAreOurs` reads a token as a table: it has to come from Google, be
 *   addressed to this application, name an address Google verified, still be
 *   alive and name a person. A token for another client, or a replayed one,
 *   fails one of those and nothing else has to be checked.
 * - `linkageOf` answers how an account and an identity meet: a new address is a
 *   new account, an address with no Google behind it is linked, the same Google
 *   account signs in, and any other case is a conflict.
 * - `authorizeUrl` builds the address the browser is sent to, with PKCE.
 *
 * The signature of the token is not checked here: that is cryptography and it
 * happens in `infra/google/oauth.js`, which is the only module that talks to
 * Google. What arrives here is claims that somebody else already proved.
 */

import * as R from 'ramda';

/** Where the person is sent to authorize the application. */
const AUTHORIZE_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';

/** What is asked of Google: who the person is, and nothing else. */
const SCOPE = 'openid email profile';

/** The only challenge method worth asking for. */
const CHALLENGE_METHOD = 'S256';

/** What is asked of Google: a code that comes back to this application. */
const RESPONSE_TYPE = 'code';

/** The two spellings Google uses as the issuer of its own tokens. */
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];

/** Milliseconds in the second a token counts its life in. */
const MILLIS_PER_SECOND = 1000;

/** The ways an account and a Google identity can meet. */
const LINKAGE = Object.freeze({
  CREATE: 'create',
  LINK: 'link',
  SIGN_IN: 'signIn',
  CONFLICT: 'conflict',
});

/**
 * @typedef {object} GoogleClaims
 * @property {string} [iss] Issuer.
 * @property {string} [aud] Audience: the client the token was made for.
 * @property {string} [sub] Subject: the account identifier in Google.
 * @property {string} [email] Address.
 * @property {boolean | string} [email_verified] Whether Google verified it.
 * @property {number} [exp] Expiry, in seconds.
 * @property {string} [given_name] Name.
 * @property {string} [family_name] Surname.
 */

/**
 * @typedef {object} AuthorizeInput
 * @property {string} clientId Identifier of this client in Google.
 * @property {string} redirectUri Where Google sends the person back.
 * @property {string} state State that ties the answer to this browser.
 * @property {string} challenge PKCE challenge of the verifier that stays here.
 */

/**
 * @typedef {object} GooglePerson
 * @property {string} subject Identifier in Google.
 * @property {string} email Address, normalised.
 * @property {string | null} firstName Name, when Google gave one.
 * @property {string | null} lastName Surname, when Google gave one.
 */

/**
 * @typedef {object} GoogleAccount
 * @property {string} [id] Identifier in this application, when the caller has it.
 * @property {string | null} googleSub Identifier in Google, or `null` while the
 *   account has no Google behind it.
 */

/**
 * @typedef {object} LinkageInput
 * @property {GooglePerson} identity Who arrived.
 * @property {GoogleAccount | null} account What the address holds.
 */

/**
 * Builds the rules of a Google identity.
 *
 * @param {{utilities: import('./utilities.js').UtilitiesShape}} config Predicates.
 * @returns {{claimsAreOurs: (input: {claims: GoogleClaims, clientId: string,
 *   at: number}) => boolean, identityOf: (claims: GoogleClaims) => GooglePerson,
 *   authorizeUrl: (input: {clientId: string, redirectUri: string, state: string,
 *   challenge: string}) => string, linkageOf: (input: {identity: GooglePerson,
 *   account: {googleSub: string | null} | null}) => string,
 *   LINKAGE: Readonly<Record<string, string>>}} Frozen module.
 */
const GoogleIdentity = (config) => {
  const {utilities} = config ?? {};

  if (utilities === undefined) throw new Error('GoogleIdentity needs the utilities');

  const {isString} = utilities;

  // Reads a name Google may have left out.
  const _nameOrNull = (/** @type {*} */ name) => (isString(name) && name.trim() !== ''
    ? name.trim()
    : null);

  // Tells whether the token says it comes from Google.
  const _isFromGoogle = (/** @type {GoogleClaims} */ claims) =>
    ISSUERS.includes(String(claims.iss));

  // Tells whether the token was made for this client and not for another one.
  const _isForUs = (/** @type {string} */ clientId) =>
    (/** @type {GoogleClaims} */ claims) => String(claims.aud) === clientId;

  // Tells whether Google says the address belongs to the person.
  const _isVerifiedAddress = (/** @type {GoogleClaims} */ claims) =>
    claims.email_verified === true || claims.email_verified === 'true';

  // Tells whether the token is still alive.
  const _isAliveAt = (/** @type {number} */ at) =>
    (/** @type {GoogleClaims} */ claims) => Number(claims.exp) * MILLIS_PER_SECOND > at;

  // Tells whether the token names a person: a subject and an address.
  const _namesAPerson = (/** @type {GoogleClaims} */ claims) => isString(claims.sub)
    && claims.sub !== '' && isString(claims.email) && claims.email !== '';

  // Tells whether the address is one nobody holds yet.
  const _isNewAddress = (/** @type {LinkageInput} */ {account}) => account === null;

  // Tells whether the account behind the address has no Google in it.
  const _hasNoGoogleYet = (/** @type {LinkageInput} */ {account}) => account !== null
    && account.googleSub === null;

  // Tells whether it is the same Google account that came back.
  const _isTheSameGoogle = (/** @type {LinkageInput} */ {identity, account}) => account !== null
    && account.googleSub === identity.subject;

  // Writes one query parameter, escaped so an address survives the trip.
  const _queryPairOf = (/** @type {[string, string]} */ [key, value]) =>
    `${key}=${encodeURIComponent(String(value))}`;

  // Reads the parameters of the authorization request, in a stable order.
  const _authorizeParams = (/** @type {AuthorizeInput} */ input) => ({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: RESPONSE_TYPE,
    scope: SCOPE,
    state: input.state,
    code_challenge: input.challenge,
    code_challenge_method: CHALLENGE_METHOD,
  });

  /**
   * Tells whether the claims are one of ours.
   *
   * @param {{claims: GoogleClaims, clientId: string, at: number}} input Claims and
   *   who they have to be for.
   * @returns {boolean} True when the token is from Google, for this client, with
   *   a verified address, alive and naming a person.
   */
  const claimsAreOurs = ({claims, clientId, at}) => R.allPass([
    _isFromGoogle, _isForUs(clientId), _isVerifiedAddress, _isAliveAt(at), _namesAPerson,
  ])(claims);

  /**
   * Reads the person behind claims that are already known to be ours.
   *
   * @param {GoogleClaims} claims Claims of the token.
   * @returns {GooglePerson} Who it is, with the address normalised.
   */
  const identityOf = (claims) => ({
    subject: String(claims.sub),
    email: String(claims.email).trim().toLowerCase(),
    firstName: _nameOrNull(claims.given_name),
    lastName: _nameOrNull(claims.family_name),
  });

  /**
   * Builds the address the browser is sent to, with the state and the PKCE
   * challenge the caller drew.
   *
   * @param {{clientId: string, redirectUri: string, state: string,
   *   challenge: string}} input Who we are and what we carry.
   * @returns {string} Address to send the person to.
   */
  const authorizeUrl = (/** @type {AuthorizeInput} */ input) => `${AUTHORIZE_ENDPOINT}?${R.join('&',
    R.map(_queryPairOf, R.toPairs(_authorizeParams(input))))}`;

  /**
   * Answers how the account behind an address and the identity that arrived meet.
   *
   * @param {{identity: GooglePerson, account: {googleSub: string | null} | null}} input
   *   Who arrived and what the address holds.
   * @returns {string} One of `LINKAGE`.
   */
  const linkageOf = R.cond([
    [_isNewAddress, R.always(LINKAGE.CREATE)],
    [_hasNoGoogleYet, R.always(LINKAGE.LINK)],
    [_isTheSameGoogle, R.always(LINKAGE.SIGN_IN)],
    [R.T, R.always(LINKAGE.CONFLICT)],
  ]);

  return Object.freeze({claimsAreOurs, identityOf, authorizeUrl, linkageOf, LINKAGE});
};

/**
 * @typedef {object} GoogleIdentityShape
 * @property {(input: {claims: GoogleClaims, clientId: string, at: number}) => boolean}
 *   claimsAreOurs
 * @property {(claims: GoogleClaims) => GooglePerson} identityOf
 * @property {(input: AuthorizeInput) => string} authorizeUrl
 * @property {(input: LinkageInput) => string} linkageOf
 * @property {Readonly<Record<string, string>>} LINKAGE
 */

export {GoogleIdentity};
