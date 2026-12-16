import assert from 'node:assert/strict';
import test from 'node:test';

import {EventPage} from '../../src/web/event-page.js';
import {Html} from '../../src/web/html.js';
import {PageTemplate} from '../../src/web/page-template.js';

/** The sentences of the catalogue the page paints. */
const messages = {
  web: {
    event: {
      open: 'Abierto ahora',
      closed: 'Cerrado',
      nextSlot: 'Próxima franja',
      noSlot: 'Todavía no hay franjas publicadas.',
      instructions: 'Qué tienes que hacer',
      privacy: 'Tus datos',
      title: 'Ludoteca · {name}',
      when: 'Del {from} al {to}',
      closedNote: 'El evento vuelve a abrirse en la próxima franja.',
    },
    common: {skipToContent: 'Saltar al contenido'},
  },
};

const html = Html();
const page = EventPage({html, messages});
const {render: wrap} = PageTemplate({html});

/** The document the browser receives: body and title through the template. */
const render = (view) => wrap({title: page.title(view), body: page.body(view)});

/** What the public view hands to the page. */
const viewOf = (over) => ({
  id: 'e1',
  name: 'Feria del juego',
  description: 'Una tarde de juegos de mesa',
  instructions: 'Trae tu carné de la asociación',
  privacyPolicy: 'Usamos tu DNI solo para prestarte el juego',
  startsAt: '2026-12-19T10:00:00.000Z',
  endsAt: '2026-12-19T21:00:00.000Z',
  timezone: 'Europe/Madrid',
  state: 'open',
  nextSlot: {
    id: 's1',
    startsAt: '2026-12-19T10:00:00.000Z',
    endsAt: '2026-12-19T14:00:00.000Z',
    startsText: '19 dic, 11:00',
    endsText: '19 dic, 15:00',
  },
  ...over,
});

test('the page carries the name, the description and the state', () => {
  const html = render(viewOf({}));

  assert.match(html, /Feria del juego/);
  assert.match(html, /Una tarde de juegos de mesa/);
  assert.match(html, /Abierto ahora/);
});

test('the state is written for a person, not as a code', () => {
  assert.match(render(viewOf({state: 'open'})), /Abierto ahora/);
  assert.match(render(viewOf({state: 'closed'})), /Cerrado/);
});

test('the next slot comes formatted by the caller, in the zone of the event', () => {
  const html = render(viewOf({}));

  assert.match(html, /19 dic, 11:00/);
  assert.match(html, /19 dic, 15:00/);
});

test('an event without slots says so instead of showing an empty box', () => {
  const html = render(viewOf({nextSlot: null}));

  assert.match(html, /Todavía no hay franjas publicadas/);
});

test('a closed event says when it comes back', () => {
  const html = render(viewOf({state: 'closed'}));

  assert.match(html, /vuelve a abrirse/);
});

test('the instructions and the privacy policy are on the page', () => {
  const html = render(viewOf({}));

  assert.match(html, /Trae tu carné de la asociación/);
  assert.match(html, /Usamos tu DNI solo para prestarte el juego/);
});

test('a name with characters of markup is painted as text, not as markup', () => {
  const html = render(viewOf({name: '<script>alert(1)</script>', description: 'a & b'}));

  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /a &amp; b/);
});

test('the page does not carry what only the organizer sees', () => {
  const html = render(viewOf({panelLoansLimit: 5, requestTtlMinutes: 15, createdBy: 'u1'}));

  assert.equal(html.includes('panelLoansLimit'), false);
  assert.equal(html.includes('requestTtlMinutes'), false);
});

test('the page has one heading and a link to skip to the content (WCAG)', () => {
  const html = render(viewOf({}));

  assert.equal((html.match(/<h1/g) ?? []).length, 1);
  assert.match(html, /Saltar al contenido/);
});

test('the page works without a single line of JavaScript', () => {
  const html = render(viewOf({}));

  assert.equal(html.includes('<script'), false);
});

test('a section without text is not painted at all', () => {
  const html = render(viewOf({instructions: '', privacyPolicy: ''}));

  assert.equal(html.includes('Qué tienes que hacer'), false);
  assert.equal(html.includes('Tus datos'), false);
});

test('a page whose catalogue has lost a sentence still renders', () => {
  const bare = EventPage({
    html: Html(),
    messages: {web: {event: {}, common: {skipToContent: 'Saltar'}}},
  });

  const written = wrap({title: bare.title(viewOf({})), body: bare.body(viewOf({}))});

  assert.match(written, /<h1>Feria del juego<\/h1>/);
  assert.match(written, /data-open="true"/);
});

test('a closed event with no slot still says both things', () => {
  const html = render(viewOf({state: 'closed', nextSlot: null}));

  assert.match(html, /Cerrado/);
  assert.match(html, /Todavía no hay franjas publicadas/);
  assert.match(html, /vuelve a abrirse/);
});

test('the module refuses to be built without its texts', () => {
  assert.throws(() => EventPage(/** @type {any} */ ({})), /needs the html helpers/);
});

test('the body is nodes, not a document: the template owns the shell', () => {
  const written = html.toHtml(html.h('div', page.body(viewOf({}))));

  assert.equal(written.includes('<html'), false);
  assert.equal(written.includes('<!doctype'), false);
  assert.match(written, /<main id="contenido">/);
});

test('the title of the tab comes from the event, through the catalogue', () => {
  assert.equal(page.title(viewOf({name: 'Feria del juego'})), 'Ludoteca · Feria del juego');
});

test('the sheet of styles is written by the template, once, for any body', () => {
  const document = wrap({title: 'x', body: html.h('p', 'Hola')});

  assert.match(document, /<style>/);
  assert.equal((document.match(/<style>/g) ?? []).length, 1);
});
