/**
 * The HTML builder: snabbdom's nodes and the way out to text.
 *
 * Nothing here knows what a page is. It offers the node builder (`h`) and the
 * serializer (`toHtml`), and nothing else — the shape of a document is the
 * business of the page template.
 *
 * Nothing of snabbdom's DOM side is loaded: that is why `h` is imported from its
 * own module and not from the package index, which pulls the modules that read
 * `window`.
 *
 * Escaping is snabbdom's: text and attributes that came from the database are
 * written as text. A game called `<script>alert(1)</script>` is a game with an
 * unfortunate name, not a script running in the browser of a stranger.
 */
import {h} from 'snabbdom/build/h.js';
import toHTML from 'snabbdom-to-html';

/**
 * Builds the HTML helpers.
 *
 * @returns {{h: typeof h, toHtml: (vnode: *) => string}} Frozen module.
 */
const Html = () => Object.freeze({h, toHtml: toHTML});

export {Html};