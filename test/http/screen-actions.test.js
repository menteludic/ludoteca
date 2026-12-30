import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {LocalInstant} from '../../src/domain/local-instant.js';
import {ScreenActions} from '../../src/http/screen-actions.js';
import {JsDate} from '../../src/infra/time/js-date.js';
import {AdminForm} from '../../src/web/admin-form.js';
import {AdminPage} from '../../src/web/admin-page.js';
import {Html} from '../../src/web/html.js';
import {LoginPage} from '../../src/web/login-page.js';
import {NotFoundPage} from '../../src/web/not-found-page.js';
import {PageTemplate} from '../../src/web/page-template.js';

const time = JsDate({Date, Intl});
const html = Html();

/** The sentences the screens read. */
const messages = {
  problems: {details: {
    VALIDATION: 'Hay un dato que no vale.',
    INVALID_CREDENTIALS: 'El correo o la contraseña no coinciden.',
    NOT_FOUND: 'Esa dirección no existe.',
  }},
  web: {
    login: {title: 'Entrar', heading: 'Entrar', lead: 'Solo para quien organiza.',
      email: 'Correo', password: 'Contraseña', submit: 'Entrar',
      failed: 'El correo o la contraseña no coinciden.'},
    admin: {title: 'Eventos', heading: 'Eventos', lead: 'Los próximos eventos.',
      none: 'Todavía no hay ningún evento.', listHeading: 'Ya creados',
      open: 'Abierto ahora', closed: 'Cerrado', newHeading: 'Nuevo evento',
      name: 'Nombre', description: 'Descripción', instructions: 'Qué tiene que hacer',
      privacy: 'Datos', starts: 'Empieza', ends: 'Termina', timezone: 'Zona',
      ttl: 'Minutos', panel: 'Préstamos', ranking: 'Puestos',
      allowLocal: 'Cuenta local', allowGoogle: 'Google', allowFacebook: 'Facebook',
      slotHeading: 'Primera franja', slotStarts: 'Abre', slotEnds: 'Cierra',
      submit: 'Crear el evento', logout: 'Salir', refused: 'Revisa lo marcado.',
      requiredNote: 'Los campos con * son obligatorios.', optional: 'Opcional',
      summaryHeading: 'Revisa lo siguiente', accessHeading: 'Formas de acceso',
      zones: ['Europe/Madrid'],
      errors: {REQUIRED: 'Este campo es obligatorio.'},
      hints: {name: 'Aparece en la página pública.'}},
    notFound: {title: 'No encontrado', heading: 'Esa página no existe', lead: 'Puede que esté mal.',
      back: 'Ir a la principal'},
  },
};

const pages = {
  login: LoginPage({html, messages}),
  admin: AdminPage({html, messages, form: AdminForm({html, messages})}),
  notFound: NotFoundPage({html, messages}),
};

/**
 * Builds the screens with doubles that remember what they were asked.
 *
 * @param {{roles?: string[], login?: object, create?: object, session?: object}} [over]
 *   Answers of the doubles.
 * @returns {{actions: Object, seen: {created: object[], cookies: string[],
 *   slots: object[]}}} Handlers and what they did.
 */
