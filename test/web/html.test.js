import assert from 'node:assert/strict';
import test from 'node:test';

import {Html} from '../../src/web/html.js';

const {h, toHtml} = Html();

test('a text that would break the document is written as text', () => {
  const written = toHtml(h('p', '<script>alert(1)</script>'));

  assert.equal(written.includes('<script>alert(1)</script>'), false);
  assert.match(written, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('an ampersand and quotes survive as the characters they are', () => {
  assert.match(toHtml(h('p', 'Tom & Jerry')), /Tom &amp; Jerry/);
  assert.match(toHtml(h('p', 'comillas "dobles"')), /comillas &quot;dobles&quot;/);
});

test('an attribute that came from the database is escaped too', () => {
  const written = toHtml(h('p', {attrs: {'data-name': 'a"b<c'}}, 'x'));

  assert.equal(written.includes('data-name="a"b<c"'), false);
  assert.match(written, /data-name="a&quot;b&lt;c"/);
});

test('the tree is built with classes and data attributes, like any screen', () => {
  const written = toHtml(h('p.state', {attrs: {'data-open': 'true'}}, 'Abierto'));

  assert.equal(written, '<p class="state" data-open="true">Abierto</p>');
});

test('the children of a node keep their order and their emptiness', () => {
  const written = toHtml(h('div', [h('h1', 'Uno'), null, h('p', 'Dos')]));

  assert.equal(written, '<div><h1>Uno</h1><p>Dos</p></div>');
});