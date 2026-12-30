/**
 * The screen where the organizers keep the catalogue: what is in it, the box to
 * search it, and the form that writes a game by hand (RF-203..RF-211).
 *
 * A plain form, like the other screens: the browser posts it and the server
 * answers with a redirect or with the same page and the mistakes next to their
 * fields. What each game offers is a button — take it out of the catalogue, put
 * it back, make another copy — and every one of them is a form of its own,
 * because a link that changes something is a link a browser follows twice.
 */

import {FormFields} from './form-fields.js';

/**
 * @typedef {import('./form-fields.js').Refusal} Refusal
 */
/**
 * @typedef {object} GameLine
 * @property {string} id Row identifier.
 * @property {string} name Name shown.
 * @property {number | null} year Year of publication.
 * @property {boolean} isExpansion True when it expands another game.
 * @property {boolean} retired True when it is out of the catalogue.
 * @property {boolean} onLoan True when it is in somebody's hands right now.
 */
/**
 * @typedef {object} CatalogueView
 * @property {string} term What was typed in the box.
 * @property {GameLine[]} games What the catalogue holds.
 * @property {Record<string, string>} draft What was typed in the form.
 * @property {Refusal[]} errors Every field the rules refused.
 * @property {boolean} refused True when the rules refused the draft.
 * @property {string | null} notice An outcome with no field behind it.
 */

/** Empty draft, so a first visit paints the same form as a refusal. */
const EMPTY_DRAFT = {
  name: '',
  year: '',
  minPlayers: '',
  maxPlayers: '',
  minMinutes: '',
  maxMinutes: '',
  isExpansion: 'off',
};

/** Where the catalogue hangs from. */
const LIST_PATH = '/admin/catalogue';

/** The rules a number field carries, so the browser refuses before the server. */
const NUMBER_RULES = {min: '1', step: '1'};

/**
 * Builds the page of the catalogue.
 *
 * @param {{html: {h: Function}, messages: {web: {catalogue: Record<string, *>}}}} config
 *   Texts and nodes.
 * @returns {{title: () => string, body: (view: CatalogueView) => *,
 *   emptyDraft: Record<string, string>}} Frozen module.
 */
