import assert from 'node:assert/strict';
import test from 'node:test';

import {LudoyaCollection} from '../../src/infra/ludoya/collection.js';

/**
 * Builds the adapter over a fetch that answers what the test says.
 *
 * @param {(url: string) => object} answer What the network would answer.
 * @returns {{source: object, calls: string[]}} Adapter and the URLs it asked for.
 */
const adapterOver = (answer) => {
  const calls = [];
  const source = LudoyaCollection({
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
  const source = LudoyaCollection({fetchJson: async () => ({}), user: 'menteludic'});

  assert.throws(() => LudoyaCollection({fetchJson: async () => ({}), user: 'menteludic',
    pageSize: 500}), /200/);
  assert.equal(typeof source.fetchPage, 'function');
});

test('a user name that is not one is refused, so the address cannot be built by hand', () => {
  assert.throws(() => LudoyaCollection({fetchJson: async () => ({}), user: '../otra/cosa'}),
    /user/);
  assert.throws(() => LudoyaCollection({fetchJson: async () => ({}), user: ''}), /user/);
});

test('the adapter refuses to be built without a way of asking', () => {
  assert.throws(() => LudoyaCollection({user: 'menteludic'}), /LudoyaCollection needs/);
});