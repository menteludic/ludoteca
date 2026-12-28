/**
 * The page a stranger lands on when the address is wrong.
 *
 * It is a page and not a problem body because the person in front of it is a
 * person: a phone, an address typed by hand, a poster with a QR that expired.
 * It says nothing about what exists behind the door.
 */

/**
 * Builds the page of an address that is not there.
 *
 * @param {{html: {h: Function},
 *   messages: {web: {notFound: Record<string, string>}}}} config Text and nodes.
 * @returns {{title: () => string, body: () => *}} Frozen module.
 */
const NotFoundPage = (config) => {
  if (config === undefined || config.html === undefined || config.messages === undefined) {
    throw new Error('NotFoundPage needs the html helpers and the messages');
  }

  const {h} = config.html;
  const texts = /** @type {Record<string, string>} */ (config.messages.web.notFound);

  /**
   * Reads a sentence of the catalogue.
   *
   * @param {string} key Name of the sentence.
   * @returns {string} The sentence.
   */
  const _text = (key) => texts[key] ?? '';

  /**
   * Writes the title of the tab.
   *
   * @returns {string} The title.
   */
  const title = () => _text('title');

  /**
   * Builds the body of the page.
   *
   * @returns {*} The nodes.
   */
  const body = () => [
    h('main', {attrs: {id: 'contenido'}}, [
      h('h1', _text('heading')),
      h('p.lead', _text('lead')),
      h('p', [h('a', {attrs: {href: '/'}}, _text('back'))]),
    ]),
  ];

  return Object.freeze({title, body});
};

export {NotFoundPage};