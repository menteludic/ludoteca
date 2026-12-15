/**
 * The questions the sign up form answers (RF-101).
 *
 * Each one has a name, because the refusal names the field and the route has to
 * answer with it. The table reads as the order of the document: address, name,
 * password.
 */

import * as R from 'ramda';

/** The dependencies every question needs. */
const NEEDED = ['passwords', 'utilities'];

/**
 * @typedef {object} AccountFormConfig
 * @property {import('./dependencies.js').DependenciesShape} dependencies Checks it needs.
 * @property {import('../infra/auth/passwords.js').PasswordsShape} passwords Password
 *   hash and policy.
 * @property {import('./utilities.js').UtilitiesShape} utilities Predicates.
 */

/**
 * @typedef {object} AccountFormInput
 * @property {*} [email] Address as typed.
 * @property {*} [password] Password as typed.
 * @property {*} [firstName] Name as typed.
 */

/**
 * Builds the questions of the sign up form.
 *
 * @param {AccountFormConfig} config Dependencies, all of them injected.
 * @returns {AccountFormShape} Frozen module.
 */
const AccountForm = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('AccountForm needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('AccountForm', NEEDED, config ?? {});
  const {passwords, utilities} = deps;

  /**
   * Tells whether the address is not one.
   *
   * @param {AccountFormInput} input What the form sent.
   * @returns {boolean} True when it is not an address.
   */
  const hasNoEmail = (input) => !utilities.isEmail(input.email);

  /**
   * Tells whether the name is missing or empty.
   *
   * @param {AccountFormInput} input What the form sent.
   * @returns {boolean} True when the name is not one.
   */
  const hasNoName = (input) => !utilities.isString(input.firstName)
    || /** @type {string} */ (input.firstName).trim() === '';

  /**
   * Tells whether the password is shorter than RF-101 allows.
   *
   * @param {AccountFormInput} input What the form sent.
   * @returns {boolean} True when the password is too short.
   */
  const hasWeakPassword = (input) => passwords.validateLength(input.password) !== null;

  /**
   * Applies RF-101 to what the form sent.
   *
   * @type {(input: AccountFormInput) => string | null}
   */
  const refuseOf = R.cond([
    [hasNoEmail, R.always('email')],
    [hasNoName, R.always('firstName')],
    [hasWeakPassword, R.always('password')],
    [R.T, R.always(null)],
  ]);

  return Object.freeze({hasNoEmail, hasNoName, hasWeakPassword, refuseOf});
};

/**
 * @typedef {object} AccountFormShape
 * @property {(input: AccountFormInput) => boolean} hasNoEmail
 * @property {(input: AccountFormInput) => boolean} hasNoName
 * @property {(input: AccountFormInput) => boolean} hasWeakPassword
 * @property {(input: AccountFormInput) => string | null} refuseOf
 */

export {AccountForm};