import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {LocalInstant} from '../../src/domain/local-instant.js';
import {EventScreens} from '../../src/http/event-screens.js';
import {JsDate} from '../../src/infra/time/js-date.js';
import {AdminForm} from '../../src/web/admin-form.js';
import {EventAdminPage} from '../../src/web/event-admin-page.js';
import {Html} from '../../src/web/html.js';
import {LoginPage} from '../../src/web/login-page.js';
import {NotFoundPage} from '../../src/web/not-found-page.js';
import {PageTemplate} from '../../src/web/page-template.js';

const time = JsDate({Date, Intl});
const html = Html();
const {render} = PageTemplate({html});

/** The sentences the screen reads. */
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

const pages = {
  login: LoginPage({html, messages}),
  notFound: NotFoundPage({html, messages}),
  eventAdmin: EventAdminPage({html, messages, form: AdminForm({html, messages})}),
};

/** The event the use cases answer with. */
const VIEW = {
  id: 'e1', name: 'Feria', state: 'open', closedByHand: false,
  description: 'Una tarde', instructions: 'Trae el carné', privacyPolicy: 'Solo el DNI',
  startsAt: '2026-12-19T10:00:00.000Z', endsAt: '2026-12-19T21:00:00.000Z',
  timezone: 'Europe/Madrid', allowLocal: true, allowGoogle: false, allowFacebook: false,
  requestTtlMinutes: 15, panelLoansLimit: 5, panelRankingLimit: 5,
  slots: [{id: 's1', startsAt: '2026-12-19T10:00:00.000Z', endsAt: '2026-12-19T14:00:00.000Z'}],
};

/**
 * Builds the screens with doubles that remember what they were asked.
 *
 * @param {{roles?: string[], adminView?: object, update?: object, addSlot?: object,
 *   removeSlot?: object, close?: object, reopen?: object}} [over] Answers of the doubles.
 * @returns {{screens: Object, seen: Object}} Handlers and what they did.
 */
const fixture = (over = {}) => {
  const seen = {updated: [], slots: [], removed: [], closed: [], reopened: []};
  const ok = {ok: true, value: true};

  const screens = EventScreens({
    dependencies: Dependencies(),
    events: {
      adminView: () => over.adminView ?? {ok: true, value: VIEW},
      update: (id, draft) => {
        seen.updated.push({id, draft});

        return over.update ?? ok;
      },
      addSlot: (id, slot) => {
        seen.slots.push({id, slot});

        return over.addSlot ?? {ok: true, value: {id: 's2'}};
      },
      removeSlot: (id, slotId) => {
        seen.removed.push({id, slotId});

        return over.removeSlot ?? ok;
      },
      close: (id, at) => {
        seen.closed.push({id, at});

        return over.close ?? {ok: true, value: {until: '2026-12-19T14:00:00.000Z'}};
      },
      reopen: (id) => {
        seen.reopened.push(id);

        return over.reopen ?? ok;
      },
    },
    auth: {session: ({token}) => (token === 'good'
      ? {ok: true, value: {userId: 'u1'}}
      : {ok: false, error: {code: 'UNAUTHENTICATED', params: {}}})},
    users: {rolesOf: () => over.roles ?? ['event_admin']},
    cookie: {read: (header) => (header?.includes('ludoteca_session=good') ? 'good' : null)},
    clock: {nowMs: () => time.toMs('2026-12-19T11:00:00.000Z'), toIso: time.toIso},
    template: {render},
    localInstant: LocalInstant({time}),
    pages,
    timeText: (iso, zone) => `${zone} ${iso}`,
  });

  return {screens, seen};
};

/**
 * Builds the context a handler receives.
 *
 * @param {{params?: Record<string, string>, body?: Record<string, string>,
 *   cookie?: string}} [over] What the request carries.
 * @returns {*} The context.
 */
const contextOf = (over = {}) => ({
  req: {
    header: (name) => (name === 'cookie' ? (over.cookie ?? 'ludoteca_session=good') : null),
    param: (name) => over.params?.[name] ?? null,
    parseBody: async () => over.body ?? {},
  },
  redirect: (path, code) => ({path, code}),
  html: (body, status) => ({body, status}),
});

