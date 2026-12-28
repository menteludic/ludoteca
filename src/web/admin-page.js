/**
 * The screen where the organizers keep their events: the list of what is there
 * and the form that writes a new one.
 *
 * A plain form, like the way in: the browser posts it and the server answers
 * with a redirect or with the same page and the mistakes next to their fields.
 * The form itself is `admin-form.js`, built once at the edge and handed in, so
 * this page only puts the list and the form in one document.
 */

/**
 * @typedef {object} AdminView
 * @property {Array<{id: string, name: string, state: string,
 *   startsText: string, endsText: string}>} events What is already there.
 * @property {Record<string, string>} draft What was typed, kept after a refusal.
 * @property {Array<{field: string, code: string}>} errors Every field the rules refused.
 * @property {boolean} refused True when the rules refused the draft.
 */

/** Empty draft, so a first visit paints the same form as a refusal. */
const EMPTY_DRAFT = {
  name: '',
  description: '',
  instructions: '',
  privacyPolicy: '',
  startsAt: '',
  endsAt: '',
  timezone: 'Europe/Madrid',
  requestTtlMinutes: '15',
  panelLoansLimit: '5',
  panelRankingLimit: '5',
  slotStart: '',
  slotEnd: '',
};

/**
 * Builds the administration page.
 *
 * @param {{html: {h: Function}, messages: {web: {admin: Record<string, *>}},
 *   form: {body: (view: AdminView) => *}}} config Texts, nodes and the form.
 * @returns {{title: () => string, body: (view: AdminView) => *,
 *   emptyDraft: Record<string, string>}} Frozen module.
 */
const AdminPage = (config) => {
  if (config === undefined || config.html === undefined || config.messages === undefined
    || config.form === undefined) {
    throw new Error('AdminPage needs the html helpers, the messages and the form');
  }

  const {h} = config.html;
  const {form} = config;
  const texts = /** @type {Record<string, *>} */ (config.messages.web.admin);

  /**
   * Reads a sentence of the catalogue.
   *
   * @param {string} key Name of the sentence.
   * @returns {string} The sentence.
   */
  const _text = (key) => /** @type {string} */ (texts[key] ?? '');

  /**
   * Builds one row of the list already there.
   *
   * @param {{id: string, name: string, state: string, startsText: string,
   *   endsText: string}} event One event.
   * @returns {*} The row.
   */
  const _rowOf = (event) => h('li', [
    h('a', {attrs: {href: `/events/${event.id}`}}, event.name),
    h('span.state', {attrs: {'data-open': String(event.state === 'open')}},
      event.state === 'open' ? _text('open') : _text('closed')),
    h('span.when', `${event.startsText} — ${event.endsText}`),
  ]);

  /**
   * Builds the list of what is already there.
   *
   * @param {AdminView} view What the screen knows.
   * @returns {*} The section.
   */
  const _listOf = (view) => h('section', [
    h('h2', _text('listHeading')),
    view.events.length === 0 ? h('p', _text('none')) : h('ul.events', view.events.map(_rowOf)),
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
   * @param {AdminView} view What the screen knows.
   * @returns {*} The nodes.
   */
  const body = (view) => [
    h('main', {attrs: {id: 'contenido'}}, [
      h('h1', _text('heading')),
      h('p.lead', _text('lead')),
      _listOf(view),
      form.body(view),
      h('form', {attrs: {method: 'post', action: '/logout'}},
        h('p', h('button', {attrs: {type: 'submit'}}, _text('logout')))),
    ]),
  ];

  return Object.freeze({title, body, emptyDraft: EMPTY_DRAFT});
};

export {AdminPage};
