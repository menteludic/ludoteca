import assert from 'node:assert/strict';
import test from 'node:test';

import {Html} from '../../src/web/html.js';

const {h, page} = Html();

test('a text that would break the document is written as text', () => {
  const document = page({title: 'x', body: h('p', '<script>alert(1)</script>')});

  assert.equal(document.includes('<script>alert(1)</script>'), false);
  assert.match(document, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('an ampersand and quotes survive as the characters they are', () => {
  const document = page({title: 'Tom & Jerry', body: h('p', 'comillas "dobles"')});

  assert.match(document, /<title>Tom &amp; Jerry<\/title>/);
  assert.match(document, /comillas &quot;dobles&quot;/);
});

test('an attribute that came from the database is escaped too', () => {
  const document = page({title: 'x', body: h('p', {attrs: {'data-name': 'a"b<c'}}, 'x')});

  assert.equal(document.includes('data-name="a"b<c"'), false);
  assert.match(document, /data-name="a&quot;b&lt;c"/);
});

test('the page is a complete document in Spanish, ready for a phone', () => {
  const document = page({title: 'Feria', body: h('p', 'Hola'), styles: 'body{margin:0}'});

  assert.match(document, /^<!doctype html>/);
  assert.match(document, /<html lang="es">/);
  assert.match(document, /<meta charset="utf-8">/);
  assert.match(document, /<meta name="viewport" content="width=device-width/);
  assert.match(document, /<title>Feria<\/title>/);
  assert.match(document, /<style>body\{margin:0\}<\/style>/);
  assert.match(document, /<p>Hola<\/p>/);
});

test('a page without styles does not carry an empty style element', () => {
  assert.equal(page({title: 'x', body: ''}).includes('<style>'), false);
});

test('the tree is built with classes and data attributes, like any screen', () => {
  const document = page({title: 'x', body: h('p.state', {attrs: {'data-open': 'true'}}, 'Abierto')});

  assert.match(document, /<p class="state" data-open="true">Abierto<\/p>/);
});