test('the screen of an event is painted for an organizer', () => {
  const {screens} = fixture();

  const answer = screens.handleAdminEvent(contextOf({params: {id: 'e1'}}));

  assert.match(answer.body, /<h1>Feria<\/h1>/);
  assert.match(answer.body, /Editar el evento/);
});

test('an event that is not there sends the browser back to the list', () => {
  const {screens} = fixture({adminView: {ok: false, error: {code: 'NOT_FOUND', params: {}}}});

  const answer = screens.handleAdminEvent(contextOf({params: {id: 'e1'}}));

  assert.equal(answer.path, '/admin/events');
});

test('without a session the screen sends the browser to the way in', () => {
  const {screens} = fixture();

  const answer = screens.handleAdminEvent(contextOf({params: {id: 'e1'}, cookie: ''}));

  assert.equal(answer.path, '/login');
});

test('a player who is not an organizer is sent to their own events', () => {
  const {screens} = fixture({roles: ['player']});

  const answer = screens.handleAdminEvent(contextOf({params: {id: 'e1'}}));

  assert.equal(answer.path, '/admin/events');
});

test('the settings are written with the wall clock read in the zone of the event', async () => {
  const {screens, seen} = fixture();

  const answer = await screens.handleAdminUpdate(contextOf({params: {id: 'e1'}, body: {
    name: 'Feria', description: 'Una tarde', instructions: 'Trae el carné',
    privacyPolicy: 'Solo el DNI', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
    timezone: 'Europe/Madrid', requestTtlMinutes: '15', panelLoansLimit: '5',
    panelRankingLimit: '5', allowLocal: 'on',
  }}));

  assert.equal(answer.path, '/admin/events/e1');
  assert.equal(seen.updated[0].id, 'e1');
  assert.equal(seen.updated[0].draft.startsAt, '2026-12-19T08:00:00.000Z');
  assert.equal(seen.updated[0].draft.allowLocal, true);
});

test('a refused setting paints the form with the fields the rules named', async () => {
  const {screens} = fixture({update: {ok: false, error: {code: 'VALIDATION',
    params: {field: 'name', fields: [{field: 'name', code: 'REQUIRED'}]}}}});

  const answer = await screens.handleAdminUpdate(contextOf({params: {id: 'e1'}, body: {
    name: '', timezone: 'Europe/Madrid',
  }}));

  assert.match(answer.body, /Este campo es obligatorio/);
  assert.match(answer.body, /href="#name"/);
});

test('editing an event that is not there sends the browser back to the list', async () => {
  const {screens} = fixture({update: {ok: false, error: {code: 'NOT_FOUND', params: {}}}});

  const answer = await screens.handleAdminUpdate(contextOf({params: {id: 'e1'}, body: {}}));

  assert.equal(answer.path, '/admin/events');
});

test('a window is added with its ends read in the zone of the event', async () => {
  const {screens, seen} = fixture();

  const answer = await screens.handleAdminAddSlot(contextOf({params: {id: 'e1'}, body: {
    startsAt: '2026-12-19T15:00', endsAt: '2026-12-19T18:00',
  }}));

  assert.equal(answer.path, '/admin/events/e1');
  assert.deepEqual(seen.slots[0].slot, {
    startsAt: '2026-12-19T14:00:00.000Z', endsAt: '2026-12-19T17:00:00.000Z',
  });
});

test('a window that does not fit paints the screen with its reason', async () => {
  const {screens} = fixture({addSlot: {ok: false, error: {code: 'VALIDATION',
    params: {field: 'slotOutside'}}}});

  const answer = await screens.handleAdminAddSlot(contextOf({params: {id: 'e1'}, body: {
    startsAt: '2026-12-19T22:00', endsAt: '2026-12-19T23:00',
  }}));

  assert.match(answer.body, /id="slot-error"/);
  assert.match(answer.body, /La franja no encaja/);
  assert.match(answer.body, /value="2026-12-19T22:00"/);
});

test('a window of an event that is not there sends the browser back to the list', async () => {
  const {screens} = fixture({adminView: {ok: false, error: {code: 'NOT_FOUND', params: {}}}});

  const answer = await screens.handleAdminAddSlot(contextOf({params: {id: 'e1'}, body: {}}));

  assert.equal(answer.path, '/admin/events');
});

