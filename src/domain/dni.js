/**
 * The national identity document: shape, control letter and the mask of RF-107.
 *
 * The identifier is a Spanish DNI (eight digits and a letter) or a foreigner one
 * (X, Y or Z, seven digits and a letter). The letter is not decoration: it is a
 * checksum over the number, so a typo is caught when the person writes it and
 * not when two accounts end up with the same identifier by accident.
 *
 * Nothing here sees the database or a key: masking and checking are arithmetic,
 * and the encryption belongs to the edge that owns the key.
 */

/** Characters the control letter is drawn from, in the official order. */
const CONTROL_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
/** How many letters the checksum cycles through: one per remainder. */
const CONTROL_LETTERS_COUNT = CONTROL_LETTERS.length;

/** What a foreigner identifier starts with, turned into a digit to check it. */
const FOREIGN_PREFIXES = Object.freeze({X: '0', Y: '1', Z: '2'});

/** Digits of a Spanish identifier. */
const DNI_DIGITS = 8;
/** Digits of a foreigner identifier. */
const NIE_DIGITS = 7;
/** Nine characters in both shapes, plus nothing. */
const IDENTIFIER_LENGTH = 9;
/** The mask keeps the four characters a person needs to recognise their own. */
const VISIBLE_CHARACTERS = 4;
/** A mask of something unreadable says nothing at all. */
const HIDDEN = '***';

/**
 * Builds the module.
 *
 * @returns {{normalise: (value: *) => string | null,
 *   isValid: (value: *) => boolean,
 *   mask: (value: *) => string}} Frozen module.
 */
const Dni = () => {
  /**
   * Writes the identifier the way it is stored: capitals, no spaces, no dashes.
   *
   * @param {*} value What the person typed.
   * @returns {string | null} Its normal form, or `null` when there is nothing.
   */
  const normalise = (value) => {
    if (typeof value !== 'string') return null;

    const clean = value.toUpperCase().replace(/[\s-]/g, '');

    return clean === '' ? null : clean;
  };

  /**
   * Reads the number the control letter is calculated over.
   *
   * @param {string} identifier Normalised identifier.
   * @returns {number | null} The number, or `null` when the shape is not one of
   *   the two the document accepts.
   */
  const numberOf = (identifier) => {
    const body = identifier.slice(0, IDENTIFIER_LENGTH - 1);
    const prefix = /** @type {Record<string, string>} */ (FOREIGN_PREFIXES)[body.slice(0, 1) ?? ''];

    if (body.length === DNI_DIGITS && /^\d{8}$/.test(body)) return Number(body);
    if (prefix !== undefined && body.length === NIE_DIGITS + 1 && /^\d{7}$/.test(body.slice(1))) {
      return Number(`${prefix}${body.slice(1)}`);
    }

    return null;
  };

  /**
   * Tells whether the identifier has the right shape and its control letter.
   *
   * @param {*} value What the person typed.
   * @returns {boolean} True when the identifier is one a person could hold.
   */
  const isValid = (value) => {
    const identifier = normalise(value);
    if (identifier === null || identifier.length !== IDENTIFIER_LENGTH) return false;

    const number = numberOf(identifier);
    if (number === null) return false;

    return CONTROL_LETTERS[number % CONTROL_LETTERS_COUNT]
      === identifier.slice(IDENTIFIER_LENGTH - 1);
  };

  /**
   * Hides the identifier down to the four characters a person recognises.
   *
   * The mask is built from the shape, not from the checksum: an identifier that
   * was mistyped still deserves to be hidden.
   *
   * @param {*} value The identifier, as stored or as typed.
   * @returns {string} `***123X`, or `***` when there is nothing readable.
   */
  const mask = (value) => {
    const identifier = normalise(value);
    if (identifier === null || identifier.length < IDENTIFIER_LENGTH) return HIDDEN;

    return `${HIDDEN}${identifier.slice(-VISIBLE_CHARACTERS)}`;
  };

  return Object.freeze({normalise, isValid, mask});
};

export {Dni};