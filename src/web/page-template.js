/**
 * The template of every page: the document around a body.
 *
 * It knows the language, the charset, the viewport, the title and the sheet of
 * styles; it knows nothing about events, games or loans. A screen answers with
 * its body and its title, and this module wraps them into the bytes a browser
 * receives.
 *
 * The styles live here and not in the screens: they are one sheet for the
 * application, written inside the document so a page needs a single request and
 * no JavaScript to be read.
 *
 * The sheet avoids quotes on purpose: the serializer escapes the text of every
 * node, `<style>` included, so a `[data-open="true"]` selector would arrive as
 * `[data-open=&quot;true&quot;]` and match nothing. Attribute values without
 * quotes and font names without quotes are valid CSS and survive untouched.
 */

/** What every page carries, so a phone does not zoom out to read it. */
const VIEWPORT = 'width=device-width, initial-scale=1';

/** The document type: not an element, so snabbdom does not write it. */
const DOCTYPE = '<!doctype html>';

/** Colour, spacing and type of the application. */
const STYLES = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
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
.state[data-open=true] { background: #17603a; color: #fff; }
.state[data-open=false] { background: #5c5c5c; color: #fff; }
.state[data-retired=true] { background: #5c5c5c; color: #fff; }
.state[data-on-loan=true] { background: #8a5a12; color: #fff; }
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
.field { margin: 0 0 1rem; display: block; }
.field label { display: block; font-weight: 600; margin-bottom: .25rem; }
.field input, .field textarea, .field select {
  width: 100%; padding: .55rem .6rem; font: inherit; color: inherit;
  background: #fff; border: 2px solid #b9b1a4; border-radius: .4rem;
}
.field input:focus, .field textarea:focus {
  outline: 3px solid #17603a; outline-offset: 1px;
}
.field textarea { resize: vertical; }
.field.check { display: flex; align-items: center; gap: .55rem; }
.field.check input[type=checkbox] { width: 1.4rem; height: 1.4rem; margin: 0; flex: none; }
.field.check label { margin: 0; }
.error { display: block; color: #8a1c12; font-weight: 600; margin-top: .25rem; }
button, a.button {
  font: inherit; font-weight: 700; padding: .6rem 1.1rem; border: 0;
  border-radius: .45rem; background: #17603a; color: #fff; cursor: pointer;
}
a.button { display: inline-block; text-decoration: none; }
.google { margin: 0 0 1.5rem; }
.google .note { margin: .4rem 0 0; }
ul.events, ul.games { list-style: none; margin: 0; padding: 0; }
ul.events li, ul.games li {
  display: flex; flex-wrap: wrap; align-items: center; gap: .4rem .6rem;
  padding: .6rem 0; border-bottom: 1px solid #d9d3c9;
}
ul.events .state, ul.games .state { margin: 0; font-size: .8rem; padding: .15rem .6rem; }
ul.events .when { color: #5c5347; font-size: .9rem; flex-basis: 100%; }
ul.games .name { font-weight: 600; }
ul.games .year { color: #5c5347; font-size: .9rem; }
ul.games .actions { display: flex; gap: .5rem; flex-basis: 100%; }
ul.games .actions button { padding: .35rem .7rem; font-size: .9rem; }
ul.games .actions button[disabled] { background: #b9b1a4; cursor: not-allowed; }
.summary {
  border: 2px solid #8a1c12; border-radius: .5rem; padding: .75rem 1rem;
  margin: 0 0 1.5rem; background: #fbeae8;
}
.summary h2 { font-size: 1.05rem; margin: 0 0 .35rem; color: #8a1c12; }
.summary ul { margin: 0; padding-left: 1.15rem; }
.summary a { color: #8a1c12; }
.note { font-size: .9rem; color: #5c5347; margin: 0 0 1rem; }
.mark { font-weight: 700; color: #8a1c12; }
.opt { font-weight: 600; color: #5c5347; }
.hint { display: block; font-size: .9rem; color: #5c5347; margin-top: .15rem; }
.field input[aria-invalid=true], .field textarea[aria-invalid=true] { border-color: #8a1c12; }
fieldset { border: 0; padding: 0; margin: 0 0 1rem; }
fieldset legend { font-weight: 600; padding: 0; margin-bottom: .35rem; }
fieldset .field.check { margin-bottom: .35rem; }
@media (prefers-color-scheme: dark) {
  body { background: #14130f; color: #f2efe9; }
  .slot { background: #1e1c18; border-color: #3a362e; }
  .slot h2 { color: #b8ae9d; }
  .field input, .field textarea, .field select { background: #1e1c18; border-color: #4a443a; }
  ul.events li, ul.games li { border-color: #3a362e; }
  .summary { background: #2a1a17; border-color: #ff9c8f; }
  .summary h2, .summary a, .error, .mark { color: #ff9c8f; }
  .note, .hint, .opt { color: #b8ae9d; }
  .field input[aria-invalid=true], .field textarea[aria-invalid=true] { border-color: #ff9c8f; }
}
`;

/**
 * Builds the template of the pages.
 *
 * @param {{html: {h: Function, toHtml: (vnode: *) => string}}} config HTML helpers.
 * @returns {{render: (parts: {title: string, body: *}) => string}} Frozen module.
 */
const PageTemplate = (config) => {
  if (config === undefined || config.html === undefined) {
    throw new Error('PageTemplate needs the html helpers');
  }

  const {h, toHtml} = config.html;

  /**
   * Wraps a body in a complete document.
   *
   * @param {{title: string, body: *}} parts Title of the page and its body.
   * @returns {string} The document, ready to answer a request.
   */
  const render = ({title, body}) => `${DOCTYPE}
${toHtml(h('html', {attrs: {lang: 'es'}}, [
    h('head', [
      h('meta', {attrs: {charset: 'utf-8'}}),
      h('meta', {attrs: {name: 'viewport', content: VIEWPORT}}),
      h('title', title),
      h('style', STYLES),
    ]),
    h('body', body),
  ]))}
`;

  return Object.freeze({render});
};

export {PageTemplate};