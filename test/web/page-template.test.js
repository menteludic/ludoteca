import assert from 'node:assert/strict';
import test from 'node:test';

import {Html} from '../../src/web/html.js';
import {PageTemplate} from '../../src/web/page-template.js';

const html = Html();
const {render} = PageTemplate({html});

test('the page is a complete document in Spanish, ready for a phone', () => {
  const document = render({title: 'Feria', body: html.h('p', 'Hola')});

  assert.match(document, /^<!doctype html>/);
  assert.match(document, /<html lang="es">/);
  assert.match(document, /<meta charset="utf-8">/);
  assert.match(document, /<meta name="viewport" content="width=device-width/);
  assert.match(document, /<title>Feria<\/title>/);
  assert.match(document, /<p>Hola<\/p>/);
});

test('the sheet of styles lives in the template and travels in the document', () => {
  const document = render({title: 'x', body: html.h('p', 'x')});

  assert.match(document, /<style>/);
  assert.match(document, /font-family: system-ui/);
  assert.match(document, /prefers-color-scheme: dark/);
  assert.equal((document.match(/<style>/g) ?? []).length, 1);
});

test('the sheet arrives as CSS, not as escaped text', () => {
  const document = render({title: 'x', body: ''});
  const sheet = document.slice(document.indexOf('<style>'), document.indexOf('</style>'));

  assert.equal(sheet.includes('&quot;'), false);
  assert.equal(sheet.includes('&lt;'), false);
  assert.match(sheet, /\[data-open=true\]/);
});

test('the template does not know what a body is about', () => {
  const document = render({title: 'x', body: html.h('table', html.h('tr', html.h('td', '1')))});

  assert.match(document, /<table><tr><td>1<\/td><\/tr><\/table>/);
});

test('a title with characters of markup is written as text', () => {
  const document = render({title: '<b>x</b>', body: ''});

  assert.match(document, /<title>&lt;b&gt;x&lt;\/b&gt;<\/title>/);
});

test('the template says what it needs when the builder does not arrive', () => {
  assert.throws(() => PageTemplate(/** @type {any} */ ({})), /needs the html helpers/);
});