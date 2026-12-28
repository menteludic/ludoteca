import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync,
  rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

import {ImageFetcher} from '../../src/infra/images/fetcher.js';
import {ImageStore} from '../../src/infra/images/store.js';

/** Bytes that stand for a file. */
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);

/**
 * Builds a directory of its own for one test.
 *
 * @returns {{dir: string, store: *, clean: () => void}} Directory and store.
 */
const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), 'ludoteca-images-'));
  const store = ImageStore({fs: {mkdirSync, writeFileSync, renameSync, existsSync,
    rmSync}, join, dir});

  return {dir, store, clean: () => rmSync(dir, {recursive: true, force: true})};
};

/**
 * Builds an answer as `fetch` gives one.
 *
 * @param {{status?: number, contentType?: string | null, bytes?: Uint8Array,
 *   url?: string, contentLength?: string | null}} [over] What the server says.
 * @returns {*} The answer.
 */
const answerOf = (over = {}) => {
  const bytes = over.bytes ?? BYTES;

  return {
    ok: (over.status ?? 200) >= 200 && (over.status ?? 200) < 300,
    status: over.status ?? 200,
    url: over.url ?? 'https://cdn.ludoya.com/1.jpg',
    headers: {get: (name) => {
      const asked = String(name).toLowerCase();

      if (asked === 'content-type') return over.contentType ?? 'image/jpeg';
      if (asked === 'content-length') return over.contentLength ?? null;

      return null;
    }},
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength),
  };
};

/**
 * Builds a fetcher over a double of `fetch`.
 *
 * @param {Function} fetch The double.
 * @param {{maxBytes?: number}} [over] Limits of the test.
 * @returns {*} The fetcher.
 */
const fetcherOf = (fetch, over = {}) => ImageFetcher({
  fetch, timeoutMs: 1000, maxBytes: over.maxBytes ?? 1024,
  userAgent: 'ludoteca (asociacion Menteludic)',
});

test('what is saved is what is read back', () => {
  const {dir, store, clean} = fixture();

  const name = store.save('b6f1c0de-1.jpg', BYTES);

  assert.equal(name, 'b6f1c0de-1.jpg');
  assert.equal(store.has('b6f1c0de-1.jpg'), true);
  assert.deepEqual(new Uint8Array(readFileSync(join(dir, name))), BYTES);
  clean();
});

test('saving again over the same name replaces the file and leaves nothing behind', () => {
  const {dir, store, clean} = fixture();

  store.save('one.jpg', BYTES);
  store.save('one.jpg', new Uint8Array([1, 2]));

  assert.deepEqual(readdirSync(dir), ['one.jpg']);
  clean();
});

test('a file that was never saved is not there', () => {
  const {store, clean} = fixture();

  assert.equal(store.has('nadie.jpg'), false);
  clean();
});

test('a name that could walk out of the directory is refused', () => {
  const {store, clean} = fixture();

  assert.throws(() => store.save('../fuera.jpg', BYTES), /refuses/);
  assert.throws(() => store.save('sub/dir.jpg', BYTES), /refuses/);
  clean();
});

test('a good answer comes back with its bytes, its type and its address', async () => {
  const fetcher = fetcherOf(async () => answerOf());

  const answer = await fetcher.get('https://cdn.ludoya.com/1.jpg');

  assert.equal(answer.ok, true);
  assert.deepEqual(new Uint8Array(answer.value.bytes), BYTES);
  assert.equal(answer.value.contentType, 'image/jpeg');
  assert.equal(answer.value.url, 'https://cdn.ludoya.com/1.jpg');
});

test('an answer that is not a success is a failure with its reason', async () => {
  const fetcher = fetcherOf(async () => answerOf({status: 404}));

  const answer = await fetcher.get('https://cdn.ludoya.com/1.jpg');

  assert.deepEqual(answer, {ok: false, error: {reason: 'http'}});
});

test('an empty answer is a failure', async () => {
  const fetcher = fetcherOf(async () => answerOf({bytes: new Uint8Array([])}));

  const answer = await fetcher.get('https://cdn.ludoya.com/1.jpg');

  assert.deepEqual(answer, {ok: false, error: {reason: 'empty'}});
});

test('an image bigger than the limit is not read', async () => {
  const declared = fetcherOf(async () => answerOf({contentLength: '9000'}),
    {maxBytes: 100});

  assert.deepEqual(await declared.get('https://cdn.ludoya.com/1.jpg'),
    {ok: false, error: {reason: 'too-large'}});

  const quietly = fetcherOf(async () => answerOf({
    bytes: new Uint8Array(200),
  }), {maxBytes: 100});

  assert.deepEqual(await quietly.get('https://cdn.ludoya.com/1.jpg'),
    {ok: false, error: {reason: 'too-large'}});
});

test('a network that answers nothing is a failure, not an exception', async () => {
  const fetcher = fetcherOf(async () => {
    throw new Error('sin red');
  });

  const answer = await fetcher.get('https://cdn.ludoya.com/1.jpg');

  assert.deepEqual(answer, {ok: false, error: {reason: 'unreachable'}});
});

test('the address that is reported is the one the bytes came from', async () => {
  const fetcher = fetcherOf(async () => answerOf({url: 'https://otro.example/1.jpg'}));

  const answer = await fetcher.get('https://cdn.ludoya.com/1.jpg');

  assert.equal(answer.value.url, 'https://otro.example/1.jpg');
});

test('the fetcher says what it needs when something does not arrive', () => {
  assert.throws(() => ImageFetcher({}), /needs fetch/);
  assert.throws(() => ImageFetcher({fetch: async () => answerOf(), timeoutMs: 0}),
    /needs timeoutMs/);
  assert.throws(() => ImageFetcher({fetch: async () => answerOf(), maxBytes: -1}),
    /needs maxBytes/);
});
