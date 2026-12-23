import assert from 'node:assert/strict';
import {Hono} from 'hono';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

import {Events as EventsUse} from '../../src/app/events.js';
import {Dependencies} from '../../src/domain/dependencies.js';
import {EventConfig} from '../../src/domain/event-config.js';
import {EventSlots} from '../../src/domain/event-slots.js';
import {EventState} from '../../src/domain/event-state.js';
import {Problems} from '../../src/domain/problems.js';
import {Result} from '../../src/domain/result.js';
import {EventRoutes} from '../../src/http/event-routes.js';
import {Problem} from '../../src/http/problem.js';
import {EventPage} from '../../src/web/event-page.js';
import {Html} from '../../src/web/html.js';
import {PageTemplate} from '../../src/web/page-template.js';
import {Database} from '../../src/infra/sqlite/database.js';
import {Events as EventsTable} from '../../src/infra/sqlite/events.js';
import {Migrations} from '../../src/infra/sqlite/migrations.js';
import {Users} from '../../src/infra/sqlite/users.js';
import {JsDate} from '../../src/infra/time/js-date.js';

const dependencies = Dependencies();
const time = JsDate({Date, Intl});
const problems = Problems();

/** Sentences the catalogue has to carry; only the code matters here. */
const messages = {problems: {details: {}, titles: {}}};

/** The instant every request is answered at, so the tests do not drift. */
const NOW = '2026-12-19T11:00:00.000Z';

/** A valid draft, as the administration form sends it. */
const DRAFT = {
  name: 'Feria del juego 2026',
  description: 'Una tarde de juegos',
  instructions: 'Trae tu carné',
  privacyPolicy: 'Solo usamos tu DNI para prestar',
  startsAt: '2026-12-19T10:00:00.000Z',
  endsAt: '2026-12-19T21:00:00.000Z',
  timezone: 'Europe/Madrid',
  allowLocal: true,
  allowGoogle: false,
  allowFacebook: false,
  requestTtlMinutes: 15,
  panelLoansLimit: 5,
  panelRankingLimit: 5,
};

/**
 * Builds the application with the event routes over a real database.
 *
 * The session is a double: who is asking is not what these routes decide, and
 * the one that does decide it is tested where it lives.
 *
 * @param {string[]} [roles] Roles of the account that signs in.
 * @param {string} [at] Instant every request is answered at.
 * @returns {{app: Hono, close: () => void}} Fixture.
 */
const fixture = (roles = ['event_admin'], at = NOW) => {
  const path = join(mkdtempSync(join(tmpdir(), 'ludoteca-event-routes-')), 'db.sqlite');
  const database = Database({path});
  Migrations({database, clock: () => NOW}).apply();

  const users = Users({dependencies, database, newId: () => 'user-1'});
  users.create({
    email: 'ana@example.org', passwordHash: 'x', firstName: 'Ana', createdAt: NOW,
  });
  roles.forEach((role) => database.prepare(
    'INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)').run('user-1', role));

  const app = new Hono();
  const clock = () => time.toIso(time.toMs(at));

  EventRoutes({
    dependencies,
    events: EventsUse({
      dependencies,
      events: EventsTable({dependencies, database, newId: (() => {
        let drawn = 0;

        return () => `id-${++drawn}`;
      })()}),
      config: EventConfig({time}),
      slots: EventSlots({time}),
      state: EventState({time}),
      result: Result(),
      clock,
    }),
    users,
    auth: {
      session: ({token}) => (token === 'good'
        ? {ok: true, value: {userId: 'user-1'}}
        : {ok: false, error: {code: 'UNAUTHENTICATED', params: {}}}),
    },
    cookie: {read: (header) => (header?.includes('ludoteca_session=good') ? 'good' : null)},
    clock: {nowMs: () => time.toMs(at), toIso: time.toIso},
    problem: Problem({problems, titles: messages.problems.titles}),
    messages: {...messages, web: {
      event: {
        open: 'Abierto ahora', closed: 'Cerrado', nextSlot: 'Próxima franja',
        noSlot: 'No hay franjas.', instructions: 'Qué hacer', privacy: 'Tus datos',
        title: 'Ludoteca · {name}', when: 'Del {from} al {to}',
        closedNote: 'Vuelve pronto.',
      },
      common: {skipToContent: 'Saltar'},
    }},
    template: PageTemplate({html: Html()}),
    page: EventPage({html: Html(), messages: {web: {
      event: {
        open: 'Abierto ahora', closed: 'Cerrado', nextSlot: 'Próxima franja',
        noSlot: 'No hay franjas.', instructions: 'Qué hacer', privacy: 'Tus datos',
        title: 'Ludoteca · {name}', when: 'Del {from} al {to}',
        closedNote: 'Vuelve pronto.',
      },
      common: {skipToContent: 'Saltar'},
    }}}),
    timeText: (iso) => iso,
  }).mount(app);

  return {app, close: () => database.close()};
};

