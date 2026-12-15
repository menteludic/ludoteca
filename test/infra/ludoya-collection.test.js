import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {LudoyaCollection} from '../../src/infra/ludoya/collection.js';

const dependencies = Dependencies();

/**
 * Builds the adapter over a fetch that answers what the test says.
 *
 * @param {(url: string) => object} answer What the network would answer.
 * @returns {{source: object, calls: string[]}} Adapter and the URLs it asked for.
 */
const adapterOver = (answer) => {
  const calls = [];
  const source = LudoyaCollection({
    dependencies,
    fetchJson: async (url) => {
      calls.push(url);
      return answer(url);
    },
    user: 'menteludic',
  });

  return {source, calls};
};

test('a page asks the collection of one user, owned games, ordered by name', async () => {
  const {source, calls} = adapterOver(() => ({totalGames: 644, games: []}));

  await source.fetchPage(1);

  assert.equal(calls.length, 1);
  assert.match(calls[0], /^https:\/\/api\.ludoya\.com\/users\/menteludic\/boardgames\?/);
  assert.match(calls[0], /filter=ownership%3DOWNED/);
  assert.match(calls[0], /sort=NAME%2Casc/);
  assert.match(calls[0], /pagination=200%2C1/);
});

test('a page answers the total and the games of that page', async () => {
  const {source} = adapterOver(() => ({totalGames: 644, totalExpansions: 34, games: [{id: 'a'}]}));

  const page = await source.fetchPage(0);

  assert.equal(page.total, 644);
  assert.deepEqual(page.games, [{id: 'a'}]);
});

test('a page without games is an empty list, not a broken one', async () => {
  const {source} = adapterOver(() => ({totalGames: 0}));

  const page = await source.fetchPage(0);

  assert.deepEqual(page.games, []);
  assert.equal(page.total, 0);
});

test('the size of the page can be set, and cannot pass what Ludoya accepts', () => {
  const source = LudoyaCollection({dependencies, fetchJson: async () => ({}), user: 'menteludic'});

  assert.throws(() => LudoyaCollection({dependencies, fetchJson: async () => ({}), user: 'menteludic',
    pageSize: 500}), /200/);
  assert.equal(typeof source.fetchPage, 'function');
});

test('a user name that is not one is refused, so the address cannot be built by hand', () => {
  assert.throws(() => LudoyaCollection({dependencies, fetchJson: async () => ({}), user: '../otra/cosa'}),
    /user/);
  assert.throws(() => LudoyaCollection({dependencies, fetchJson: async () => ({}), user: ''}), /user/);
});

test('the adapter refuses to be built without a way of asking', () => {
  assert.throws(() => LudoyaCollection({dependencies, user: 'menteludic'}), /LudoyaCollection needs/);
});

test('the page size defaults to the most Ludoya accepts', async () => {
  const {source, calls} = adapterOver(() => ({totalGames: 0, games: []}));

  await source.fetchPage(0);

  assert.match(calls[0], /pagination=200%2C0/);
});

test('a smaller page size is respected', async () => {
  const calls = [];
  const source = LudoyaCollection({
    dependencies,
    user: 'menteludic',
    pageSize: 50,
    fetchJson: async (url) => {
      calls.push(url);

      return {totalGames: 0, games: []};
    },
  });

  await source.fetchPage(2);

  assert.match(calls[0], /pagination=50%2C2/);
});

test('a page size of zero or a fraction is not a size', () => {
  const config = {dependencies, user: 'menteludic', fetchJson: async () => ({})};

  assert.throws(() => LudoyaCollection({...config, pageSize: 0}), /200/);
  assert.throws(() => LudoyaCollection({...config, pageSize: 2.5}), /200/);
});

test('an answer that is not a document is an empty page, not a crash', async () => {
  const {source} = adapterOver(() => null);

  const page = await source.fetchPage(0);

  assert.deepEqual(page, {total: 0, games: []});
});
