/**
 * The screens a person uses with a browser: the way in, and the list of the
 * events with the alta of a new one.
 *
 * They are separate from the JSON surface on purpose. The JSON surface answers a
 * client with a body and a status; a screen answers a browser with a page and,
 * when the state changed, a redirect — so a form can be posted twice by mistake
 * without writing twice, and the back button does not resend a login.
 *
 * The screen of one event lives in `event-screens.js`, and what every screen
 * shares — how a page is painted, who is asking, how a form is read — in
 * `screen-support.js`.
 */

import {ScreenSupport} from './screen-support.js';

/** The dependencies the screens need. */
const NEEDED = ['events', 'auth', 'cookie', 'sessionCookie', 'clock', 'localInstant',
  'pages', 'timeText'];

/** Where a person goes after signing in. */
const ADMIN_PATH = '/admin/events';

/**
 * @typedef {object} ScreenActionsConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../app/events.js').EventsUseShape} events Use cases.
 * @property {import('../app/catalogue.js').CatalogueUseShape} catalogue Use cases of the
 *   catalogue, which the screen of the catalogue reads.
 * @property {{login: Function, logout: Function, session: Function}} auth Sessions.
 * @property {{rolesOf: (userId: string) => string[]}} users Roles.
 * @property {{read: (header: string | null) => string | null}} cookie Session cookie.
 * @property {{build: (input: {token: string, maxAgeSeconds: number}) => string,
 *   clear: () => string}} sessionCookie Header of the session.
 * @property {{nowMs: () => number, toIso: (ms: number) => string}} clock Instants.
 * @property {{render: (parts: {title: string, body: *}) => string}} template Document.
 * @property {{login: *, admin: *, notFound: *, eventAdmin: *, catalogue: *}} pages Screens.
 * @property {{toIso: (written: string, zone: string) => string | null,
 *   toWritten: (iso: string, zone: string) => string | null}} localInstant Wall clocks.
 * @property {(iso: string, zone: string) => string} timeText Writes an instant.
 */

/**
 * Builds the handlers of the screens.
 *
 * @param {ScreenActionsConfig} config Dependencies, all of them injected.
 * @returns {Object<string, Function>} Frozen set of named handlers.
 */
const ScreenActions = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('ScreenActions needs dependencies');

  const {requireAll} = dependencies;
  const deps = requireAll('ScreenActions', NEEDED, config ?? {});
  const {events, auth, cookie, sessionCookie, clock, localInstant, pages, timeText} = deps;
  const {paint, goTo, personOf, textOfField, draftOfForm} = ScreenSupport(config);

  /**
   * Paints the administration with a draft and its mistakes.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {{draft?: Record<string, string>, errors?: Array<{field: string, code: string}>,
   *   refused?: boolean}} [extra] What to paint besides the list.
   * @returns {Response} The page.
   */
  const _paintAdmin = (c, extra = {}) => paint(c, pages.admin, {
    events: events.list(clock.toIso(clock.nowMs())).map((/** @type {*} */ event) => {
      const {id, name, state, startsAt, endsAt, timezone} = /** @type {*} */ (event);

      return {id, name, state,
        startsText: timeText(startsAt, timezone),
        endsText: timeText(endsAt, timezone)};
    }),
    draft: extra.draft ?? pages.admin.emptyDraft,
    errors: extra.errors ?? [],
    refused: extra.refused ?? false,
  });

  /**
   * Serves the way in, and sends somebody already inside to their events.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The form or a redirect.
   */
  const handleLoginForm = (c) => {
    const person = personOf(c);

    if (person !== null && person.isAdmin) return goTo(c, ADMIN_PATH);

    return paint(c, pages.login, {
      email: '',
      failed: false,
      googleFailed: c.req.query('google') === 'failed',
      canGoogle: canGoogleAt(clock.nowMs()),
    });
  };

  /**
   * Tells whether the event that is open lets people in with Google (RF-103).
   *
   * @param {number} at Instant the screen is asked at.
   * @returns {boolean} True when the way in with Google is offered.
   */
  const canGoogleAt = (at) => events.stateAt(clock.toIso(at)).open?.allowGoogle === true;

  /**
   * Opens a session from the form and sends the browser to the events.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The redirect or the form with the refusal.
   */
  const handleLoginSubmit = async (c) => {
    const body = await c.req.parseBody();
    const email = textOfField(body, 'email');
    const password = textOfField(body, 'password');
    const outcome = auth.login({email, password, at: clock.nowMs()});

    if (!outcome.ok) return paint(c, pages.login, {email, failed: true});

    c.header('Set-Cookie', sessionCookie.build({
      token: outcome.value.token,
      maxAgeSeconds: outcome.value.maxAgeSeconds,
    }));

    return goTo(c, ADMIN_PATH);
  };

  /**
   * Closes the session and sends the browser back to the way in.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The redirect.
   */
  const handleLogout = async (c) => {
    const token = cookie.read(c.req.header('cookie') ?? null);

    await auth.logout({token: token ?? '', at: clock.nowMs()});
    c.header('Set-Cookie', sessionCookie.clear());

    return goTo(c, '/login');
  };

  /**
   * Serves the list of events with the form of a new one.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The page or a refusal.
   */
  const handleAdminList = (c) => {
    const person = personOf(c);

    if (person === null) return goTo(c, '/login');
    if (!person.isAdmin) return goTo(c, ADMIN_PATH);

    return _paintAdmin(c);
  };

  /**
   * Writes the event of the form, with its first window when one was given.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The screen of the event, or the form with the mistake.
   */
  const handleAdminCreate = async (c) => {
    const person = personOf(c);

    if (person === null) return goTo(c, '/login');

    const {draft, written} = draftOfForm(await c.req.parseBody());
    const created = events.create(draft, person.userId);

    if (!created.ok) {
      return _paintAdmin(c, {draft: written, errors: created.error.params?.fields ?? [],
        refused: true});
    }

    const zone = /** @type {string} */ (draft.timezone);
    const slotStart = localInstant.toIso(written.slotStart ?? '', zone);
    const slotEnd = localInstant.toIso(written.slotEnd ?? '', zone);

    if (slotStart !== null && slotEnd !== null) {
      events.addSlot(created.value.id, {startsAt: slotStart, endsAt: slotEnd});
    }

    return goTo(c, `/admin/events/${created.value.id}`);
  };

  return Object.freeze({
    handleLoginForm,
    handleLoginSubmit,
    handleLogout,
    handleAdminList,
    handleAdminCreate,
  });
};

export {ScreenActions};
