/**
 * Finding a game by what somebody types.
 *
 * The catalogue is written by people who know the game's name is «Catán» and a
 * player searching on a phone types «catan». Both are the same game, so the
 * comparison happens on a text with the capitals, the accents and the marks
 * above the letters taken out.
 *
 * The same normalisation is stored beside each game, so the database can search
 * with an index instead of reading the table.
 */

import * as R from 'ramda';

/** Marks above a letter, which the reader does not care about. */
const COMBINING_MARKS = /\p{M}+/gu;
/** Anything that separates words: whitespace of every kind, and the dash. */
const WORD_BREAKS = /[\s-]+/g;
/** Nothing at the ends of the text. */
const EDGES = /^ +| +$/g;

/**
 * Builds the reader of searchable text.
 *
 * @returns {{normalize: (value: *) => string, matches: (term: *, name?: *) => boolean}}
 *   Frozen module.
 */
const GameSearch = () => {
  // Tells whether a value is text, which is what a comparison can be made on.
  const _isText = (/** @type {*} */ value) => typeof value === 'string';

  // Splits the accents from the letters they sit on.
  const _decomposed = (/** @type {string} */ text) => text.normalize('NFD');

  // Takes the marks above the letters out.
  const _withoutMarks = (/** @type {string} */ text) => text.replace(COMBINING_MARKS, '');

  // Reads everything in lower case.
  const _lowered = (/** @type {string} */ text) => text.toLowerCase();

  // Leaves one space where a word ends and another begins.
  const _withSingleSpaces = (/** @type {string} */ text) => text.replace(WORD_BREAKS, ' ');

  // Takes the spaces at the ends out.
  const _withoutEdges = (/** @type {string} */ text) => text.replace(EDGES, '');

  // Reads the text a comparison is made on: lower case, no accents, single spaces.
  const _normalised = R.pipe(
    _decomposed,
    _withoutMarks,
    _lowered,
    _withSingleSpaces,
    _withoutEdges,
  );

  // Tells whether a name answers a question, both already normalised.
  const _contains = (/** @type {string} */ asked, /** @type {string} */ name) =>
    name !== '' && name.includes(asked);

  /**
   * Reads the text a comparison is made on.
   *
   * @param {*} value Anything that arrived.
   * @returns {string} Lower case, no accents, single spaces; empty when there is
   *   nothing to read.
   */
  const normalize = (value) => (_isText(value) ? _normalised(value) : '');

  /**
   * Tells whether a name answers what the player is looking for.
   *
   * An empty question answers everything: the list keeps showing the catalogue
   * while the box is empty, instead of going blank.
   *
   * @param {*} term What the player typed.
   * @param {*} name Name of the game.
   * @returns {boolean} True when the name contains the term.
   */
  const matches = (term, name) => {
    const asked = normalize(term);

    return asked === '' ? true : _contains(asked, normalize(name));
  };

  return Object.freeze({normalize, matches});
};

/**
 * @typedef {object} GameSearchShape
 * @property {(value: *) => string} normalize
 * @property {(term: *, name?: *) => boolean} matches
 */

export {GameSearch};