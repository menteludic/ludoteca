import assert from 'node:assert/strict';
import test from 'node:test';

import {ImageSource} from '../../src/domain/image-source.js';
import {Utilities} from '../../src/domain/utilities.js';

/** The hosts the association trusts for the images of its collection. */
const HOSTS = ['api.ludoya.com', 'cdn.ludoya.com'];

/**
 * Builds the rules with the hosts of the test.
 *
 * @param {string[]} [allowedHosts] Hosts an image may come from.
 * @returns {import('../../src/domain/image-source.js').ImageSourceShape} The module.
 */
const sourceOf = (allowedHosts = HOSTS) => ImageSource({
  utilities: Utilities(),
  allowedHosts,
  parseUrl: (text) => new URL(text),
});

test('an address over https on a trusted host may be downloaded', () => {
  assert.equal(sourceOf().isAllowed('https://cdn.ludoya.com/games/1.jpg'), true);
});

test('an address on a host nobody trusts is refused', () => {
  assert.equal(sourceOf().isAllowed('https://elsewhere.example/games/1.jpg'), false);
});

test('plain http is refused even on a trusted host', () => {
  assert.equal(sourceOf().isAllowed('http://cdn.ludoya.com/games/1.jpg'), false);
});

test('an address carrying credentials is refused', () => {
  assert.equal(sourceOf().isAllowed('https://user:secret@cdn.ludoya.com/1.jpg'), false);
});

test('an address with a port of its own is refused', () => {
  assert.equal(sourceOf().isAllowed('https://cdn.ludoya.com:8443/1.jpg'), false);
});

test('what is not an address is refused without throwing', () => {
  const {isAllowed} = sourceOf();

  assert.equal(isAllowed('no soy una dirección'), false);
  assert.equal(isAllowed(''), false);
  assert.equal(isAllowed(null), false);
  assert.equal(isAllowed(undefined), false);
});

test('the extension is read from the type the server declared', () => {
  const {extensionOf} = sourceOf();

  assert.equal(extensionOf('image/jpeg'), '.jpg');
  assert.equal(extensionOf('image/png; charset=binary'), '.png');
  assert.equal(extensionOf('IMAGE/WEBP'), '.webp');
});

test('a type that is not an image has no extension', () => {
  const {extensionOf} = sourceOf();

  assert.equal(extensionOf('text/html'), null);
  assert.equal(extensionOf(''), null);
  assert.equal(extensionOf(undefined), null);
});

test('the file is named after the game, never after what the source served', () => {
  assert.equal(sourceOf().fileNameOf('b6f1c0de-1', '.jpg'), 'b6f1c0de-1.jpg');
});

test('a name that could walk out of the directory cannot become a file name', () => {
  const {fileNameOf} = sourceOf();

  assert.equal(fileNameOf('../../etc/passwd', '.jpg'), null);
  assert.equal(fileNameOf('sub/dir', '.jpg'), null);
  assert.equal(fileNameOf('a b', '.jpg'), null);
  assert.equal(fileNameOf('', '.jpg'), null);
  assert.equal(fileNameOf('ok', 'jpg'), null);
});

test('a game whose image is already stored is left alone', () => {
  assert.equal(sourceOf().actionFor({imageStatus: 'ok',
    imageUrl: 'https://cdn.ludoya.com/1.jpg'}), 'done');
});

test('a game whose image is waiting is downloaded', () => {
  assert.equal(sourceOf().actionFor({imageStatus: 'pending',
    imageUrl: 'https://cdn.ludoya.com/1.jpg'}), 'download');
});

test('a download that failed before is tried again', () => {
  assert.equal(sourceOf().actionFor({imageStatus: 'error',
    imageUrl: 'https://cdn.ludoya.com/1.jpg'}), 'download');
});

test('a game whose address is not allowed is skipped', () => {
  assert.equal(sourceOf().actionFor({imageStatus: 'pending',
    imageUrl: 'https://elsewhere.example/1.jpg'}), 'skip');
});

test('a game with no address of its own is skipped', () => {
  const {actionFor} = sourceOf();

  assert.equal(actionFor({imageStatus: 'none', imageUrl: null}), 'skip');
  assert.equal(actionFor({imageStatus: 'pending', imageUrl: null}), 'skip');
});

test('the state the catalogue records says how the download went', () => {
  const {stateAfter} = sourceOf();

  assert.equal(stateAfter({ok: true}), 'ok');
  assert.equal(stateAfter({ok: false}), 'error');
});

test('the module says what it needs when something does not arrive', () => {
  assert.throws(() => ImageSource({}), /needs the utilities/);
  assert.throws(() => ImageSource({utilities: Utilities(), parseUrl: (t) => new URL(t)}),
    /needs the hosts/);
  assert.throws(() => ImageSource({utilities: Utilities(), allowedHosts: []}),
    /needs the utilities/);
});
