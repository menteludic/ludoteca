import assert from 'node:assert/strict';
import {createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import {mkdtempSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {AccountForm} from '../../src/domain/account-form.js';
import {Auth} from '../../src/app/auth.js';
import {WebSession} from '../../src/app/web-session.js';
import {Profile} from '../../src/app/profile.js';
import {Recovery} from '../../src/app/recovery.js';
import {ResetLetter} from '../../src/app/reset-letter.js';
import {ResetRules} from '../../src/domain/reset-rules.js';
import {Resets} from '../../src/infra/auth/resets.js';
import {Dni} from '../../src/domain/dni.js';
import {Problems} from '../../src/domain/problems.js';
import {Result} from '../../src/domain/result.js';
import {SessionRules} from '../../src/domain/session-rules.js';
import {Utilities} from '../../src/domain/utilities.js';
import {App} from '../../src/http/app.js';
import {AuthRoutes} from '../../src/http/auth-routes.js';
import {Problem} from '../../src/http/problem.js';
import {SessionCookie} from '../../src/http/session-cookie.js';
import {Passwords} from '../../src/infra/auth/passwords.js';
import {Sessions} from '../../src/infra/auth/sessions.js';
import {DniCipher} from '../../src/infra/crypto/dni-cipher.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';
import {Users} from '../../src/infra/sqlite/users.js';

const dependencies = Dependencies();

const messages = JSON.parse(readFileSync(new URL('../../src/web/ui/es.json', import.meta.url), 'utf8'));
const KEY = Buffer.alloc(32, 3);

/**
 * Builds the whole surface over a throwaway database.
 *
 * @returns {{handler: object, close: () => void}} Application and cleanup.
 */
const fixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-routes-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => '2026-12-08T08:00:00.000Z'}).apply();

  const utilities = Utilities();
  const clock = {
    nowMs: () => 0,
    toMs: (value) => (typeof value === 'number' ? value : Date.parse(String(value))),
    toIso: (value) => new Date(value).toISOString(),
  };
  const problems = Problems();
  let drawn = 0;

  const users = Users({database, newId: () => `user-${++drawn}`});
  const passwords = Passwords({crypto: {scryptSync, randomBytes, timingSafeEqual}, utilities});
  const sessions = Sessions({
    database, crypto: {randomBytes, createHash}, clock, utilities,
    rules: SessionRules({utilities}),
  });
  const auth = Auth({
    dependencies,
    form: AccountForm({dependencies, passwords, utilities}),
    webSession: WebSession({dependencies, sessions}),
    users,
    passwords,
    sessions,
    result: Result(),
    clock,
    utilities,
  });
  const profile = Profile({
    dependencies,
    users,
    dni: Dni(),
    cipher: DniCipher({crypto: {createCipheriv, createDecipheriv, randomBytes}, key: KEY}),
    result: Result(),
    clock,
  });

  const {handler} = App({
    clock,
    health: async () => ({status: 'ok', version: 'x', db: 'ok', schema: 2, checkedAt: 'now'}),
    requestId: () => 'req-1',
    log: () => {},
    problem: Problem({problems, titles: messages.problems.titles}),
    messages,
  });

  const recovery = Recovery({
    dependencies,
    resets: Resets({dependencies, database, crypto: {randomBytes, createHash}}),
    rules: ResetRules({dependencies, time: clock}),
    users,
    passwords,
    mail: {send: () => true},
    letter: ResetLetter({messages, baseUrl: 'https://ludoteca.example'}),
    result: Result(),
    clock,
    utilities,
  });

  AuthRoutes({
    dependencies,
    auth,
    profile,
    recovery,
    cookie: SessionCookie({name: 'ludoteca_session', secure: false}),
    attemptCookie: SessionCookie({name: 'ludoteca_oauth', secure: false}),
    googleLogin: {
      begin: () => ({ok: true, value: {url: 'https://accounts.google.com/o/oauth2/v2/auth',
        state: 'state-1', verifier: 'verifier-1', maxAgeSeconds: 600}}),
      complete: async () => ({ok: false, error: {code: 'OAUTH_STATE'}}),
    },
    clock,
    log: () => {},
    problem: Problem({problems, titles: messages.problems.titles}),
    messages,
  }).mount(handler);

  return {handler, close: () => database.close()};
};

/**
 * Posts a JSON body.
 *
 * @param {object} handler Application.
 * @param {string} path Route.
 * @param {object} body Body.
 * @param {string} [cookie] Cookie header.
 * @returns {Promise<Response>} Response.
 */
const post = (handler, path, body, cookie) => handler.request(path, {
  method: 'POST',
  body: JSON.stringify(body),
  headers: {'content-type': 'application/json', ...(cookie === undefined ? {} : {cookie})},
});

/**
 * Reads the token out of a `Set-Cookie` header.
 *
 * @param {Response} response Answer of the sign up.
 * @returns {string} The token.
 */
