/**
 * The catalogue as the importer writes it and a player searches it.
 *
 * Importing is a one-shot that happens off the request path, and it can be run
 * again over the same collection: a game is recognised by the identifier it has
 * in its source, so importing twice updates instead of duplicating. The name a
 * player searches on is stored normalised beside the name that is shown, so the
 * search uses an index instead of reading the whole table.
 *
 * What somebody does by hand — writing a game, copying one, taking one out of
 * the catalogue — is `game-admin.js`. The row itself is read the same way on
 * both sides, in `game-row.js`.
 */

import {GameRow} from './game-row.js';
import {GameSearch} from '../../domain/game-search.js';

const SELECT_BY_EXTERNAL = `${GameRow().columns} WHERE external_id = ?`;
const SELECT_SEARCH = `${GameRow().columns}
  WHERE retired = 0 AND (? = '' OR search_name LIKE ?)
  ORDER BY search_name
  LIMIT ?`;
const SELECT_PENDING_IMAGES = `${GameRow().columns}
  WHERE image_status IN ('pending', 'error') AND image_url IS NOT NULL
  ORDER BY name
  LIMIT ?`;
const UPDATE_IMAGE = 'UPDATE games SET image_path = ?, image_status = ? WHERE id = ?';
const INSERT_GAME = `
  INSERT INTO games (id, external_id, slug, name, search_name, year, min_players,
    max_players, min_minutes, max_minutes, image_url, image_status, is_expansion,
    base_external_id, retired, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
`;
const UPDATE_GAME = `
  UPDATE games SET slug = ?, name = ?, search_name = ?, year = ?, min_players = ?,
    max_players = ?, min_minutes = ?, max_minutes = ?, image_url = ?, image_status = ?,
    image_path = ?, is_expansion = ?, base_external_id = ?
  WHERE external_id = ?
`;

/** State of an image that is waiting for its download. */
const PENDING = 'pending';
/** State of a game whose source serves no image. */
const NONE = 'none';

/** Everything a page of results carries when the caller does not say. */
const DEFAULT_LIMIT = 200;

/** The dependencies the repository needs. */
const NEEDED = ['database', 'newId'];

/**
 * @typedef {import('./game-row.js').Game} Game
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
 * @returns {GamesShape} Frozen module.
 */
const Games = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Games needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Games', NEEDED, config ?? {});
  const {database, newId} = deps;
  const {toGame} = GameRow();
  const {normalize} = GameSearch();

  /**
   * Reads the state an image starts in: waiting when there is an address to
   * fetch, and out of the queue when the source served none — a game that will
   * never have an image is not «waiting».
   *
   * @param {string | null | undefined} imageUrl Address the source served.
   * @returns {string} The state.
   */
  const _initialImageState = (imageUrl) => (imageUrl === null || imageUrl === undefined
    ? NONE
    : PENDING);

  /**
   * Reads what happens to the image of a game that is imported again: the same
   * address keeps the file it already has, and a different one throws it away
   * and goes back to waiting, because the file that is stored is the old
   * picture.
   *
   * @param {Game} known Row as it is.
   * @param {string | null} imageUrl Address the source serves now.
   * @returns {{status: string, path: string | null}} What to record.
   */
  const _imageAfter = (known, imageUrl) => (known.imageUrl === imageUrl
    ? {status: known.imageStatus ?? NONE, path: known.imagePath}
    : {status: _initialImageState(imageUrl), path: null});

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
  const _upsertOne = (entry, now) => {
    const searchName = normalize(entry.name);
    const known = findByExternalId(entry.externalId);

    if (known === null) {
      database.prepare(INSERT_GAME).run(
        newId(), entry.externalId, entry.slug ?? null, entry.name, searchName,
        entry.yearPublished ?? null, entry.minPlayers ?? null, entry.maxPlayers ?? null,
        entry.minMinutes ?? null, entry.maxMinutes ?? null, entry.imageUrl ?? null,
        _initialImageState(entry.imageUrl), entry.isExpansion === true ? 1 : 0,
        entry.baseExternalId ?? null, now,
      );

      return 'inserted';
    }

    const image = _imageAfter(known, entry.imageUrl ?? null);

    database.prepare(UPDATE_GAME).run(
      entry.slug ?? null, entry.name, searchName, entry.yearPublished ?? null,
      entry.minPlayers ?? null, entry.maxPlayers ?? null, entry.minMinutes ?? null,
      entry.maxMinutes ?? null, entry.imageUrl ?? null, image.status, image.path,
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
        counts[_upsertOne(entry, now)] += 1;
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
   * Reads the games whose image is still waiting for its download.
   *
   * A download that failed is offered again: the import is manual and can be run
   * as many times as somebody wants, and a source that was down for an hour does
   * not have to be remembered by hand.
   *
   * @param {number} [limit] How many at most.
   * @returns {Game[]} The games, ordered by name.
   */
  const pendingImages = (limit = DEFAULT_LIMIT) => {
    const rows = database.prepare(SELECT_PENDING_IMAGES).all(limit);

    return /** @type {object[]} */ (rows).map(toGame);
  };

  /**
   * Records where the image of a game was stored and how the download went.
   *
   * @param {string} id Row identifier.
   * @param {{path: string | null, status: string}} image Where it is and how it went.
   * @returns {void}
   */
  const setImage = (id, image) => {
    database.prepare(UPDATE_IMAGE).run(image.path, image.status, id);
  };

  return Object.freeze({upsertMany, findByExternalId, search, pendingImages, setImage});
};

/**
 * @typedef {object} GamesShape
 * @property {(entries: import('../../domain/collection-entry.js').Entry[],
 *   now: string) => {inserted: number, updated: number}} upsertMany
 * @property {(externalId: string) => Game | null} findByExternalId
 * @property {(term: string, limit?: number) => Game[]} search
 * @property {(limit?: number) => Game[]} pendingImages
 * @property {(id: string, image: {path: string | null, status: string}) => void} setImage
 */

export {Games};
