/**
 * The national identity document: shape, control letter and the mask of RF-107.
 *
 * The identifier is a Spanish DNI (eight digits and a letter) or a foreigner one
 * (X, Y or Z, seven digits and a letter). The letter is not decoration: it is a
 * checksum over the number, so a typo is caught when the person writes it and
 * not when two accounts end up with the same identifier by accident.
 *
 * Everything here is a composition of small answers: sanitise, find the shape,
 * read the number, compare the letter, shorten. No branch decides what the next
 * one does; each one is a name.
 *
 * Nothing here sees the database or a key: masking and checking are arithmetic,
 * and the encryption belongs to the edge that owns the key.
 */

import * as R from 'ramda';

/** Characters the control letter is drawn from, in the official order. */
const CONTROL_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
/** How many letters the checksum cycles through: one per remainder. */
const CONTROL_LETTERS_COUNT = CONTROL_LETTERS.length;

/** Spaces and dashes a person writes and the database does not keep. */
const SEPARATORS = /[\s-]/g;
/** A run of digits. */
const DIGITS = /^\d+$/;

/**
 * @typedef {object} Shape
 * @property {string | null} prefix Leading letter of a foreigner identifier.
 * @property {number} digits Digits after the prefix.
 * @property {string} as Digit the prefix turns into before the checksum.
 */

/**
 * The shapes a person can hold. `as` is the digit a prefix turns into before the
 * checksum, as the official rule says (X is 0, Y is 1, Z is 2).
 *
 * @type {ReadonlyArray<Shape>}
 */
const SHAPES = Object.freeze([
  Object.freeze({prefix: null, digits: 8, as: ''}),
  Object.freeze({prefix: 'X', digits: 7, as: '0'}),
  Object.freeze({prefix: 'Y', digits: 7, as: '1'}),
  Object.freeze({prefix: 'Z', digits: 7, as: '2'}),
]);

