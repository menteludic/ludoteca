import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {AuthActions} from '../../src/http/auth-actions.js';

const dependencies = Dependencies();

const VALIDATION = 400;
const UNAUTHENTICATED = 401;
const CREATED = 201;
const OK = 200;
const NO_CONTENT = 204;
const SESSION_MAX_AGE = 604_800;
/** Status of the codes the doubles answer. */
const STATUS_OF = {VALIDATION, UNAUTHENTICATED};
/** A session as the cases of use answer it. */
const sessioned = {userId: 'user-1', token: 'abc', maxAgeSeconds: SESSION_MAX_AGE};

/**
 * Builds a Hono context double: the request it reads and the answer it keeps.
 *
 * @param {{body?: *, cookie?: string | null}} [request] What the request carries.
 * @returns {object} A context whose answers can be inspected.
 */
const fakeContext = (request = {}) => {
  const headers = {};

  return {
    headers,
    req: {
      json: async () => request.body ?? {},
      header: (name) => (name === 'cookie' ? (request.cookie ?? null) : null),
    },
    header: (name, value) => {
      headers[name] = value;
    },
    json: (payload, status) => ({status, headers: {...headers}, payload}),
    body: (text, status, extra) => ({status, headers: {...headers, ...extra}, text}),
  };
};

/**
 * Builds the actions over doubles, so a status or a cookie is checked without a
 * server, a database or a real session.
 *
 * @param {{register?: *, login?: *, session?: *, logout?: *, profile?: *,
 *   updateProfile?: *, requestReset?: *, resetPassword?: *}} [answers] What the
 *   cases of use answer.
 * @returns {import('../../src/http/auth-actions.js').AuthActionsShape} The actions.
 */
const actionsOver = (answers = {}) => AuthActions({
  dependencies,
  auth: {
    register: answers.register ?? (() => ({ok: true, value: sessioned})),
    login: answers.login ?? (() => ({ok: true, value: sessioned})),
    session: answers.session ?? (() => ({ok: true, value: {userId: 'user-1'}})),
    logout: answers.logout ?? (() => ({ok: true, value: {closed: true}})),
  },
  profile: {
    profile: answers.profile ?? (() => ({ok: true, value: {id: 'user-1', dni: '***678Z'}})),
    updateProfile: answers.updateProfile ?? (() => ({ok: true, value: {masked: '***678Z'}})),
  },
  recovery: {
    requestReset: answers.requestReset ?? (() => ({ok: true, value: {sent: true}})),
    resetPassword: answers.resetPassword ?? (() => ({ok: true, value: {userId: 'user-1'}})),
  },
  cookie: {
    build: (value) => `ludoteca_session=${value.token}; Max-Age=${value.maxAgeSeconds}`,
    read: (header) => (header === null ? null : header.replace('ludoteca_session=', '')),
    clear: () => 'ludoteca_session=; Max-Age=0',
  },
  clock: {nowMs: () => 1000},
  problem: {build: (code, detail) => ({status: STATUS_OF[code] ?? 500, detail})},
  messages: {problems: {details: {VALIDATION: 'Falta un dato.'}}},
});

