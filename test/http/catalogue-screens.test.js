import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {LocalInstant} from '../../src/domain/local-instant.js';
import {CatalogueScreens} from '../../src/http/catalogue-screens.js';
import {JsDate} from '../../src/infra/time/js-date.js';
import {CataloguePage} from '../../src/web/catalogue-page.js';
import {Html} from '../../src/web/html.js';
import {LoginPage} from '../../src/web/login-page.js';
import {NotFoundPage} from '../../src/web/not-found-page.js';
import {PageTemplate} from '../../src/web/page-template.js';

const time = JsDate({Date, Intl});
const html = Html();
const {render} = PageTemplate({html});

/** The sentences the screens read. */
const messages = {
  problems: {titles: {}, details: {}},
  web: {
    login: {title: 'Entrar', heading: 'Entrar', lead: '', email: 'Correo', password: 'Clave',
      submit: 'Entrar', failed: 'No.', requiredNote: 'Con * son obligatorios.'},
    notFound: {title: 'No', heading: 'No', lead: '', back: 'Volver'},
    catalogue: {
      title: 'Ludoteca · Catálogo', heading: 'Catálogo', lead: 'Los juegos.',
      searchHeading: 'Buscar', searchLabel: 'Nombre', search: 'Buscar', listHeading: 'Juegos',
      count: '{count} juegos', none: 'Ningún juego coincide.', empty: 'Todavía no hay ninguno.',
      retired: 'Fuera del catálogo', onLoan: 'Prestado', expansion: 'Expansión',
      retire: 'Quitar del catálogo', reactivate: 'Devolver al catálogo',
      duplicate: 'Duplicar ejemplar', onLoanHint: 'Está prestado.', newHeading: 'Añadir a mano',
      name: 'Nombre', year: 'Año', minPlayers: 'Jugadores (mínimo)',
      maxPlayers: 'Jugadores (máximo)', minMinutes: 'Duración (mínimo, minutos)',
      maxMinutes: 'Duración (máximo, minutos)', isExpansion: 'Es una expansión',
      submit: 'Añadir el juego', export: 'Descargar (CSV)', backToEvents: 'Volver a los eventos',
      logout: 'Salir', refused: 'Revisa lo marcado.',
      requiredNote: 'Los campos con * son obligatorios.', optional: 'Opcional',
      summaryHeading: 'Revisa lo siguiente',
      errors: {REQUIRED: 'Este campo es obligatorio.'},
      hints: {name: 'Tal como se lo conoce.'},
      notices: {GAME_ON_LOAN: 'Ese juego está prestado.', NOT_FOUND: 'Ese juego ya no está.'},
    },
  },
};

const pages = {
  login: LoginPage({html, messages}),
  notFound: NotFoundPage({html, messages}),
  catalogue: CataloguePage({html, messages}),
};

/** One line of the list, as the use cases hand it out. */
const LINE = {id: 'g1', name: 'Catan', year: 1995, isExpansion: false, retired: false,
  onLoan: false};

/**
 * Builds the screens with doubles that remember what they were asked.
 *
 * @param {{roles?: string[], list?: object[], create?: object, duplicate?: object,
 *   setRetired?: object, exportCsv?: string}} [over] Answers of the doubles.
 * @returns {{screens: Object, seen: Object}} Handlers and what they did.
 */
const fixture = (over = {}) => {
  const seen = {created: [], duplicated: [], retired: []};
  const ok = {ok: true, value: true};

  const screens = CatalogueScreens({
    dependencies: Dependencies(),
    catalogue: {
      list: () => over.list ?? [LINE],
      create: (draft) => {
        seen.created.push(draft);

        return over.create ?? {ok: true, value: {id: 'g9'}};
      },
      duplicate: (id) => {
        seen.duplicated.push(id);

        return over.duplicate ?? {ok: true, value: {id: 'g9'}};
      },
      setRetired: (id, retired) => {
        seen.retired.push({id, retired});

        return over.setRetired ?? ok;
      },
      exportCsv: () => over.exportCsv ?? 'id,name\r\ng1,Catan\r\n',
    },
    auth: {session: ({token}) => (token === 'good'
      ? {ok: true, value: {userId: 'u1'}}
      : {ok: false, error: {code: 'UNAUTHENTICATED', params: {}}})},
    users: {rolesOf: () => over.roles ?? ['event_admin']},
    cookie: {read: (header) => (header?.includes('ludoteca_session=good') ? 'good' : null)},
    clock: {nowMs: () => time.toMs('2026-12-15T09:00:00.000Z'), toIso: time.toIso},
    template: {render},
    pages,
    localInstant: LocalInstant({time}),
  });

  return {screens, seen};
};

/**
 * Builds the context a handler receives.
 *
 * @param {{params?: Record<string, string>, query?: Record<string, string>,
 *   body?: Record<string, string>, cookie?: string}} [over] What the request carries.
 * @returns {*} The context, with the headers it was given.
 */
const contextOf = (over = {}) => {
  /** @type {Record<string, string>} */
  const sent = {};

  return {
    req: {
      header: (name) => (name === 'cookie' ? (over.cookie ?? 'ludoteca_session=good') : null),
      query: (name) => over.query?.[name],
      param: (name) => over.params?.[name] ?? null,
      parseBody: async () => over.body ?? {},
    },
    redirect: (path, code) => ({path, code}),
    html: (body, status) => ({body, status}),
    body: (text, status, headers) => ({text, status, headers}),
    header: (name, value) => {
      sent[name] = value;
    },
    sent,
  };
};

test('the catalogue is painted for an organizer', () => {
  const {screens} = fixture();

  const answer = screens.handleCatalogue(contextOf());

  assert.match(answer.body, /<h1>Catálogo<\/h1>/);
  assert.match(answer.body, /Catan/);
});

