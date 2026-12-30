/**
 * Turning the addresses of the catalogue into files (RF-212, ADR-023).
 *
 * Importing the collection writes down where each image is; this is the step
 * that fetches it, once, and it is meant to be run as many times as it takes: a
 * game whose download failed is offered again on the next run and a game that
 * already has its file is left alone. That is what «resumable» means here.
 *
 * Nothing in this file touches the network or the disk: the fetcher and the
 * store arrive injected. What may be downloaded and under what name is the
 * domain's rule (`ImageSource`), and the games waiting are the repository's
 * question.
 *
 * The games are walked over one at a time, on purpose: the source is somebody
 * else's server and the agreement is to be a polite visitor. Nothing runs in
 * parallel, so a run that dies in the middle leaves what it had already done
 * recorded and the rest untouched.
 */

/**
 * @typedef {import('../infra/sqlite/game-row.js').Game} Game
 */

import * as R from 'ramda';

/** A run that has not done anything yet. */
const NOTHING_YET = Object.freeze({downloaded: 0, skipped: 0, failed: 0});

/** The dependencies the importer of images needs. */
const NEEDED = ['games', 'images', 'store', 'fetcher'];

/**
 * @typedef {object} ImageImportConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {{pendingImages: (limit?: number) => Game[],
 *   setImage: (id: string, image: {path: string | null, status: string}) => void}} games
 *   The catalogue.
 * @property {import('../domain/image-source.js').ImageSourceShape} images Rules of the
 *   images.
 * @property {{has: (name: string) => boolean, save: (name: string, bytes: Uint8Array) => string}}
 *   store Where the files live.
 * @property {{get: (url: string) => Promise<{ok: boolean, value?: *,
 *   error?: {reason: string}}>}} fetcher The network.
 */

/**
 * Builds the importer of images.
 *
 * @param {ImageImportConfig} config Dependencies, all of them injected.
 * @returns {{run: (options?: {limit?: number}) => Promise<{downloaded: number,
 *   skipped: number, failed: number}>}} Frozen module.
 */
const ImageImport = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('ImageImport needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('ImageImport', NEEDED, config ?? {});
  const {games, images, store, fetcher} = deps;

  /**
   * Counts what happened in a run, with the three names it always answers.
   *
   * @param {string[]} outcomes What happened, one per game.
   * @returns {{downloaded: number, skipped: number, failed: number}} The count.
   */
  const _countOf = (outcomes) => ({...NOTHING_YET, ...R.countBy(R.identity, outcomes)});

  /**
   * Writes what happened to the image of a game.
   *
   * @param {Game} game The game.
   * @param {string | null} path Name of the file, when there is one.
   * @param {boolean} ok How the download went.
   * @returns {void}
   */
  const _record = (game, path, ok) => {
    games.setImage(game.id, {path, status: images.stateAfter({ok})});
  };

  /**
   * Fetches the image of one game and stores it.
   *
   * @param {Game} game The game.
   * @returns {Promise<'downloaded' | 'failed'>} What happened.
   */
  const _download = async (game) => {
    const answer = await fetcher.get(String(game.imageUrl));

    if (answer.ok !== true || answer.value === undefined) {
      _record(game, null, false);

      return 'failed';
    }

    const {bytes, contentType, url} = answer.value;
    const extension = images.extensionOf(contentType);
    const name = extension === null ? null : images.fileNameOf(game.id, extension);

    // The address that is checked is the one the bytes really came from: a
    // redirect is a way to leave the list of trusted hosts.
    if (name === null || !images.isAllowed(url)) {
      _record(game, null, false);

      return 'failed';
    }

    if (!store.has(name)) store.save(name, bytes);
    _record(game, name, true);

    return 'downloaded';
  };

  /**
   * Goes over the games that are waiting, one at a time, gathering what happened
   * to each one.
   *
   * @param {Game[]} waiting The games.
   * @param {number} index Where the run is.
   * @param {string[]} outcomes What happened so far, in order.
   * @returns {Promise<string[]>} What happened to each one.
   */
  const _runFrom = async (waiting, index, outcomes) => {
    if (index >= waiting.length) return outcomes;

    const game = /** @type {Game} */ (waiting[index]);
    const asked = images.actionFor(game) === 'download';
    const outcome = asked ? await _download(game) : 'skipped';

    return _runFrom(waiting, index + 1, R.append(outcome, outcomes));
  };

  /**
   * Downloads the images that are waiting.
   *
   * @param {{limit?: number}} [options] How many to go over at most.
   * @returns {Promise<{downloaded: number, skipped: number, failed: number}>} The count.
   */
  const run = async (options = {}) => {
    const outcomes = await _runFrom(games.pendingImages(options.limit), 0, []);

    return _countOf(outcomes);
  };

  return Object.freeze({run});
};

export {ImageImport};