/** Sends one request as the signed-in organizer. */
const asAdmin = (app, path, init = {}) => app.request(path, {
  ...init,
  headers: {cookie: 'ludoteca_session=good', 'content-type': 'application/json'},
});

test('creating an event answers 201 with its identifier', async () => {
  const {app, close} = fixture();

  const response = await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});

  assert.equal(response.status, 201);
  assert.equal((await response.json()).event.id, 'id-1');
  close();
});

test('a draft without a name is refused with the field in the header', async () => {
  const {app, close} = fixture();

  const response = await asAdmin(app, '/events', {
    method: 'POST', body: JSON.stringify({...DRAFT, name: ' '}),
  });

  assert.equal(response.status, 400);
  assert.equal(response.headers.get('x-request-code'), 'VALIDATION');
  assert.equal(response.headers.get('x-request-field'), 'name');
  close();
});

test('a body that is not the shape is refused before the rules are asked', async () => {
  const {app, close} = fixture();

  const response = await asAdmin(app, '/events', {
    method: 'POST', body: JSON.stringify({name: 'Solo el nombre'}),
  });

  assert.equal(response.status, 400);
  assert.equal(response.headers.get('x-request-field'), 'description');
  close();
});

test('without a session the administration answers 401', async () => {
  const {app, close} = fixture();

  const response = await app.request('/events');

  assert.equal(response.status, 401);
  assert.equal(response.headers.get('x-request-code'), 'UNAUTHENTICATED');
  close();
});

test('a player who is not an organizer answers 403', async () => {
  const {app, close} = fixture(['player']);

  const response = await asAdmin(app, '/events');

  assert.equal(response.status, 403);
  assert.equal(response.headers.get('x-request-code'), 'FORBIDDEN');
  close();
});

test('the list comes back with the events the organizer created', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});

  const response = await asAdmin(app, '/events');
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.events.length, 1);
  assert.equal(body.events[0].name, 'Feria del juego 2026');
  assert.equal(body.events[0].slots, 0);
  close();
});

test('a slot is added, listed on its event and removed', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});

  const added = await asAdmin(app, '/events/id-1/slots', {
    method: 'POST',
    body: JSON.stringify({startsAt: '2026-12-19T10:00:00.000Z',
      endsAt: '2026-12-19T14:00:00.000Z'}),
  });
  assert.equal(added.status, 201);

  const event = await (await asAdmin(app, '/events/id-1')).json();
  assert.equal(event.event.name, 'Feria del juego 2026');
  assert.equal(event.event.nextSlot.startsAt, '2026-12-19T10:00:00.000Z');

  const removed = await asAdmin(app, `/events/id-1/slots/${(await added.json()).slot.id}`,
    {method: 'DELETE'});
  assert.equal(removed.status, 200);
  close();
});

test('a slot that overlaps another is refused with the reason as the field', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});
  const slot = {startsAt: '2026-12-19T10:00:00.000Z', endsAt: '2026-12-19T14:00:00.000Z'};
  await asAdmin(app, '/events/id-1/slots', {method: 'POST', body: JSON.stringify(slot)});

  const response = await asAdmin(app, '/events/id-1/slots', {
    method: 'POST',
    body: JSON.stringify({startsAt: '2026-12-19T13:00:00.000Z',
      endsAt: '2026-12-19T16:00:00.000Z'}),
  });

  assert.equal(response.status, 400);
  assert.equal(response.headers.get('x-request-field'), 'slotOverlap');
  close();
});

