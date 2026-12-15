/**
 * What the application answers. Same shape everywhere: one value or one code.
 *
 * Every factory that takes its dependencies from a configuration object asks
 * this module which ones arrived, so a missing piece stops the construction with
 * the name it was given instead of a `TypeError` three lines later.
 */

import * as R from 'ramda';

/**
 * Builds the helpers of the dependency checks.
 *
 * @returns {{missingIn: (needed: string[], deps: Record<string, *>) => string[],
 *   requireAll: (subject: string, needed: string[], deps: Record<string, *>)
 *   => Record<string, *>}} Frozen module.
 */
const Dependencies = () => {
  /**
   * Says which of the needed dependencies did not arrive.
   *
   * @param {string[]} needed Names the factory cannot work without.
   * @param {Record<string, *>} deps What the caller handed in.
   * @returns {string[]} The names that are missing.
   */
  const missingIn = (needed, deps) => R.filter(
    (name) => deps[name] === undefined,
    /** @type {string[]} */ (needed),
  );

  /**
   * Stops the construction when one dependency is missing.
   *
   * @param {string} subject Who needs it, to name it in the message.
   * @param {string[]} needed Names the factory cannot work without.
   * @param {Record<string, *>} deps What the caller handed in.
   * @returns {Record<string, *>} The same dependencies.
   */
  const requireAll = (subject, needed, deps) => {
    const missing = missingIn(needed, deps);

    if (missing.length > 0) throw new Error(`${subject} needs ${missing.join(', ')}`);

    return deps;
  };

  return Object.freeze({missingIn, requireAll});
};

/**
 * @typedef {object} DependenciesShape
 * @property {(needed: string[], deps: Record<string, *>) => string[]} missingIn
 * @property {(subject: string, needed: string[], deps: Record<string, *>)
 *   => Record<string, *>} requireAll
 */

export {Dependencies};