const fixture = (over = {}) => {
  const seen = {created: [], cookies: [], slots: []};
  const store = [{id: 'e0', name: 'Anterior', state: 'closed', startsAt: '2026-12-01T09:00:00.000Z',
    endsAt: '2026-12-01T20:00:00.000Z', timezone: 'Europe/Madrid'}];

  const actions = ScreenActions({
    dependencies: Dependencies(),
    events: {
      list: () => store,
      stateAt: () => ({open: null, contenders: 0, needsAttention: false}),
      create: (draft, createdBy) => {
        seen.created.push({draft, createdBy});

        return over.create ?? {ok: true, value: {id: 'e1'}};
      },
      addSlot: (id, slot) => {
        seen.slots.push({id, slot});

        return {ok: true, value: {id: 's1'}};
      },
    },
    auth: {
      login: () => (over.login ?? {
        ok: true, value: {userId: 'u1', token: 'tok-1', maxAgeSeconds: 604_800},
      }),
      logout: async () => ({ok: true, value: true}),
      session: (input) => (over.session ?? (input.token === 'tok-1'
        ? {ok: true, value: {userId: 'u1'}}
        : {ok: false, error: {code: 'UNAUTHENTICATED', params: {}}})),
    },
    users: {rolesOf: () => over.roles ?? ['app_admin']},
    cookie: {read: (header) => (header?.includes('tok-1') === true ? 'tok-1' : null)},
    sessionCookie: {
      build: ({token, maxAgeSeconds}) => {
        seen.cookies.push(`${token}/${maxAgeSeconds}`);

        return `ludoteca_session=${token}; Max-Age=${maxAgeSeconds}`;
      },
      clear: () => 'ludoteca_session=; Max-Age=0',
    },
    clock: time,
    template: PageTemplate({html}),
    pages,
    localInstant: LocalInstant({time}),
    messages,
    timeText: (iso) => iso,
  });

  return {actions, seen};
};

test('somebody outside is sent to the way in', () => {
  const {actions} = fixture();
  const answer = actions.handleAdminList(/** @type {any} */ ({
    req: {header: () => null},
    redirect: (path, code) => ({path, code}),
  }));

  assert.equal(answer.path, '/login');
});

test('somebody already inside sees the list and the form', async () => {
  const {actions} = fixture();
  const responses = [];

  const c = /** @type {any} */ ({
    req: {header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null)},
    html: (body, status) => {
      responses.push({body, status});

      return {body, status};
    },
  });

  actions.handleAdminList(c);

  assert.equal(responses[0].status, 200);
  assert.match(responses[0].body, /Anterior/);
  assert.match(responses[0].body, /Nuevo evento/);
});

test('the way in paints the form, empty', () => {
  const {actions} = fixture();
  let painted = '';

  actions.handleLoginForm(/** @type {any} */ ({
    req: {header: () => null, query: () => undefined},
    html: (body) => {
      painted = body;

      return body;
    },
  }));

  assert.match(painted, /<form method="post" action="\/login">/);
  assert.match(painted, /type="password"/);
});

test('a session that matches opens the cookie and sends the browser to the events', async () => {
  const {actions, seen} = fixture();
  const headers = {};

  const answer = await actions.handleLoginSubmit(/** @type {any} */ ({
    req: {parseBody: async () => ({email: 'ana@example.org', password: 'una frase larga'})},
    header: (name, value) => {
      headers[name] = value;
    },
    redirect: (path, code) => ({path, code}),
  }));

  assert.equal(answer.path, '/admin/events');
  assert.equal(answer.code, 303);
  assert.match(headers['Set-Cookie'], /tok-1/);
  assert.deepEqual(seen.cookies, ['tok-1/604800']);
});

test('credentials that do not match paint the form again, saying so', async () => {
  const {actions} = fixture({login: {ok: false, error: {code: 'INVALID_CREDENTIALS'}}});
  let painted = '';

  await actions.handleLoginSubmit(/** @type {any} */ ({
    req: {parseBody: async () => ({email: 'ana@example.org', password: 'mal'})},
    html: (body) => {
      painted = body;

      return body;
    },
  }));

  assert.match(painted, /no coinciden/);
  assert.match(painted, /value="ana@example.org"/);
});

