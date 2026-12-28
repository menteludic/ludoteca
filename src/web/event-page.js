/**
 * The body of the public page of an event (RF-307).
 *
 * It is a page for somebody standing in a hall with a phone: one column, the
 * name big, whether it is open right now, and the instructions under a heading.
 * No JavaScript, no images, nothing to load from anywhere else.
 *
 * It answers a tree of nodes and a title, and stops there: the document around
 * it — language, charset, viewport, the sheet of styles — is the page template's
 * business. The chain is EventData → this body → PageTemplate → toHtml → bytes.
 *
 * The escaping is snabbdom's, so every name that came from the database is
 * written as text without anybody remembering to ask. The times arrive already
 * written by the caller, in the zone of the event: this module paints, it does
 * not decide what an instant is.
 */

/**
 * @typedef {object} PublicView
 * @property {string} id Event identifier.
 * @property {string} name Name shown.
 * @property {string} description What the event is.
 * @property {string} instructions What the player has to do.
 * @property {string} privacyPolicy What is done with the personal data.
 * @property {string} startsAt First instant, ISO.
 * @property {string} endsAt Last instant, ISO.
 * @property {string} timezone Zone the times are read in.
 * @property {string} state `open` or `closed`.
 * @property {{startsText: string, endsText: string} | null} nextSlot Next window.
 * @property {string} startsAtText First instant, written.
 * @property {string} endsAtText Last instant, written.
 */

/**
 * Builds the renderer of the public page.
 *
 * @param {{html: {h: Function},
 *   messages: {web: {event: Record<string, string>,
 *   common: Record<string, string>}}}} config Texts and the HTML builder.
 * @returns {{title: (view: PublicView) => string,
 *   body: (view: PublicView) => *}} Frozen module: the title and the body.
 */
const EventPage = (config) => {
  if (config === undefined || config.html === undefined || config.messages === undefined) {
    throw new Error('EventPage needs the html helpers and the messages');
  }

  const {html, messages} = config;
  const {h} = html;
  const texts = /** @type {Record<string, string>} */ (messages.web.event);

  /**
   * Reads a sentence of the catalogue, or nothing when the catalogue lost it.
   *
   * @param {string} key Name of the sentence.
   * @returns {string} The sentence.
   */
  const _text = (key) => texts[key] ?? '';

  /**
   * Fills the holes of a sentence of the catalogue.
   *
   * @param {string} sentence Sentence with `{name}` style holes.
   * @param {Record<string, string>} values What goes in each hole.
   * @returns {string} The sentence, ready to be written as text.
   */
  const _filled = (sentence, values) => Object.entries(values)
    .reduce((written, [key, value]) => written.replace(`{${key}}`, value), sentence);

  /**
   * Paints whether the event is open, in the words a person reads.
   *
   * @param {string} state `open` or `closed`.
   * @returns {*} The badge, as a node.
   */
  const _badgeOf = (state) => h('p.state', {attrs: {'data-open': String(state === 'open')}},
    state === 'open' ? _text('open') : _text('closed'));

  /**
   * Paints the next slot, or the sentence that there is none.
   *
   * @param {{startsText: string, endsText: string} | null} slot Next slot.
   * @returns {*} The block, as a node.
   */
  const _slotOf = (slot) => (slot === null
    ? h('p', _text('noSlot'))
    : h('div.slot', [
      h('h2', _text('nextSlot')),
      h('p', _filled(_text('when'), {from: slot.startsText, to: slot.endsText})),
    ]));

  /**
   * Paints a section when it has something to say.
   *
   * @param {string} title Heading, or nothing to paint.
   * @param {string} text What it says.
   * @returns {*} The section, or nothing when there is no text.
   */
  const _sectionOf = (title, text) => (text === ''
    ? null
    : h('section', [h('h2', title), h('p', text)]));

  /**
   * Builds the body of the page of one event.
   *
   * @param {PublicView} view What the public view answered, with its times written.
   * @returns {*} The nodes that go inside the document.
   */
  const body = (view) => [
    h('a.skip', {attrs: {href: '#contenido'}}, messages.web.common.skipToContent ?? ''),
    h('main', {attrs: {id: 'contenido'}}, [
      h('h1', view.name),
      _badgeOf(view.state),
      h('p.lead', view.description),
      _slotOf(view.nextSlot),
      view.state === 'open' ? null : h('p', _text('closedNote')),
      _sectionOf(_text('instructions'), view.instructions),
      _sectionOf(_text('privacy'), view.privacyPolicy),
      h('footer', _filled(_text('when'), {
        from: view.startsAtText,
        to: view.endsAtText,
      })),
    ]),
  ];

  /**
   * Writes the title of the tab for one event.
   *
   * @param {PublicView} view What the public view answered.
   * @returns {string} The title.
   */
  const title = (view) => _filled(_text('title'), {name: view.name});

  return Object.freeze({title, body});
};

export {EventPage};