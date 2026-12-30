/**
 * The letter that carries the link to choose a new password (P15, SEC-05).
 *
 * Its subject, its body and the address the link points at are the whole of this
 * module. The rules of the recovery do not know how a letter is written, and the
 * transport does not know what it says; the sentence itself lives in the
 * catalogue of texts, so this file holds the shape and not the wording.
 */

/** Path the letter links to. */
const RESET_PATH = '/reset';

/**
 * @typedef {object} ResetLetterConfig
 * @property {{mail: {reset: {subject: string, body: string}}}} messages Texts the
 *   person reads.
 * @property {string} baseUrl Public address of the application, for the link.
 */

/**
 * Builds the letter.
 *
 * @param {ResetLetterConfig} config Texts and the address of the application.
 * @returns {ResetLetterShape} Frozen module.
 */
const ResetLetter = (config) => {
  if (config === undefined || config.messages === undefined || config.baseUrl === undefined) {
    throw new Error('ResetLetter needs the messages and the address of the application');
  }

  const {messages, baseUrl} = config;

  // Builds the address the link points at, with the token in clear.
  const _linkOf = (/** @type {string} */ token) => `${baseUrl}${RESET_PATH}?token=${token}`;

  /**
   * Writes the letter that carries a link: the sentence of the catalogue with the
   * address where the person has to click.
   *
   * @param {string} token Token in clear.
   * @returns {{subject: string, text: string}} Subject and body.
   */
  const of = (token) => ({
    subject: messages.mail.reset.subject,
    text: messages.mail.reset.body.replace('{link}', _linkOf(token)),
  });

  return Object.freeze({of});
};

/**
 * @typedef {object} ResetLetterShape
 * @property {(token: string) => {subject: string, text: string}} of
 */

export {ResetLetter};
