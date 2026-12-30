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
 * How a value becomes a cell is a table of three cases, and quoting is a step
 * that happens after it.
 */

import * as R from 'ramda';

/** The columns, in the order the table carries them. */
const COLUMNS = ['id', 'name', 'year', 'minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes',
  'retired'];

/** End of a line of the table, as the format asks for it. */
const EOL = '\r\n';

/** Anything that forces a cell to go between quotes. */
const NEEDS_QUOTES = /[",\r\n]/;

/** A quote inside a cell, which is written twice. */
const QUOTES = /"/g;

/** What the catalogue does not know: an empty cell, not a zero. */
const asEmpty = R.always('');

/**
 * A flag is written as a one or a zero, which is how a spreadsheet reads them.
 *
 * @param {boolean} value The flag.
 * @returns {string} The cell.
 */
const asFlag = (value) => (value ? '1' : '0');

/**
 * Writes a cell between quotes, doubling the quotes it carries.
 *
 * @param {string} text Content of the cell.
 * @returns {string} The cell, ready for the file.
 */
const quote = (text) => `"${text.replace(QUOTES, '""')}"`;

/**
 * The text of a cell, before it is quoted.
 *
 * @type {(value: *) => string}
 */
const asText = R.cond([
  [R.isNil, asEmpty],
  [R.is(Boolean), asFlag],
  [R.T, String],
]);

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
  const _cellOf = R.pipe(asText, R.when(R.test(NEEDS_QUOTES), quote));

  /**
   * Writes one line of the table.
   *
   * @param {object} game One game.
   * @returns {string} The line.
   */
  const _rowOf = (game) => COLUMNS
    .map((column) => _cellOf(/** @type {Record<string, *>} */ (game)[column])).join(',');

  /**
   * Writes the whole catalogue.
   *
   * @param {object[]} games The games.
   * @returns {string} The file, line by line.
   */
  const render = (games) => [COLUMNS.join(','), ...games.map(_rowOf)].join(EOL) + EOL;

  return Object.freeze({render});
};

/**
 * @typedef {object} CatalogueCsvShape
 * @property {(games: object[]) => string} render
 */

export {CatalogueCsv};
