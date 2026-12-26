/**
 * What every screen shares: how a page is painted, how a form ends, who is
 * asking, and how the form of an event is read.
 *
 * It is one module because the three screens — the way in, the list and the
 * screen of one event — ask the same questions in the same way; a second copy
 * would be a second place to fix.
 */

/** Status that says the browser should look somewhere else. */
const SEE_OTHER = 303;

/** Status of a page that is fine to read. */
const PAGE_OK = 200;

/** The dependencies the shared helpers need. */
const NEEDED = ['auth', 'users', 'cookie', 'clock', 'template', 'localInstant'];

/** Roles allowed to see the administration. */
const ADMIN_ROLES = ['event_admin', 'app_admin'];

/** Names of the form fields that become numbers of the draft. */
const NUMBERS = ['requestTtlMinutes', 'panelLoansLimit', 'panelRankingLimit'];

/**
 * @typedef {object} ScreenSupportConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {{session: Function}} auth Sessions of the app.
 * @property {{rolesOf: (userId: string) => string[]}} users Roles.
 * @property {{read: (header: string | null) => string | null}} cookie Session cookie.
 * @property {{nowMs: () => number, toIso: (ms: number) => string}} clock Instants.
 * @property {{render: (parts: {title: string, body: *}) => string}} template Document.
 * @property {{toIso: (written: string, zone: string) => string | null}} localInstant
 *   Wall clock of a zone as an instant.
 */

/**
 * Builds the shared helpers of the screens.
 *
 * @param {ScreenSupportConfig} config Dependencies, all of them injected.
 * @returns {{paint: (c: *, page: *, view: *) => Response,
 *   goTo: (c: *, path: string) => Response,
 *   personOf: (c: *) => {userId: string, isAdmin: boolean} | null,
 *   textOfField: (body: Record<string, *>, name: string) => string,
 *   draftOfForm: (body: Record<string, *>) => {draft: Record<string, *>,
 *   written: Record<string, string>}}} Frozen helpers.
 */
const ScreenSupport = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('ScreenSupport needs dependencies');

  const {requireAll} = dependencies;
  const deps = requireAll('ScreenSupport', NEEDED, config ?? {});
  const {auth, users, cookie, clock, template, localInstant} = deps;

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
   * Reads the form of an event as the draft the rules expect.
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

  return Object.freeze({paint, goTo, personOf, textOfField, draftOfForm});
};

export {ScreenSupport};