const CataloguePage = (config) => {
  if (config === undefined || config.html === undefined || config.messages === undefined) {
    throw new Error('CataloguePage needs the html helpers and the messages');
  }

  const {h} = config.html;
  const texts = /** @type {Record<string, *>} */ (config.messages.web.catalogue);
  const notices = /** @type {Record<string, string>} */ (texts.notices ?? {});

  /**
   * Reads a sentence of the catalogue.
   *
   * @param {string} key Name of the sentence.
   * @returns {string} The sentence.
   */
  const _text = (key) => /** @type {string} */ (texts[key] ?? '');

  /**
   * Fills the holes of a sentence of the catalogue.
   *
   * @param {string} sentence Sentence with `{name}` style holes.
   * @param {Record<string, *>} values What goes in each hole.
   * @returns {string} The sentence, ready to be written as text.
   */
  const _filled = (sentence, values) => Object.entries(values)
    .reduce((written, [key, value]) => written.replace(`{${key}}`, String(value)), sentence);

  /**
   * The fields of the manual form, in the order it shows them.
   *
   * @type {import('./form-fields.js').FieldRow[]}
   */
  const FIELDS = [
    {name: 'name', label: _text('name')},
    {name: 'year', label: _text('year'), kind: 'number', rules: NUMBER_RULES, isRequired: false},
    {name: 'minPlayers', label: _text('minPlayers'), kind: 'number', rules: NUMBER_RULES,
      isRequired: false},
    {name: 'maxPlayers', label: _text('maxPlayers'), kind: 'number', rules: NUMBER_RULES,
      isRequired: false},
    {name: 'minMinutes', label: _text('minMinutes'), kind: 'number', rules: NUMBER_RULES,
      isRequired: false},
    {name: 'maxMinutes', label: _text('maxMinutes'), kind: 'number', rules: NUMBER_RULES,
      isRequired: false},
  ];

  /** The label each field carries, so the summary can name it. */
  const LABELS = /** @type {Record<string, string>} */ (Object.fromEntries(
    FIELDS.map((row) => [row.name, row.label]),
  ));

  const fields = FormFields({html: config.html, texts, labels: LABELS});

  /**
   * Builds the marks a game carries, so its row says what is going on with it.
   *
   * @param {GameLine} game One game.
   * @returns {*[]} The marks.
   */
  const _marksOf = (game) => [
    game.retired ? h('span.state', {attrs: {'data-retired': 'true'}}, _text('retired')) : null,
    game.onLoan ? h('span.state', {attrs: {'data-on-loan': 'true'}}, _text('onLoan')) : null,
    game.isExpansion ? h('span.state', _text('expansion')) : null,
  ].filter((one) => one !== null);

  /**
   * Builds the form that takes a game out of the catalogue, or puts it back.
   *
   * A game that is in somebody's hands cannot be taken out, so the button says
   * so instead of sending a request that would be refused.
   *
   * @param {GameLine} game One game.
   * @returns {*} The form.
   */
  const _retireFormOf = (game) => {
    const blocked = game.onLoan && !game.retired;

    return h('form', {attrs: {method: 'post', action: `${LIST_PATH}/${game.id}/retire`}}, [
      h('input', {attrs: {type: 'hidden', name: 'retired', value: game.retired ? '0' : '1'}}),
      h('button', {attrs: blocked ? {disabled: 'disabled', title: _text('onLoanHint')} : {}},
        game.retired ? _text('reactivate') : _text('retire')),
    ]);
  };

  /**
   * Builds the form that makes another copy of a game.
   *
   * @param {GameLine} game One game.
   * @returns {*} The form.
   */
  const _copyFormOf = (game) => h('form', {
    attrs: {method: 'post', action: `${LIST_PATH}/${game.id}/duplicate`},
  }, h('button', _text('duplicate')));

  /**
   * Builds one row of the list.
   *
   * @param {GameLine} game One game.
   * @returns {*} The row.
   */
  const _rowOf = (game) => h('li', [
    h('span.name', game.name),
    ..._marksOf(game),
    game.year === null ? null : h('span.year', String(game.year)),
    h('span.actions', [_retireFormOf(game), _copyFormOf(game)]),
  ]);

  /**
   * Builds the box that searches the catalogue.
   *
   * @param {CatalogueView} view What the screen knows.
   * @returns {*} The section.
   */
  const _searchOf = (view) => h('section', [
    h('h2', _text('searchHeading')),
    h('form', {attrs: {method: 'get', action: LIST_PATH}}, [
      h('div.field', [
        h('label', {attrs: {for: 'q'}}, _text('searchLabel')),
        h('input', {attrs: {id: 'q', name: 'q', type: 'search', value: view.term}}),
      ]),
      h('p', h('button', {attrs: {type: 'submit'}}, _text('search'))),
    ]),
  ]);

  /**
   * Builds the list of what the catalogue holds.
   *
   * @param {CatalogueView} view What the screen knows.
   * @returns {*} The section.
   */
  const _listOf = (view) => h('section', [
    h('h2', _text('listHeading')),
    h('p.count', _filled(_text('count'), {count: view.games.length})),
    view.games.length === 0
      ? h('p.none', view.term === '' ? _text('empty') : _text('none'))
      : h('ul.games', view.games.map(_rowOf)),
  ]);

  /**
   * Builds the line that says what happened when no field is to blame.
   *
   * @param {CatalogueView} view What the screen knows.
   * @returns {*} The line, or nothing.
   */
  const _noticeOf = (view) => (view.notice === null ? null : h('div.summary', {
    attrs: {id: 'aviso', role: 'alert', tabindex: '-1'},
  }, h('p', notices[view.notice] ?? _text('refused'))));

  /**
   * Builds the form that writes a game by hand.
   *
   * @param {CatalogueView} view What the screen knows.
   * @returns {*} The section.
   */
  const _formOf = (view) => h('section', [
    h('h2', _text('newHeading')),
    fields.summaryOf(view.errors),
    fields.refusedNoteOf(view.refused, view.errors),
    h('p.note', _text('requiredNote')),
    h('form', {attrs: {method: 'post', action: LIST_PATH}}, [
      ...fields.rowsWith(view.draft, view.errors)(FIELDS),
      h('div.field.check', [
        h('input', {attrs: {id: 'isExpansion', name: 'isExpansion', type: 'checkbox', value: 'on',
          ...(view.draft.isExpansion === 'on' ? {checked: 'checked'} : {})}}),
        h('label', {attrs: {for: 'isExpansion'}}, _text('isExpansion')),
      ]),
      h('p', h('button', {attrs: {type: 'submit'}}, _text('submit'))),
    ]),
  ]);

  /**
   * Writes the title of the tab.
   *
   * @returns {string} The title.
   */
  const title = () => _text('title');

  /**
   * Builds the body of the page.
   *
   * @param {CatalogueView} view What the screen knows.
   * @returns {*} The nodes.
   */
  const body = (view) => [
    h('main', {attrs: {id: 'contenido'}}, [
      h('h1', _text('heading')),
      h('p.lead', _text('lead')),
      _noticeOf(view),
      _searchOf(view),
      _listOf(view),
      _formOf(view),
      h('p.links', [
        h('a', {attrs: {href: `${LIST_PATH}/export`}}, _text('export')),
        ' · ',
        h('a', {attrs: {href: '/admin/events'}}, _text('backToEvents')),
      ]),
      h('form', {attrs: {method: 'post', action: '/logout'}},
        h('p', h('button', {attrs: {type: 'submit'}}, _text('logout')))),
    ]),
  ];

  return Object.freeze({title, body, emptyDraft: EMPTY_DRAFT});
};

export {CataloguePage};
