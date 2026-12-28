/**
 * What may be downloaded for the catalogue, and what is recorded afterwards
 * (RF-212, SEC-17).
 *
 * An image is fetched only from a host the association trusts and only over
 * https, and it is stored under a name this module decides: the one the source
 * served never reaches the file system, so nothing it says can walk out of the
 * directory. A download that failed is not a decision — it is left to be tried
 * again on the next run, which is what makes the import resumable.
 */

/**
 * The types that are stored, and the extension each one gets.
 *
 * @type {Record<string, string>}
 */
const EXTENSIONS = Object.freeze({
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
});

/** A name that may become a file name: letters, digits, dash, underscore. */
const SAFE_NAME = /^[A-Za-z0-9_-]+$/;

/** State of an image that was stored. */
const DONE = 'ok';
/** State of an image that is waiting for its download. */
const PENDING = 'pending';
/** State of an image whose download failed. */
const FAILED = 'error';

/**
 * @typedef {object} ImageSourceConfig
 * @property {{isString: (value: *) => boolean}} utilities Pure questions.
 * @property {string[]} allowedHosts Hosts an image may come from.
 * @property {(text: string) => {protocol: string, hostname: string, port: string,
 *   username: string, password: string}} parseUrl Reads an address.
 */

/**
 * Builds the rules of the images of the catalogue.
 *
 * @param {ImageSourceConfig} config Dependencies, all of them injected.
 * @returns {ImageSourceShape} Frozen module.
 */
const ImageSource = (config) => {
  if (config === undefined || config.utilities === undefined
    || config.parseUrl === undefined) {
    throw new Error('ImageSource needs the utilities and a reader of addresses');
  }

  if (!Array.isArray(config.allowedHosts) || config.allowedHosts.length === 0) {
    throw new Error('ImageSource needs the hosts an image may come from');
  }

  const {isString} = config.utilities;
  const {parseUrl, allowedHosts} = config;

  /**
   * Reads an address without letting a bad one throw.
   *
   * @param {*} url Anything.
   * @returns {{protocol: string, hostname: string, port: string, username: string,
   *   password: string} | null} The address, or `null`.
   */
  const readUrl = (url) => {
    if (!isString(url) || url.trim() === '') return null;

    try {
      return parseUrl(url);
    } catch {
      return null;
    }
  };

  /**
   * Tells whether an image may be fetched from that address.
   *
   * @param {*} url Address the source served.
   * @returns {boolean} True when it may be downloaded.
   */
  const isAllowed = (url) => {
    const read = readUrl(url);

    return read !== null
      && read.protocol === 'https:'
      && read.port === ''
      && read.username === ''
      && read.password === ''
      && allowedHosts.includes(read.hostname);
  };

  /**
   * Reads the extension of the type the server declared.
   *
   * @param {*} contentType Value of `Content-Type`, or nothing.
   * @returns {string | null} The extension, or `null` when it is not an image.
   */
  const extensionOf = (contentType) => {
    if (!isString(contentType)) return null;

    const [type] = contentType.split(';');
    const extension = EXTENSIONS[String(type).trim().toLowerCase()];

    return extension === undefined ? null : extension;
  };

  /**
   * Builds the name the file is stored under.
   *
   * @param {*} id Identifier of the game.
   * @param {*} extension Extension of the file, with its dot.
   * @returns {string | null} The name, or `null` when it cannot be one.
   */
  const fileNameOf = (id, extension) => {
    const isDotThenName = isString(extension) && extension.startsWith('.')
      && SAFE_NAME.test(extension.slice(1));

    return isString(id) && SAFE_NAME.test(id) && isDotThenName
      ? `${id}${extension}`
      : null;
  };

  /**
   * Says what has to be done with the image of a game.
   *
   * @param {{imageStatus?: string | null, imageUrl?: string | null}} game Row of
   *   the catalogue.
   * @returns {'download' | 'done' | 'skip'} What to do.
   */
  const actionFor = (game) => {
    if (game.imageStatus === DONE) return 'done';

    const waiting = game.imageStatus === PENDING || game.imageStatus === FAILED;

    return waiting && isAllowed(game.imageUrl) ? 'download' : 'skip';
  };

  /**
   * Reads the state the catalogue records after an attempt.
   *
   * @param {{ok: boolean}} outcome How the download went.
   * @returns {string} The state.
   */
  const stateAfter = (outcome) => (outcome.ok ? DONE : FAILED);

  return Object.freeze({isAllowed, extensionOf, fileNameOf, actionFor, stateAfter});
};

/**
 * @typedef {object} ImageSourceShape
 * @property {(url: *) => boolean} isAllowed
 * @property {(contentType: *) => string | null} extensionOf
 * @property {(id: *, extension: *) => string | null} fileNameOf
 * @property {(game: {imageStatus?: string | null, imageUrl?: string | null})
 *   => 'download' | 'done' | 'skip'} actionFor
 * @property {(outcome: {ok: boolean}) => string} stateAfter
 */

export {ImageSource};