test('the form becomes the draft, with the times read in the zone of the event', async () => {
  const {actions, seen} = fixture();

  const answer = await actions.handleAdminCreate(/** @type {any} */ ({
    req: {
      header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null),
      parseBody: async () => ({
        name: 'Feria', description: 'Una tarde', instructions: 'Trae el carné',
        privacyPolicy: 'Solo el DNI', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
        timezone: 'Europe/Madrid', requestTtlMinutes: '15', panelLoansLimit: '5',
        panelRankingLimit: '5', allowLocal: 'on',
        slotStart: '2026-12-19T10:00', slotEnd: '2026-12-19T14:00',
      }),
    },
    redirect: (path, code) => ({path, code}),
  }));

  assert.equal(answer.path, '/admin/events/e1');
  assert.equal(seen.created[0].draft.startsAt, '2026-12-19T08:00:00.000Z');
  assert.equal(seen.created[0].draft.allowLocal, true);
  assert.equal(seen.created[0].createdBy, 'u1');
  assert.deepEqual(seen.slots[0].slot, {
    startsAt: '2026-12-19T09:00:00.000Z', endsAt: '2026-12-19T13:00:00.000Z',
  });
});

test('an event created without a first window is written without a window', async () => {
  const {actions, seen} = fixture();

  const answer = await actions.handleAdminCreate(/** @type {any} */ ({
    req: {
      header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null),
      parseBody: async () => ({
        name: 'Feria', description: 'Una tarde', instructions: 'Trae el carné',
        privacyPolicy: 'Solo el DNI', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
        timezone: 'Europe/Madrid', requestTtlMinutes: '15', panelLoansLimit: '5',
        panelRankingLimit: '5', allowLocal: 'on',
      }),
    },
    redirect: (path, code) => ({path, code}),
  }));

  assert.equal(answer.path, '/admin/events/e1');
  assert.equal(seen.slots.length, 0);
});

test('a refusal from the rules paints the form with the sentence next to its field', async () => {
  const {actions} = fixture({
    create: {ok: false, error: {code: 'VALIDATION',
      params: {field: 'name', fields: [{field: 'name', code: 'REQUIRED'}]}}},
  });
  let painted = '';

  await actions.handleAdminCreate(/** @type {any} */ ({
    req: {
      header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null),
      parseBody: async () => ({name: '', description: 'Una tarde', instructions: 'x',
        privacyPolicy: 'y', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
        timezone: 'Europe/Madrid', requestTtlMinutes: '15', panelLoansLimit: '5',
        panelRankingLimit: '5', allowLocal: 'on'}),
    },
    html: (body) => {
      painted = body;

      return body;
    },
  }));

  assert.match(painted, /Este campo es obligatorio/);
  assert.match(painted, /href="#name"/);
  assert.match(painted, /role="alert"/);
});

test('without both ends of the window, no window is written', async () => {
  const {actions, seen} = fixture();

  await actions.handleAdminCreate(/** @type {any} */ ({
    req: {
      header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null),
      parseBody: async () => ({name: 'Feria', description: 'd', instructions: 'i',
        privacyPolicy: 'p', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
        timezone: 'Europe/Madrid', requestTtlMinutes: '15', panelLoansLimit: '5',
        panelRankingLimit: '5', allowLocal: 'on', slotStart: '2026-12-19T10:00'}),
    },
    redirect: (path) => ({path}),
  }));

  assert.equal(seen.slots.length, 0);
});

test('leaving closes the cookie and returns to the way in', async () => {
  const {actions} = fixture();
  const headers = {};

  const answer = await actions.handleLogout(/** @type {any} */ ({
    req: {header: () => 'ludoteca_session=tok-1'},
    header: (name, value) => {
      headers[name] = value;
    },
    redirect: (path) => ({path}),
  }));

  assert.equal(answer.path, '/login');
  assert.match(headers['Set-Cookie'], /Max-Age=0/);
});

test('a session that is no longer there is asked to come in again', () => {
  const {actions} = fixture({session: {ok: false, error: {code: 'UNAUTHENTICATED'}}});

  const answer = actions.handleAdminList(/** @type {any} */ ({
    req: {header: () => 'ludoteca_session=vieja'},
    redirect: (path) => ({path}),
  }));

  assert.equal(answer.path, '/login');
});

test('somebody with the wrong role does not see the administration', () => {
  const {actions} = fixture({roles: ['player']});
  let sent = '';

  const answer = actions.handleAdminList(/** @type {any} */ ({
    req: {header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null)},
    redirect: (path) => {
      sent = path;

      return {path};
    },
  }));

  assert.equal(sent, '/admin/events');
  assert.equal(answer.path, '/admin/events');
});