test('a sign up answers created and sets the session cookie', async () => {
  const context = fakeContext({
    body: {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'},
  });

  const answer = await actionsOver().handleSignUp(context);

  assert.equal(answer.status, CREATED);
  assert.equal(answer.payload.user.id, 'user-1');
  assert.match(context.headers['Set-Cookie'], /ludoteca_session=/);
});

test('the sign up reaches the case of use with the instant of the clock', async () => {
  let received = null;
  const actions = actionsOver({register: (input) => {
    received = input;

    return {ok: true, value: sessioned};
  }});

  await actions.handleSignUp(fakeContext({
    body: {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'},
  }));

  assert.deepEqual(received, {
    email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana', at: 1000,
  });
});

test('a form that does not pass the schema is refused before the case of use', async () => {
  let called = false;
  const actions = actionsOver({register: () => {
    called = true;

    return {ok: true, value: {}};
  }});
  const context = fakeContext({body: {email: 'sin arroba', password: '', firstName: 'Ana'}});

  const answer = await actions.handleSignUp(context);

  assert.equal(answer.status, VALIDATION);
  assert.equal(context.headers['X-Request-Code'], 'VALIDATION');
  assert.equal(called, false);
});

test('a body that is not JSON is a validation failure, not a crash', async () => {
  const context = fakeContext();
  context.req.json = async () => {
    throw new Error('not json');
  };

  const answer = await actionsOver().handleSignUp(context);

  assert.equal(answer.status, VALIDATION);
});

test('a refused login answers the code of the case of use', async () => {
  const actions = actionsOver({
    login: () => ({ok: false, error: {code: 'INVALID_CREDENTIALS', params: {}}}),
  });

  const answer = await actions.handleSignIn(fakeContext({
    body: {email: 'ana@example.org', password: 'otra cosa'},
  }));

  assert.equal(answer.status, 500);
  assert.equal(answer.headers['X-Request-Code'], 'INVALID_CREDENTIALS');
});

test('a sign in that works answers ok with the session cookie', async () => {
  const context = fakeContext({body: {email: 'ana@example.org', password: 'una frase larga'}});

  const answer = await actionsOver().handleSignIn(context);

  assert.equal(answer.status, OK);
  assert.match(context.headers['Set-Cookie'], /ludoteca_session=/);
});

test('a sign out clears the cookie and answers no content', async () => {
  const context = fakeContext({cookie: 'ludoteca_session=abc'});

  const answer = await actionsOver().handleSignOut(context);

  assert.equal(answer.status, NO_CONTENT);
  assert.match(context.headers['Set-Cookie'], /Max-Age=0/);
});

test('reading the profile without a session answers the refusal of the case of use', async () => {
  const actions = actionsOver({
    session: () => ({ok: false, error: {code: 'UNAUTHENTICATED', params: {}}}),
  });

  const answer = await actions.handleReadProfile(fakeContext());

  assert.equal(answer.status, UNAUTHENTICATED);
  assert.equal(answer.headers['X-Request-Code'], 'UNAUTHENTICATED');
});

test('reading the profile with a session answers the profile of the owner', async () => {
  const actions = actionsOver();
  const context = fakeContext({cookie: 'ludoteca_session=abc'});

  const answer = await actions.handleReadProfile(context);

  assert.equal(answer.status, OK);
  assert.equal(answer.payload.dni, '***678Z');
});

test('writing the profile reaches the case of use with who is asking', async () => {
  let received = null;
  const actions = actionsOver({updateProfile: (input) => {
    received = input;

    return {ok: true, value: {masked: '***678Z'}};
  }});

  const answer = await actions.handleUpdateProfile(fakeContext({
    cookie: 'ludoteca_session=abc', body: {dni: '12345678Z'},
  }));

  assert.equal(answer.status, OK);
  assert.deepEqual(received, {userId: 'user-1', dni: '12345678Z', at: 1000});
});

test('writing the profile twice with a broken identifier is refused by the case of use', async () => {
  const actions = actionsOver({
    updateProfile: () => ({ok: false, error: {code: 'VALIDATION', params: {field: 'dni'}}}),
  });

  const answer = await actions.handleUpdateProfile(fakeContext({
    cookie: 'ludoteca_session=abc', body: {dni: '12345678A'},
  }));

  assert.equal(answer.headers['X-Request-Field'], 'dni');
});

test('asking for a new password answers accepted and reaches the case of use', async () => {
  let received = null;
  const actions = actionsOver({requestReset: (input) => {
    received = input;

    return {ok: true, value: {sent: true}};
  }});

  const answer = await actions.handleForgotPassword(fakeContext({body: {email: 'ana@example.org'}}));

  assert.equal(answer.status, OK);
  assert.deepEqual(received, {email: 'ana@example.org', at: 1000});
});

test('a forgotten-password form without an address is refused in the frontier', async () => {
  const answer = await actionsOver().handleForgotPassword(fakeContext({body: {}}));

  assert.equal(answer.status, VALIDATION);
});

test('the new password reaches the case of use with its token', async () => {
  let received = null;
  const actions = actionsOver({resetPassword: (input) => {
    received = input;

    return {ok: true, value: {userId: 'user-1'}};
  }});

  const answer = await actions.handleResetPassword(fakeContext({
    body: {token: 'abc', password: 'otra frase larga'},
  }));

  assert.equal(answer.status, OK);
  assert.deepEqual(received, {token: 'abc', password: 'otra frase larga', at: 1000});
});

test('a link that is not one answers the code of the case of use', async () => {
  const actions = actionsOver({
    resetPassword: () => ({ok: false, error: {code: 'RESET_TOKEN_INVALID', params: {}}}),
  });

  const answer = await actions.handleResetPassword(fakeContext({
    body: {token: 'inventado', password: 'otra frase larga'},
  }));

  assert.equal(answer.headers['X-Request-Code'], 'RESET_TOKEN_INVALID');
});

test('the actions refuse to be built without their dependencies', () => {
  assert.throws(() => AuthActions(), /AuthActions needs/);
});

test('AuthActions says it needs the dependency checks when they do not arrive', () => {
  assert.throws(() => AuthActions(), /AuthActions needs dependencies/);
});
