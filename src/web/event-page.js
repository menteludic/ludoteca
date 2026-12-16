/**
 * The public page of an event (RF-307).
 *
 * It is a page for somebody standing in a hall with a phone: one column, the
 * name big, whether it is open right now, and the instructions under a heading.
 * No JavaScript, no images, nothing to load from anywhere else.
 *
 * The page is described as a tree of snabbdom nodes, the same way a screen that
 * changes in the browser is described: one way to say what is on the page. The
 * escaping is snabbdom's, so every name that came from the database is written
 * as text without anybody remembering to ask.
 *
 * The times arrive already written by the caller, in the zone of the event:
 * this module paints, it does not decide what an instant is.
 */

/** Colour and spacing of the page, inline so it needs no second request. */
const STYLES = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  line-height: 1.5;
  background: #f7f5f2;
  color: #1b1b1b;
}
main { max-width: 42rem; margin: 0 auto; padding: 1.5rem 1rem 4rem; }
.skip {
  position: absolute; left: -999px; top: 0; background: #1b1b1b; color: #fff;
  padding: .75rem 1rem; z-index: 10;
}
.skip:focus { left: 0; }
h1 { font-size: 2rem; line-height: 1.15; margin: .25rem 0 1rem; }
.state {
  display: inline-block; padding: .35rem .9rem; border-radius: 999px;
  font-weight: 700; font-size: 1.05rem; margin-bottom: 1rem;
}
.state[data-open="true"] { background: #17603a; color: #fff; }
.state[data-open="false"] { background: #5c5c5c; color: #fff; }
.lead { font-size: 1.15rem; margin: 0 0 1.5rem; }
.slot {
  background: #fff; border: 2px solid #d9d3c9; border-radius: .75rem;
  padding: 1rem; margin: 0 0 1.5rem; font-size: 1.05rem;
}
.slot h2 { font-size: .85rem; text-transform: uppercase; letter-spacing: .06em;
  margin: 0 0 .35rem; color: #5c5347; }
section { margin-top: 2rem; }
h2 { font-size: 1.15rem; margin: 0 0 .5rem; }
p { margin: 0 0 .75rem; white-space: pre-line; }
footer { margin-top: 3rem; font-size: .85rem; color: #6b6155; }
@media (prefers-color-scheme: dark) {
  body { background: #14130f; color: #f2efe9; }
  .slot { background: #1e1c18; border-color: #3a362e; }
  .slot h2 { color: #b8ae9d; }
}
`;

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
 * @param {{html: {h: Function,
 *   page: (parts: {title: string, body: *, styles?: string}) => string},
 *   messages: {web: {event: Record<string, string>,
 *   common: Record<string, string>}}}} config Texts and the HTML helpers.
 * @returns {{render: (view: PublicView) => string}} Frozen module.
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
  const text = (key) => texts[key] ?? '';

  /**
   * Fills the holes of a sentence of the catalogue.
   *
   * @param {string} sentence Sentence with `{name}` style holes.
   * @param {Record<string, string>} values What goes in each hole.
   * @returns {string} The sentence, ready to be written as text.
   */
  const filled = (sentence, values) => Object.entries(values)
    .reduce((written, [key, value]) => written.replace(`{${key}}`, value), sentence);

  /**
   * Paints whether the event is open, in the words a person reads.
   *
   * @param {string} state `open` or `closed`.
   * @returns {*} The badge, as a node.
   */
  const badgeOf = (state) => h('p.state', {attrs: {'data-open': String(state === 'open')}},
    state === 'open' ? text('open') : text('closed'));

  /**
   * Paints the next slot, or the sentence that there is none.
   *
   * @param {{startsText: string, endsText: string} | null} slot Next slot.
   * @returns {*} The block, as a node.
   */
  const slotOf = (slot) => (slot === null
    ? h('p', text('noSlot'))
    : h('div.slot', [
      h('h2', text('nextSlot')),
      h('p', filled(text('when'), {from: slot.startsText, to: slot.endsText})),
    ]));

  /**
   * Paints a section when it has something to say.
   *
   * @param {string} title Heading, or nothing to paint.
   * @param {string} text What it says.
   * @returns {*} The section, or nothing when there is no text.
   */
  const sectionOf = (title, text) => (text === ''
    ? null
    : h('section', [h('h2', title), h('p', text)]));

  /**
   * Builds the page of one event.
   *
   * @param {PublicView} view What the public view answered, with its times written.
   * @returns {string} The document.
   */
  const render = (view) => {
    const body = [
      h('a.skip', {attrs: {href: '#contenido'}}, messages.web.common.skipToContent ?? ''),
      h('main', {attrs: {id: 'contenido'}}, [
        h('h1', view.name),
        badgeOf(view.state),
        h('p.lead', view.description),
        slotOf(view.nextSlot),
        view.state === 'open' ? null : h('p', text('closedNote')),
        sectionOf(text('instructions'), view.instructions),
        sectionOf(text('privacy'), view.privacyPolicy),
        h('footer', filled(text('when'), {
          from: view.startsAtText,
          to: view.endsAtText,
        })),
      ]),
    ];

    return html.page({
      title: filled(text('title'), {name: view.name}),
      body,
      styles: STYLES,
    });
  };

  return Object.freeze({render});
};

export {EventPage};