test('the module says what it needs when a collaborator does not arrive', () => {
  assert.throws(() => ScreenActions(/** @type {any} */ ({dependencies: Dependencies()})),
    /needs events/);
});

test('somebody already inside who asks for the way in is sent to their events', () => {
  const {actions} = fixture();
  let sent = '';

  const answer = actions.handleLoginForm(/** @type {any} */ ({
    req: {header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null)},
    redirect: (path) => {
      sent = path;

      return {path};
    },
  }));

  assert.equal(sent, '/admin/events');
  assert.equal(answer.path, '/admin/events');
});

test('a form posted without a session writes nothing and asks to come in', async () => {
  const {actions, seen} = fixture();

  const answer = await actions.handleAdminCreate(/** @type {any} */ ({
    req: {header: () => null, parseBody: async () => ({name: 'Feria'})},
    redirect: (path) => ({path}),
  }));

  assert.equal(answer.path, '/login');
  assert.equal(seen.created.length, 0);
});

test('the windows of the form are read in the zone the form names', async () => {
  const {actions, seen} = fixture();

  await actions.handleAdminCreate(/** @type {any} */ ({
    req: {
      header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null),
      parseBody: async () => ({name: 'Feria', description: 'd', instructions: 'i',
        privacyPolicy: 'p', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
        timezone: 'UTC', requestTtlMinutes: '15', panelLoansLimit: '5',
        panelRankingLimit: '5', allowLocal: 'on',
        slotStart: '2026-12-19T10:00', slotEnd: '2026-12-19T14:00'}),
    },
    redirect: (path) => ({path}),
  }));

  assert.equal(seen.created[0].draft.startsAt, '2026-12-19T09:00:00.000Z');
  assert.equal(seen.slots[0].slot.startsAt, '2026-12-19T10:00:00.000Z');
});

test('an empty zone in the form falls back to the zone of the association', async () => {
  const {actions, seen} = fixture();

  await actions.handleAdminCreate(/** @type {any} */ ({
    req: {
      header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null),
      parseBody: async () => ({name: 'Feria', description: 'd', instructions: 'i',
        privacyPolicy: 'p', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
        timezone: '', requestTtlMinutes: '15', panelLoansLimit: '5',
        panelRankingLimit: '5', allowLocal: 'on'}),
    },
    redirect: (path) => ({path}),
  }));

  assert.equal(seen.created[0].draft.timezone, 'Europe/Madrid');
  assert.equal(seen.created[0].draft.startsAt, '2026-12-19T08:00:00.000Z');
});

test('leaving without a session still closes the cookie and returns', async () => {
  const {actions} = fixture();
  const headers = {};

  const answer = await actions.handleLogout(/** @type {any} */ ({
    req: {header: () => null},
    header: (name, value) => {
      headers[name] = value;
    },
    redirect: (path) => ({path}),
  }));

  assert.equal(answer.path, '/login');
  assert.match(headers['Set-Cookie'], /Max-Age=0/);
});

test('a refusal that names no field is painted without pointing at one', async () => {
  const {actions} = fixture({
    create: {ok: false, error: {code: 'VALIDATION', params: {}}},
  });
  let painted = '';

  await actions.handleAdminCreate(/** @type {any} */ ({
    req: {
      header: (name) => (name === 'cookie' ? 'ludoteca_session=tok-1' : null),
      parseBody: async () => ({name: 'Feria', description: 'd', instructions: 'i',
        privacyPolicy: 'p', startsAt: '2026-12-19T09:00', endsAt: '2026-12-19T21:00',
        timezone: 'Europe/Madrid', requestTtlMinutes: '15', panelLoansLimit: '5',
        panelRankingLimit: '5', allowLocal: 'on'}),
    },
    html: (body) => {
      painted = body;

      return body;
    },
  }));

  assert.match(painted, /Revisa lo marcado/);
});
