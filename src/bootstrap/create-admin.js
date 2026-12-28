/**
 * The `create-admin` command, outside the file that names the commands.
 *
 * It is the edge, like `server.js`: it reads what was typed, opens the database
 * and prints the outcome. It lives in its own file so the command can be tested
 * with doubles — a database, a password that arrives — instead of creating an
 * account for real.
 *
 * The password never travels on the command line by default: it is read from
 * stdin, so it does not stay in the shell history or in the process list.
 */

import {Passwords} from '../infra/auth/passwords.js';
import {Utilities} from '../domain/utilities.js';

/** Exit code of a command that did its job. */
const EXIT_OK = 0;
/** Exit code of a command called with the wrong arguments. */
const EXIT_USAGE = 2;

/** The dependencies the command needs. */
const NEEDED = ['crypto', 'openDatabase', 'option', 'readStdin', 'newId', 'clock', 'log'];

/**
 * @typedef {object} CreateAdminConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {{scryptSync: Function, randomBytes: Function, timingSafeEqual: Function}} crypto
 *   What hashes a password.
 * @property {() => import('../infra/sqlite/database.js').DatabaseShape} openDatabase Opens the
 *   database.
 * @property {(args: string[], flag: string) => string | null} option Reads a flag.
 * @property {() => string} readStdin Reads what was typed.
 * @property {() => string} newId Generator of identifiers.
 * @property {() => string} clock Current instant, ISO.
 * @property {(event: object) => void} log Writes one log line.
 */

/**
 * Builds the command.
 *
 * @param {CreateAdminConfig} config Dependencies, all of them injected.
 * @returns {{run: (args: string[]) => number}} Frozen module.
 */
const CreateAdminCommand = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('CreateAdminCommand needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('CreateAdminCommand', NEEDED, config ?? {});
  const {crypto, openDatabase, option, readStdin, newId, clock, log} = deps;

  /**
   * Prints the outcome of a command that could not do its job.
   *
   * @param {string} error Stable reason, never a sentence.
   * @returns {number} Exit code 2.
   */
  const _refuse = (error) => {
    log({command: 'create-admin', error});
    return EXIT_USAGE;
  };

  /**
   * Creates the first administrator account.
   *
   * @param {string[]} args Remaining arguments of the command.
   * @returns {number} Exit code.
   */
  const run = (args) => {
    const email = option(args, '--email')?.trim().toLowerCase() ?? null;
    const firstName = option(args, '--first-name')?.trim() ?? null;
    const lastName = option(args, '--last-name')?.trim() ?? null;
    const inline = option(args, '--password');

    if (email === null || email === '') return _refuse('missing --email');
    if (!email.includes('@')) return _refuse('invalid --email');
    if (firstName === null || firstName === '') return _refuse('missing --first-name');

    const password = (inline ?? readStdin()).trim();
    const passwords = Passwords({crypto, utilities: Utilities()});
    const refused = passwords.validateLength(password);

    if (refused !== null) return _refuse(refused);

    const database = openDatabase();

    if (database.prepare('SELECT 1 AS ok FROM users WHERE email = ?').get(email) !== undefined) {
      database.close();
      return _refuse('email already taken');
    }

    const id = newId();
    const hash = passwords.hash(password);

    database.prepare(`
      INSERT INTO users (id, email, password_hash, first_name, last_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, email, hash, firstName, lastName ?? null, clock());
    database.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(id, 'app_admin');
    database.close();

    log({command: 'create-admin', email, roles: ['app_admin']});

    return EXIT_OK;
  };

  return Object.freeze({run});
};

export {CreateAdminCommand};
