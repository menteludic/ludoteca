/**
 * Bringing the association's collection into the catalogue (P18, P19).
 *
 * The importer asks a source for pages and a reader for entries; it does not
 * know whether the source is Ludoya's endpoint, the public API with a key, or a
 * file somebody kept. That is the whole point: when the source changes, this
 * file does not.
 *
 * The import stops on the total it was told, and also on an empty page, so a
 * source that lies about its total cannot keep the loop going.
 */

/**
 * @typedef {import('../domain/collection-entry.js').Entry} Entry
 */

/** The dependencies the importer needs. */
const NEEDED = ['source', 'entry'];

/**
 * @typedef {object} CollectionImportConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {{fetchPage: (index: number) => Promise<{total: number, games: object[]}>}} source
 *   Where the pages come from.
 * @property {import('../domain/collection-entry.js').CollectionEntryShape} entry Reads one
 *   raw game.
 */

/**
 * Builds the importer.
 *
 * @param {CollectionImportConfig} config Dependencies, all of them injected.
 * @returns {{run: () => Promise<{total: number, entries: Entry[], skipped: number}>}}
 *   Frozen module.
 */
const CollectionImport = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('CollectionImport needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('CollectionImport', NEEDED, config ?? {});
  const {source, entry} = deps;

  /**
   * Reads one page and says whether it is the last one.
   *
   * @param {number} index Page to read.
   * @param {number} gathered How many games were read before it.
   * @returns {Promise<{games: object[], total: number, last: boolean}>} The page.
   */
  const _readPage = async (index, gathered) => {
    const page = await source.fetchPage(index);
    const last = page.games.length === 0 || gathered + page.games.length >= page.total;

    return {games: page.games, total: page.total, last};
  };

  /**
   * Reads pages until the collection ends.
   *
   * @param {number} index Page to read.
   * @param {object[]} raw Everything read so far.
   * @returns {Promise<{raw: object[], total: number}>} Everything read.
   */
  const _readFrom = async (index, raw) => {
    const page = await _readPage(index, raw.length);
    const gathered = [...raw, ...page.games];

    return page.last
      ? {raw: gathered, total: page.total}
      : _readFrom(index + 1, gathered);
  };

  // Reads one raw game as an entry, whatever the source called its fields.
  const _entryOf = (/** @type {*} */ one) => entry.fromLudoya(one);

  // Tells whether a raw game became an entry.
  const _isAnEntry = (/** @type {*} */ one) => one !== null;

  /**
   * Turns the raw games into entries, counting the ones that are not games.
   *
   * @param {object[]} raw Everything the source served.
   * @returns {{entries: Entry[], skipped: number}} Entries and what was left out.
   */
  const _entriesOf = (raw) => {
    const entries = /** @type {Entry[]} */ (raw.map(_entryOf).filter(_isAnEntry));

    return {entries, skipped: raw.length - entries.length};
  };

  /**
   * Imports the whole collection.
   *
   * @returns {Promise<{total: number, entries: Entry[], skipped: number}>} The catalogue.
   */
  const run = async () => {
    const {raw, total} = await _readFrom(0, []);

    return {total, ..._entriesOf(raw)};
  };

  return Object.freeze({run});
};

export {CollectionImport};