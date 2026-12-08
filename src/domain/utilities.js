/**
 * Predicates that have nothing to do with the loan of games.
 *
 * They live here so a rule never writes `typeof x === 'string'` in the middle of
 * a decision, and so the same question is answered the same way everywhere. The
 * list is small on purpose: a helper enters when a second module needs it.
 * When it grows, it splits by subject (`Strings`, `Numbers`) and this module
 * keeps composing them; nothing that uses it has to change.
 */

/**
 * @typedef {object} UtilitiesShape
 * @property {(value: *) => boolean} isString
 * @property {(minLength: number) => (text: *) => boolean} hasLengthAtLeast
 * @property {(text: *) => boolean} isPositiveWholeNumber
 * @property {(value: *) => boolean} isEmail
 */

/**
 * Builds the module. It has nothing to configure: they are pure questions.
 *
 * @returns {{isString: (value: *) => boolean,
 *   hasLengthAtLeast: (minLength: number) => (text: *) => boolean,
 *   isPositiveWholeNumber: (text: *) => boolean,
 *   isEmail: (value: *) => boolean}} Frozen module.
 */
/** Something that looks like an address: characters, an at, a domain with a dot. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const Utilities = () => {
  /**
   * Tells whether a value is text.
   *
   * @param {*} value Anything.
   * @returns {boolean} True when it is a string.
   */
  const isString = (value) => typeof value === 'string';

  /**
   * Tells whether a text reaches a length. Curried: `hasLengthAtLeast(12)` is
   * the predicate a validation reads, and the number stays next to its name.
   *
   * @param {number} minLength Length the text has to reach.
   * @returns {(text: *) => boolean} Predicate that answers for one text.
   */
  const hasLengthAtLeast = (minLength) => (text) => isString(text) && text.length >= minLength;

  /**
   * Tells whether a text carries a whole number above zero. The value arrives
   * as text because that is what a database column and a form hand in.
   *
   * @param {*} text Text candidate.
   * @returns {boolean} True when it is text and holds a positive whole number.
   */
  const isPositiveWholeNumber = (text) => {
    if (!isString(text) || text.trim() === '') return false;

    const value = Number(text);

    return Number.isInteger(value) && value > 0;
  };

  /**
   * Tells whether a value looks like an email address.
   *
   * It is a shape check, not a promise that the address exists: the only proof
   * of that is a letter arriving in it.
   *
   * @param {*} value Anything.
   * @returns {boolean} True when it has the shape of an address.
   */
  const isEmail = (value) => isString(value) && EMAIL.test(value);

  return Object.freeze({isString, hasLengthAtLeast, isPositiveWholeNumber, isEmail});
};

export {Utilities};