import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

import yaml from 'js-yaml';

import {Dependencies} from '../../src/domain/dependencies.js';
import {Problems} from '../../src/domain/problems.js';
import {App} from '../../src/http/app.js';
import {AuthRoutes} from '../../src/http/auth-routes.js';
import {EventRoutes} from '../../src/http/event-routes.js';
import {Problem} from '../../src/http/problem.js';

/** Methods an operation can be declared with. */
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];

/**
 * The contract as written, so the tests compare it with the running code.
 *
 * @returns {any} Parsed OpenAPI document.
 */
const readSpec = () => yaml.load(readFileSync(new URL('../../openapi.yaml', import.meta.url), 'utf8'));

/** Answers that say no, so every documented path is mounted and answers. */
const stubs = {
  auth: {
    register: () => ({ok: false, error: {code: 'VALIDATION', params: {}}}),
    login: () => ({ok: false, error: {code: 'VALIDATION', params: {}}}),
    session: () => ({ok: false, error: {code: 'UNAUTHENTICATED', params: {}}}),
    logout: () => ({ok: true, value: {closed: true}}),
  },
  profile: {
    profile: () => ({ok: false, error: {code: 'NOT_FOUND', params: {}}}),
    updateProfile: () => ({ok: false, error: {code: 'NOT_FOUND', params: {}}}),
  },
  recovery: {
    requestReset: () => ({ok: true, value: {sent: true}}),
    resetPassword: () => ({ok: false, error: {code: 'RESET_TOKEN_INVALID', params: {}}}),
  },
  cookie: {build: () => 'a=b', read: () => null, clear: () => 'a=; Max-Age=0'},
};

/**
 * Builds the app with the minimum dependencies the contract needs.
 *
 * @returns {{request: (path: string, method?: string) => Promise<Response>}} Request
 *   entry point.
 */
/** The event use cases, answering what a documented path needs to exist. */
const eventStubs = {
  list: () => [],
  create: () => ({ok: true, value: {id: 'e1'}}),
  update: () => ({ok: true, value: true}),
  addSlot: () => ({ok: true, value: {id: 's1'}}),
  removeSlot: () => ({ok: true, value: true}),
  close: () => ({ok: true, value: {until: '2026-12-19T14:00:00.000Z'}}),
  reopen: () => ({ok: true, value: true}),
  stateAt: () => ({open: null, contenders: 0, needsAttention: false}),
  publicView: () => ({ok: true, value: {id: 'e1', name: 'Feria', state: 'closed'}}),
};

const buildApp = () => {
  const {handler} = App({
    clock: {nowMs: () => 0},
    health: async () => ({
      status: 'ok',
      version: 'sha-abc1234',
      db: 'ok',
      schema: 1,
      checkedAt: '2026-11-25T00:00:00.000Z',
    }),
    requestId: () => 'req-1',
    log: () => {},
    problem: Problem({problems: Problems(), titles: {404: 'No encontrado', 500: 'Error interno'}}),
    messages: {
      problems: {
        titles: {404: 'No encontrado', 500: 'Error interno'},
        details: {NOT_FOUND: 'Esa dirección no existe.', INTERNAL: 'Algo falló.'},
      },
    },
  });

  EventRoutes({
    dependencies: Dependencies(),
    events: eventStubs,
    users: {rolesOf: () => []},
    auth: stubs.auth,
    cookie: stubs.cookie,
    clock: {nowMs: () => 0, toIso: () => '2026-12-19T11:00:00.000Z'},
    timeText: (iso) => iso,
    page: {title: () => 'x', body: () => []},
    template: {render: () => '<!doctype html><p>x</p>'},
    problem: Problem({problems: Problems(), titles: {404: 'No encontrado', 500: 'Error interno'}}),
    messages: {problems: {titles: {}, details: {}}},
  }).mount(handler);

  AuthRoutes({
    dependencies: Dependencies(),
    auth: stubs.auth,
    profile: stubs.profile,
    recovery: stubs.recovery,
    cookie: stubs.cookie,
    attemptCookie: stubs.cookie,
    googleLogin: {
      begin: () => ({ok: true, value: {url: 'https://accounts.google.com/o/oauth2/v2/auth',
        state: 'state-1', verifier: 'verifier-1', maxAgeSeconds: 600}}),
      complete: async () => ({ok: false, error: {code: 'OAUTH_STATE'}}),
    },
    clock: {nowMs: () => 0},
    log: () => {},
    problem: Problem({problems: Problems(), titles: {404: 'No encontrado', 500: 'Error interno'}}),
    messages: {problems: {titles: {}, details: {}}},
  }).mount(handler);

  return {request: (path, method = 'GET') => handler.request(path, {method})};
};

test('the contract names its version and its title', () => {
  const spec = readSpec();

  assert.match(String(spec.openapi), /^3\./);
  assert.equal(typeof spec.info.title, 'string');
  assert.equal(typeof spec.info.version, 'string');
});

test('every documented path is served, not answered with the default 404', async () => {
  const spec = readSpec();
  const {request} = buildApp();
  const paths = Object.keys(spec.paths ?? {});

  assert.ok(paths.length > 0, 'the contract documents no path');

  for (const path of paths) {
    for (const method of METHODS) {
      if (!(method in /** @type {any} */ (spec.paths[path]))) continue;

      const response = await request(path, method.toUpperCase());

      assert.notEqual(response.status, 404,
        `${method.toUpperCase()} ${path} is documented but the app does not serve it`);
    }
  }
});

test('every operation declares an operationId and at least one response', () => {
  const spec = readSpec();

  for (const [path, item] of Object.entries(spec.paths ?? {})) {
    for (const [method, operation] of Object.entries(/** @type {any} */ (item))) {
      if (!['get', 'post', 'put', 'patch', 'delete'].includes(method)) continue;
      const op = /** @type {any} */ (operation);
      assert.equal(typeof op.operationId, 'string', `${method.toUpperCase()} ${path} has no operationId`);
      assert.ok(Object.keys(op.responses ?? {}).length > 0, `${method.toUpperCase()} ${path} declares no response`);
    }
  }
});

test('every component reference points at a declared component', () => {
  const spec = readSpec();
  const declared = new Set(Object.keys(spec.components?.schemas ?? {}));
  const refs = [...JSON.stringify(spec).matchAll(/#\/components\/schemas\/([A-Za-z0-9_]+)/g)]
    .map((match) => match[1]);

  assert.ok(refs.length > 0, 'the contract references no schema');
  for (const name of refs) {
    assert.ok(declared.has(name), `$ref points at an undeclared schema: ${name}`);
  }
});

test('the contract lists exactly the codes of the catalogue', () => {
  const spec = readSpec();
  const documented = /** @type {string[]} */ (spec.components.schemas.ErrorCode.enum);

  assert.deepEqual([...documented].sort(), Problems().codes().sort());
});
