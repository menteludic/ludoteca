/**
 * A page of HTML built from data, with snabbdom describing the tree.
 *
 * The page is assembled as a tree of virtual nodes and written as text once, on
 * the way out. Nothing of snabbdom's DOM side is loaded — that is why `h` is
 * imported from its own module and not from the package index: the same builder
 * that draws a screen in the browser draws this document in the server, and
 * `toHTML` turns it into the bytes a browser receives.
 *
 * Escaping is snabbdom's: text and attributes that came from the database are
 * written as text. A game called `<script>alert(1)</script>` is a game with an
 * unfortunate name, not a script running in the browser of a stranger.
 */
import {h} from 'snabbdom/build/h.js';
import toHTML from 'snabbdom-to-html';

/** What every page carries, so a phone does not zoom out to read it. */
const VIEWPORT = 'width=device-width, initial-scale=1';

/** The document type: not an element, so snabbdom does not write it. */
const DOCTYPE = '<!doctype html>';

/**
 * Builds the helpers of a page.
 *
 * @returns {{h: typeof h,
 *   page: (parts: {title: string, body: *, styles?: string}) => string}}
 *   Frozen module: the node builder and the document around it.
 */
const Html = () => {
  /**
   * Wraps a tree in a complete document.
   *
   * @param {{title: string, body: *, styles?: string}} parts What the page is.
   * @returns {string} The document, ready to answer a request.
   */
  const page = ({title, body, styles}) => `${DOCTYPE}
${toHTML(h('html', {attrs: {lang: 'es'}}, [
    h('head', [
      h('meta', {attrs: {charset: 'utf-8'}}),
      h('meta', {attrs: {name: 'viewport', content: VIEWPORT}}),
      h('title', title),
      ...(styles === undefined ? [] : [h('style', styles)]),
    ]),
    h('body', body),
  ]))}
`;

  return Object.freeze({h, page});
};

export {Html};