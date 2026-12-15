import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';

const {missingIn, requireAll} = Dependencies();

test('the missing names come from the list, not from the object handed in', () => {
  const needed = ['users', 'dni', 'clock'];

  assert.deepEqual(missingIn(needed, {}), ['users', 'dni', 'clock']);
  assert.deepEqual(missingIn(needed, {users: 1, clock: 2}), ['dni']);
  assert.deepEqual(missingIn(needed, {users: 1, dni: null, clock: 2}), []);
});

test('a null dependency counts as arrived, only undefined is missing', () => {
  assert.deepEqual(missingIn(['session'], {session: null}), []);
});

test('the construction stops with the names it needs', () => {
  assert.throws(
    () => requireAll('AuthActions', ['auth', 'cookie'], {}),
    /AuthActions needs auth, cookie/,
  );
});

test('the same dependencies come back when nothing is missing', () => {
  const deps = {auth: 1, cookie: 2};

  assert.deepEqual(requireAll('AuthActions', ['auth', 'cookie'], deps), deps);
});

test('the module is a closed factory and exposes the two questions', () => {
  const dependencies = Dependencies();

  assert.deepEqual(Object.keys(dependencies).sort(), ['missingIn', 'requireAll']);
  assert.equal(Object.isFrozen(dependencies), true);
});