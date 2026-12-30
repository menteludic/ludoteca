/**
 * Signing in with Google (RF-102, SEC-03).
 *
 * The flow has two halves and they live here, not in the route:
 *
 * - `begin` draws a state and a verifier, keeps them for the caller to put in a
 *   cookie, and answers the address the browser has to visit.
 * - `complete` reads what came back and refuses anything that is not the answer
 *   to the request this browser started: another state, a code Google did not
 *   sign, a token for another client. Only then it looks at the account.
 *
 * The account is linked, never duplicated: an address Google verified is the
 * same person, so an account that already has that address gets the Google
 * identifier written into it. The one case that cannot be resolved is an address
 * already linked to another Google account, and that is a conflict.
 *
 * Both halves read as tables: what is wrong with the answer, who is behind the
 * token, and how the account and the person meet. Every question has a name, so
 * the tables read as sentences and the steps keep their own line.
 */

import * as R from 'ramda';

/** The dependencies every case needs. */
const NEEDED = ['users', 'webSession', 'result', 'clock', 'identity', 'google', 'pkce',
  'clientId', 'redirectUri'];

/** Seconds an attempt in flight lives. Enough to authorize, short enough to forget. */
const ATTEMPT_SECONDS = 600;

/** Who arrived, and the account the address holds.
 *
 * @typedef {import('../domain/google-identity.js').GooglePerson} GooglePerson
 */

/**
 * @typedef {object} GoogleLoginConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../infra/sqlite/users.js').UsersShape} users Account repository.
 * @property {import('./web-session.js').WebSessionShape} webSession Life of a browser
 *   session.
 * @property {import('../domain/result.js').ResultShape} result Builders of `{ok}` and
 *   `{fail}`.
 * @property {{toIso: (ms: number) => string}} clock Writes instants.
 * @property {import('../domain/google-identity.js').GoogleIdentityShape} identity Rules
 *   of an identity.
 * @property {import('../infra/google/oauth.js').GoogleOAuthShape} google The two calls
 *   to Google.
 * @property {import('../infra/crypto/pkce.js').PkceShape} pkce State and verifier.
 * @property {string} clientId Identifier this application registered in Google.
 * @property {string} redirectUri Address Google sends the person back to.
 */

/**
 * @typedef {object} Attempt
 * @property {string} state State this browser sent.
 * @property {string} verifier Verifier of the challenge that travelled.
 */

/**
 * @typedef {object} Answer
 * @property {Record<string, *>} query What Google put in the address.
 * @property {Attempt | null} attempt What this browser kept, when it kept it.
 */

/**
 * @typedef {object} KnownInput
 * @property {import('../infra/sqlite/users.js').Account} account Account that is there.
 * @property {GooglePerson} person Who arrived.
 * @property {string} linkage How the account and the person meet.
 * @property {number} at The instant.
 */

/**
 * Builds the cases of signing in with Google.
 *
 * @param {GoogleLoginConfig} config Dependencies, all of them injected.
 * @returns {GoogleLoginShape} Frozen module.
 */