/** Nine characters in every shape: the body and its control letter. */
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
   * Tells whether a text is a run of digits.
   *
   * @param {string} text Text candidate.
   * @returns {boolean} True when only digits are in it.
   */
  const isDigits = (text) => DIGITS.test(text);

  /**
   * Tells whether a value is text at all.
   *
   * @param {*} value Anything.
   * @returns {boolean} True when it is a string.
   */
  const isText = R.is(String);

  /**
   * Writes an identifier the way it is stored: capitals, no spaces, no dashes.
   *
   * @param {string} text Text as typed.
   * @returns {string} Its clean form.
   */
  const clean = R.pipe(R.toUpper, R.replace(SEPARATORS, ''));

  /**
   * Normalises what the person typed, or says there is nothing.
   *
   * @param {*} value What the person typed.
   * @returns {string | null} Its normal form, or `null`.
   */
  /** @type {(value: *) => string | null} */
  const normalise = R.cond([
    [R.complement(isText), R.always(null)],
    [R.pipe(clean, R.isEmpty), R.always(null)],
    [R.T, clean],
  ]);

  /**
   * Reads how many characters a shape needs.
   *
   * @param {Shape} shape One of `SHAPES`.
   * @returns {number} Its length.
   */
  const lengthOf = (shape) => shape.digits + (shape.prefix === null ? 0 : shape.prefix.length);

  /**
   * Takes the digits out of a body that follows a shape.
   *
   * @param {Shape} shape One of `SHAPES`.
   * @param {string} body Everything but the control letter.
   * @returns {string} The digits.
   */
  const digitsOf = (shape, body) =>
    (shape.prefix === null ? body : body.slice(shape.prefix.length));

  /**
   * Builds the question "does this body have the length of that shape?".
   *
   * @param {Shape} shape One of `SHAPES`.
   * @returns {(body: string) => boolean} Predicate.
   */
  const hasTheLengthOf = (shape) => (body) => body.length === lengthOf(shape);

  /**
   * Builds the question "does this body start with that shape's prefix?".
   *
   * @param {Shape} shape One of `SHAPES`.
   * @returns {(body: string) => boolean} Predicate.
   */
  const startsWithThePrefixOf = (shape) => (body) => shape.prefix === null
    || R.startsWith(shape.prefix, body);

  /**
   * Builds the question "are the digits of this body the only thing in it?".
   *
   * @param {Shape} shape One of `SHAPES`.
   * @returns {(body: string) => boolean} Predicate.
   */
  const carriesOnlyDigits = (shape) => (body) => isDigits(digitsOf(shape, body));

  /**
   * Tells whether a body follows one shape: its length, its prefix and its digits.
   *
   * @param {Shape} shape One of `SHAPES`.
   * @param {string} body Everything but the control letter.
   * @returns {boolean} True when it fits.
   */
  const followsShape = (shape, body) => R.allPass([
    hasTheLengthOf(shape),
    startsWithThePrefixOf(shape),
    carriesOnlyDigits(shape),
  ])(body);

  /**
   * Finds the shape a body follows.
   *
   * @param {string} body Everything but the control letter.
   * @returns {Shape | null} The shape, or `null` when none fits.
   */
  const shapeOf = (body) => SHAPES.find((shape) => followsShape(shape, body)) ?? null;

  /**
   * Reads everything but the control letter.
   *
   * @param {string} identifier Normalised identifier.
   * @returns {string} Its body.
   */
  const bodyOf = (identifier) => identifier.slice(0, IDENTIFIER_LENGTH - 1);

  /**
   * Reads the control letter.
   *
   * @param {string | null} identifier Normalised identifier.
   * @returns {string | null} Its last character, or `null` when there is nothing.
   */
  const letterOf = (identifier) => (identifier === null ? null : identifier.slice(-1));

  /**
   * Reads the number the checksum is calculated over.
   *
   * @param {string} identifier Normalised identifier.
   * @returns {number | null} The number, or `null` when the body follows no shape.
   */
  const numberOf = (identifier) => {
    const body = bodyOf(identifier);
    const shape = shapeOf(body);

    return shape === null ? null : Number(`${shape.as ?? ''}${digitsOf(shape, body)}`);
  };

  /**
   * Reads the letter a number carries.
   *
   * @param {number} number The identifier's number.
   * @returns {string | null} Its control letter, or `null` when the table is empty.
   */
  const controlLetterOf = (number) => CONTROL_LETTERS[number % CONTROL_LETTERS_COUNT] ?? null;

  /**
   * Tells whether an identifier has the length of every shape.
   *
   * @param {string | null} identifier Normalised identifier.
   * @returns {boolean} True when it can be checked.
   */
  const isWellFormed = (identifier) =>
    identifier !== null && identifier.length === IDENTIFIER_LENGTH;

  /**
   * Tells whether an identifier carries the letter its own number asks for.
   *
   * @param {string} identifier Normalised identifier.
   * @returns {boolean} True when the letter is right.
   */
  /**
   * Tells whether an identifier carries the letter its own number asks for.
   *
   * @param {string | null} identifier Normalised identifier.
   * @returns {boolean} True when the letter is right.
   */
  const controlsItself = (identifier) => {
    const number = identifier === null ? null : numberOf(identifier);

    return number !== null && controlLetterOf(number) === letterOf(identifier);
  };

  /**
   * Tells whether the identifier has a shape and its control letter.
   *
   * @param {*} value What the person typed.
   * @returns {boolean} True when the identifier is one a person could hold.
   *
   * @type {(value: *) => boolean}
   */
  const isValid = R.cond([
    [R.pipe(normalise, isWellFormed), R.pipe(normalise, controlsItself)],
    [R.T, R.always(false)],
  ]);

  /**
   * Tells whether there is something worth hiding.
   *
   * @param {string | null} identifier Normalised identifier.
   * @returns {boolean} True when it is long enough to keep four characters.
   */
  const isReadable = (identifier) => identifier !== null && identifier.length >= IDENTIFIER_LENGTH;

  /**
   * Keeps the last four characters and hides the rest.
   *
   * @param {string} identifier Normalised identifier.
   * @returns {string} `***123X`.
   */
  /**
   * Keeps the last four characters and hides the rest.
   *
   * @param {string | null} identifier Normalised identifier.
   * @returns {string} `***123X`, or the bare mask when there is nothing.
   */
  const shorten = (identifier) => (identifier === null
    ? HIDDEN
    : `${HIDDEN}${identifier.slice(-VISIBLE_CHARACTERS)}`);

  /**
   * Hides the identifier down to the four characters a person recognises.
   *
   * The mask is built from the shape, not from the checksum: an identifier that
   * was mistyped still deserves to be hidden.
   *
   * @param {*} value The identifier, as stored or as typed.
   * @returns {string} `***123X`, or `***` when there is nothing readable.
   *
   * @type {(value: *) => string}
   */
  const mask = R.cond([
    [R.pipe(normalise, isReadable), R.pipe(normalise, shorten)],
    [R.T, R.always(HIDDEN)],
  ]);

  return Object.freeze({normalise, isValid, mask});
};

export {Dni};