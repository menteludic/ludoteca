/**
 * The catalogue as a file somebody can open (RF-211).
 *
 * The table carries the columns in the order they are read, with a line that
 * names them: what a spreadsheet needs to open it without asking anything. A
 * cell is written as it is unless it carries a comma, a quote or a line break,
 * in which case it goes between quotes and its quotes are doubled — the rule
 * every spreadsheet reads back the same way.
 *
 * What the catalogue does not know leaves empty, not as a zero: an empty cell
 * says «not known», and a zero says «zero players», which is a different thing.
 */

/** The columns, in the order the table carries them. */
const COLUMNS = ['id', 'name', 'year', 'minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes',
  'retired'];

/** End of a line of the table, as the format asks for it. */
const EOL = '\r\n';

/** Anything that forces a cell to go between quotes. */
const NEEDS_QUOTES = /[",\r\n]/;

/** A quote inside a cell, which is written twice. */
const QUOTES = /"/g;

/**
 * Builds the writer of the catalogue file.
 *
 * @returns {{render: (games: object[]) => string}} Frozen module.
 */
const CatalogueCsv = () => {
  /**
   * Writes one cell of the table.
   *
   * @param {*} value What the game carries, or nothing.
   * @returns {string} The cell.
   */
  const cellOf = (value) => {
    if (value === null || value === undefined) return '';

    const text = typeof value === 'boolean' ? (value ? '1' : '0') : String(value);

    return NEEDS_QUOTES.test(text) ? `"${text.replace(QUOTES, '""')}"` : text;
  };

  /**
   * Writes one line of the table.
   *
   * @param {object} game One game.
   * @returns {string} The line.
   */
  const rowOf = (game) => COLUMNS
    .map((column) => cellOf(/** @type {Record<string, *>} */ (game)[column])).join(',');

  /**
   * Writes the whole catalogue.
   *
   * @param {object[]} games The games.
   * @returns {string} The file, line by line.
   */
  const render = (games) => [COLUMNS.join(','), ...games.map(rowOf)].join(EOL) + EOL;

  return Object.freeze({render});
};

/**
 * @typedef {object} CatalogueCsvShape
 * @property {(games: object[]) => string} render
 */

export {CatalogueCsv};
