/**
 * The catalogue: the games the association owns, as the application reads them.
 *
 * Importing is a one-shot that happens off the request path, and it can be run
 * again over the same collection: a game is recognised by the identifier it has
 * in its source, so importing twice updates instead of duplicating. The name a
 * player searches on is stored normalised beside the name that is shown, so the
 * search uses an index instead of reading the whole table.
 *
 * A retired game stays in the table — it may be on loan, and its history has to
 * survive — and only leaves the list and the search.
 */

import {GameSearch} from '../../domain/game-search.js';

/** The columns of a game, as the module hands them out. */
const SELECT_GAME = `
  SELECT id, external_id, slug, name, search_name, year, min_players, max_players,
         min_minutes, max_minutes, image_url, image_path, image_status, is_expansion,
         base_external_id, retired, created_at
  FROM games
`;
const SELECT_BY_EXTERNAL = `${SELECT_GAME} WHERE external_id = ?`;
const SELECT_ALL = `${SELECT_GAME} ORDER BY search_name`;
const SELECT_SEARCH = `${SELECT_GAME}
  WHERE retired = 0 AND (? = '' OR search_name LIKE ?)
  ORDER BY search_name
  LIMIT ?`;
const INSERT_GAME = `
  INSERT INTO games (id, external_id, slug, name, search_name, year, min_players,
    max_players, min_minutes, max_minutes, image_url, image_status, is_expansion,
    base_external_id, retired, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, 0, ?)
`;
const UPDATE_GAME = `
  UPDATE games SET slug = ?, name = ?, search_name = ?, year = ?, min_players = ?,
    max_players = ?, min_minutes = ?, max_minutes = ?, image_url = ?, is_expansion = ?,
    base_external_id = ?
  WHERE external_id = ?
`;
const UPDATE_RETIRED = 'UPDATE games SET retired = ? WHERE id = ?';

/** Everything a page of results carries when the caller does not say. */
const DEFAULT_LIMIT = 200;

/** The dependencies the repository needs. */
const NEEDED = ['database', 'newId'];

/**
 * @typedef {object} Game
 * @property {string} id Row identifier.
 * @property {string | null} externalId Identifier in the source, or `null`.
 * @property {string | null} slug Readable identifier.
 * @property {string} name Name shown.
 * @property {string | null} searchName Name as the search compares it.
 * @property {number | null} year Year of publication.
 * @property {number | null} minPlayers Fewest players.
 * @property {number | null} maxPlayers Most players.
 * @property {number | null} minMinutes Shortest play, in minutes.
 * @property {number | null} maxMinutes Longest play, in minutes.
 * @property {string | null} imageUrl Where the image is, before it is downloaded.
 * @property {string | null} imagePath Where the image was stored, if it was.
 * @property {string | null} imageStatus `pending`, `ok`, `none` or `error`.
 * @property {boolean} isExpansion True when it expands another game.
 * @property {string | null} baseExternalId Game it expands, if any.
 * @property {boolean} retired True when it is out of the catalogue.
 * @property {string} createdAt When the row was created.
 */

/**
 * @typedef {object} GamesConfig
 * @property {import('../../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('./database.js').DatabaseShape} database Open database.
 * @property {() => string} newId Generator of identifiers.
 */

/**
 * Builds the catalogue repository.
 *
 * @param {GamesConfig} config Dependencies, all of them injected.
 * @returns {{upsertMany: (entries: import('../../domain/collection-entry.js').Entry[],
 *   now: string) => {inserted: number, updated: number},
 *   findByExternalId: (externalId: string) => Game | null,
 *   search: (term: string, limit?: number) => Game[], all: () => Game[],
 *   setRetired: (input: {id: string, retired: boolean}) => boolean}} Frozen module.
 */
