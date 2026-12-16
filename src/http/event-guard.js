/**
 * What every answer of the event routes shares: who may ask, and how an outcome
 * becomes a response.
 *
 * The session and the role are asked here, once, so no handler forgets to ask
 * and no handler answers a problem in its own way. The public page is the one
 * handler that does not come through here, because it deliberately asks
 * nothing.
 */

/** Roles allowed to change an event. */
const ADMIN_ROLES = ['event_admin', 'app_admin'];

/** The dependencies the guard needs. */
const NEEDED = ['users', 'auth', 'cookie', 'clock', 'problem', 'messages', 'timeText'];

/**
 * @typedef {object} EventGuardConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../infra/sqlite/users.js').UsersShape} users Accounts and roles.
 * @property {{session: (input: {token: string, at: number})
 *   => import('../domain/result.js').Outcome}} auth Sessions of the app.
 * @property {{read: (header: string | null) => string | null}} cookie Session cookie.
 * @property {{nowMs: () => number, toIso: (ms: number) => string}} clock Instants.
 * @property {{build: (code: string, detail: string) => object}} problem Problem body.
 * @property {{problems: {details: Record<string, string>}}} messages Texts.
 * @property {(iso: string, zone: string) => string} timeText Writes an instant.
 */

/**
 * Builds the helpers of the event routes.
 *
 * @param {EventGuardConfig} config Dependencies, all of them injected.
 * @returns {EventGuardShape} Frozen helpers.
 */
const EventGuard = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('EventGuard needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('EventGuard', NEEDED, config ?? {});
  const {users, auth, cookie, clock, problem, messages, timeText} = deps;

  /**
   * Writes one problem body with the sentence of the catalogue.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {string} code Stable code of the catalogue.
   * @param {{field?: string}} [params] Values the sentence may need.
   * @returns {Response} Problem response.
   */
  const answerProblem = (c, code, params) => {
    const detail = messages.problems.details[code] ?? 'Algo ha fallado.';
    const body = problem.build(code, detail);

    c.header('X-Request-Code', code);
    if (params?.field !== undefined) c.header('X-Request-Field', String(params.field));

    return c.body(JSON.stringify(body), /** @type {any} */ (body.status),
      {'content-type': 'application/problem+json'});
  };

  /**
   * Answers the outcome of a case of use with the body its route promises.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {import('../domain/result.js').Outcome} outcome The outcome.
   * @param {number} status What to answer when it went well.
   * @param {(value: *) => object} bodyOf Turns the value into the body.
   * @returns {Response} The answer.
   */
  const answerOutcome = (c, outcome, status, bodyOf) => (outcome.ok
    ? c.json(bodyOf(outcome.value), /** @type {any} */ (status))
    : answerProblem(c, outcome.error.code, outcome.error.params));

  /**
   * Reads the body of the request, or an empty object when it is not JSON.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<*>} The body.
   */
  const bodyOf = async (c) => c.req.json().catch(() => ({}));

  /**
   * Reads who is asking, and whether that person may change an event.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {{userId: string} | {refusal: Response}} Who it is, or the answer.
   */
  const adminOf = (c) => {
    const token = cookie.read(c.req.header('cookie') ?? null);
    const outcome = auth.session({token: token ?? '', at: clock.nowMs()});

    if (!outcome.ok) return {refusal: answerProblem(c, outcome.error.code)};

    const roles = users.rolesOf(outcome.value.userId);
    const allowed = ADMIN_ROLES.some((role) => roles.includes(role));

    return allowed ? {userId: outcome.value.userId} : {refusal: answerProblem(c, 'FORBIDDEN')};
  };

  /**
   * Tells whether a session was found, narrowing the union.
   *
   * @param {{userId: string} | {refusal: Response}} found What the session gave.
   * @returns {found is {userId: string}} True when there is a user behind it.
   */
  const hasUser = (found) => 'userId' in found;

  /**
   * Answers a body that did not pass its schema, naming its first bad field.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {{error: {issues: Array<{path: Array<string | number>}>}}} parsed Result of the
   *   schema.
   * @returns {Response} The refusal.
   */
  const answerSchema = (c, parsed) => {
    const first = parsed.error.issues[0] ?? {path: []};

    return answerProblem(c, 'VALIDATION', {field: String(first.path[0] ?? 'body')});
  };

  /**
   * Reads the instant a request is answered at.
   *
   * @returns {string} The instant, ISO.
   */
  const instant = () => clock.toIso(clock.nowMs());

  return Object.freeze({answerProblem, answerOutcome, bodyOf, adminOf, hasUser, answerSchema,
    instant, timeText});
};

/**
 * @typedef {object} EventGuardShape
 * @property {(c: *, code: string, params?: {field?: string}) => Response} answerProblem
 * @property {(c: *, outcome: import('../domain/result.js').Outcome, status: number,
 *   bodyOf: (value: *) => object) => Response} answerOutcome
 * @property {(c: *) => Promise<*>} bodyOf
 * @property {(c: *) => {userId: string} | {refusal: Response}} adminOf
 * @property {(found: {userId: string} | {refusal: Response}) => boolean} hasUser
 * @property {(c: *, parsed: {error: {issues: Array<{path: Array<string | number>}>}})
 *   => Response} answerSchema
 * @property {() => string} instant
 * @property {(iso: string, zone: string) => string} timeText
 */

export {EventGuard};