import assert from 'node:assert/strict';
import test from 'node:test';

import {AdminForm} from '../../src/web/admin-form.js';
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
      email: 'Correo', password: 'Contraseña', submit: 'Entrar', failed: 'No coinciden.',
      requiredNote: 'Los campos con * son obligatorios.'},
    admin: {title: 'Eventos', heading: 'Eventos', lead: 'Los próximos.',
      none: 'Todavía no hay ninguno.', listHeading: 'Ya creados', open: 'Abierto ahora',
      closed: 'Cerrado', newHeading: 'Nuevo evento', name: 'Nombre',
      description: 'Descripción', instructions: 'Qué hacer', privacy: 'Datos',
      starts: 'Empieza', ends: 'Termina', timezone: 'Zona', ttl: 'Minutos',
      panel: 'Préstamos', ranking: 'Puestos', allowLocal: 'Cuenta local',
      allowGoogle: 'Google', allowFacebook: 'Facebook', slotHeading: 'Primera franja',
      slotStarts: 'Abre', slotEnds: 'Cierra', submit: 'Crear', logout: 'Salir',
      refused: 'Revisa lo marcado.', requiredNote: 'Los campos con * son obligatorios.',
      optional: 'Opcional', summaryHeading: 'Revisa lo siguiente',
      accessHeading: 'Formas de acceso', zones: ['Europe/Madrid', 'UTC'],
      errors: {REQUIRED: 'Este campo es obligatorio.',
        ENDS_BEFORE_START: 'Tiene que ser posterior al inicio.',
        NO_ACCESS: 'Deja al menos una forma de acceso.',
        OUT_OF_RANGE: 'Tiene que estar entre {min} y {max}.'},
      hints: {name: 'Aparece en la página pública.',
        requestTtlMinutes: 'Entre 1 y 120 minutos.'}},
    notFound: {title: 'No encontrado', heading: 'Esa página no existe',
      lead: 'Puede que esté mal escrita.', back: 'Ir a la principal'},
  },
};

const documentOf = (page, view) => render({title: page.title(view), body: page.body(view)});

/** A view of the administration with nothing wrong, unless told otherwise. */
const adminViewOf = (page, over = {}) => ({events: [], draft: page.emptyDraft, errors: [],
  refused: false, ...over});

test('the way in is a form posted, never a password in the address', () => {
  const page = LoginPage({html, messages});
  const document = documentOf(page, {email: '', failed: false});

  assert.match(document, /<form method="post" action="\/login">/);
  assert.match(document, /name="email"/);
  assert.match(document, /type="password"/);
  assert.equal(document.includes('name="password" type="text"'), false);
  assert.match(document, /Los campos con \* son obligatorios/);
});

test('a failed attempt keeps the address and says what happened', () => {
  const page = LoginPage({html, messages});
  const document = documentOf(page, {email: 'ana@example.org', failed: true});

  assert.match(document, /value="ana@example.org"/);
  assert.match(document, /No coinciden/);
  assert.match(document, /role="alert"/);
});

test('the administration shows the list of events with their state', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page, {
    events: [{id: 'e1', name: 'Feria', state: 'open', startsText: '19 dic', endsText: '21 dic'}],
  }));

  assert.match(document, /href="\/events\/e1"/);
  assert.match(document, /Abierto ahora/);
  assert.match(document, /19 dic/);
});

test('an administration with no events says so instead of showing an empty list', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page));

  assert.match(document, /Todavía no hay ninguno/);
});

test('the form carries one field per thing the event needs', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page));

  for (const name of ['name', 'description', 'instructions', 'privacyPolicy', 'startsAt',
    'endsAt', 'timezone', 'requestTtlMinutes', 'panelLoansLimit', 'panelRankingLimit',
    'allowLocal', 'allowGoogle', 'allowFacebook', 'slotStart', 'slotEnd']) {
    assert.match(document, new RegExp(`name="${name}"`), name);
  }
});

test('the times of the form are local, so the browser asks no zone', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page));

  assert.equal((document.match(/type="datetime-local"/g) ?? []).length, 4);
});