test('a window is removed and the browser goes back to the screen', () => {
  const {screens, seen} = fixture();

  const answer = screens.handleAdminRemoveSlot(contextOf({params: {id: 'e1', slotId: 's1'}}));

  assert.equal(answer.path, '/admin/events/e1');
  assert.deepEqual(seen.removed[0], {id: 'e1', slotId: 's1'});
});

test('removing a window that is not there announces it on the screen', () => {
  const {screens} = fixture({removeSlot: {ok: false, error: {code: 'NOT_FOUND', params: {}}}});

  const answer = screens.handleAdminRemoveSlot(contextOf({params: {id: 'e1', slotId: 'nope'}}));

  assert.match(answer.body, /No hay ninguna franja en curso|role="alert"/);
});

test('an event with nothing in course says so when it is closed', () => {
  const {screens} = fixture({close: {ok: false, error: {code: 'EVENT_CLOSED', params: {}}}});

  const answer = screens.handleAdminClose(contextOf({params: {id: 'e1'}}));

  assert.match(answer.body, /No hay ninguna franja en curso/);
});

test('closing and reopening end on the screen of the event', () => {
  const {screens, seen} = fixture();

  assert.equal(screens.handleAdminClose(contextOf({params: {id: 'e1'}})).path, '/admin/events/e1');
  assert.equal(screens.handleAdminReopen(contextOf({params: {id: 'e1'}})).path,
    '/admin/events/e1');
  assert.equal(seen.closed[0].at, '2026-12-19T11:00:00.000Z');
  assert.equal(seen.reopened[0], 'e1');
});

test('a window for an event that vanished sends the browser back to the list', async () => {
  const {screens} = fixture({addSlot: {ok: false, error: {code: 'NOT_FOUND', params: {}}}});

  const answer = await screens.handleAdminAddSlot(contextOf({params: {id: 'e1'}, body: {
    startsAt: '2026-12-19T15:00', endsAt: '2026-12-19T18:00',
  }}));

  assert.equal(answer.path, '/admin/events');
});

test('a window with an end that cannot be read reaches the rules as nothing', async () => {
  const {screens, seen} = fixture();

  await screens.handleAdminAddSlot(contextOf({params: {id: 'e1'}, body: {
    startsAt: 'ayer', endsAt: '2026-12-19T18:00',
  }}));

  assert.deepEqual(seen.slots[0].slot,
    {startsAt: '', endsAt: '2026-12-19T17:00:00.000Z'});
});

test('a form without a zone falls back to the zone of the association', async () => {
  const {screens, seen} = fixture();

  await screens.handleAdminUpdate(contextOf({params: {id: 'e1'}, body: {
    name: 'Feria', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
  }}));

  assert.equal(seen.updated[0].draft.timezone, 'Europe/Madrid');
});

test('every action of the event asks for a session', async () => {
  const {screens} = fixture();
  const anonymous = () => contextOf({params: {id: 'e1'}, cookie: ''});

  assert.equal(screens.handleAdminEvent(anonymous()).path, '/login');
  assert.equal((await screens.handleAdminUpdate(anonymous())).path, '/login');
  assert.equal((await screens.handleAdminAddSlot(anonymous())).path, '/login');
  assert.equal(screens.handleAdminRemoveSlot(anonymous()).path, '/login');
  assert.equal(screens.handleAdminClose(anonymous()).path, '/login');
  assert.equal(screens.handleAdminReopen(anonymous()).path, '/login');
});

test('every action of the event is refused to somebody who is not an organizer', async () => {
  const {screens} = fixture({roles: ['player']});
  const player = () => contextOf({params: {id: 'e1'}});

  assert.equal(screens.handleAdminEvent(player()).path, '/admin/events');
  assert.equal((await screens.handleAdminUpdate(player())).path, '/admin/events');
  assert.equal((await screens.handleAdminAddSlot(player())).path, '/admin/events');
  assert.equal(screens.handleAdminRemoveSlot(player()).path, '/admin/events');
  assert.equal(screens.handleAdminClose(player()).path, '/admin/events');
  assert.equal(screens.handleAdminReopen(player()).path, '/admin/events');
});

test('the module says what it needs when a collaborator does not arrive', () => {
  assert.throws(() => EventScreens({dependencies: Dependencies()}), /needs events/);
});
