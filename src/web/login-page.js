/**
 * The way in, for the people who organize.
 *
 * A plain form: a browser posts it, the server answers with the cookie and a
 * redirect. No JavaScript, and no password in the URL — always a POST.
 */

/**
 * @typedef {object} LoginView
 * @property {string} email What was typed, so a failed attempt does not empty it.
 * @property {boolean} failed True when the attempt was refused.
 * @property {boolean} [canGoogle] True when the event that is open lets people in
 *   with Google (RF-103).
 * @property {boolean} [googleFailed] True when Google sent the person back with a
 *   failure.
 */

/**
 * Builds the page that asks for the credentials.
 *
 * @param {{html: {h: Function},
 *   messages: {web: {login: Record<string, string>}}}} config Texts and nodes.
 * @returns {{title: () => string, body: (view: LoginView) => *}} Frozen module.
 */
const LoginPage = (config) => {
  if (config === undefined || config.html === undefined || config.messages === undefined) {
    throw new Error('LoginPage needs the html helpers and the messages');
  }

  const {h} = config.html;
  const texts = /** @type {Record<string, string>} */ (config.messages.web.login);

  /**
   * Reads a sentence of the catalogue.
   *
   * @param {string} key Name of the sentence.
   * @returns {string} The sentence.
   */
  const _text = (key) => texts[key] ?? '';

  /**
   * Builds one labelled field.
   *
   * @param {{name: string, label: string, type: string, value?: string}} field Field.
   * @returns {*} The label and its input.
   */
  const _fieldOf = ({name, label, type, value}) => h('div.field', [
    h('label', {attrs: {for: name}}, [label,
      h('span.mark', {attrs: {'aria-hidden': 'true'}}, ' *')]),
    h('input', {attrs: {id: name, name, type, value: value ?? '', required: 'required',
      autocomplete: type === 'password' ? 'current-password' : 'username'}}),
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
   * @param {LoginView} view What the attempt left behind.
   * @returns {*} The nodes.
   */
  const body = (view) => [
    h('main', {attrs: {id: 'contenido'}}, [
      h('h1', _text('heading')),
      h('p.lead', _text('lead')),
      view.failed ? h('div.summary', {attrs: {id: 'resumen', role: 'alert', tabindex: '-1'}},
        h('p', _text('failed'))) : null,
      view.googleFailed === true ? h('div.summary',
        {attrs: {id: 'resumen', role: 'alert', tabindex: '-1'}},
        h('p', _text('googleFailed'))) : null,
      view.canGoogle === true ? _googleWayIn() : null,
      h('p.note', _text('requiredNote')),
      h('form', {attrs: {method: 'post', action: '/login'}}, [
        _fieldOf({name: 'email', label: _text('email'), type: 'email', value: view.email}),
        _fieldOf({name: 'password', label: _text('password'), type: 'password'}),
        h('p', h('button', {attrs: {type: 'submit'}}, _text('submit'))),
      ]),
    ]),
  ];

  /**
   * Builds the way in with Google: a plain link, so there is no JavaScript and
   * nothing to post (RF-102).
   *
   * @returns {*} The link and the sentence that separates it from the form.
   */
  const _googleWayIn = () => h('div.google', [
    h('a.button', {attrs: {href: '/auth/google', rel: 'nofollow'}}, _text('google')),
    h('p.note', _text('orPassword')),
  ]);

  return Object.freeze({title, body});
};

export {LoginPage};