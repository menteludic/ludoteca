import assert from 'node:assert/strict';
import test from 'node:test';

import {CollectionEntry} from '../../src/domain/collection-entry.js';

const {fromLudoya, keyOf} = CollectionEntry();

/** One game as the collection endpoint hands it in. */
const RAW = {
  id: 'd9b85d26003944ab8628d3c5cac2b6f8',
  slug: '1-2-3-bitmax',
  name: '1 2 3 BITMAX',
  isExpansion: false,
  expands: [],
  yearPublished: 2023,
  minPlayerCount: 2,
  maxPlayerCount: 6,
  minPlayTimeMinutes: 20,
  maxPlayTimeMinutes: 30,
  image: {
    url: 'https://images.ludoya.com/games/aaa.jpg',
    previewUrl: 'https://images.ludoya.com/games/aaa_preview.jpg',
    thumbnailUrl: 'https://images.ludoya.com/games/aaa_thumbnail.jpg',
  },
};

test('a game of the collection becomes one catalogue entry', () => {
  assert.deepEqual(fromLudoya(RAW), {
    externalId: 'd9b85d26003944ab8628d3c5cac2b6f8',
    slug: '1-2-3-bitmax',
    name: '1 2 3 BITMAX',
    yearPublished: 2023,
    minPlayers: 2,
    maxPlayers: 6,
    minMinutes: 20,
    maxMinutes: 30,
    imageUrl: 'https://images.ludoya.com/games/aaa_thumbnail.jpg',
    isExpansion: false,
    baseExternalId: null,
  });
});

test('the smallest image wins, and a missing one is null, never undefined', () => {
  const withoutThumbnail = {...RAW, image: {url: 'https://images.ludoya.com/games/aaa.jpg'}};
  const withoutImage = {...RAW, image: null};

  assert.equal(fromLudoya(withoutThumbnail)?.imageUrl, 'https://images.ludoya.com/games/aaa.jpg');
  assert.equal(fromLudoya(withoutImage)?.imageUrl, null);
});

test('an expansion remembers the game it expands', () => {
  const expansion = {
    ...RAW, id: 'exp-1', slug: 'bitmax-exp', name: 'BITMAX: Más', isExpansion: true,
    expands: [{id: 'd9b85d26003944ab8628d3c5cac2b6f8', name: '1 2 3 BITMAX'}],
  };

  assert.equal(fromLudoya(expansion)?.isExpansion, true);
  assert.equal(fromLudoya(expansion)?.baseExternalId, 'd9b85d26003944ab8628d3c5cac2b6f8');
});

test('a game without identifier or without name is not an entry', () => {
  assert.equal(fromLudoya({...RAW, id: ''}), null);
  assert.equal(fromLudoya({...RAW, name: '   '}), null);
  assert.equal(fromLudoya(null), null);
  assert.equal(fromLudoya({}), null);
});

test('a missing number stays null instead of being invented', () => {
  const sparse = {...RAW, yearPublished: null, minPlayerCount: null, maxPlayTimeMinutes: null};
  const entry = fromLudoya(sparse);

  assert.equal(entry?.yearPublished, null);
  assert.equal(entry?.minPlayers, null);
  assert.equal(entry?.maxMinutes, null);
});

test('the key of an entry is its slug, or its identifier when there is none', () => {
  assert.equal(keyOf({slug: '1-2-3-bitmax', externalId: 'x'}), '1-2-3-bitmax');
  assert.equal(keyOf({slug: null, externalId: 'x'}), 'x');
});

test('the module is frozen', () => {
  assert.equal(Object.isFrozen(CollectionEntry()), true);
});