import assert from 'node:assert/strict';
import test from 'node:test';

import {WebSession} from '../../src/app/web-session.js';
import {Dependencies} from '../../src/domain/dependencies.js';

const dependencies = Dependencies();

/**
 * Builds the module over session rules that answer on demand.
 *
 * @param {(input: object) => object} start What the rules answer when a session
 *   is opened.
 * @returns {object} The web session module.
 */
const moduleOver = (start) => WebSession({
  dependencies,
  sessions: {kinds: {WEB: 'web'}, start},
});

test('a web session lives the seven days of SEC-02', () => {
  const webSession = moduleOver((input) => ({token: `token-${input.userId}`}));

  assert.equal(webSession.lifetimeSeconds(), 604_800);
});

test('opening a session answers the token and how long the cookie lives', () => {
  const webSession = moduleOver(() => ({token: 'abc'}));

  assert.deepEqual(webSession.open('user-1', 0), {
    userId: 'user-1', token: 'abc', maxAgeSeconds: 604_800,
  });
});

test('the session is opened as a web one, at the instant handed in', () => {
  const asked = [];
  const webSession = moduleOver((input) => {
    asked.push(input);

    return {token: 'abc'};
  });

  webSession.open('user-1', 1000);

  assert.deepEqual(asked, [{userId: 'user-1', kind: 'web', at: 1000}]);
});

test('the module says it needs the dependency checks when they do not arrive', () => {
  assert.throws(() => WebSession(), /WebSession needs dependencies/);
});

test('the module says it needs the sessions when they do not arrive', () => {
  assert.throws(() => WebSession({dependencies}), /WebSession needs sessions/);
});