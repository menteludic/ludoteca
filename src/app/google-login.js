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
 */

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
 * @typedef {object} KnownInput
 * @property {import('../infra/sqlite/users.js').Account} account Account that is there.
 * @property {import('../domain/google-identity.js').GooglePerson} person Who arrived.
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

  // Tells whether the answer carries the state this browser sent.
  const _answersOurState = (/** @type {{query: Record<string, *>, attempt: Attempt | null}} */
    {query, attempt}) => attempt !== null && query.state !== undefined
    && query.state === attempt.state;

  // Tells whether the answer carries a code to exchange.
  const _carriesACode = (/** @type {{query: Record<string, *>}} */ {query}) =>
    typeof query.code === 'string' && query.code !== '';

  // Tells whether Google said no, instead of answering.
  const _wasRefused = (/** @type {{query: Record<string, *>}} */ {query}) =>
    query.error !== undefined;

  /**
   * Opens the session of an account that is already there, linking it to Google
   * when it had no Google behind it.
   *
   * @param {{account: object, person: object, linkage: string, at: number}} input
   *   Account, the person and how they meet.
   * @returns {{userId: string, token: string, maxAgeSeconds: number}} The session.
   */
  const _openKnown = (/** @type {KnownInput} */ {account, person, linkage, at}) => {
    if (linkage === identity.LINKAGE.LINK) {
      users.setGoogleSub({
        userId: account.id, googleSub: person.subject, updatedAt: clock.toIso(at),
      });
    }

    return webSession.open(account.id, at);
  };

  /**
   * Creates the account of somebody who arrived with Google and had none, and
   * opens its session. No password is stored: the account only enters with
   * Google (the schema allows a hash that is not there).
   *
   * @param {{person: object, at: number}} input The person and the instant.
   * @returns {Outcome} The session, or a conflict when the address was taken in
   *   the meantime.
   */
  const _createWithGoogle = (/** @type {{person: GooglePerson, at: number}} */
    {person, at}) => {
    const userId = users.create({
      email: person.email,
      passwordHash: null,
      googleSub: person.subject,
      firstName: person.firstName,
      createdAt: clock.toIso(at),
    });

    return userId === null ? _fail('OAUTH_CONFLICT') : _ok(webSession.open(userId, at));
  };

  /**
   * Signs the person in: links the account when there is one with that address,
   * creates it when there is none, and refuses a conflict.
   *
   * @param {{person: object, at: number}} input The person Google named and the
   *   instant.
   * @returns {Outcome} The session, or the refusal.
   */
  const _signInWith = (/** @type {{person: GooglePerson, at: number}} */ {person, at}) => {
    const account = users.findByEmail(person.email);
    const linkage = identity.linkageOf({identity: person, account});

    if (linkage === identity.LINKAGE.CONFLICT) return _fail('OAUTH_CONFLICT');

    // The narrowing travels in the same expression: `linkageOf` answers a name,
    // it cannot tell the compiler that the account is there.
    return account !== null && linkage !== identity.LINKAGE.CREATE
      ? _ok(_openKnown({account, person, linkage, at}))
      : _createWithGoogle({person, at});
  };

  /**
   * Starts a sign in: draws what ties the answer to this browser and builds the
   * address to visit.
   *
   * @param {{at: number}} input The instant.
   * @returns {Outcome} The address, the state, the verifier and how long the
   *   attempt lives.
   */
  const begin = ({at}) => {
    const state = pkce.newState();
    const verifier = pkce.newVerifier();

    return _ok({
      url: identity.authorizeUrl({
        clientId, redirectUri, state, challenge: pkce.challengeOf(verifier),
      }),
      state,
      verifier,
      maxAgeSeconds: ATTEMPT_SECONDS,
      at,
    });
  };

  /**
   * Finishes a sign in with what Google sent back.
   *
   * @param {{query: Record<string, *>, attempt: Attempt | null,
   *   at: number}} input What came back, what this browser kept and the instant.
   * @returns {Promise<Outcome>} The session, or the refusal.
   */
  const complete = async ({query, attempt, at}) => {
    if (_wasRefused({query})) return _fail('OAUTH_REFUSED');
    if (!_answersOurState({query, attempt}) || !_carriesACode({query})) return _fail('OAUTH_STATE');

    const exchanged = await google.exchange({
      code: /** @type {string} */ (query.code),
      verifier: /** @type {Attempt} */ (attempt).verifier,
    });

    if (exchanged === null) return _fail('OAUTH_IDENTITY');

    const claims = await google.claimsOf(exchanged.idToken);

    if (claims === null || !identity.claimsAreOurs({claims, clientId, at})) {
      return _fail('OAUTH_IDENTITY');
    }

    return _signInWith({person: identity.identityOf(claims), at});
  };

  return Object.freeze({begin, complete});
};

/**
 * @typedef {object} GoogleLoginShape
 * @property {(input: {at: number}) => Outcome} begin
 * @property {(input: {query: Record<string, *>, attempt: Attempt | null,
 *   at: number}) => Promise<Outcome>} complete
 */

/** The outcome every case of use answers.
 *
 * @typedef {import('../domain/result.js').Outcome} Outcome
 */

export {GoogleLogin};
