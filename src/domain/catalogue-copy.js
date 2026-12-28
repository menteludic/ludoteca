/**
 * The name of a second copy of a game (RN-17, RN-18).
 *
 * The association owns more than one box of some games, and both have to be lent
 * at the same time, so a second copy is a game of its own with a name that says
 * which one it is: «Catan» and «Catan (2)». The number is the next one nobody
 * has taken, and a name that already carries one is still the same game: copying
 * «Catan (2)» gives «Catan (3)», not «Catan (2) (2)».
 *
 * Reading the numbers of the copies that are taken is three steps, and each one
 * has a name: read the copy out of every name, keep the ones of this game, and
 * read their numbers.
 */

import * as R from 'ramda';

/** A copy of a game, as its name writes it: the name and a number in brackets. */
const COPY = /^(.*) \((\d+)\)$/;

/** The first copy of a game is the second one of the catalogue. */
const FIRST_COPY = 2;

/**
 * Builds the reader of copy names.
 *
 * @returns {{baseOf: (name: string) => string,
 *   nextCopyName: (name: string, taken: string[]) => string}} Frozen module.
 */
const CatalogueCopy = () => {
  /**
   * Reads the name of the game a name belongs to.
   *
   * A parenthesis that does not carry a number is part of the name: «Catan
   * (edición especial)» is a game of its own, not a copy of «Catan».
   *
   * @param {string} name Name as it is shown.
   * @returns {string} The name without the number of its copy.
   */
  const baseOf = (name) => {
    const found = COPY.exec(name);

    return found === null ? name : /** @type {string} */ (found[1]);
  };

  /**
   * Reads the copy a name carries, or nothing when it is not a copy.
   *
   * @param {string} name Name as it is shown.
   * @returns {RegExpExecArray | null} The copy, or `null`.
   */
  const _copyOf = (name) => COPY.exec(name);

  /**
   * Tells whether a copy belongs to the game being copied.
   *
   * @param {string} base Name of the game.
   * @param {RegExpExecArray | null} found Copy read out of a name.
   * @returns {boolean} True when the copy is of that game.
   */
  const _isCopyOf = (base, found) => found !== null && found[1] === base;

  /**
   * Reads the number a copy carries.
   *
   * @param {RegExpExecArray | null} found Copy read out of a name, which the
   *   filter has already checked.
   * @returns {number} The number.
   */
  const _numberOf = (found) => Number(/** @type {RegExpExecArray} */ (found)[2]);

  /**
   * Reads the numbers the copies of a game have already taken.
   *
   * @param {string} base Name of the game.
   * @param {string[]} taken Names that are already in the catalogue.
   * @returns {number[]} The numbers taken.
   */
  const _numbersTaken = (base, taken) => {
    /**
     * Tells whether a copy read out of a name is of the game being copied.
     *
     * @param {RegExpExecArray | null} found Copy read out of a name.
     * @returns {boolean} True when the copy is of that game.
     */
    const _isOfThatGame = (found) => _isCopyOf(base, found);

    // `R.filter` fights the types of a list that carries `null`; the three
    // named steps read the same and compile.
    return R.map(_copyOf, taken).filter(_isOfThatGame).map(_numberOf);
  };

  /**
   * Names the next copy of a game.
   *
   * A number that was used is never given twice, even when that copy is no
   * longer in the catalogue: two games with the same name are two games nobody
   * can tell apart at the counter.
   *
   * @param {string} name Name of the game being copied.
   * @param {string[]} taken Names that are already in the catalogue.
   * @returns {string} The name of the new copy.
   */
  const nextCopyName = (name, taken) => {
    const base = baseOf(name);
    const numbers = _numbersTaken(base, taken);

    return `${base} (${Math.max(FIRST_COPY - 1, ...numbers) + 1})`;
  };

  return Object.freeze({baseOf, nextCopyName});
};

/**
 * @typedef {object} CatalogueCopyShape
 * @property {(name: string) => string} baseOf
 * @property {(name: string, taken: string[]) => string} nextCopyName
 */

export {CatalogueCopy};