test('what the box asked reaches the list and stays in the box', () => {
  const {screens} = fixture();

  const answer = screens.handleCatalogue(contextOf({query: {q: 'cat'}}));

  assert.match(answer.body, /value="cat"/);
});

test('without a session the screen sends the browser to the way in', () => {
  const {screens} = fixture();

  assert.equal(screens.handleCatalogue(contextOf({cookie: ''})).path, '/login');
});

test('somebody who is not an organizer is sent to their own events', () => {
  const {screens} = fixture({roles: ['player']});

  assert.equal(screens.handleCatalogue(contextOf()).path, '/admin/events');
});

test('a game written by hand is written and the browser goes back to the list', async () => {
  const {screens, seen} = fixture();

  const answer = await screens.handleGameCreate(contextOf({body: {name: ' Catan ',
    year: '1995', minPlayers: '3'}}));

  assert.equal(answer.path, '/admin/catalogue');
  assert.equal(seen.created[0].name, 'Catan');
  assert.equal(seen.created[0].year, '1995');
  assert.equal(seen.created[0].isExpansion, 'off');
});

test('a game that is an expansion is written as one, and one that is not as not', async () => {
  const {screens, seen} = fixture();

  await screens.handleGameCreate(contextOf({body: {name: 'Catan', isExpansion: 'on'}}));

  assert.equal(seen.created[0].isExpansion, 'on');
});

test('a refusal paints the form with the fields the rules named', async () => {
  const {screens} = fixture({create: {ok: false, error: {code: 'VALIDATION',
    params: {field: 'name', fields: [{field: 'name', code: 'REQUIRED'}]}}}});

  const answer = await screens.handleGameCreate(contextOf({body: {name: ''}}));

  assert.match(answer.body, /id="resumen"/);
  assert.match(answer.body, /href="#name"/);
  assert.match(answer.body, /Este campo es obligatorio/);
});

test('a refusal with no field behind it is announced at the top', async () => {
  const {screens} = fixture({create: {ok: false, error: {code: 'SOMETHING_ELSE',
    params: {}}}});

  const answer = await screens.handleGameCreate(contextOf({body: {name: 'Catan'}}));

  assert.match(answer.body, /id="aviso"/);
  assert.match(answer.body, /Revisa lo marcado/);
});

test('a game is taken out of the catalogue, or put back', async () => {
  const {screens, seen} = fixture();

  const away = await screens.handleGameRetire(contextOf({params: {id: 'g1'},
    body: {retired: '1'}}));
  const back = await screens.handleGameRetire(contextOf({params: {id: 'g1'},
    body: {retired: '0'}}));

  assert.equal(away.path, '/admin/catalogue');
  assert.equal(back.path, '/admin/catalogue');
  assert.deepEqual(seen.retired[0], {id: 'g1', retired: true});
  assert.deepEqual(seen.retired[1], {id: 'g1', retired: false});
});

test('a game that is on loan is not taken out, and the screen says why', async () => {
  const {screens} = fixture({setRetired: {ok: false, error: {code: 'GAME_ON_LOAN',
    params: {}}}});

  const answer = await screens.handleGameRetire(contextOf({params: {id: 'g1'},
    body: {retired: '1'}}));

  assert.match(answer.body, /id="aviso"/);
  assert.match(answer.body, /Ese juego está prestado\./);
});

test('another copy is written, and a game that is not there is announced', () => {
  const {screens, seen} = fixture();

  assert.equal(screens.handleGameDuplicate(contextOf({params: {id: 'g1'}})).path,
    '/admin/catalogue');
  assert.equal(seen.duplicated[0], 'g1');

  const missing = fixture({duplicate: {ok: false, error: {code: 'NOT_FOUND', params: {}}}});

  assert.match(missing.screens.handleGameDuplicate(contextOf({params: {id: 'nope'}})).body,
    /Ese juego ya no está\./);
});

test('the whole catalogue leaves as a file somebody takes away', () => {
  const {screens} = fixture({exportCsv: 'id,name\r\ng1,Catan\r\n'});

  const answer = screens.handleCatalogueExport(contextOf());

  assert.equal(answer.text, 'id,name\r\ng1,Catan\r\n');
  assert.equal(answer.headers['content-type'], 'text/csv; charset=utf-8');
  assert.match(answer.headers['content-disposition'], /attachment; filename="catalogo\.csv"/);
});

test('every action asks for a session', async () => {
  const {screens} = fixture();
  const anonymous = (over) => contextOf({...over, cookie: ''});

  assert.equal(screens.handleCatalogue(anonymous()).path, '/login');
  assert.equal((await screens.handleGameCreate(anonymous())).path, '/login');
  assert.equal(screens.handleGameDuplicate(anonymous()).path, '/login');
  assert.equal((await screens.handleGameRetire(anonymous())).path, '/login');
  assert.equal(screens.handleCatalogueExport(anonymous()).path, '/login');
});

test('every action is refused to somebody who is not an organizer', async () => {
  const {screens} = fixture({roles: ['player']});
  const player = (over) => contextOf(over);

  assert.equal(screens.handleCatalogue(player()).path, '/admin/events');
  assert.equal((await screens.handleGameCreate(player())).path, '/admin/events');
  assert.equal(screens.handleGameDuplicate(player()).path, '/admin/events');
  assert.equal((await screens.handleGameRetire(player())).path, '/admin/events');
  assert.equal(screens.handleCatalogueExport(player()).path, '/admin/events');
});

test('the module says what it needs when a collaborator does not arrive', () => {
  assert.throws(() => CatalogueScreens({dependencies: Dependencies()}), /needs catalogue/);
  assert.throws(() => CatalogueScreens(), /needs dependencies/);
});
