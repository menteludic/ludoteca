/**
 * The session cookie, written with the attributes SEC-02 asks for.
 *
 * It holds the opaque token and nothing else: no name, no role, no user id. The
 * server is the one that knows who is behind a token, and it is the only one
 * that can revoke it.
 *
 * The attribute that matters is `HttpOnly`: without it, a script injected in a
 * page of the application could read the token and take the session with it.
 * `SameSite=Lax` keeps a form on another site from using the cookie, and
 * `Secure` keeps it out of a plain http request so nobody can read it on the
 * wire.
 */

/** Path the cookie is scoped to: the whole application. */
const COOKIE_PATH = '/';

/**
 * @typedef {object} SessionCookieConfig
 * @property {string} name Name of the cookie.
 * @property {boolean} secure Whether the browser may send it over http. Only a
 *   plain http test server keeps it `false`.
 */

/**
 * Builds the cookie module.
 *
 * @param {SessionCookieConfig} config Name of the cookie and the `Secure`
 *   decision, both explicit: there is no default that quietly weakens it.
 * @returns {{build: (input: {token: string, maxAgeSeconds: number}) => string,
 *   clear: () => string, read: (header: string | null) => string | null}}
 *   Frozen module.
 */
const SessionCookie = (config) => {
  if (config === undefined || typeof config.name !== 'string' || config.name === '') {
    throw new Error('SessionCookie needs a name');
  }
  if (typeof config.secure !== 'boolean') {
    throw new Error('SessionCookie needs the secure decision as a boolean');
  }

  const {name, secure} = config;

  /**
   * Builds the `Set-Cookie` value that opens a session.
   *
   * @param {{token: string, maxAgeSeconds: number}} input Token and its age.
   * @returns {string} Header value.
   */
  const build = ({token, maxAgeSeconds}) => [
    `${name}=${token}`,
    `Path=${COOKIE_PATH}`,
    'HttpOnly',
    ...(secure ? ['Secure'] : []),
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ].join('; ');

  /**
   * Builds the `Set-Cookie` value that ends a session in the browser.
   *
   * @returns {string} Header value with no age left.
   */
  const clear = () => build({token: '', maxAgeSeconds: 0});

  /**
   * Reads the token from a `Cookie` header.
   *
   * @param {string | null} header The whole header, as the browser sent it.
   * @returns {string | null} The token, or `null` when it is not there.
   */
  const read = (header) => {
    if (typeof header !== 'string' || header === '') return null;

    const found = header
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${name}=`));

    if (found === undefined) return null;

    const value = found.slice(name.length + 1).trim();

    return value === '' ? null : value;
  };

  return Object.freeze({build, clear, read});
};

/**
 * @typedef {object} SessionCookieShape
 * @property {(input: {token: string, maxAgeSeconds: number}) => string} build
 * @property {() => string} clear
 * @property {(header: string | null) => string | null} read
 */

export {SessionCookie};