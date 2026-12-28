/**
 * The association's collection, as Ludoya serves it today.
 *
 * This is the adapter of a port, not the port: whoever imports the collection
 * asks for pages (`fetchPage(index)`) and does not know whether they come from
 * the SPA's endpoint, from the public API with a key, or from a file. When the
 * Club plan arrives, this file grows a second adapter with the same shape and
 * the importer does not change.
 *
 * The address is built inside the closure and nowhere else: the user name is
 * checked before it, so a value from the command line cannot turn into a
 * different request.
 */

import * as R from 'ramda';

/** Host of the service. */
const HOST = 'https://api.ludoya.com';
/** Path of the collection of one user, on the endpoint the SPA uses. */
const COLLECTION_PATH = '/users';
/** Games owned by the association, expansions nested under their base game. */
const COLLECTION_QUERY = 'filter=ownership%3DOWNED&groupExpansions=true&sort=NAME%2Casc';
/** Most games Ludoya answers in one page. */
const MAX_PAGE_SIZE = 200;
/** Page size that covers the collection in four requests. */
const DEFAULT_PAGE_SIZE = MAX_PAGE_SIZE;
/** A user name: letters, digits, dash and underscore. Nothing else. */
const USER_NAME = /^[A-Za-z0-9_-]+$/;

/** The dependencies the adapter needs. */
const NEEDED = ['fetchJson', 'user'];

/**
 * @typedef {object} LudoyaCollectionConfig
 * @property {import('../../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {(url: string) => Promise<*>} fetchJson Asks for a JSON document.
 * @property {string} user Name of the association in Ludoya.
 * @property {number} [pageSize] Games per page, at most 200.
 */

/**
 * Builds the adapter of the collection.
 *
 * @param {LudoyaCollectionConfig} config Dependencies, all of them injected.
 * @returns {{fetchPage: (index: number) => Promise<{total: number, games: object[]}>}}
 *   Frozen source.
 */
const LudoyaCollection = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('LudoyaCollection needs dependencies');

  const {requireAll} = dependencies;
  const deps = requireAll('LudoyaCollection', NEEDED, config ?? {});
  const {fetchJson, user} = deps;

  /**
   * Tells whether a value can be the name of a user inside the address.
   *
   * @param {*} value Anything.
   * @returns {boolean} True when it is a name and nothing else.
   */
  const _isUserName = (value) => typeof value === 'string' && USER_NAME.test(value);

  /**
   * Tells whether a size was not named at all.
   *
   * @param {number | undefined} asked Size the caller asked for.
   * @returns {boolean} True when nothing was asked.
   */
  const _isUnasked = (asked) => asked === undefined;

  /**
   * Tells whether a size is one Ludoya accepts.
   *
   * @param {number | undefined} asked Size the caller asked for.
   * @returns {boolean} True when it is a whole number inside the range.
   */
  const _isAcceptedSize = (asked) => Number.isInteger(asked)
    && /** @type {number} */ (asked) >= 1 && /** @type {number} */ (asked) <= MAX_PAGE_SIZE;

  /**
   * Answers the size that was asked for, which the table has already checked.
   *
   * @param {number | undefined} asked Size the caller asked for.
   * @returns {number} The same size.
   */
  const _theSizeAsked = (asked) => /** @type {number} */ (asked);

  /**
   * Refuses a size Ludoya does not accept, which is a fault of the caller and
   * not of the data: it stops here instead of sending a request that would be
   * answered with an error.
   *
   * @returns {number} Never: it throws.
   */
  const _refuseSize = () => {
    throw new Error(`LudoyaCollection accepts a page size up to ${MAX_PAGE_SIZE}`);
  };

  /**
   * Reads how many games a page carries, refusing a size Ludoya does not accept.
   *
   * Three cases, read as a table: nothing was asked, a size that fits, and one
   * that does not.
   *
   * @param {number | undefined} asked Size the caller asked for.
   * @returns {number} The size to use.
   */
  const pageSizeOf = R.cond([
    [_isUnasked, R.always(DEFAULT_PAGE_SIZE)],
    [_isAcceptedSize, _theSizeAsked],
    [R.T, _refuseSize],
  ]);

  if (!_isUserName(user)) throw new Error('LudoyaCollection needs a user name');

  const pageSize = pageSizeOf(config.pageSize);

  /**
   * Builds the address of one page.
   *
   * @param {number} index Page number, from zero.
   * @returns {string} Absolute URL.
   */
  const _urlOf = (index) => `${HOST}${COLLECTION_PATH}/${user}/boardgames`
    + `?${COLLECTION_QUERY}&pagination=${pageSize}%2C${index}`;

  /**
   * Asks for one page of the collection.
   *
   * @param {number} index Page number, from zero.
   * @returns {Promise<{total: number, games: object[]}>} Total and games of that page.
   */
  const fetchPage = async (index) => {
    const body = await fetchJson(_urlOf(index));

    return {total: Number(body?.totalGames ?? 0), games: body?.games ?? []};
  };

  return Object.freeze({fetchPage});
};

export {LudoyaCollection};