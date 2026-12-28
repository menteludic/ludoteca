import assert from 'node:assert/strict';
import test from 'node:test';

import {ImageImport} from '../../src/app/image-import.js';
import {Dependencies} from '../../src/domain/dependencies.js';
import {ImageSource} from '../../src/domain/image-source.js';
import {Utilities} from '../../src/domain/utilities.js';

/** The bytes that stand for a file. */
const BYTES = new Uint8Array([0xff, 0xd8]);

/** One game waiting for its image. */
const GAME = {id: 'g1', imageUrl: 'https://cdn.ludoya.com/1.jpg', imageStatus: 'pending'};

/**
 * Builds the importer with doubles that remember what they were asked.
 *
 * @param {{waiting?: object[], stored?: string[], answer?: *, url?: string}} [over]
 *   What the doubles answer.
 * @returns {{module: *, seen: *}} The importer and what it did.
 */
const fixture = (over = {}) => {
  const seen = {saved: [], recorded: [], fetched: [], limit: undefined};

  const module = ImageImport({
    dependencies: Dependencies(),
    games: {
      pendingImages: (limit) => {
        seen.limit = limit;

        return over.waiting ?? [GAME];
      },
      setImage: (id, image) => seen.recorded.push({id, ...image}),
    },
    images: ImageSource({
      utilities: Utilities(),
      allowedHosts: ['cdn.ludoya.com'],
      parseUrl: (text) => new URL(text),
    }),
    store: {
      has: (name) => (over.stored ?? []).includes(name),
      save: (name, bytes) => {
        seen.saved.push({name, bytes});

        return name;
      },
    },
    fetcher: {get: async (url) => {
      seen.fetched.push(url);

      return over.answer ?? {ok: true, value: {bytes: BYTES, contentType: 'image/jpeg',
        url: over.url ?? url}};
    }},
  });

  return {module, seen};
};

test('an image that arrives is stored and recorded', async () => {
  const {module, seen} = fixture();

  const counts = await module.run();

  assert.deepEqual(counts, {downloaded: 1, skipped: 0, failed: 0});
  assert.equal(seen.saved[0].name, 'g1.jpg');
  assert.deepEqual(seen.saved[0].bytes, BYTES);
  assert.deepEqual(seen.recorded, [{id: 'g1', path: 'g1.jpg', status: 'ok'}]);
});

test('a game whose file is already there is not written twice', async () => {
  const {module, seen} = fixture({stored: ['g1.jpg']});

  const counts = await module.run();

  assert.deepEqual(counts, {downloaded: 1, skipped: 0, failed: 0});
  assert.deepEqual(seen.saved, []);
  assert.deepEqual(seen.recorded, [{id: 'g1', path: 'g1.jpg', status: 'ok'}]);
});

test('an image that does not arrive is recorded as failed, with no file', async () => {
  const {module, seen} = fixture({answer: {ok: false, error: {reason: 'http'}}});

  const counts = await module.run();

  assert.deepEqual(counts, {downloaded: 0, skipped: 0, failed: 1});
  assert.deepEqual(seen.saved, []);
  assert.deepEqual(seen.recorded, [{id: 'g1', path: null, status: 'error'}]);
});

test('what is not an image is not stored', async () => {
  const {module, seen} = fixture({answer: {ok: true, value: {bytes: BYTES,
    contentType: 'text/html', url: 'https://cdn.ludoya.com/1.jpg'}}});

  const counts = await module.run();

  assert.deepEqual(counts, {downloaded: 0, skipped: 0, failed: 1});
  assert.deepEqual(seen.recorded, [{id: 'g1', path: null, status: 'error'}]);
});

test('an image that lands on a host nobody trusts is not stored', async () => {
  const {module, seen} = fixture({url: 'https://elsewhere.example/1.jpg'});

  const counts = await module.run();

  assert.deepEqual(counts, {downloaded: 0, skipped: 0, failed: 1});
  assert.deepEqual(seen.saved, []);
  assert.deepEqual(seen.recorded, [{id: 'g1', path: null, status: 'error'}]);
});

test('a game whose address is not allowed is skipped without asking the network', async () => {
  const {module, seen} = fixture({waiting: [{id: 'g2',
    imageUrl: 'https://elsewhere.example/2.jpg', imageStatus: 'pending'}]});

  const counts = await module.run();

  assert.deepEqual(counts, {downloaded: 0, skipped: 1, failed: 0});
  assert.deepEqual(seen.fetched, []);
  assert.deepEqual(seen.recorded, []);
});

test('a run goes on after a failure, in order', async () => {
  const first = {id: 'g1', imageUrl: 'https://cdn.ludoya.com/1.jpg', imageStatus: 'pending'};
  const second = {id: 'g2', imageUrl: 'https://cdn.ludoya.com/2.jpg', imageStatus: 'pending'};
  const seen = {saved: [], recorded: [], fetched: []};

  const module = ImageImport({
    dependencies: Dependencies(),
    games: {
      pendingImages: () => [first, second],
      setImage: (id, image) => seen.recorded.push({id, ...image}),
    },
    images: ImageSource({utilities: Utilities(), allowedHosts: ['cdn.ludoya.com'],
      parseUrl: (text) => new URL(text)}),
    store: {has: () => false, save: (name, bytes) => {
      seen.saved.push({name, bytes});

      return name;
    }},
    fetcher: {get: async (url) => {
      seen.fetched.push(url);

      return url.endsWith('1.jpg')
        ? {ok: false, error: {reason: 'unreachable'}}
        : {ok: true, value: {bytes: BYTES, contentType: 'image/png', url}};
    }},
  });

  const counts = await module.run();

  assert.deepEqual(counts, {downloaded: 1, skipped: 0, failed: 1});
  assert.deepEqual(seen.recorded, [
    {id: 'g1', path: null, status: 'error'},
    {id: 'g2', path: 'g2.png', status: 'ok'},
  ]);
});

test('how many to go over reaches the catalogue', async () => {
  const {module, seen} = fixture();

  await module.run({limit: 5});

  assert.equal(seen.limit, 5);
});

test('the module says what it needs when a collaborator does not arrive', () => {
  assert.throws(() => ImageImport({}), /needs dependencies/);
  assert.throws(() => ImageImport({dependencies: Dependencies()}), /needs games/);
});
