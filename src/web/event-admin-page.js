/**
 * The screen where an organizer keeps one event: its settings, its windows and
 * whether it is open.
 *
 * A plain form, like the alta: every action is a `POST` and ends in a redirect,
 * so a reload does not write twice. The settings are the same form as the alta
 * (`admin-form.js`), here pointed at this event and without the first window,
 * because the windows are managed one by one under their own heading.
 *
 * The screen paints, it does not decide: the windows, the state and the refusals
 * arrive already read.
 */

/**
 * @typedef {object} Refusal
 * @property {string} field Input that has to be corrected.
 * @property {string} code Reason, key of the sentence.
 * @property {{min?: number, max?: number}} [params] Values the sentence needs.
 */
/**
 * @typedef {object} EventAdminView
 * @property {string} id Event identifier.
 * @property {string} name Name shown.
 * @property {string} state `open` or `closed`.
 * @property {string} startsText First instant, written.
 * @property {string} endsText Last instant, written.
 * @property {Record<string, string>} draft The settings, as the form writes them.
 * @property {Refusal[]} errors Every field the rules refused.
 * @property {boolean} refused True when the settings were refused.
 * @property {Array<{id: string, startsText: string, endsText: string}>} slots Its windows.
 * @property {Record<string, string>} slotDraft What was typed in the window form.
 * @property {Refusal | null} slotError The refusal of the window form, if any.
 * @property {string | null} notice Code of the outcome that is not a field.
 * @property {boolean} closedByHand True when a person closed it.
 */

/**
 * Builds the screen of one event.
 *
 * @param {{html: {h: Function}, messages: {web: {admin: Record<string, *>}},
 *   form: {body: (view: *) => *}}} config Texts, nodes and the form.
 * @returns {{title: (view: EventAdminView) => string, body: (view: EventAdminView) => *}} Frozen.
 */
const EventAdminPage = (config) => {
  if (config === undefined || config.html === undefined || config.messages === undefined
    || config.form === undefined) {
    throw new Error('EventAdminPage needs the html helpers, the messages and the form');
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

  const reasons = /** @type {Record<string, string>} */ (texts.errors ?? {});
  const notices = /** @type {Record<string, string>} */ (texts.notices ?? {});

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
   * Writes the sentence of one refusal.
   *
   * @param {Refusal} error One refusal.
   * @returns {string} The sentence.
   */
  const _sentenceOf = (error) => _filled(reasons[error.code] ?? '', error.params ?? {});

  /**
   * Paints whether the event is open, in the words a person reads.
   *
   * @param {string} state `open` or `closed`.
   * @returns {*} The badge.
   */
  const _badgeOf = (state) => h('p.state', {attrs: {'data-open': String(state === 'open')}},
    state === 'open' ? _text('open') : _text('closed'));

  /**
   * Builds the line that announces an outcome that is not a field.
   *
   * @param {string | null} code Code of the outcome.
   * @returns {*} The notice, or nothing.
   */
  const _noticeOf = (code) => (code === null ? null : h('div.summary', {
    attrs: {id: 'aviso', role: 'alert', tabindex: '-1'},
  }, h('p', notices[code] ?? _text('refused'))));

  /**
   * Builds one window with the form that removes it.
   *
   * @param {string} action Where the windows of this event hang from.
   * @param {{id: string, startsText: string, endsText: string}} slot One window.
   * @returns {*} The line.
   */
  const _slotLineOf = (action, slot) => h('li', [
    h('span.when', _filled(_text('slotWhen'), {from: slot.startsText, to: slot.endsText})),
    h('form', {attrs: {method: 'post', action: `${action}/slots/${slot.id}`}},
      h('button', {attrs: {type: 'submit'}}, _text('removeSlot'))),
  ]);

  /**
   * Builds one labelled window field.
   *
   * @param {{name: string, label: string, value: string}} field Field.
   * @returns {*} The block.
   */
  const _slotFieldOf = ({name, label, value}) => h('div.field', [
    h('label', {attrs: {for: name}}, [label,
      h('span.mark', {attrs: {'aria-hidden': 'true'}}, ' *')]),
    h('input', {attrs: {id: name, name, type: 'datetime-local', value, required: 'required'}}),
  ]);

  /**
   * Builds the form that adds a window, with its refusal.
   *
   * @param {string} action Where the windows of this event hang from.
   * @param {EventAdminView} view What the screen knows.
   * @returns {*} The form.
   */
  const _slotFormOf = (action, view) => h('form', {attrs: {method: 'post', action: `${action}/slots`}}, [
    h('h3', _text('addSlot')),
    _slotFieldOf({name: 'startsAt', label: _text('starts'), value: view.slotDraft.startsAt ?? ''}),
    _slotFieldOf({name: 'endsAt', label: _text('ends'), value: view.slotDraft.endsAt ?? ''}),
    view.slotError === null
      ? null
      : h('em.error', {attrs: {id: 'slot-error', role: 'alert'}}, _sentenceOf(view.slotError)),
    h('p', h('button', {attrs: {type: 'submit'}}, _text('addSlot'))),
  ]);

  /**
   * Builds the button that closes or reopens, whichever applies.
   *
   * @param {string} action Where the actions of this event hang from.
   * @param {EventAdminView} view What the screen knows.
   * @returns {*} The block.
   */
  const _openCloseOf = (action, view) => (view.closedByHand
    ? h('div', [
      h('p', _text('reopenHint')),
      h('form', {attrs: {method: 'post', action: `${action}/reopen`}},
        h('button', {attrs: {type: 'submit'}}, _text('reopenNow'))),
    ])
    : h('div', [
      h('p', _text('closeHint')),
      h('form', {attrs: {method: 'post', action: `${action}/close`}},
        h('button', {attrs: {type: 'submit'}}, _text('closeNow'))),
    ]));

  /**
   * Writes the title of the tab.
   *
   * @param {EventAdminView} view What the screen knows.
   * @returns {string} The title.
   */
  const title = (view) => _filled(_text('eventTitle'), {name: view.name});

  /**
   * Builds the body of the page.
   *
   * @param {EventAdminView} view What the screen knows.
   * @returns {*} The nodes.
   */
  const body = (view) => {
    const action = `/admin/events/${view.id}`;

    return [
      h('main', {attrs: {id: 'contenido'}}, [
        h('h1', view.name),
        h('p.lead', _filled(_text('when'), {from: view.startsText, to: view.endsText})),
        _badgeOf(view.state),
        _noticeOf(view.notice),
        form.body({draft: view.draft, errors: view.errors, refused: view.refused,
          action, heading: _text('editHeading'), submit: _text('save'), withFirstSlot: false}),
        h('section', [
          h('h2', _text('slotsHeading')),
          view.slots.length === 0
            ? h('p', _text('noSlots'))
            : h('ul.slots', view.slots.map((slot) => _slotLineOf(action, slot))),
          _slotFormOf(action, view),
        ]),
        h('section', [
          h('h2', _text('openHeading')),
          _openCloseOf(action, view),
        ]),
        h('footer', [
          h('a', {attrs: {href: `/events/${view.id}`}}, _text('publicPage')),
          ' · ',
          h('a', {attrs: {href: '/admin/events'}}, _text('backToList')),
        ]),
      ]),
    ];
  };

  return Object.freeze({title, body});
};

export {EventAdminPage};
