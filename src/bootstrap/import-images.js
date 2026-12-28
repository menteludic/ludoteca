/**
 * The `import:images` command, outside the file that names the commands.
 *
 * It is the edge, like `server.js`: it reads the environment, opens the database
 * and prints the outcome. It lives in its own file so the command can be tested
 * with doubles — a database with games waiting, a fetcher that answers bytes —
 * instead of downloading the 684 images of the collection from Ludoya.
 *
 * The hosts an image may come from are named here and nowhere else (SEC-17).
 */

import {ImageImport} from '../app/image-import.js';
import {ImageSource} from '../domain/image-source.js';
import {Utilities} from '../domain/utilities.js';
import {ImageFetcher} from '../infra/images/fetcher.js';
import {ImageStore} from '../infra/images/store.js';
import {Games} from '../infra/sqlite/games.js';

/** Exit code of a command that did its job. */
const EXIT_OK = 0;
/** Exit code of a command called with the wrong arguments. */
const EXIT_USAGE = 2;

/** Where the images of the collection are served from, and nowhere else. */
const IMAGE_HOSTS = ['images.ludoya.com'];

/** The dependencies the command needs. */
const NEEDED = ['openDatabase', 'fs', 'join', 'fetch', 'newId', 'option', 'log', 'dir', 'limit',
  'userAgent'];

/**
 * @typedef {object} ImportImagesConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {() => import('../infra/sqlite/database.js').DatabaseShape} openDatabase Opens the
 *   database with its migrations applied.
 * @property {{mkdirSync: Function, writeFileSync: Function, renameSync: Function,
 *   existsSync: Function}} fs File system.
 * @property {(...parts: string[]) => string} join Builds a path.
 * @property {Function} fetch Asks for a document.
 * @property {() => string} newId Generator of identifiers.
 * @property {(args: string[], flag: string) => string | null} option Reads a flag.
 * @property {(event: object) => void} log Writes one log line.
 * @property {string} dir Directory the images live in, unless `--dir` says otherwise.
 * @property {number} limit Most images one run fetches, unless `--limit` says otherwise.
 * @property {string} userAgent Who is asking.
 */

/**
 * Builds the command.
 *
 * @param {ImportImagesConfig} config Dependencies, all of them injected.
 * @returns {{run: (args: string[]) => Promise<number>}} Frozen module.
 */
const ImportImagesCommand = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('ImportImagesCommand needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('ImportImagesCommand', NEEDED, config ?? {});
  const {openDatabase, fs, join, fetch, newId, option, log, dir, limit, userAgent} = deps;

  /**
   * Reads how many images this run fetches.
   *
   * @param {string[]} args Arguments of the command.
   * @returns {number | null} The number, or `null` when what was written is not one.
   */
  const _limitOf = (args) => {
    const asked = Number(option(args, '--limit') ?? limit);

    return Number.isInteger(asked) && asked > 0 ? asked : null;
  };

  /**
   * Downloads the images that are waiting, and says what happened.
   *
   * @param {string[]} args Remaining arguments of the command.
   * @returns {Promise<number>} Exit code.
   */
  const run = async (args) => {
    const asked = _limitOf(args);

    if (asked === null) {
      log({command: 'import:images', error: 'invalid --limit'});
      return EXIT_USAGE;
    }

    const where = option(args, '--dir') ?? dir;
    const database = openDatabase();

    try {
      const counts = await ImageImport({
        dependencies,
        games: Games({dependencies, database, newId}),
        images: ImageSource({
          utilities: Utilities(),
          allowedHosts: IMAGE_HOSTS,
          parseUrl: (text) => new URL(text),
        }),
        store: ImageStore({fs, join, dir: where}),
        fetcher: ImageFetcher({fetch, userAgent}),
      }).run({limit: asked});

      log({command: 'import:images', dir: where, limit: asked, ...counts});

      return EXIT_OK;
    } finally {
      database.close();
    }
  };

  return Object.freeze({run});
};

export {ImportImagesCommand};
