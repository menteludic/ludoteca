/**
 * The screen where the organizers keep their events: the list of what is there
 * and the form that writes a new one.
 *
 * A plain form, like the way in: the browser posts it and the server answers
 * with a redirect or with the same page and the mistake next to its field. A
 * refusal from the rules arrives as a field name, so this page can point at the
 * input instead of printing a paragraph nobody reads.
 */

/**
 * @typedef {object} AdminView
 * @property {Array<{id: string, name: string, state: string,
 *   startsText: string, endsText: string}>} events What is already there.
 * @property {Record<string, string>} draft What was typed, kept after a refusal.
 * @property {Record<string, string>} errors Sentence by field name.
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
 * @param {{html: {h: Function},
 *   messages: {web: {admin: Record<string, string>}}}} config Texts and nodes.
 * @returns {{title: () => string, body: (view: AdminView) => *,
 *   emptyDraft: Record<string, string>}} Frozen module.
 */
const AdminPage = (config) => {
  if (config === undefined || config.html === undefined || config.messages === undefined) {
    throw new Error('AdminPage needs the html helpers and the messages');
  }

  const {h} = config.html;
  const texts = /** @type {Record<string, string>} */ (config.messages.web.admin);

  /**
   * Reads a sentence of the catalogue.
   *
   * @param {string} key Name of the sentence.
   * @returns {string} The sentence.
   */
  const text = (key) => texts[key] ?? '';

  /**
   * Writes the mistake of a field, when the rules refused it.
   *
   * @param {Record<string, string>} errors Sentence by field.
   * @param {string} name Field.
   * @returns {*} The sentence, or nothing.
   */
  const errorOf = (errors, name) => (errors[name] === undefined
    ? null
    : h('em.error', {attrs: {role: 'alert'}}, errors[name]));

  /**
   * Builds one labelled field with its mistake.
   *
   * @param {{name: string, label: string, kind?: string, value: string,
   *   errors: Record<string, string>}} field Field.
   * @returns {*} The block.
   */
  const fieldOf = ({name, label, kind = 'text', value, errors}) => h('div.field', [
    h('label', {attrs: {for: name}}, label),
    kind === 'area'
      ? h('textarea', {attrs: {id: name, name, rows: '3'}}, value)
      : h('input', {attrs: {id: name, name, type: kind, value}}),
    errorOf(errors, name),
  ]);

  /**
   * Builds one checkbox.
   *
   * @param {{name: string, label: string, checked: boolean}} box Box.
   * @returns {*} The block.
   */
  const boxOf = ({name, label, checked}) => h('div.field.check', [
    h('input', {attrs: {id: name, name, type: 'checkbox', value: 'on',
      ...(checked ? {checked: 'checked'} : {})}}),
    h('label', {attrs: {for: name}}, label),
  ]);

  /**
   * Builds one row of the list already there.
   *
   * @param {{id: string, name: string, state: string, startsText: string,
   *   endsText: string}} event One event.
   * @returns {*} The row.
   */
  const rowOf = (event) => h('li', [
    h('a', {attrs: {href: `/events/${event.id}`}}, event.name),
    h('span.state', {attrs: {'data-open': String(event.state === 'open')}},
      event.state === 'open' ? text('open') : text('closed')),
    h('span.when', `${event.startsText} — ${event.endsText}`),
  ]);

  /**
   * Builds the list of what is already there.
   *
   * @param {AdminView} view What the screen knows.
   * @returns {*} The section.
   */
  const listOf = (view) => h('section', [
    h('h2', text('listHeading')),
    view.events.length === 0 ? h('p', text('none')) : h('ul.events', view.events.map(rowOf)),
  ]);

  /**
   * Builds the form of a new event, with what was typed.
   *
   * @param {AdminView} view What the screen knows.
   * @returns {*} The form.
   */
  const formOf = ({draft, errors}) => h('section', [
    h('h2', text('newHeading')),
    Object.keys(errors).length === 0 ? null
      : h('p.state', {attrs: {'data-open': 'false', role: 'alert'}}, text('refused')),
    h('form', {attrs: {method: 'post', action: '/admin/events'}}, [
      fieldOf({name: 'name', label: text('name'), value: draft.name ?? '', errors}),
      fieldOf({name: 'description', label: text('description'), kind: 'area',
        value: draft.description ?? '', errors}),
      fieldOf({name: 'instructions', label: text('instructions'), kind: 'area',
        value: draft.instructions ?? '', errors}),
      fieldOf({name: 'privacyPolicy', label: text('privacy'), kind: 'area',
        value: draft.privacyPolicy ?? '', errors}),
      fieldOf({name: 'startsAt', label: text('starts'), kind: 'datetime-local',
        value: draft.startsAt ?? '', errors}),
      fieldOf({name: 'endsAt', label: text('ends'), kind: 'datetime-local',
        value: draft.endsAt ?? '', errors}),
      fieldOf({name: 'timezone', label: text('timezone'), value: draft.timezone ?? '', errors}),
      fieldOf({name: 'requestTtlMinutes', label: text('ttl'), kind: 'number',
        value: draft.requestTtlMinutes ?? '', errors}),
      fieldOf({name: 'panelLoansLimit', label: text('panel'), kind: 'number',
        value: draft.panelLoansLimit ?? '', errors}),
      fieldOf({name: 'panelRankingLimit', label: text('ranking'), kind: 'number',
        value: draft.panelRankingLimit ?? '', errors}),
      boxOf({name: 'allowLocal', label: text('allowLocal'), checked: draft.allowLocal !== 'off'}),
      boxOf({name: 'allowGoogle', label: text('allowGoogle'), checked: draft.allowGoogle === 'on'}),
      boxOf({name: 'allowFacebook', label: text('allowFacebook'),
        checked: draft.allowFacebook === 'on'}),
      h('h3', text('slotHeading')),
      fieldOf({name: 'slotStart', label: text('slotStarts'), kind: 'datetime-local',
        value: draft.slotStart ?? '', errors}),
      fieldOf({name: 'slotEnd', label: text('slotEnds'), kind: 'datetime-local',
        value: draft.slotEnd ?? '', errors}),
      h('p', h('button', {attrs: {type: 'submit'}}, text('submit'))),
    ]),
  ]);

  /**
   * Writes the title of the tab.
   *
   * @returns {string} The title.
   */
  const title = () => text('title');

  /**
   * Builds the body of the page.
   *
   * @param {AdminView} view What the screen knows.
   * @returns {*} The nodes.
   */
  const body = (view) => [
    h('main', {attrs: {id: 'contenido'}}, [
      h('h1', text('heading')),
      h('p.lead', text('lead')),
      listOf(view),
      formOf(view),
      h('form', {attrs: {method: 'post', action: '/logout'}},
        h('p', h('button', {attrs: {type: 'submit'}}, text('logout')))),
    ]),
  ];

  return Object.freeze({title, body, emptyDraft: EMPTY_DRAFT});
};

export {AdminPage};