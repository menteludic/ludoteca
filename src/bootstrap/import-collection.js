/**
 * The `import:collection` command, outside the file that names the commands.
 *
 * It is the edge, like `server.js`: it reads the environment, opens the database
 * and prints the outcome. It lives in its own file so the command can be tested
 * with doubles — a source that answers one page, a catalogue that records what
 * it was asked to store — instead of calling Ludoya.
 */

import {CollectionImport} from '../app/collection-import.js';

/** Exit code of a command that did its job. */
const EXIT_OK = 0;

/** The dependencies the command needs. */
const NEEDED = ['sourceOf', 'entry', 'option', 'clock', 'log', 'write', 'defaultUser'];

/**
 * @typedef {object} ImportCollectionConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {(user: string) => {fetchPage: (index: number) => Promise<{total: number,
 *   games: object[]}>}} sourceOf Builds the source for one user.
 * @property {import('../domain/collection-entry.js').CollectionEntryShape} entry Reads one
 *   raw game.
 * @property {{upsertMany: (entries: import('../domain/collection-entry.js').Entry[],
 *   now: string) => {inserted: number, updated: number}} | null} catalogue Where
 *   the entries are stored, or `null` when the command only writes a file.
 * @property {(args: string[], flag: string) => string | null} option Reads a flag.
 * @property {() => string} clock Current instant, ISO.
 * @property {(event: object) => void} log Writes one log line.
 * @property {(path: string, body: string) => void} write Writes the JSON file.
 * @property {string} defaultUser Collection imported when none is named.
 * @property {number} indentSpaces Indentation of the JSON file.
 */

/**
 * Builds the import command.
 *
 * @param {ImportCollectionConfig} config Dependencies, all of them injected.
 * @returns {{run: (args: string[]) => Promise<number>}} Frozen module.
 */
const ImportCollectionCommand = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('ImportCollectionCommand needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('ImportCollectionCommand', NEEDED, config ?? {});
  const {sourceOf, entry, option, clock, log, write, defaultUser, indentSpaces} = deps;

  /**
   * Writes the entries where they belong, when the command was asked to store.
   *
   * @param {import('../domain/collection-entry.js').Entry[]} entries Entries read.
   * @param {boolean} wantsStore True when `--store` was given.
   * @returns {{inserted: number, updated: number} | null} What the catalogue did.
   */
  const _storeOf = (entries, wantsStore) => {
    if (!wantsStore) return null;

    if (config.catalogue === undefined || config.catalogue === null) {
      throw new Error('ImportCollectionCommand needs the catalogue to store');
    }

    return config.catalogue.upsertMany(entries, clock());
  };

  /**
   * Imports the collection, into a file, into the catalogue, or both.
   *
   * @param {string[]} args Remaining arguments of the command.
   * @returns {Promise<number>} Exit code.
   */
  const run = async (args) => {
    const user = option(args, '--user') ?? defaultUser;
    const out = option(args, '--out');
    const importer = CollectionImport({dependencies, source: sourceOf(user), entry});

    const result = await importer.run();
    const stored = _storeOf(result.entries, args.includes('--store'));

    if (out !== null) {
      write(out, `${JSON.stringify({
        source: 'ludoya', user, importedAt: clock(), ...result,
      }, null, indentSpaces)}\n`);
    }

    log({
      command: 'import:collection',
      user,
      total: result.total,
      entries: result.entries.length,
      skipped: result.skipped,
      out,
      stored,
    });

    return EXIT_OK;
  };

  return Object.freeze({run});
};

export {ImportCollectionCommand};