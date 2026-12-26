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
 */

/** The numbers of a game, in the order the form carries them. */
const NUMBERS = ['year', 'minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes'];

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
  const textOf = (value) => String(value ?? '').trim();

  /**
   * Says whether a number that was written can be read.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @param {string} field Name of the number.
   * @returns {{field: string, code: string} | null} The refusal, or `null`.
   */
  const refusedNumber = (draft, field) => {
    const written = textOf(draft[field]);

    return written !== '' && !isPositiveWholeNumber(written)
      ? {field, code: 'NOT_A_NUMBER'}
      : null;
  };

  /**
   * Names every field of the draft that is wrong, or answers nothing.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @returns {Array<{field: string, code: string}>} What is wrong, field by field.
   */
  const refusals = (draft) => {
    const found = textOf(draft.name) === '' ? [{field: 'name', code: 'REQUIRED'}] : [];

    return NUMBERS.reduce((wrong, field) => {
      const refusal = refusedNumber(draft, field);

      return refusal === null ? wrong : [...wrong, refusal];
    }, found);
  };

  /**
   * Reads a number that passed its rule, or says it is not known.
   *
   * @param {*} value What the form sent.
   * @returns {number | null} The number, or `null`.
   */
  const numberOf = (value) => (textOf(value) === '' ? null : Number(textOf(value)));

  /**
   * Turns a draft that passed its rules into what the catalogue stores.
   *
   * @param {Record<string, *>} draft Fields of the form.
   * @returns {{name: string, year: number | null, minPlayers: number | null,
   *   maxPlayers: number | null, minMinutes: number | null, maxMinutes: number | null,
   *   isExpansion: boolean}} The game.
   */
  const entryOf = (draft) => ({
    name: textOf(draft.name),
    year: numberOf(draft.year),
    minPlayers: numberOf(draft.minPlayers),
    maxPlayers: numberOf(draft.maxPlayers),
    minMinutes: numberOf(draft.minMinutes),
    maxMinutes: numberOf(draft.maxMinutes),
    isExpansion: draft.isExpansion === true || draft.isExpansion === 'on',
  });

  return Object.freeze({refusals, entryOf});
};

/**
 * @typedef {object} CatalogueFormShape
 * @property {(draft: Record<string, *>) => Array<{field: string, code: string}>} refusals
 * @property {(draft: Record<string, *>) => object} entryOf
 */

export {CatalogueForm};
