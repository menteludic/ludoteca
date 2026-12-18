/**
 * The screens a person uses with a browser: the way in, the events of the
 * organizers and the page that answers an address that is not there.
 *
 * They are separate from the JSON surface on purpose. The JSON surface answers a
 * client with a body and a status; a screen answers a browser with a page and,
 * when the state changed, a redirect — so a form can be posted twice by mistake
 * without writing twice, and the back button does not resend a login.
 */

/** Status that says the browser should look somewhere else. */
const SEE_OTHER = 303;

/** Status of a page that is fine to read. */
const PAGE_OK = 200;

/** The dependencies the screens need. */
const NEEDED = ['events', 'auth', 'users', 'cookie', 'sessionCookie', 'clock', 'template',
  'pages', 'localInstant', 'messages', 'timeText'];

/** Roles allowed to see the administration. */
const ADMIN_ROLES = ['event_admin', 'app_admin'];

/** Where a person goes after signing in. */
const ADMIN_PATH = '/admin/events';

/** Names of the form fields that become numbers of the draft. */
const NUMBERS = ['requestTtlMinutes', 'panelLoansLimit', 'panelRankingLimit'];

/**
 * @typedef {object} ScreenActionsConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {{create: Function, addSlot: Function, list: Function}} events Use cases.
 * @property {{login: Function, logout: Function, session: Function}} auth Sessions.
 * @property {{rolesOf: (userId: string) => string[]}} users Roles.
 * @property {{read: (header: string | null) => string | null}} cookie Session cookie.
 * @property {{build: (input: {token: string, maxAgeSeconds: number}) => string,
 *   clear: () => string}} sessionCookie Header of the session.
 * @property {{nowMs: () => number, toIso: (ms: number) => string}} clock Instants.
 * @property {{render: (parts: {title: string, body: *}) => string}} template Document.
 * @property {{login: *, admin: *, notFound: *}} pages Screens.
 * @property {{toIso: (written: string, zone: string) => string | null}} localInstant
 *   Wall clock of a zone as an instant.
 * @property {{problems: {details: Record<string, string>},
 *   web: {admin: Record<string, string>}}} messages Texts.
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
  const {events, auth, users, cookie, sessionCookie, clock, template, pages,
    localInstant, messages} = deps;

  /**
   * Paints one screen as a document.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {*} page Screen that answers a title and a body.
   * @param {*} view What the screen paints.
   * @returns {Response} The page.
   */
  const paint = (c, page, view) => /** @type {Response} */ (c.html(
    template.render({title: page.title(view), body: page.body(view)}),
    /** @type {any} */ (PAGE_OK),
  ));

  /**
   * Sends the browser to another address, which is how a form ends.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {string} path Where to go.
   * @returns {Response} The redirect.
   */
  const goTo = (c, path) => c.redirect(path, SEE_OTHER);

  /**
   * Reads who is asking, without answering anything.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {{userId: string, isAdmin: boolean} | null} Who it is, or nobody.
   */
  const personOf = (c) => {
    const token = cookie.read(c.req.header('cookie') ?? null);
    const outcome = auth.session({token: token ?? '', at: clock.nowMs()});

    if (!outcome.ok) return null;

    const roles = users.rolesOf(outcome.value.userId);

    return {userId: outcome.value.userId, isAdmin: ADMIN_ROLES.some((r) => roles.includes(r))};
  };

  /**
   * Gets the text of a field of a form, trimmed.
   *
   * @param {Record<string, *>} body Parsed form.
   * @param {string} name Field.
   * @returns {string} Its text, or nothing.
   */
  const textOfField = (body, name) => String(body[name] ?? '').trim();

  /**
   * Reads the form of a new event as the draft the rules expect.
   *
   * @param {Record<string, *>} body Parsed form.
   * @returns {{draft: Record<string, *>, written: Record<string, string>}} The draft
   *   and what was typed, to paint it again.
   */
  const draftOfForm = (body) => {
    /** @type {Record<string, string>} */
    const written = {
      name: textOfField(body, 'name'),
      description: textOfField(body, 'description'),
      instructions: textOfField(body, 'instructions'),
      privacyPolicy: textOfField(body, 'privacyPolicy'),
      startsAt: textOfField(body, 'startsAt'),
      endsAt: textOfField(body, 'endsAt'),
      timezone: textOfField(body, 'timezone') || 'Europe/Madrid',
      slotStart: textOfField(body, 'slotStart'),
      slotEnd: textOfField(body, 'slotEnd'),
      allowLocal: body.allowLocal === 'on' ? 'on' : 'off',
      allowGoogle: body.allowGoogle === 'on' ? 'on' : 'off',
      allowFacebook: body.allowFacebook === 'on' ? 'on' : 'off',
    };

    NUMBERS.forEach((name) => {
      written[name] = textOfField(body, name);
    });

    /** @type {Record<string, *>} */
    const draft = {
      ...written,
      startsAt: localInstant.toIso(written.startsAt, written.timezone) ?? '',
      endsAt: localInstant.toIso(written.endsAt, written.timezone) ?? '',
      requestTtlMinutes: Number(written.requestTtlMinutes),
      panelLoansLimit: Number(written.panelLoansLimit),
      panelRankingLimit: Number(written.panelRankingLimit),
      allowLocal: written.allowLocal === 'on',
      allowGoogle: written.allowGoogle === 'on',
      allowFacebook: written.allowFacebook === 'on',
    };

    return {draft, written};
  };

  /**
   * Paints the administration with a draft and its mistakes.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {{draft?: Record<string, string>, errors?: Record<string, string>}} [extra]
   *   What to paint besides the list.
   * @returns {Response} The page.
   */
  const paintAdmin = (c, extra = {}) => paint(c, pages.admin, {
    events: events.list(clock.toIso(clock.nowMs())).map((/** @type {*} */ event) => {
      const {id, name, state, startsAt, endsAt, timezone} = /** @type {*} */ (event);

      return {id, name, state,
        startsText: deps.timeText(startsAt, timezone),
        endsText: deps.timeText(endsAt, timezone)};
    }),
    draft: extra.draft ?? pages.admin.emptyDraft,
    errors: extra.errors ?? {},
  });

  /**
   * Serves the way in, and sends somebody already inside to their events.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The form or a redirect.
   */
  const handleLoginForm = (c) => {
    const person = personOf(c);

    return person !== null && person.isAdmin
      ? goTo(c, ADMIN_PATH)
      : paint(c, pages.login, {email: '', failed: false});
  };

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

    return paintAdmin(c);
  };

  /**
   * Writes the event of the form, with its first window when one was given.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The public page, or the form with the mistake.
   */
  const handleAdminCreate = async (c) => {
    const person = personOf(c);

    if (person === null) return goTo(c, '/login');

    const {draft, written} = draftOfForm(await c.req.parseBody());
    const created = events.create(draft, person.userId);

    if (!created.ok) {
      const field = created.error.params?.field ?? '';
      const sentence = messages.problems.details[created.error.code] ?? '';

      return paintAdmin(c, {draft: written, errors: {[field]: sentence}});
    }

    const zone = /** @type {string} */ (draft.timezone);
    const slotStart = localInstant.toIso(written.slotStart ?? '', zone);
    const slotEnd = localInstant.toIso(written.slotEnd ?? '', zone);

    if (slotStart !== null && slotEnd !== null) {
      events.addSlot(created.value.id, {startsAt: slotStart, endsAt: slotEnd});
    }

    return goTo(c, `/events/${created.value.id}`);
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