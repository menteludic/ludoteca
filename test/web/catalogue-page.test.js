import assert from 'node:assert/strict';
import test from 'node:test';

import {CataloguePage} from '../../src/web/catalogue-page.js';
import {Html} from '../../src/web/html.js';
import {PageTemplate} from '../../src/web/page-template.js';

const html = Html();
const {render} = PageTemplate({html});

/** Sentences long enough to see them painted. */
const messages = {web: {catalogue: {
  title: 'Ludoteca · Catálogo', heading: 'Catálogo', lead: 'Los juegos de la asociación.',
  searchHeading: 'Buscar en el catálogo', searchLabel: 'Nombre del juego', search: 'Buscar',
  listHeading: 'Juegos', count: '{count} juegos', none: 'Ningún juego coincide.',
  empty: 'Todavía no hay ningún juego.', retired: 'Fuera del catálogo', onLoan: 'Prestado',
  expansion: 'Expansión', retire: 'Quitar del catálogo', reactivate: 'Devolver al catálogo',
  duplicate: 'Duplicar ejemplar', onLoanHint: 'Está prestado: devuélvelo antes.',
  newHeading: 'Añadir un juego a mano', name: 'Nombre', year: 'Año',
  minPlayers: 'Jugadores (mínimo)', maxPlayers: 'Jugadores (máximo)',
  minMinutes: 'Duración (mínimo, minutos)', maxMinutes: 'Duración (máximo, minutos)',
  isExpansion: 'Es una expansión', submit: 'Añadir el juego',
  export: 'Descargar el catálogo (CSV)', backToEvents: 'Volver a los eventos', logout: 'Salir',
  refused: 'Revisa lo marcado.', requiredNote: 'Los campos con * son obligatorios.',
  optional: 'Opcional', summaryHeading: 'Revisa lo siguiente',
  errors: {REQUIRED: 'Este campo es obligatorio.', NOT_A_NUMBER: 'Escribe un número entero.'},
  hints: {name: 'Tal como se lo conoce.', year: 'Año de publicación.'},
  notices: {GAME_ON_LOAN: 'Ese juego está prestado.'},
}}};

const page = CataloguePage({html, messages});

/**
 * One game as the screen shows it.
 *
 * @param {object} [over] Fields to change.
 * @returns {object} The line.
 */
const gameOf = (over) => ({id: 'g1', name: 'Catan', year: 1995, isExpansion: false,
  retired: false, onLoan: false, ...over});

/**
 * A view of the screen with nothing wrong, unless told otherwise.
 *
 * @param {object} [over] Fields to change.
 * @returns {object} The view.
 */
const viewOf = (over = {}) => ({term: '', games: [gameOf({})], draft: page.emptyDraft,
  errors: [], refused: false, notice: null, ...over});

const documentOf = (view) => render({title: page.title(view), body: page.body(view)});

test('the screen names the catalogue and counts what it holds', () => {
  const document = documentOf(viewOf());

  assert.match(document, /<title>Ludoteca · Catálogo<\/title>/);
  assert.match(document, /<h1>Catálogo<\/h1>/);
  assert.match(document, /1 juegos/);
});

test('the box searches with the address, so a search can be linked', () => {
  const empty = documentOf(viewOf());
  const searched = documentOf(viewOf({term: 'cat'}));

  assert.match(empty, /<form method="get" action="\/admin\/catalogue">/);
  assert.match(empty, /<input[^>]*id="q"[^>]*name="q"[^>]*type="search"/);
  assert.match(searched, /value="cat"/);
});

test('each game is listed with what is going on with it', () => {
  const document = documentOf(viewOf({games: [
    gameOf({id: 'g1', retired: true}),
    gameOf({id: 'g2', name: 'Uno', onLoan: true}),
    gameOf({id: 'g3', name: 'Dos', isExpansion: true}),
  ]}));

  assert.match(document, /Fuera del catálogo/);
  assert.match(document, /Prestado/);
  assert.match(document, /Expansión/);
  assert.match(document, /<span class="year">1995<\/span>/);
});

test('a game offers to leave the catalogue, and one that left to come back', () => {
  const away = documentOf(viewOf({games: [gameOf({})]}));
  const back = documentOf(viewOf({games: [gameOf({retired: true})]}));

  assert.match(away, /<form method="post" action="\/admin\/catalogue\/g1\/retire">/);
  assert.match(away, /name="retired" value="1"/);
  assert.match(away, /Quitar del catálogo/);
  assert.match(back, /name="retired" value="0"/);
  assert.match(back, /Devolver al catálogo/);
});

test('a game that is in somebody hands cannot be taken out', () => {
  const document = documentOf(viewOf({games: [gameOf({onLoan: true})]}));

  assert.match(document, /<button disabled="disabled" title="Está prestado: devuélvelo antes.">/);
});

test('every game offers another copy', () => {
  const document = documentOf(viewOf());

  assert.match(document, /<form method="post" action="\/admin\/catalogue\/g1\/duplicate">/);
  assert.match(document, /Duplicar ejemplar/);
});

test('the form of a game guides before it refuses', () => {
  const document = documentOf(viewOf());

  assert.match(document, /<form method="post" action="\/admin\/catalogue">/);
  assert.match(document, /id="name"[^>]*required="required"/);
  assert.match(document, /Nombre<span class="mark"/);
  assert.match(document, /Jugadores \(mínimo\)<span class="opt"> \(Opcional\)<\/span>/);
  assert.match(document, /<p id="name-hint" class="hint">Tal como se lo conoce\.<\/p>/);
  assert.match(document, /Los campos con \* son obligatorios\./);
  assert.match(document, /name="isExpansion"/);
});

test('a refusal is listed in the summary and painted next to its field', () => {
  const document = documentOf(viewOf({
    errors: [{field: 'name', code: 'REQUIRED'}], refused: true,
    draft: {...page.emptyDraft, name: ''},
  }));

  assert.match(document, /id="resumen"/);
  assert.match(document, /<a href="#name">/);
  assert.match(document, /<em id="name-error" class="error"/);
  assert.match(document, /id="name"[^>]*aria-invalid="true"/);
});

test('an outcome with no field behind it is announced at the top', () => {
  const document = documentOf(viewOf({notice: 'GAME_ON_LOAN'}));

  assert.match(document, /id="aviso"/);
  assert.match(document, /role="alert"/);
  assert.match(document, /Ese juego está prestado\./);
});

test('a code the catalogue does not know still says something', () => {
  const document = documentOf(viewOf({notice: 'SOMETHING_ELSE'}));

  assert.match(document, /Revisa lo marcado\./);
});

test('the screen offers the file and the way back to the events', () => {
  const document = documentOf(viewOf());

  assert.match(document, /href="\/admin\/catalogue\/export"/);
  assert.match(document, /href="\/admin\/events"/);
});

test('a catalogue with nothing in it says so, and a search without hits says something else', () => {
  const empty = documentOf(viewOf({games: []}));
  const searched = documentOf(viewOf({games: [], term: 'nada'}));

  assert.match(empty, /Todavía no hay ningún juego\./);
  assert.match(searched, /Ningún juego coincide\./);
});

test('the screen says what it needs when a piece does not arrive', () => {
  assert.throws(() => CataloguePage(/** @type {any} */ ({})),
    /needs the html helpers and the messages/);
});