const tokenOf = (response) => {
  const header = /** @type {string} */ (response.headers.get('set-cookie'));
  return /** @type {string} */ (header.split(';')[0]?.split('=')[1]);
};

test('signing up answers 201 with the session in an HttpOnly cookie', async () => {
  const {handler, close} = fixture();

  const response = await post(handler, '/auth/register',
    {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'});

  assert.equal(response.status, 201);
  const header = /** @type {string} */ (response.headers.get('set-cookie'));
  assert.match(header, /HttpOnly/);
  assert.match(header, /SameSite=Lax/);
  assert.match(header, /Max-Age=604800/);
  const body = await response.json();
  assert.equal(typeof body.user.id, 'string');
  close();
});

test('the same email twice answers 409 with the code of the catalogue', async () => {
  const {handler, close} = fixture();
  const body = {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'};
  await post(handler, '/auth/register', body);

  const again = await post(handler, '/auth/register', body);

  assert.equal(again.status, 409);
  const problem = await again.json();
  assert.equal(problem.code, 'EMAIL_TAKEN');
  assert.equal(problem.title, messages.problems.titles['409']);
  close();
});

test('a wrong password answers 401 and says nothing else', async () => {
  const {handler, close} = fixture();
  await post(handler, '/auth/register',
    {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'});

  const response = await post(handler, '/auth/login',
    {email: 'ana@example.org', password: 'otra cosa'});

  assert.equal(response.status, 401);
  const problem = await response.json();
  assert.equal(problem.code, 'INVALID_CREDENTIALS');
  assert.equal(problem.detail, messages.problems.details.INVALID_CREDENTIALS);
  close();
});

test('the profile without a session answers 401, and with one answers the mask', async () => {
  const {handler, close} = fixture();
  const signed = await post(handler, '/auth/register',
    {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'});
  const token = tokenOf(signed);

  const anonymous = await handler.request('/me');
  assert.equal(anonymous.status, 401);
  assert.equal((await anonymous.json()).code, 'UNAUTHENTICATED');

  const mine = await handler.request('/me', {headers: {cookie: `ludoteca_session=${token}`}});
  assert.equal(mine.status, 200);
  const body = await mine.json();
  assert.equal(body.firstName, 'Ana');
  assert.equal(body.dni, null);
  close();
});

test('the profile stores the identifier whole for its owner and masked to the API', async () => {
  const {handler, close} = fixture();
  const signed = await post(handler, '/auth/register',
    {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'});
  const cookie = `ludoteca_session=${tokenOf(signed)}`;

  const stored = await handler.request('/me', {
    method: 'PATCH',
    body: JSON.stringify({dni: '12345678Z'}),
    headers: {'content-type': 'application/json', cookie},
  });
  assert.equal(stored.status, 200);

  const mine = await handler.request('/me', {headers: {cookie}});
  assert.equal((await mine.json()).dni, '12345678Z');
  close();
});

test('an identifier that does not check answers 400 and names the field', async () => {
  const {handler, close} = fixture();
  const signed = await post(handler, '/auth/register',
    {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'});

  const response = await handler.request('/me', {
    method: 'PATCH',
    body: JSON.stringify({dni: '12345678A'}),
    headers: {'content-type': 'application/json', cookie: `ludoteca_session=${tokenOf(signed)}`},
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'VALIDATION');
  assert.equal(response.headers.get('x-request-field'), 'dni');
  close();
});

test('signing out answers 204 and clears the cookie', async () => {
  const {handler, close} = fixture();
  const signed = await post(handler, '/auth/register',
    {email: 'ana@example.org', password: 'una frase larga', firstName: 'Ana'});
  const cookie = `ludoteca_session=${tokenOf(signed)}`;

  const response = await handler.request('/auth/logout', {method: 'POST', headers: {cookie}});

  assert.equal(response.status, 204);
  assert.match(/** @type {string} */ (response.headers.get('set-cookie')), /Max-Age=0/);

  const after = await handler.request('/me', {headers: {cookie}});
  assert.equal(after.status, 401);
  close();
});

test('a body that is not JSON at all is a validation problem, not a crash', async () => {
  const {handler, close} = fixture();

  const response = await handler.request('/auth/login', {
    method: 'POST', body: 'no soy json', headers: {'content-type': 'application/json'},
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'VALIDATION');
  close();
});

test('changing the profile without a session answers 401 before reading the body', async () => {
  const {handler, close} = fixture();

  const response = await handler.request('/me', {
    method: 'PATCH', body: JSON.stringify({dni: '12345678Z'}),
    headers: {'content-type': 'application/json'},
  });

  assert.equal(response.status, 401);
  assert.equal((await response.json()).code, 'UNAUTHENTICATED');
  close();
});

test('a sign up without an address is a validation problem, not a 500', async () => {
  const {handler, close} = fixture();

  const response = await post(handler, '/auth/register', {password: 'una frase larga'});

  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, 'VALIDATION');
  close();
});
