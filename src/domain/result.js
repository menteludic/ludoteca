/**
 * Results as values: a domain function returns success or failure and never
 * throws. The error carries a stable code and the parameters the interface
 * needs to render a sentence; the text itself lives in the UI catalogue, so
 * the domain holds no human wording.
 *
 * @typedef {{code: string, params: Record<string, string | number>}} DomainError
 * @typedef {{ok: true, value: unknown}} OkShape
 * @typedef {{ok: false, error: DomainError}} FailShape
 */

import * as R from 'ramda';

/**
 * Builds the result module.
 *
 * A factory rather than a bag of exports: callers receive the instance they
 * need and tests can build their own. No configuration today; the day one is
 * needed it arrives as the object this function takes.
 *
 * @returns {ResultShape} Result helpers.
 */
const Result = () => {
  /**
   * Wraps a value in a successful result.
   *
   * @type {(value: *) => {ok: true, value: *}}
   */
  const ok = (value) => ({ok: true, value});

  /**
   * Builds a failure from a stable code and its parameters.
   *
   * @type {(code: string, params?: object) => {ok: false,
   *   error: {code: string, params?: object}}}
   */
  const fail = (code, params = {}) => ({ok: false, error: {code, params}});

  /**
   * Tells whether a result is successful.
   *
   * @type {(result: *) => boolean}
   */
  const isOk = (result) => result.ok === true;

  /**
   * Tells whether a result is a failure.
   *
   * @type {(result: *) => boolean}
   */
  const isFail = (result) => result.ok === false;

  /**
   * Returns the value of a successful result and a fallback otherwise.
   *
   * Curried with Ramda on purpose: `unwrapOr(0)` gives a function that can be
   * mapped over a list of results, which the plain two-argument version cannot.
   *
   * @type {(fallback: *, result?: *) => *}
   */
  const unwrapOr = R.curry((fallback, result) => (isOk(result) ? result.value : fallback));

  return Object.freeze({ok, fail, isOk, isFail, unwrapOr});
};

/**
 * @typedef {{ok: true, value: *}
 *   | {ok: false, error: {code: string, params?: object}}} Outcome
 */

/**
 * @typedef {object} ResultShape
 * @property {(value: *) => {ok: true, value: *}} ok
 * @property {(code: string, params?: object) => {ok: false,
 *   error: {code: string, params?: object}}} fail
 * @property {(result: *) => boolean} isOk
 * @property {(result: *) => boolean} isFail
 * @property {(fallback: *, result?: *) => *} unwrapOr
 */

export {Result};
