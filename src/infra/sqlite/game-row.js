/**
 * How one row of the catalogue is read.
 *
 * The columns and the shape are shared by the two faces of the catalogue — what
 * a player searches and what the administration keeps — so a column added to one
 * is a column added to both, and neither can end up reading a game its own way.
 */

/** The columns of a game, as the modules hand them out. */
const SELECT_GAME = `
  SELECT id, external_id, slug, name, search_name, year, min_players, max_players,
         min_minutes, max_minutes, image_url, image_path, image_status, is_expansion,
         base_external_id, retired, created_at
  FROM games
`;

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
 * Builds the reader of a row of the catalogue.
 *
 * @returns {{columns: string, toGame: (row: object) => Game}} Frozen module.
 */
const GameRow = () => {
  /**
   * Turns one row into the shape the modules hand out.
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

  return Object.freeze({columns: SELECT_GAME, toGame});
};

export {GameRow};
