/**
 * The association's collection, as Ludoya serves it today.
 *
 * This is the adapter of a port, not the port: whoever imports the collection
 * asks for pages (`fetchPage(index)`) and does not know whether they come from
 * the SPA's endpoint, from the public API with a key, or from a file. When the
 * Club plan arrives, this file grows a second adapter with the same shape and
 * the importer does not change.
 *
 * The address is built here and nowhere else: the user name is checked, so a
 * value from the command line cannot turn into a different request.
 */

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

/**
 * @typedef {object} LudoyaCollectionConfig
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
  const {fetchJson, user} = requireDependencies(config);
  const pageSize = pageSizeOf(config.pageSize);

  /**
   * Builds the address of one page.
   *
   * @param {number} index Page number, from zero.
   * @returns {string} Absolute URL.
   */
  const urlOf = (index) => `${HOST}${COLLECTION_PATH}/${user}/boardgames`
    + `?${COLLECTION_QUERY}&pagination=${pageSize}%2C${index}`;

  /**
   * Asks for one page of the collection.
   *
   * @param {number} index Page number, from zero.
   * @returns {Promise<{total: number, games: object[]}>} Total and games of that page.
   */
  const fetchPage = async (index) => {
    const body = await fetchJson(urlOf(index));

    return {total: Number(body?.totalGames ?? 0), games: body?.games ?? []};
  };

  return Object.freeze({fetchPage});
};

/**
 * Reads how many games a page carries, refusing a size Ludoya does not accept.
 *
 * @param {number | undefined} asked Size the caller asked for.
 * @returns {number} The size to use.
 */
const pageSizeOf = (asked) => {
  if (asked === undefined) return DEFAULT_PAGE_SIZE;

  if (!Number.isInteger(asked) || asked < 1 || asked > MAX_PAGE_SIZE) {
    throw new Error(`LudoyaCollection accepts a page size up to ${MAX_PAGE_SIZE}`);
  }

  return asked;
};

/**
 * Stops the construction when a dependency did not arrive, or the user name is
 * not a name.
 *
 * @param {LudoyaCollectionConfig} config What the caller handed in.
 * @returns {LudoyaCollectionConfig} The same configuration.
 */
const requireDependencies = (config) => {
  const deps = config ?? {};

  if (deps.fetchJson === undefined) throw new Error('LudoyaCollection needs fetchJson');
  if (typeof deps.user !== 'string' || !USER_NAME.test(deps.user)) {
    throw new Error('LudoyaCollection needs a user name');
  }

  return /** @type {LudoyaCollectionConfig} */ (deps);
};

export {LudoyaCollection};