import assert from 'node:assert/strict';
import test from 'node:test';

import {AdminForm} from '../../src/web/admin-form.js';
import {EventAdminPage} from '../../src/web/event-admin-page.js';
import {Html} from '../../src/web/html.js';
import {PageTemplate} from '../../src/web/page-template.js';

const html = Html();
const {render} = PageTemplate({html});

/** Sentences long enough to see them painted. */
const messages = {web: {admin: {
  title: 'Eventos', heading: 'Eventos', name: 'Nombre', description: 'Descripción',
  instructions: 'Qué hacer', privacy: 'Datos', starts: 'Empieza', ends: 'Termina',
  timezone: 'Zona', ttl: 'Minutos', panel: 'Préstamos', ranking: 'Puestos',
  allowLocal: 'Cuenta local', allowGoogle: 'Google', allowFacebook: 'Facebook',
  accessHeading: 'Formas de acceso', requiredNote: 'Los campos con * son obligatorios.',
  optional: 'Opcional', summaryHeading: 'Revisa lo siguiente', refused: 'Revisa lo marcado.',
  newHeading: 'Nuevo evento', submit: 'Crear', editHeading: 'Editar el evento',
  save: 'Guardar los cambios', slotsHeading: 'Franjas', noSlots: 'Todavía no hay franjas.',
  slotWhen: 'Del {from} al {to}', removeSlot: 'Quitar', addSlot: 'Añadir la franja',
  openHeading: 'Abrir o cerrar', closeNow: 'Cerrar ahora', closeHint: 'Cierra hasta el final.',
  reopenNow: 'Reabrir', reopenHint: 'Está cerrado a mano.', backToList: 'Volver a los eventos',
  publicPage: 'Ver la página pública', eventTitle: 'Ludoteca · {name}',
  open: 'Abierto ahora', closed: 'Cerrado', when: 'Del {from} al {to}',
  zones: ['Europe/Madrid'],
  errors: {REQUIRED: 'Este campo es obligatorio.', slotOutside: 'La franja no encaja.'},
  notices: {EVENT_CLOSED: 'No hay ninguna franja en curso.'},
  hints: {name: 'Aparece en la página pública.'},
}}};

const page = EventAdminPage({html, messages, form: AdminForm({html, messages})});

/** A draft as the form writes it. */
const draftOf = (over = {}) => ({
  name: 'Feria', description: 'Una tarde', instructions: 'Trae el carné',
  privacyPolicy: 'Solo el DNI', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
  timezone: 'Europe/Madrid', requestTtlMinutes: '15', panelLoansLimit: '5',
  panelRankingLimit: '5', allowLocal: 'on', allowGoogle: 'off', allowFacebook: 'off',
  slotStart: '', slotEnd: '', ...over,
});

/** A view of the screen with nothing wrong, unless told otherwise. */
const viewOf = (over = {}) => ({
  id: 'e1', name: 'Feria', state: 'open', startsText: '19 dic 11:00', endsText: '19 dic 21:00',
  draft: draftOf(), errors: [], refused: false,
  slots: [{id: 's1', startsText: '19 dic 11:00', endsText: '19 dic 14:00'}],
  slotDraft: {startsAt: '', endsAt: ''}, slotError: null, notice: null, closedByHand: false,
  ...over,
});

const documentOf = (view) => render({title: page.title(view), body: page.body(view)});

test('the screen names the event in the tab and on the page', () => {
  const document = documentOf(viewOf());

  assert.match(document, /<title>Ludoteca · Feria<\/title>/);
  assert.match(document, /<h1>Feria<\/h1>/);
  assert.match(document, /Abierto ahora/);
});

test('the settings are edited with the form pointed at this event', () => {
  const document = documentOf(viewOf());

  assert.match(document, /<form method="post" action="\/admin\/events\/e1">/);
  assert.match(document, /Editar el evento/);
  assert.match(document, /Guardar los cambios/);
  assert.match(document, /value="Feria"/);
});

test('each window is listed with the form that removes it', () => {
  const document = documentOf(viewOf());

  assert.match(document, /Del 19 dic 11:00 al 19 dic 14:00/);
  assert.match(document, /<form method="post" action="\/admin\/events\/e1\/slots\/s1">/);
  assert.match(document, /Quitar/);
});

test('an event with no windows says so instead of showing an empty list', () => {
  const document = documentOf(viewOf({slots: []}));

  assert.match(document, /Todavía no hay franjas/);
});

test('a window is added with the two ends, and a refusal is painted', () => {
  const document = documentOf(viewOf({
    slotDraft: {startsAt: '2026-12-19T22:00', endsAt: '2026-12-19T23:00'},
    slotError: {field: 'slot', code: 'slotOutside'},
  }));

  assert.match(document, /<form method="post" action="\/admin\/events\/e1\/slots">/);
  assert.match(document, /value="2026-12-19T22:00"/);
  assert.match(document, /id="slot-error"/);
  assert.match(document, /La franja no encaja/);
});

test('an event that is open offers to close it, and one closed by hand to reopen it', () => {
  const open = documentOf(viewOf());
  const closed = documentOf(viewOf({closedByHand: true, state: 'closed'}));

  assert.match(open, /<form method="post" action="\/admin\/events\/e1\/close">/);
  assert.match(open, /Cerrar ahora/);
  assert.equal(open.includes('action="/admin/events/e1/reopen"'), false);
  assert.match(closed, /<form method="post" action="\/admin\/events\/e1\/reopen">/);
  assert.match(closed, /Reabrir/);
  assert.equal(closed.includes('action="/admin/events/e1/close"'), false);
});

test('an outcome that is not a field is announced at the top', () => {
  const document = documentOf(viewOf({notice: 'EVENT_CLOSED'}));

  assert.match(document, /No hay ninguna franja en curso/);
  assert.match(document, /role="alert"/);
});

test('the screen links to the public page and back to the list', () => {
  const document = documentOf(viewOf());

  assert.match(document, /href="\/events\/e1"/);
  assert.match(document, /href="\/admin\/events"/);
});

test('the screen says what it needs when a piece does not arrive', () => {
  assert.throws(() => EventAdminPage(/** @type {any} */ ({})), /needs the html helpers/);
});
