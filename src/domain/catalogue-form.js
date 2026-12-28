/**
 * What somebody writes by hand about a game (RF-203, RF-204).
 *
 * The same rule as the event form: the fields that are needed are named, every
 * field that is wrong is named — not only the first — and a number that was left
 * empty means «not known», never a zero.
 *
 * The draft arrives as the form wrote it, which is text, and leaves as the
 * values the catalogue stores. Keeping both steps here is what stops the screen
 * from deciding what a valid number is.
 *
 * The refusals are read as questions: the fields that have to be filled, the
 * numbers, and the answers that came back fine are dropped. Adding a field is
 * adding a question to its list.
 */

import * as R from 'ramda';

/** The numbers of a game, in the order the form carries them. */
const NUMBERS = ['year', 'minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes'];

/** The fields that have to be filled for the game to exist. */
const REQUIRED = ['name'];

/**
 * @typedef {{field: string, code: string}} Refusal
 */

/**
 * @typedef {object} CatalogueFormConfig
 * @property {{isPositiveWholeNumber: (text: *) => boolean}} utilities Pure questions.
 */

/**
 * Builds the rules of the manual form.
 *
 * @param {CatalogueFormConfig} config Dependencies, all of them injected.
 * @returns {CatalogueFormShape} Frozen module.
 */
const CatalogueForm = (config) => {
  if (config === undefined || config.utilities === undefined) {
    throw new Error('CatalogueForm needs the utilities');
  }

  const {isPositiveWholeNumber} = config.utilities;

  /**
   * Reads one field of the form as text, trimmed.
   *
   * @param {*} value What the form sent, or nothing.
   * @returns {string} The text.
   */
  const _textOf = (value) => String(value ?? '').trim();

  /**
   * Answers a field that has to be filled.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @param {string} field Name of the field.
   * @returns {Refusal | null} The refusal, or `null`.
   */
  const _refusedRequired = (draft, field) => (_textOf(draft[field]) === ''
    ? {field, code: 'REQUIRED'}
    : null);

  /**
   * Answers a number that was written but cannot be read.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @param {string} field Name of the number.
   * @returns {Refusal | null} The refusal, or `null`.
   */
  const _refusedNumber = (draft, field) => {
    const written = _textOf(draft[field]);

    return written !== '' && !isPositiveWholeNumber(written)
      ? {field, code: 'NOT_A_NUMBER'}
      : null;
  };

  /**
   * Answers the fields that have to be filled.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @returns {Array<Refusal | null>} One answer per field.
   */
  const _requiredAnswers = (draft) => REQUIRED
    .map((/** @type {string} */ field) => _refusedRequired(draft, field));

  /**
   * Answers the numbers of the form.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @returns {Array<Refusal | null>} One answer per number.
   */
  const _numberAnswers = (draft) => NUMBERS
    .map((/** @type {string} */ field) => _refusedNumber(draft, field));

  /**
   * Reads an answer as a list of none or one, so the lists join without holes.
   *
   * @param {Refusal | null} answer What a question answered.
   * @returns {Refusal[]} The refusal, or nothing.
   */
  const _asList = (answer) => (answer === null ? [] : [answer]);

  /**
   * Names every field of the draft that is wrong, or answers nothing.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @returns {Refusal[]} What is wrong, field by field.
   */
  const refusals = (draft) => R.chain(_asList, [
    ..._requiredAnswers(draft),
    ..._numberAnswers(draft),
  ]);

  /**
   * Reads a number that passed its rule, or says it is not known.
   *
   * @param {*} value What the form sent.
   * @returns {number | null} The number, or `null`.
   */
  const _numberOf = (value) => (_textOf(value) === '' ? null : Number(_textOf(value)));

  /**
   * Turns a draft that passed its rules into what the catalogue stores.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @returns {{name: string, year: number | null, minPlayers: number | null,
   *   maxPlayers: number | null, minMinutes: number | null, maxMinutes: number | null,
   *   isExpansion: boolean}} The game.
   */
  const entryOf = (draft) => ({
    name: _textOf(draft.name),
    year: _numberOf(draft.year),
    minPlayers: _numberOf(draft.minPlayers),
    maxPlayers: _numberOf(draft.maxPlayers),
    minMinutes: _numberOf(draft.minMinutes),
    maxMinutes: _numberOf(draft.maxMinutes),
    isExpansion: draft.isExpansion === true || draft.isExpansion === 'on',
  });

  return Object.freeze({refusals, entryOf});
};

/**
 * @typedef {object} CatalogueFormShape
 * @property {(draft: Record<string, *>) => Refusal[]} refusals
 * @property {(draft: Record<string, *>) => object} entryOf
 */

export {CatalogueForm};