test('the event closes until the end of the slot in course and reopens', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});
  await asAdmin(app, '/events/id-1/slots', {
    method: 'POST',
    body: JSON.stringify({startsAt: '2026-12-19T10:00:00.000Z',
      endsAt: '2026-12-19T14:00:00.000Z'}),
  });

  const closed = await asAdmin(app, '/events/id-1/close', {method: 'POST'});
  assert.equal(closed.status, 200);
  assert.equal((await closed.json()).closedUntil, '2026-12-19T14:00:00.000Z');

  const view = await (await app.request('/events/id-1')).json();
  assert.equal(view.event.state, 'closed');

  const reopened = await asAdmin(app, '/events/id-1/reopen', {method: 'POST'});
  assert.equal(reopened.status, 200);
  close();
});

test('the public page answers without a session (RF-307)', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});
  await asAdmin(app, '/events/id-1/slots', {
    method: 'POST',
    body: JSON.stringify({startsAt: '2026-12-19T10:00:00.000Z',
      endsAt: '2026-12-19T14:00:00.000Z'}),
  });

  const response = await app.request('/events/id-1');
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.event.state, 'open');
  assert.equal('panelLoansLimit' in body.event, false);
  close();
});

test('the public page of an event that is not there answers 404', async () => {
  const {app, close} = fixture();

  const response = await app.request('/events/no-such');

  assert.equal(response.status, 404);
  close();
});

test('the open event is asked at an instant the clock gives', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});
  await asAdmin(app, '/events/id-1/slots', {
    method: 'POST',
    body: JSON.stringify({startsAt: '2026-12-19T10:00:00.000Z',
      endsAt: '2026-12-19T14:00:00.000Z'}),
  });

  const response = await asAdmin(app, '/events/open');
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.open.name, 'Feria del juego 2026');
  assert.equal(body.needsAttention, false);
  close();
});

test('outside the slots the list says the event is closed', async () => {
  const {app, close} = fixture(['event_admin'], '2026-12-20T11:00:00.000Z');
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});

  const body = await (await asAdmin(app, '/events')).json();

  assert.equal(body.events[0].state, 'closed');
  close();
});

test('removing a slot that is not on the event answers 404', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});

  const response = await asAdmin(app, '/events/id-1/slots/no-such', {method: 'DELETE'});

  assert.equal(response.status, 404);
  close();
});

test('a slot without its end is refused naming the field the schema missed', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});

  const response = await asAdmin(app, '/events/id-1/slots', {
    method: 'POST', body: JSON.stringify({startsAt: '2026-12-19T10:00:00.000Z'}),
  });

  assert.equal(response.status, 400);
  assert.equal(response.headers.get('x-request-field'), 'endsAt');
  close();
});

test('every administration route answers 401 without a session', async () => {
  const {app, close} = fixture();
  const routes = [
    ['GET', '/events'], ['POST', '/events'], ['GET', '/events/open'],
    ['PATCH', '/events/id-1'], ['POST', '/events/id-1/slots'],
    ['DELETE', '/events/id-1/slots/slot-1'], ['POST', '/events/id-1/close'],
    ['POST', '/events/id-1/reopen'],
  ];

  for (const [method, path] of routes) {
    const response = await app.request(path, {method});

    assert.equal(response.status, 401, `${method} ${path}`);
  }

  close();
});

test('a browser asking for the page gets HTML, not JSON (RF-307)', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});
  await asAdmin(app, '/events/id-1/slots', {
    method: 'POST',
    body: JSON.stringify({startsAt: '2026-12-19T10:00:00.000Z',
      endsAt: '2026-12-19T14:00:00.000Z'}),
  });

  const response = await app.request('/events/id-1', {headers: {accept: 'text/html'}});
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /text\/html/);
  assert.match(html, /<!doctype html>/);
  assert.match(html, /Feria del juego 2026/);
  assert.match(html, /Abierto ahora/);
  close();
});

test('the same address without a browser still answers the data', async () => {
  const {app, close} = fixture();
  await asAdmin(app, '/events', {method: 'POST', body: JSON.stringify(DRAFT)});

  const response = await app.request('/events/id-1', {headers: {accept: 'application/json'}});

  assert.match(response.headers.get('content-type') ?? '', /application\/json/);
  close();
});