const GoogleLogin = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('GoogleLogin needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('GoogleLogin', NEEDED, config ?? {});
  const {users, webSession, result, clock, identity, google, pkce, clientId, redirectUri} = deps;

  // Builds a successful outcome.
  const _ok = (/** @type {*} */ value) => result.ok(value);

  // Builds a failed outcome with a stable code.
  const _fail = (/** @type {string} */ code) => result.fail(code);

  // Tells whether Google said no, instead of answering.
  const _wasRefused = (/** @type {Answer} */ {query}) => query.error !== undefined;

  // Tells whether the answer carries a code to exchange.
  const _carriesACode = (/** @type {Answer} */ {query}) => typeof query.code === 'string'
    && query.code !== '';

  // Tells whether the answer carries the state this browser sent.
  const _answersOurState = (/** @type {Answer} */ {query, attempt}) => attempt !== null
    && query.state !== undefined && query.state === attempt.state;

  // Tells whether the answer is not the one this browser started.
  const _isNotOurAnswer = (/** @type {Answer} */ answer) => !_answersOurState(answer)
    || !_carriesACode(answer);

  /**
   * Reads what is wrong with the answer, before anything is exchanged. Google
   * saying no is not the same as an answer that does not fit this request, and
   * the person reads a different sentence for each.
   *
   * @type {(answer: Answer) => string | null}
   */
  const _refusalOf = R.cond([
    [_wasRefused, R.always('OAUTH_REFUSED')],
    [_isNotOurAnswer, R.always('OAUTH_STATE')],
    [R.T, R.always(null)],
  ]);

  // Tells whether the token is one of ours and names somebody.
  const _namesOurPerson = (/** @type {{claims: object | null, at: number}} */ {claims, at}) =>
    claims !== null && identity.claimsAreOurs({claims, clientId, at});

  /**
   * Reads the person Google named, or nothing when the answer is not one of
   * ours. Two steps, each one able to say no on its own: the exchange, and the
   * claims behind the token it handed back.
   *
   * @param {{code: string, verifier: string, at: number}} input What to exchange.
   * @returns {Promise<GooglePerson | null>} Who it is, or `null`.
   */
  const _personOf = async ({code, verifier, at}) => {
    const exchanged = await google.exchange({code, verifier});

    if (exchanged === null) return null;

    const claims = await google.claimsOf(exchanged.idToken);

    return _namesOurPerson({claims, at}) ? identity.identityOf(claims) : null;
  };

  // Tells whether the account still has to be linked to this Google account.
  const _needsLinking = (/** @type {string} */ linkage) => linkage === identity.LINKAGE.LINK;

  // Writes the Google identifier into an account that had none (RF-102), and
  // answers the same input, so it can sit in the middle of a chain.
  const _linkToGoogle = (/** @type {KnownInput} */ input) => {
    const {account, person, at} = input;

    users.setGoogleSub({userId: account.id, googleSub: person.subject, updatedAt: clock.toIso(at)});

    return input;
  };

  /**
   * Opens the session of an account that is already there, linking it first when
   * it had no Google behind it.
   *
   * @param {KnownInput} input Account, the person and how they meet.
   * @returns {{userId: string, token: string, maxAgeSeconds: number}} The session.
   */
  const _openKnown = (input) => {
    const linked = R.when(R.always(_needsLinking(input.linkage)), _linkToGoogle)(input);

    return webSession.open(linked.account.id, input.at);
  };

  /**
   * Creates the account of somebody who arrived with Google and had none, and
   * opens its session. No password is stored: the account only enters with
   * Google (the schema allows a hash that is not there).
   *
   * @param {KnownInput} input The person and the instant.
   * @returns {Outcome} The session, or a conflict when the address was taken in
   *   the meantime.
   */
  const _createWithGoogle = ({person, at}) => {
    const userId = users.create({
      email: person.email,
      passwordHash: null,
      googleSub: person.subject,
      firstName: person.firstName,
      createdAt: clock.toIso(at),
    });

    return userId === null ? _fail('OAUTH_CONFLICT') : _ok(webSession.open(userId, at));
  };

  // Opens the session of an account that is already there, as an outcome.
  const _openTheAccount = (/** @type {KnownInput} */ input) => _ok(_openKnown(input));

  // Refuses an address that already belongs to another Google account.
  const _refuseTheConflict = () => _fail('OAUTH_CONFLICT');

  // Tells whether the address already belongs to another Google account.
  const _isAConflict = (/** @type {KnownInput} */ {linkage}) =>
    linkage === identity.LINKAGE.CONFLICT;

  // Tells whether nobody holds the address yet.
  const _isNewAddress = (/** @type {KnownInput} */ {linkage}) =>
    linkage === identity.LINKAGE.CREATE;

  /**
   * The three ways an account and a person meet, each with its answer: an
   * address of somebody else is a conflict, an address nobody holds is a new
   * account, and anything else is the session of the account that is there.
   *
   * @type {(input: KnownInput) => Outcome}
   */
  const _answerFor = R.cond([
    [_isAConflict, _refuseTheConflict],
    [_isNewAddress, _createWithGoogle],
    [R.T, _openTheAccount],
  ]);

  /**
   * Signs the person in: links the account when there is one with that address,
   * creates it when there is none, and refuses a conflict.
   *
   * @param {{person: GooglePerson, at: number}} input The person Google named and
   *   the instant.
   * @returns {Outcome} The session, or the refusal.
   */
  const _signInWith = ({person, at}) => {
    const account = users.findByEmail(person.email);
    const linkage = identity.linkageOf({identity: person, account});

    return _answerFor({person, account, linkage, at});
  };

  /**
   * Starts a sign in: draws what ties the answer to this browser and builds the
   * address to visit.
   *
   * @returns {Outcome} The address, the state, the verifier and how long the
   *   attempt lives.
   */
  const begin = () => {
    const state = pkce.newState();
    const verifier = pkce.newVerifier();

    return _ok({
      url: identity.authorizeUrl({
        clientId, redirectUri, state, challenge: pkce.challengeOf(verifier),
      }),
      state,
      verifier,
      maxAgeSeconds: ATTEMPT_SECONDS,
    });
  };

  /**
   * Finishes a sign in with what Google sent back: what is wrong with the
   * answer, who is behind the token, and what the account does with that person.
   *
   * @param {{query: Record<string, *>, attempt: Attempt | null,
   *   at: number}} input What came back, what this browser kept and the instant.
   * @returns {Promise<Outcome>} The session, or the refusal.
   */
  const complete = async ({query, attempt, at}) => {
    const refusal = _refusalOf({query, attempt});

    if (refusal !== null) return _fail(refusal);

    const person = await _personOf({
      code: /** @type {string} */ (query.code),
      verifier: /** @type {Attempt} */ (attempt).verifier,
      at,
    });

    return person === null ? _fail('OAUTH_IDENTITY') : _signInWith({person, at});
  };

  return Object.freeze({begin, complete});
};

/**
 * @typedef {object} GoogleLoginShape
 * @property {() => Outcome} begin
 * @property {(input: {query: Record<string, *>, attempt: Attempt | null,
 *   at: number}) => Promise<Outcome>} complete
 */

/** The outcome every case of use answers.
 *
 * @typedef {import('../domain/result.js').Outcome} Outcome
 */

export {GoogleLogin};