const Games = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Games needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Games', NEEDED, config ?? {});
  const {database, newId} = deps;
  const {normalize} = GameSearch();

  /**
   * Turns one row into the shape the module hands out.
   *
   * @param {object} row Row as the database returns it.
   * @returns {Game} The game.
   */
  const toGame = (row) => {
    const stored = /** @type {{id: string, external_id: string | null,
      slug: string | null, name: string, search_name: string | null,
      year: number | null, min_players: number | null, max_players: number | null,
      min_minutes: number | null, max_minutes: number | null, image_url: string | null,
      image_path: string | null, image_status: string | null, is_expansion: number,
      base_external_id: string | null, retired: number, created_at: string}} */ (row);

    return {
      id: stored.id,
      externalId: stored.external_id,
      slug: stored.slug,
      name: stored.name,
      searchName: stored.search_name,
      year: stored.year,
      minPlayers: stored.min_players,
      maxPlayers: stored.max_players,
      minMinutes: stored.min_minutes,
      maxMinutes: stored.max_minutes,
      imageUrl: stored.image_url,
      imagePath: stored.image_path,
      imageStatus: stored.image_status,
      isExpansion: stored.is_expansion === 1,
      baseExternalId: stored.base_external_id,
      retired: stored.retired === 1,
      createdAt: stored.created_at,
    };
  };

  /**
   * Reads one game by the identifier it has in its source.
   *
   * @param {string} externalId Identifier in the source.
   * @returns {Game | null} The game, or `null`.
   */
  const findByExternalId = (externalId) => {
    const row = database.prepare(SELECT_BY_EXTERNAL).get(externalId);

    return row === undefined ? null : toGame(row);
  };

  /**
   * Writes one entry: inserts it when it is new, updates it when it is known.
   *
   * @param {import('../../domain/collection-entry.js').Entry} entry Entry as the
   *   importer produced it.
   * @param {string} now Instant to record on a new row.
   * @returns {'inserted' | 'updated'} What happened.
   */
  const upsertOne = (entry, now) => {
    const searchName = normalize(entry.name);
    const known = findByExternalId(entry.externalId);

    if (known === null) {
      database.prepare(INSERT_GAME).run(
        newId(), entry.externalId, entry.slug ?? null, entry.name, searchName,
        entry.yearPublished ?? null, entry.minPlayers ?? null, entry.maxPlayers ?? null,
        entry.minMinutes ?? null, entry.maxMinutes ?? null, entry.imageUrl ?? null,
        entry.isExpansion === true ? 1 : 0, entry.baseExternalId ?? null, now,
      );

      return 'inserted';
    }

    database.prepare(UPDATE_GAME).run(
      entry.slug ?? null, entry.name, searchName, entry.yearPublished ?? null,
      entry.minPlayers ?? null, entry.maxPlayers ?? null, entry.minMinutes ?? null,
      entry.maxMinutes ?? null, entry.imageUrl ?? null,
      entry.isExpansion === true ? 1 : 0, entry.baseExternalId ?? null,
      entry.externalId,
    );

    return 'updated';
  };

  /**
   * Writes every entry of an import, counting what each one did.
   *
   * The whole import runs inside one transaction: half a catalogue is worse than
   * the one that was there before.
   *
   * @param {import('../../domain/collection-entry.js').Entry[]} entries Entries as
   *   the importer produced them.
   * @param {string} now Instant to record on the new rows.
   * @returns {{inserted: number, updated: number}} What happened.
   */
  const upsertMany = (entries, now) => {
    const counts = {inserted: 0, updated: 0};

    database.exec('BEGIN');
    try {
      entries.forEach((entry) => {
        counts[upsertOne(entry, now)] += 1;
      });
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }

    return counts;
  };

  /**
   * Answers what the player typed, on the name without accents.
   *
   * @param {string} term What was typed; empty means the whole catalogue.
   * @param {number} [limit] How many rows at most.
   * @returns {Game[]} The games, ordered by name.
   */
  const search = (term, limit = DEFAULT_LIMIT) => {
    const asked = normalize(term);
    const rows = database.prepare(SELECT_SEARCH).all(asked, `%${asked}%`, limit);

    return /** @type {object[]} */ (rows).map(toGame);
  };

  /**
   * Reads the whole catalogue, retired games included.
   *
   * @returns {Game[]} Every game, ordered by name.
   */
  const all = () => /** @type {object[]} */ (database.prepare(SELECT_ALL).all()).map(toGame);

  /**
   * Takes a game out of the catalogue, or puts it back.
   *
   * @param {{id: string, retired: boolean}} input Game and what to do with it.
   * @returns {boolean} True when there was a game to change.
   */
  const setRetired = ({id, retired}) => {
    const result = /** @type {{changes: number | bigint}} */ (
      database.prepare(UPDATE_RETIRED).run(retired ? 1 : 0, id));

    return Number(result.changes) > 0;
  };

  return Object.freeze({upsertMany, findByExternalId, search, all, setRetired});
};

/**
 * @typedef {object} GamesShape
 * @property {(entries: import('../../domain/collection-entry.js').Entry[],
 *   now: string) => {inserted: number, updated: number}} upsertMany
 * @property {(externalId: string) => Game | null} findByExternalId
 * @property {(term: string, limit?: number) => Game[]} search
 * @property {() => Game[]} all
 * @property {(input: {id: string, retired: boolean}) => boolean} setRetired
 */

export {Games};