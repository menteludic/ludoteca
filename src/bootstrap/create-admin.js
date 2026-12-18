/**
 * The `create-admin` command: the first account of a site.
 *
 * It lives outside the file that names the commands so it can be tested with
 * doubles — a database that remembers what was written — instead of a real one.
 */

/** Exit code of a command that did its job. */
const EXIT_OK = 0;

/** Exit code of a command called with the wrong arguments or the wrong data. */
const EXIT_REFUSED = 2;

/** Role the first account of a site carries. */
const ADMIN_ROLE = 'app_admin';

/** The dependencies the command needs. */
const NEEDED = ['database', 'passwords', 'clock', 'log', 'option', 'readStdin', 'newId'];

/**
 * @typedef {object} CreateAdminConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../infra/sqlite/database.js').DatabaseShape} database Open database.
 * @property {{validateLength: (password: string) => string | null,
 *   hash: (password: string) => string}} passwords Password rules.
 * @property {() => string} clock Current instant, ISO.
 * @property {(event: object) => void} log Writes one log line.
 * @property {(args: string[], flag: string) => string | null} option Reads a flag.
 * @property {() => string} readStdin Reads the password when it is not inline.
 * @property {() => string} newId Identifier generator.
 */

/**
 * Builds the create-admin command.
 *
 * @param {CreateAdminConfig} config Dependencies, all of them injected.
 * @returns {{run: (args: string[]) => number}} Frozen module.
 */
const CreateAdminCommand = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('CreateAdminCommand needs dependencies');

  const {requireAll} = dependencies;
  const deps = requireAll('CreateAdminCommand', NEEDED, config ?? {});
  const {database, passwords, clock, log, option, readStdin, newId} = deps;

  /**
   * Answers a refusal with the sentence of the reason.
   *
   * @param {string} reason Why it was refused.
   * @returns {number} Exit code.
   */
  const refuse = (reason) => {
    log({command: 'create-admin', error: reason});

    return EXIT_REFUSED;
  };

  /**
   * Reads and checks the fields of the account.
   *
   * @param {string[]} args Arguments of the command.
   * @returns {{email: string, firstName: string, lastName: string | null,
   *   password: string} | {reason: string}} The fields, or why they are not.
   */
  const fieldsOf = (args) => {
    const email = option(args, '--email')?.trim().toLowerCase() ?? '';
    const firstName = option(args, '--first-name')?.trim() ?? '';
    const lastName = option(args, '--last-name')?.trim() ?? null;
    const password = (option(args, '--password') ?? readStdin()).trim();

    if (email === '') return {reason: 'missing --email'};
    if (!email.includes('@')) return {reason: 'invalid --email'};
    if (firstName === '') return {reason: 'missing --first-name'};

    const refused = passwords.validateLength(password);

    return refused === null ? {email, firstName, lastName, password} : {reason: refused};
  };

  /**
   * Creates the account with the role that may change everything.
   *
   * @param {string[]} args Arguments of the command.
   * @returns {number} Exit code.
   */
  const run = (args) => {
    const fields = fieldsOf(args);

    if ('reason' in fields) return refuse(fields.reason);

    const taken = database.prepare('SELECT 1 AS ok FROM users WHERE email = ?').get(fields.email);

    if (taken !== undefined) return refuse('email already taken');

    const id = newId();

    database.prepare(`
      INSERT INTO users (id, email, password_hash, first_name, last_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, fields.email, passwords.hash(fields.password), fields.firstName,
      fields.lastName, clock());
    database.prepare('INSERT INTO user_roles (user_id, role) VALUES (?, ?)').run(id, ADMIN_ROLE);

    log({command: 'create-admin', email: fields.email, roles: [ADMIN_ROLE]});

    return EXIT_OK;
  };

  return Object.freeze({run});
};

export {CreateAdminCommand};