test('the form says which fields are required and what each one expects', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page));

  assert.match(document, /Los campos con \* son obligatorios/);
  assert.match(document, /required="required"/);
  assert.match(document, /id="requestTtlMinutes"[^>]*min="1"[^>]*max="120"/);
  assert.match(document, /Aparece en la página pública/);
  assert.match(document, /Opcional/);
});

test('a refusal is listed in the summary and painted next to its field', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page, {
    errors: [
      {field: 'name', code: 'REQUIRED'},
      {field: 'requestTtlMinutes', code: 'OUT_OF_RANGE', params: {min: 1, max: 120}},
    ],
    refused: true,
  }));

  assert.match(document, /Revisa lo siguiente/);
  assert.match(document, /href="#name"/);
  assert.match(document, /Nombre: Este campo es obligatorio/);
  assert.match(document, /Tiene que estar entre 1 y 120/);
  assert.match(document, /aria-invalid="true"/);
  assert.match(document, /id="name-error"/);
  assert.match(document, /aria-describedby="[^"]*name-error/);
});

test('what was typed survives a refusal', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page, {
    draft: {...page.emptyDraft, name: 'Feria del juego', startsAt: '2026-12-19T09:00'},
    errors: [{field: 'endsAt', code: 'ENDS_BEFORE_START'}],
    refused: true,
  }));

  assert.match(document, /value="Feria del juego"/);
  assert.match(document, /value="2026-12-19T09:00"/);
  assert.match(document, /Tiene que ser posterior al inicio/);
});

test('a refusal on the group of accesses is painted under its legend', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page, {
    errors: [{field: 'access', code: 'NO_ACCESS'}],
    refused: true,
  }));

  assert.match(document, /id="access-error"/);
  assert.match(document, /aria-describedby="access-error"/);
});

test('the form and the page say what they need when a piece does not arrive', () => {
  assert.throws(() => AdminForm(/** @type {any} */ ({})), /needs the html helpers/);
  assert.throws(() => AdminPage(/** @type {any} */ ({})), /needs the html helpers/);
});

test('a draft that arrived empty still paints every field', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page, {draft: {}}));

  for (const name of ['name', 'description', 'instructions', 'privacyPolicy', 'startsAt',
    'endsAt', 'timezone', 'requestTtlMinutes', 'panelLoansLimit', 'panelRankingLimit',
    'slotStart', 'slotEnd']) {
    assert.match(document, new RegExp(`name="${name}"`), name);
  }
});

test('the boxes of accesses read what the form sent', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page, {
    draft: {...page.emptyDraft, allowLocal: 'off', allowGoogle: 'on', allowFacebook: 'on'},
  }));

  assert.match(document, /id="allowGoogle"[^>]*checked/);
  assert.match(document, /id="allowFacebook"[^>]*checked/);
  assert.equal(document.includes('id="allowLocal" checked'), false);
});

test('the group of accesses shows its help when the catalogue carries one', () => {
  const withHints = {web: {...messages.web, admin: {...messages.web.admin,
    hints: {...messages.web.admin.hints, access: 'Deja al menos una encendida.'}}}};
  const page = AdminPage({html, messages: withHints,
    form: AdminForm({html, messages: withHints})});
  const document = documentOf(page, adminViewOf(page));

  assert.match(document, /Deja al menos una encendida/);
});

test('a field the form does not know, and a code without a sentence, still paint', () => {
  const page = AdminPage({html, messages, form: AdminForm({html, messages})});
  const document = documentOf(page, adminViewOf(page, {
    errors: [{field: 'unknownField', code: 'SOMETHING_NEW'}],
    refused: true,
  }));

  assert.match(document, /Revisa lo siguiente/);
  assert.match(document, /href="#unknownField"/);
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
  const admin = AdminPage({html, messages: bare, form: AdminForm({html, messages: bare})});
  const missing = NotFoundPage({html, messages: bare});

  assert.equal(login.title(), '');
  assert.match(documentOf(login, {email: '', failed: true}), /<form method="post" action="\/login">/);
  assert.match(documentOf(admin, adminViewOf(admin)),
    /<form method="post" action="\/admin\/events">/);
  assert.equal(missing.title(), '');
  assert.match(documentOf(missing, undefined), /<h1><\/h1>/);
});
