/**
 * The catalogue as the administration keeps it (RF-203..RF-211).
 *
 * The other face of the catalogue — what the importer writes and what a player
 * searches — is `games.js`. Here is what somebody does by hand: write a game the
 * association owns but never imported, make a second copy of one it already has,
 * take a game out of the catalogue and put it back, and read the list with the
 * games that are out of it — because taking one out is a decision that has to be
 * undoable.
 *
 * Two rules the storage knows and nobody else should have to remember:
 *
 * - A game written by hand has no identifier in a source, so that column stays
 *   empty; the unique index tolerates as many empty ones as there are copies.
 * - A game that is out on loan cannot be taken out of the catalogue: the loan
 *   has to come back first.
 */

import {GameRow} from './game-row.js';
import {GameSearch} from '../../domain/game-search.js';

/** The columns of a game, read the same way on both faces of the catalogue. */
const COLUMNS = GameRow().columns;

const SELECT_BY_ID = `${COLUMNS} WHERE id = ?`;
const SELECT_ALL = `${COLUMNS} ORDER BY search_name`;
const SELECT_SEARCH_ALL = `${COLUMNS}
  WHERE (? = '' OR search_name LIKE ?)
  ORDER BY search_name
  LIMIT ?`;
/** A loan that is still holding the game: asked for or already handed over. */
const SELECT_ON_LOAN = `SELECT 1 AS one FROM loans
  WHERE game_id = ? AND status IN ('REQUESTED','DELIVERED') LIMIT 1`;
const SELECT_NAMES_LIKE = "SELECT name FROM games WHERE name = ? OR name LIKE ? ESCAPE '\\'";
const INSERT_MANUAL = `INSERT INTO games (id, external_id, slug, name, search_name, year,
    min_players, max_players, min_minutes, max_minutes, image_url, image_status, is_expansion,
    base_external_id, retired, created_at)
  VALUES (?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, 'none', ?, NULL, 0, ?)`;
const UPDATE_RETIRED = 'UPDATE games SET retired = ? WHERE id = ?';

/** Characters a name search must not read as wildcards. */
const WILDCARDS = /[\\%_]/g;

/** Everything a page of results carries when the caller does not say. */
const DEFAULT_LIMIT = 200;

/** The dependencies the module needs. */
const NEEDED = ['database', 'newId'];

/**
 * @typedef {import('./game-row.js').Game} Game
 */

/**
 * @typedef {object} GameAdminConfig
 * @property {import('../../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('./database.js').DatabaseShape} database Open database.
 * @property {() => string} newId Generator of identifiers.
 */

/**
 * Builds the administrative side of the catalogue.
 *
 * @param {GameAdminConfig} config Dependencies, all of them injected.
 * @returns {GameAdminShape} Frozen module.
 */
const GameAdmin = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('GameAdmin needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('GameAdmin', NEEDED, config ?? {});
  const {database, newId} = deps;
  const {toGame} = GameRow();
  const {normalize} = GameSearch();

  /**
   * Reads one game by its row identifier.
   *
   * @param {string} id Row identifier.
   * @returns {Game | null} The game, or `null`.
   */
  const findById = (id) => {
    const row = database.prepare(SELECT_BY_ID).get(id);

    return row === undefined ? null : toGame(row);
  };

  /**
   * Reads the whole catalogue, retired games included, for the file somebody
   * takes away: the player's search hides what left, an export cannot.
   *
   * @returns {Game[]} Every game, ordered by name.
   */
  const all = () => /** @type {object[]} */ (database.prepare(SELECT_ALL).all()).map(toGame);

  /**
   * Answers the administration's search, which reads retired games as well.
   *
   * @param {string} term What was typed; empty means the whole catalogue.
   * @param {number} [limit] How many rows at most.
   * @returns {Game[]} The games, ordered by name.
   */
  const searchAll = (term, limit = DEFAULT_LIMIT) => {
    const asked = normalize(term);

    return /** @type {object[]} */ (database.prepare(SELECT_SEARCH_ALL)
      .all(asked, `%${asked}%`, limit)).map(toGame);
  };

  /**
   * Writes one game by hand, with no source behind it.
   *
   * There is no image to download either, and saying `none` keeps it out of the
   * queue of pending images.
   *
   * @param {{name: string, year?: number | null, minPlayers?: number | null,
   *   maxPlayers?: number | null, minMinutes?: number | null, maxMinutes?: number | null,
   *   isExpansion?: boolean}} game What was written.
   * @param {string} now Instant to record.
   * @returns {string} Identifier of the new row.
   */
  const insertOne = (game, now) => {
    const id = newId();

    database.prepare(INSERT_MANUAL).run(
      id, game.name, normalize(game.name), game.year ?? null, game.minPlayers ?? null,
      game.maxPlayers ?? null, game.minMinutes ?? null, game.maxMinutes ?? null,
      game.isExpansion === true ? 1 : 0, now,
    );

    return id;
  };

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

  /**
   * Tells whether a game is out on loan right now.
   *
   * @param {string} id Game identifier.
   * @returns {boolean} True when a loan is still holding it.
   */
  const isOnLoan = (id) => database.prepare(SELECT_ON_LOAN).get(id) !== undefined;

  /**
   * Reads the names that a copy of a game would clash with.
   *
   * The question is asked on the exact name and on the names that start with it
   * and an opening parenthesis, which is how a copy is named; a game whose name
   * merely begins the same («Catanato») is not a clash.
   *
   * @param {string} base Name of the game being copied.
   * @returns {string[]} The names already taken.
   */
  const namesLike = (base) => /** @type {Array<{name: string}>} */ (database
    .prepare(SELECT_NAMES_LIKE).all(base, `${base.replace(WILDCARDS, '\\$&')} (%`))
    .map((row) => row.name);

  return Object.freeze({findById, searchAll, all, insertOne, setRetired, isOnLoan, namesLike});
};

/**
 * @typedef {object} GameAdminShape
 * @property {(id: string) => Game | null} findById
 * @property {(term: string, limit?: number) => Game[]} searchAll
 * @property {() => Game[]} all
 * @property {(game: {name: string, year?: number | null, minPlayers?: number | null,
 *   maxPlayers?: number | null, minMinutes?: number | null, maxMinutes?: number | null,
 *   isExpansion?: boolean}, now: string) => string} insertOne
 * @property {(input: {id: string, retired: boolean}) => boolean} setRetired
 * @property {(id: string) => boolean} isOnLoan
 * @property {(base: string) => string[]} namesLike
 */

export {GameAdmin};
