/**
 * One game of the association's collection, as the catalogue will keep it.
 *
 * The collection arrives from Ludoya with more fields than the catalogue needs
 * and with a few that are absent. This module is the only place that knows the
 * shape of what arrives: it turns one raw game into one entry, or says there is
 * nothing to keep. The importer never reads a raw field, and the app never sees
 * one.
 *
 * Nothing here is a guess: a number that did not arrive is `null`, never a made
 * up default, because "no data" and "zero players" are different problems.
 */

import * as R from 'ramda';

/**
 * @typedef {object} RawGame
 * @property {string} id Ludoya identifier.
 * @property {string} slug Readable identifier.
 * @property {string} name Public name.
 * @property {boolean} [isExpansion] True when it expands another game.
 * @property {Array<{id: string}>} [expands] Games this one expands.
 * @property {number | null} [yearPublished] Year of publication.
 * @property {number | null} [minPlayerCount] Fewest players.
 * @property {number | null} [maxPlayerCount] Most players.
 * @property {number | null} [minPlayTimeMinutes] Shortest play, in minutes.
 * @property {number | null} [maxPlayTimeMinutes] Longest play, in minutes.
 * @property {{url?: string, thumbnailUrl?: string} | null} [image] Images served.
 * @property {string} [imageUrl] Image, in the public API shape.
 */

/**
 * @typedef {object} Entry
 * @property {string} externalId Ludoya identifier.
 * @property {string} slug Readable identifier.
 * @property {string} name Public name.
 * @property {number | null} yearPublished Year of publication.
 * @property {number | null} minPlayers Fewest players.
 * @property {number | null} maxPlayers Most players.
 * @property {number | null} minMinutes Shortest play, in minutes.
 * @property {number | null} maxMinutes Longest play, in minutes.
 * @property {string | null} imageUrl Image to download once.
 * @property {boolean} isExpansion True when it expands another game.
 * @property {string | null} baseExternalId Game it expands, if any.
 */

/**
 * Builds the reader of collection entries.
 *
 * @returns {{fromLudoya: (raw: *) => Entry | null,
 *   keyOf: (entry: {slug: string | null, externalId: string}) => string}} Frozen module.
 */
const CollectionEntry = () => {
  /**
   * Reads a text, or says there is nothing.
   *
   * @param {*} value Anything.
   * @returns {string | null} The text, trimmed, or `null`.
   */
  const _textOf = (value) => (typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : null);

  /**
   * Reads a number, or says there is nothing.
   *
   * @param {*} value Anything.
   * @returns {number | null} The number, or `null`.
   */
  const _numberOf = (value) => (Number.isFinite(value) ? /** @type {number} */ (value) : null);

  /**
   * Tells whether a raw game has what makes it a game.
   *
   * @param {*} raw Anything that arrived.
   * @returns {boolean} True when it can become an entry.
   */
  const _isReal = (raw) => raw !== null
    && typeof raw === 'object'
    && _textOf(raw.id) !== null
    && _textOf(raw.name) !== null;

  /**
   * Reads the image to download: the smallest one served, or the public shape.
   *
   * @param {RawGame} raw Game as it arrived.
   * @returns {string | null} Address of the image, or `null`.
   */
  const _imageOf = (raw) => _textOf(raw.image?.thumbnailUrl)
    ?? _textOf(raw.image?.url)
    ?? _textOf(raw.imageUrl);

  /**
   * Reads the game an expansion expands.
   *
   * @param {RawGame} raw Game as it arrived.
   * @returns {string | null} Its identifier, or `null`.
   */
  const _baseOf = (raw) => _textOf(raw.expands?.[0]?.id);

  /**
   * Turns one game of the collection into one entry.
   *
   * @type {(raw: *) => Entry | null}
   */
  const fromLudoya = R.cond([
    [_isReal, (raw) => /** @type {Entry} */ ({
      externalId: _textOf(raw.id),
      slug: _textOf(raw.slug) ?? _textOf(raw.id),
      name: _textOf(raw.name),
      yearPublished: _numberOf(raw.yearPublished),
      minPlayers: _numberOf(raw.minPlayerCount),
      maxPlayers: _numberOf(raw.maxPlayerCount),
      minMinutes: _numberOf(raw.minPlayTimeMinutes),
      maxMinutes: _numberOf(raw.maxPlayTimeMinutes),
      imageUrl: _imageOf(raw),
      isExpansion: raw.isExpansion === true,
      baseExternalId: _baseOf(raw),
    })],
    [R.T, () => null],
  ]);

  /**
   * Reads the key an entry is recognized by.
   *
   * @param {{slug: string | null, externalId: string}} entry The entry.
   * @returns {string} Its slug, or its identifier when there is no slug.
   */
  const keyOf = (entry) => entry.slug ?? entry.externalId;

  return Object.freeze({fromLudoya, keyOf});
};

/**
 * @typedef {object} CollectionEntryShape
 * @property {(raw: *) => Entry | null} fromLudoya
 * @property {(entry: {slug: string | null, externalId: string}) => string} keyOf
 */

export {CollectionEntry};