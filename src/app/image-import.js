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
   * What a run starts counting from.
   *
   * @returns {{downloaded: number, skipped: number, failed: number}} Zero of everything.
   */
  const nothingYet = () => ({downloaded: 0, skipped: 0, failed: 0});

  /**
   * Adds one outcome to the count.
   *
   * @param {{downloaded: number, skipped: number, failed: number}} counts What is
   *   counted so far.
   * @param {'downloaded' | 'skipped' | 'failed'} outcome What just happened.
   * @returns {{downloaded: number, skipped: number, failed: number}} The count.
   */
  const bump = (counts, outcome) => ({
    downloaded: counts.downloaded + (outcome === 'downloaded' ? 1 : 0),
    skipped: counts.skipped + (outcome === 'skipped' ? 1 : 0),
    failed: counts.failed + (outcome === 'failed' ? 1 : 0),
  });

  /**
   * Writes what happened to the image of a game.
   *
   * @param {Game} game The game.
   * @param {string | null} path Name of the file, when there is one.
   * @param {boolean} ok How the download went.
   * @returns {void}
   */
  const record = (game, path, ok) => {
    games.setImage(game.id, {path, status: images.stateAfter({ok})});
  };

  /**
   * Fetches the image of one game and stores it.
   *
   * @param {Game} game The game.
   * @returns {Promise<'downloaded' | 'failed'>} What happened.
   */
  const download = async (game) => {
    const answer = await fetcher.get(String(game.imageUrl));

    if (answer.ok !== true || answer.value === undefined) {
      record(game, null, false);

      return 'failed';
    }

    const {bytes, contentType, url} = answer.value;
    const extension = images.extensionOf(contentType);
    const name = extension === null ? null : images.fileNameOf(game.id, extension);

    // The address that is checked is the one the bytes really came from: a
    // redirect is a way to leave the list of trusted hosts.
    if (name === null || !images.isAllowed(url)) {
      record(game, null, false);

      return 'failed';
    }

    if (!store.has(name)) store.save(name, bytes);
    record(game, name, true);

    return 'downloaded';
  };

  /**
   * Goes over the games that are waiting, one at a time.
   *
   * @param {Game[]} waiting The games.
   * @param {number} index Where the run is.
   * @param {{downloaded: number, skipped: number, failed: number}} counts What is
   *   counted so far.
   * @returns {Promise<{downloaded: number, skipped: number, failed: number}>} The count.
   */
  const runFrom = async (waiting, index, counts) => {
    if (index >= waiting.length) return counts;

    const game = /** @type {Game} */ (waiting[index]);
    const asked = images.actionFor(game) === 'download';
    const outcome = asked ? await download(game) : 'skipped';

    return runFrom(waiting, index + 1, bump(counts, outcome));
  };

  /**
   * Downloads the images that are waiting.
   *
   * @param {{limit?: number}} [options] How many to go over at most.
   * @returns {Promise<{downloaded: number, skipped: number, failed: number}>} The count.
   */
  const run = async (options = {}) => {
    const waiting = games.pendingImages(options.limit);

    return runFrom(waiting, 0, nothingYet());
  };

  return Object.freeze({run});
};

export {ImageImport};
