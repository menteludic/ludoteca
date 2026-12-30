/**
 * What may be downloaded for the catalogue, and what is recorded afterwards
 * (RF-212, SEC-17).
 *
 * An image is fetched only from a host the association trusts and only over
 * https, and it is stored under a name this module decides: the one the source
 * served never reaches the file system, so nothing it says can walk out of the
 * directory. A download that failed is not a decision — it is left to be tried
 * again on the next run, which is what makes the import resumable.
 *
 * The rules are a table: every question has a name, an address answers all of
 * them at once, and what happens to a game is read from the state it is in.
 */

import * as R from 'ramda';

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

/** The parameters a type may carry after a semicolon, which are not its name. */
const PARAMETERS = /;.*/;

/** An extension is a dot and a name. */
const DOT = '.';

/** State of an image that was stored. */
const DONE = 'ok';
/** State of an image that is waiting for its download. */
const PENDING = 'pending';
/** State of an image whose download failed. */
const FAILED = 'error';

/**
 * @typedef {object} Read
 * @property {string} protocol
 * @property {string} hostname
 * @property {string} port
 * @property {string} username
 * @property {string} password
 */

/**
 * A row of the catalogue, as the rules of the images read it.
 *
 * @typedef {object} Candidate
 * @property {string | null} [imageStatus]
 * @property {string | null} [imageUrl]
 */

/**
 * @typedef {object} ImageSourceConfig
 * @property {{isString: (value: *) => boolean}} utilities Pure questions.
 * @property {string[]} allowedHosts Hosts an image may come from.
 * @property {(text: string) => Read} parseUrl Reads an address.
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
   * A download goes over https or not at all.
   *
   * @param {Read} read Address read.
   * @returns {boolean} True when it is https.
   */
  const _isHttps = (read) => read.protocol === 'https:';

  /**
   * A port of its own is another service: the default one is the only accepted.
   *
   * @param {Read} read Address read.
   * @returns {boolean} True when no port was written.
   */
  const _hasNoPort = (read) => read.port === '';

  /**
   * An address carrying credentials is not the one the source published.
   *
   * @param {Read} read Address read.
   * @returns {boolean} True when nobody is named in it.
   */
  const _hasNoCredentials = (read) => read.username === '' && read.password === '';

  /**
   * The address has to be one of the hosts the association trusts.
   *
   * @param {Read} read Address read.
   * @returns {boolean} True when the host is on the list.
   */
  const _isOnATrustedHost = (read) => allowedHosts.includes(read.hostname);

  /** What an address has to answer to be fetched. */
  const _isAllowedAddress = R.allPass([_isHttps, _hasNoPort, _hasNoCredentials, _isOnATrustedHost]);

  /**
   * Reads an address without letting a bad one throw.
   *
   * @param {*} url Anything.
   * @returns {Read | null} The address, or `null`.
   */
  const _readUrl = (url) => {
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
    const read = _readUrl(url);

    return read !== null && _isAllowedAddress(read);
  };

  /**
   * Reads the type the server declared, as a plain lower-case name.
   *
   * @param {*} contentType Value of `Content-Type`, or nothing.
   * @returns {string} The name of the type, or nothing.
   */
  const _mediaTypeOf = (contentType) => (isString(contentType)
    ? R.pipe(R.replace(PARAMETERS, ''), R.trim, R.toLower)(contentType)
    : '');

  /**
   * Reads the extension of the type the server declared.
   *
   * @param {*} contentType Value of `Content-Type`, or nothing.
   * @returns {string | null} The extension, or `null` when it is not an image.
   */
  const extensionOf = (contentType) => R.propOr(null, _mediaTypeOf(contentType), EXTENSIONS);

  /**
   * Tells whether a value may become a file name.
   *
   * @param {*} value Anything.
   * @returns {boolean} True when it is a plain name.
   */
  const _isSafeName = (value) => isString(value) && SAFE_NAME.test(value);

  /**
   * Tells whether a value is the extension of a file.
   *
   * @param {*} extension Anything.
   * @returns {boolean} True when it is a dot and a plain name.
   */
  const _isExtension = (extension) => isString(extension) && extension.startsWith(DOT)
    && SAFE_NAME.test(extension.slice(DOT.length));

  /**
   * Builds the name the file is stored under.
   *
   * @param {*} id Identifier of the game.
   * @param {*} extension Extension of the file, with its dot.
   * @returns {string | null} The name, or `null` when it cannot be one.
   */
  const fileNameOf = (id, extension) => (_isSafeName(id) && _isExtension(extension)
    ? `${id}${extension}`
    : null);

  /**
   * A game with its image already stored has nothing to do.
   *
   * @param {Candidate} game Row of the catalogue.
   * @returns {boolean} True when the file is already there.
   */
  const _isStored = (game) => game.imageStatus === DONE;

  /**
   * A download that failed is offered again: that is what makes the run
   * resumable.
   *
   * @param {Candidate} game Row of the catalogue.
   * @returns {boolean} True when the image is still waiting.
   */
  const _isWaiting = (game) => game.imageStatus === PENDING || game.imageStatus === FAILED;

  /**
   * A game whose address may not be fetched is left alone.
   *
   * @param {Candidate} game Row of the catalogue.
   * @returns {boolean} True when the address is one to fetch from.
   */
  const _hasAnAllowedAddress = (game) => isAllowed(game.imageUrl);

  /** The questions a game answers before its image is fetched. */
  const _wantsDownload = R.allPass([_isWaiting, _hasAnAllowedAddress]);

  /**
   * Says what has to be done with the image of a game.
   *
   * @type {(game: Candidate) => 'download' | 'done' | 'skip'}
   */
  const actionFor = R.cond([
    [_isStored, R.always('done')],
    [_wantsDownload, R.always('download')],
    [R.T, R.always('skip')],
  ]);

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
