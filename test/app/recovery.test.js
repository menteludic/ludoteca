import assert from 'node:assert/strict';
import {createHash, randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {Recovery} from '../../src/app/recovery.js';
import {ResetLetter} from '../../src/app/reset-letter.js';
import {ResetRules} from '../../src/domain/reset-rules.js';
import {Result} from '../../src/domain/result.js';
import {Utilities} from '../../src/domain/utilities.js';
import {Passwords} from '../../src/infra/auth/passwords.js';
import {Resets} from '../../src/infra/auth/resets.js';
import {JsDate} from '../../src/infra/time/js-date.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';
import {Users} from '../../src/infra/sqlite/users.js';

const dependencies = Dependencies();

const calendar = JsDate({Date, Intl});

/** Milliseconds in a minute. */
const MINUTE = 60_000;
/** An instant to start from. */
const START = Date.parse('2026-11-28T10:00:00.000Z');

/**
 * Builds the case of use over a throwaway database, with a letter box.
 *
 * @returns {{recovery: object, letters: object[], database: object,
 *   close: () => void}} Fixture.
 */
const fixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-recovery-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => '2026-11-28T08:00:00.000Z'}).apply();

  const utilities = Utilities();
  const passwords = Passwords({crypto: {scryptSync, randomBytes, timingSafeEqual}, utilities});
  const users = Users({database, newId: () => 'user-1'});
  const letters = [];

  users.create({
    email: 'ana@example.org',
    passwordHash: passwords.hash('una frase larga'),
    firstName: 'Ana',
    createdAt: '2026-11-28T08:00:00.000Z',
  });

  const recovery = Recovery({
    dependencies,
    resets: Resets({dependencies, database, crypto: {randomBytes, createHash}}),
    rules: ResetRules({dependencies, time: calendar}),
    users,
    passwords,
    mail: {send: (letter) => letters.push(letter)},
    letter: ResetLetter({
      messages: {
        mail: {reset: {subject: 'Restablecer la contraseña', body: 'Abre {link} y elige otra.'}},
      },
      baseUrl: 'https://ludoteca.example',
    }),
    result: Result(),
    clock: calendar,
    utilities,
  });

  return {recovery, letters, database, close: () => database.close()};
};

/**
 * Reads the token out of the last letter.
 *
 * @param {object[]} letters Letters sent.
 * @returns {string} The token, as the link carries it.
 */
const tokenOf = (letters) => {
  const last = letters[letters.length - 1];
  const [, token = ''] = String(last.text).match(/token=([A-Za-z0-9_-]+)/) ?? [];

  return token;
};

test('asking for a reset sends a letter with a link and answers yes', () => {
  const {recovery, letters, close} = fixture();

  const outcome = recovery.requestReset({email: 'ana@example.org', at: START});

  assert.equal(outcome.ok, true);
  assert.equal(outcome.value.sent, true);
  assert.equal(letters.length, 1);
  assert.equal(letters[0].to, 'ana@example.org');
  assert.match(letters[0].text, /https:\/\/ludoteca\.example\/reset\?token=/);
  close();
});

test('an address nobody has answers the same, and no letter leaves', () => {
  const {recovery, letters, close} = fixture();

  const known = recovery.requestReset({email: 'ana@example.org', at: START});
  const unknown = recovery.requestReset({email: 'nadie@example.org', at: START});

  assert.deepEqual(known, unknown);
  assert.equal(letters.length, 1);
  close();
});

test('a fourth ask inside the hour sends nothing, and still answers yes', () => {
  const {recovery, letters, close} = fixture();
  const ask = (minutes) => recovery.requestReset({
    email: 'ana@example.org', at: START + minutes * MINUTE,
  });

  ask(0);
  ask(10);
  ask(20);
  const fourth = ask(30);

  assert.equal(letters.length, 3);
  assert.equal(fourth.ok, true);
  close();
});

test('the link opens once: the password changes and the token dies', () => {
  const {recovery, letters, database, close} = fixture();
  recovery.requestReset({email: 'ana@example.org', at: START});
  const token = tokenOf(letters);

  const outcome = recovery.resetPassword({
    token, password: 'otra frase larga', at: START + MINUTE,
  });

  assert.equal(outcome.ok, true);
  const stored = database.prepare('SELECT password_hash FROM users').get().password_hash;
  assert.equal(stored.startsWith('scrypt$'), true);

  const again = recovery.resetPassword({
    token, password: 'otra frase larga', at: START + 2 * MINUTE,
  });
  assert.equal(again.error.code, 'RESET_TOKEN_INVALID');
  close();
});

test('a link that nobody asked for does not change anything', () => {
  const {recovery, close} = fixture();

  const outcome = recovery.resetPassword({
    token: 'inventado', password: 'otra frase larga', at: START,
  });

  assert.equal(outcome.error.code, 'RESET_TOKEN_INVALID');
  close();
});

test('a link older than half an hour is not a link any more', () => {
  const {recovery, letters, close} = fixture();
  recovery.requestReset({email: 'ana@example.org', at: START});
  const token = tokenOf(letters);

  const outcome = recovery.resetPassword({
    token, password: 'otra frase larga', at: START + 31 * MINUTE,
  });

  assert.equal(outcome.error.code, 'RESET_TOKEN_INVALID');
  close();
});

test('a short password is refused before the token is spent', () => {
  const {recovery, letters, close} = fixture();
  recovery.requestReset({email: 'ana@example.org', at: START});
  const token = tokenOf(letters);

  const short = recovery.resetPassword({token, password: 'corta', at: START + MINUTE});
  const good = recovery.resetPassword({
    token, password: 'otra frase larga', at: START + 2 * MINUTE,
  });

  assert.equal(short.error.code, 'VALIDATION');
  assert.equal(short.error.params.field, 'password');
  assert.equal(good.ok, true);
  close();
});

test('the module refuses to be built without its pieces', () => {
  assert.throws(() => Recovery(), /Recovery needs/);
});

test('Recovery says it needs the dependency checks when they do not arrive', () => {
  assert.throws(() => Recovery(), /Recovery needs dependencies/);
});

test('an ask without an address answers the same and sends nothing', () => {
  const {recovery, letters, close} = fixture();

  const outcome = recovery.requestReset({email: null, at: START});

  assert.equal(outcome.ok, true);
  assert.equal(letters.length, 0);
  close();
});

test('a token that is not text is not a link', () => {
  const {recovery, close} = fixture();

  assert.equal(recovery.resetPassword({token: 42, password: 'otra frase larga', at: START})
    .error.code, 'RESET_TOKEN_INVALID');
  close();
});
