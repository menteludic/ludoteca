/**
 * HTTP surface. Every dependency arrives from the edge: this module does not
 * read the environment, does not open the database and does not print.
 */

import {Hono} from 'hono';

/** Status of a healthy answer. */
const HTTP_OK = 200;
/** Status of an answer that says the service cannot serve yet. */
const HTTP_UNAVAILABLE = 503;
/** Status of an address that is not there. */
const HTTP_NOT_FOUND = 404;

/**
 * @typedef {{status: 'ok' | 'degraded', version: string, db: 'ok' | 'unavailable',
 *   schema: number, checkedAt: string}} HealthBody
 * @typedef {{problems: {titles: Record<string, string>, details: Record<string, string>}}} Messages
 */

/**
 * Builds the HTTP application.
 *
 * @param {object} deps Edge dependencies.
 * @param {() => Promise<HealthBody>} deps.health Returns the `/health` body.
 * @param {{nowMs: () => number}} deps.clock Reads the wall clock for the request log.
 * @param {() => string} deps.requestId Generates a request identifier.
 * @param {(event: object) => void} deps.log Writes a structured log line.
 * @param {{build: Function}} deps.problem Builds a problem body.
 * @param {Messages} deps.messages Catalogue of interface texts.
 * @param {{title: () => string, body: () => *}} [deps.notFound] Page of a missing address.
 * @param {{render: (parts: {title: string, body: *}) => string}} [deps.template] Document.
 * @returns {{handler: Hono}} Application ready to serve or to test with `handler.request`.
 */
const App = ({health, clock, requestId, log, problem, messages, notFound, template}) => {
  const handler = new Hono();

  /**
   * Answers with an RFC 9457 body.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {string} code Stable code; its status comes from the catalogue.
   * @param {string} detail Sentence for the person.
   * @returns {Response} Response typed as `application/problem+json`.
   */
  const _asProblem = (c, code, detail) => {
    const body = problem.build(code, detail);

    return c.body(
      JSON.stringify(body),
      /** @type {any} */ (body.status),
      {'content-type': 'application/problem+json'},
    );
  };

  /**
   * Marks the answer with the request it belongs to, and logs how long it took.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {() => Promise<void>} next The next handler.
   * @returns {Promise<void>} Nothing to answer.
   */
  const _handleTrace = async (c, next) => {
    const id = requestId();
    const started = clock.nowMs();

    c.header('X-Request-Id', id);
    c.header('Cache-Control', 'no-store');

    await next();

    log({
      requestId: id,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: clock.nowMs() - started,
    });
  };

  /**
   * Answers whether the application is up.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The health body.
   */
  const _handleHealth = async (c) => {
    const body = await health();

    return c.json(body, body.status === 'ok' ? HTTP_OK : HTTP_UNAVAILABLE);
  };

  /**
   * Answers a path nobody registered.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The problem body.
   */
  const _handleNotFound = (c) => {
    const wantsPage = (c.req.header('accept') ?? '').includes('text/html');

    if (wantsPage && notFound !== undefined && template !== undefined) {
      return c.html(template.render({
        title: notFound.title(),
        body: notFound.body(),
      }), /** @type {any} */ (HTTP_NOT_FOUND));
    }

    return _asProblem(c, 'NOT_FOUND', messages.problems.details.NOT_FOUND ?? 'Not found');
  };

  /**
   * Answers an error that escaped a handler, without showing it.
   *
   * @param {Error} err What escaped.
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The problem body.
   */
  const _handleError = (err, c) => {
    log({level: 'error', error: err.message, path: c.req.path});

    return _asProblem(c, 'INTERNAL', messages.problems.details.INTERNAL ?? 'Internal error');
  };

  handler.use('*', _handleTrace);
  handler.get('/health', _handleHealth);
  handler.notFound(_handleNotFound);
  handler.onError(_handleError);

  return Object.freeze({handler});
};

export {App};
