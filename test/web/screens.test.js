import assert from 'node:assert/strict';
import test from 'node:test';

import {AdminPage} from '../../src/web/admin-page.js';
import {Html} from '../../src/web/html.js';
import {LoginPage} from '../../src/web/login-page.js';
import {NotFoundPage} from '../../src/web/not-found-page.js';
import {PageTemplate} from '../../src/web/page-template.js';

const html = Html();
const {render} = PageTemplate({html});

/** Sentences long enough to see them painted. */
const messages = {
  web: {
    login: {title: 'Entrar', heading: 'Entrar', lead: 'Solo para quien organiza.',
      email: 'Correo', password: 'Contraseña', submit: 'Entrar', failed: 'No coinciden.'},
    admin: {title: 'Eventos', heading: 'Eventos', lead: 'Los próximos.',
      none: 'Todavía no hay ninguno.', listHeading: 'Ya creados', open: 'Abierto ahora',
      closed: 'Cerrado', newHeading: 'Nuevo evento', name: 'Nombre',
      description: 'Descripción', instructions: 'Qué hacer', privacy: 'Datos',
      starts: 'Empieza', ends: 'Termina', timezone: 'Zona', ttl: 'Minutos',
      panel: 'Préstamos', ranking: 'Puestos', allowLocal: 'Cuenta local',
      allowGoogle: 'Google', allowFacebook: 'Facebook', slotHeading: 'Primera franja',
      slotStarts: 'Abre', slotEnds: 'Cierra', submit: 'Crear', logout: 'Salir',
      refused: 'Revisa lo marcado.'},
    notFound: {title: 'No encontrado', heading: 'Esa página no existe',
      lead: 'Puede que esté mal escrita.', back: 'Ir a la principal'},
  },
};

const documentOf = (page, view) => render({title: page.title(view), body: page.body(view)});

test('the way in is a form posted, never a password in the address', () => {
  const page = LoginPage({html, messages});
  const document = documentOf(page, {email: '', failed: false});

  assert.match(document, /<form method="post" action="\/login">/);
  assert.match(document, /name="email"/);
  assert.match(document, /type="password"/);
  assert.equal(document.includes('name="password" type="text"'), false);
});

test('a failed attempt keeps the address and says what happened', () => {
  const page = LoginPage({html, messages});
  const document = documentOf(page, {email: 'ana@example.org', failed: true});

  assert.match(document, /value="ana@example.org"/);
  assert.match(document, /No coinciden/);
  assert.match(document, /role="alert"/);
});

test('the administration shows the list of events with their state', () => {
  const page = AdminPage({html, messages});
  const document = documentOf(page, {
    events: [{id: 'e1', name: 'Feria', state: 'open', startsText: '19 dic', endsText: '21 dic'}],
    draft: page.emptyDraft,
    errors: {},
  });

  assert.match(document, /href="\/events\/e1"/);
  assert.match(document, /Abierto ahora/);
  assert.match(document, /19 dic/);
});

test('an administration with no events says so instead of showing an empty list', () => {
  const page = AdminPage({html, messages});
  const document = documentOf(page, {events: [], draft: page.emptyDraft, errors: {}});

  assert.match(document, /Todavía no hay ninguno/);
});

test('the form carries one field per thing the event needs', () => {
  const page = AdminPage({html, messages});
  const document = documentOf(page, {events: [], draft: page.emptyDraft, errors: {}});

  for (const name of ['name', 'description', 'instructions', 'privacyPolicy', 'startsAt',
    'endsAt', 'timezone', 'requestTtlMinutes', 'panelLoansLimit', 'panelRankingLimit',
    'allowLocal', 'allowGoogle', 'allowFacebook', 'slotStart', 'slotEnd']) {
    assert.match(document, new RegExp(`name="${name}"`), name);
  }
});

test('the times of the form are local, so the browser asks no zone', () => {
  const page = AdminPage({html, messages});
  const document = documentOf(page, {events: [], draft: page.emptyDraft, errors: {}});

  assert.equal((document.match(/type="datetime-local"/g) ?? []).length, 4);
});

test('a refused field is painted next to its input, with the sentence', () => {
  const page = AdminPage({html, messages});
  const document = documentOf(page, {
    events: [],
    draft: {...page.emptyDraft, name: ''},
    errors: {name: 'Hay un dato que no vale.'},
  });

  assert.match(document, /Hay un dato que no vale/);
  assert.match(document, /Revisa lo marcado/);
});

test('what was typed survives a refusal', () => {
  const page = AdminPage({html, messages});
  const document = documentOf(page, {
    events: [],
    draft: {...page.emptyDraft, name: 'Feria del juego', startsAt: '2026-12-19T09:00'},
    errors: {endsAt: 'Hay un dato que no vale.'},
  });

  assert.match(document, /value="Feria del juego"/);
  assert.match(document, /value="2026-12-19T09:00"/);
});

test('the missing page says nothing about what exists behind the door', () => {
  const page = NotFoundPage({html, messages});
  const document = documentOf(page, undefined);

  assert.match(document, /Esa página no existe/);
  assert.equal(document.includes('/events/'), false);
  assert.equal(document.includes('evento'), false);
});

test('a screen whose catalogue lost its sentences still paints, empty', () => {
  const bare = {web: {login: {}, admin: {}, notFound: {}}};

  const login = LoginPage({html, messages: bare});
  const admin = AdminPage({html, messages: bare});
  const missing = NotFoundPage({html, messages: bare});

  assert.equal(login.title(), '');
  assert.match(documentOf(login, {email: '', failed: true}), /<form method="post" action="\/login">/);
  assert.match(documentOf(admin, {events: [], draft: admin.emptyDraft, errors: {}}),
    /<form method="post" action="\/admin\/events">/);
  assert.equal(missing.title(), '');
  assert.match(documentOf(missing, undefined), /<h1><\/h1>/);
});
