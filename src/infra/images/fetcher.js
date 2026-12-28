/**
 * Fetching one image, once (RF-212, SEC-17).
 *
 * This is the edge that talks to the network: it gives up on time, it refuses an
 * answer that is not a success and it refuses to read more than the limit, so a
 * source that answers with a film cannot fill the disk. What the bytes are
 * allowed to be is a rule of the domain, not of this module: here the answer
 * comes back with the address the bytes really came from, and the caller checks
 * that one too — a redirect is a way to leave the list of trusted hosts.
 */

/** How long an image is given to arrive. */
const DEFAULT_TIMEOUT_MS = 10000;
/** Most an image is allowed to weigh. */
const DEFAULT_MAX_BYTES = 5242880;

/**
 * @typedef {object} ImageFetcherConfig
 * @property {Function} fetch Asks for a document.
 * @property {number} [timeoutMs] How long to wait, in milliseconds.
 * @property {number} [maxBytes] Most to read, in bytes.
 * @property {string} [userAgent] Who is asking.
 */

/**
 * Builds the fetcher of images.
 *
 * @param {ImageFetcherConfig} config Dependencies, all of them injected.
 * @returns {ImageFetcherShape} Frozen module.
 */
const ImageFetcher = (config) => {
  const {fetch, timeoutMs, maxBytes, userAgent} = config ?? {};

  if (fetch === undefined) throw new Error('ImageFetcher needs fetch');

  const wait = timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const limit = maxBytes ?? DEFAULT_MAX_BYTES;

  if (!Number.isInteger(wait) || wait < 1) throw new Error('ImageFetcher needs timeoutMs');
  if (!Number.isInteger(limit) || limit < 1) throw new Error('ImageFetcher needs maxBytes');

  /**
   * Asks for one image.
   *
   * @param {string} url Address to ask.
   * @returns {Promise<{ok: true, value: {bytes: Uint8Array, contentType: string | null,
   *   url: string}} | {ok: false, error: {reason: string}}>} The answer.
   */
  const get = async (url) => {
    let answer;

    try {
      answer = await fetch(url, {
        redirect: 'follow',
        signal: AbortSignal.timeout(wait),
        headers: {'user-agent': userAgent ?? ''},
      });
    } catch {
      return {ok: false, error: {reason: 'unreachable'}};
    }

    if (!answer.ok) return {ok: false, error: {reason: 'http'}};

    const declared = Number(answer.headers.get('content-length'));

    if (Number.isFinite(declared) && declared > limit) {
      return {ok: false, error: {reason: 'too-large'}};
    }

    const bytes = new Uint8Array(await answer.arrayBuffer());

    if (bytes.length === 0) return {ok: false, error: {reason: 'empty'}};
    if (bytes.length > limit) return {ok: false, error: {reason: 'too-large'}};

    return {ok: true, value: {bytes, contentType: answer.headers.get('content-type'),
      url: answer.url}};
  };

  return Object.freeze({get});
};

/**
 * @typedef {object} ImageFetcherShape
 * @property {(url: string) => Promise<{ok: true, value: {bytes: Uint8Array,
 *   contentType: string | null, url: string}} | {ok: false, error: {reason: string}}>} get
 */

export {ImageFetcher};
