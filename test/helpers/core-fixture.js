/**
 * The application core over a throwaway database, for the tests that need the
 * whole stack: routes, accounts, sessions and the identifier.
 */

import {createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync, timingSafeEqual} from 'node:crypto';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

import {AccountForm} from '../../src/domain/account-form.js';
import {Auth} from '../../src/app/auth.js';
import {WebSession} from '../../src/app/web-session.js';
import {Profile} from '../../src/app/profile.js';
import {Dependencies} from '../../src/domain/dependencies.js';
import {Dni} from '../../src/domain/dni.js';
import {Result} from '../../src/domain/result.js';
import {SessionRules} from '../../src/domain/session-rules.js';
import {Utilities} from '../../src/domain/utilities.js';
import {Passwords} from '../../src/infra/auth/passwords.js';
import {Sessions} from '../../src/infra/auth/sessions.js';
import {DniCipher} from '../../src/infra/crypto/dni-cipher.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';
import {Users} from '../../src/infra/sqlite/users.js';

const dependencies = Dependencies();

/** Key of the throwaway cipher. Never a secret: it lives only in tests. */
const KEY = Buffer.alloc(32, 5);

/**
 * Builds the whole application core over an empty database.
 *
 * @returns {{auth: object, profile: object, database: object, close: () => void}} Fixture.
 */
export const coreFixture = () => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-core-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => '2026-12-08T08:00:00.000Z'}).apply();

  const utilities = Utilities();
  const passwords = Passwords({crypto: {scryptSync, randomBytes, timingSafeEqual}, utilities});
  const rules = SessionRules({utilities});
  const clock = {
    nowMs: () => 0,
    toMs: (value) => (typeof value === 'number' ? value : Date.parse(String(value))),
    toIso: (value) => new Date(value).toISOString(),
  };

  let drawn = 0;
  const users = Users({database, newId: () => `user-${++drawn}`});
  const dni = Dni();
  const cipher = DniCipher({crypto: {createCipheriv, createDecipheriv, randomBytes}, key: KEY});

  const sessions = Sessions({database, crypto: {randomBytes, createHash}, clock, utilities, rules});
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

  const profile = Profile({dependencies, users, dni, cipher, result: Result(), clock});

  return {auth, profile, database, close: () => database.close()};
};