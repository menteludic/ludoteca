/**
 * The screen of one event: its settings, its windows and whether it is open
 * (RF-301, RF-302, RF-304).
 *
 * Every action is a `POST` that ends in a redirect, so a reload does not write
 * twice. A refusal that names a field paints the settings form again with its
 * summary; a refusal that is not a field — a window that does not fit, an event
 * with nothing to close — paints the same screen with a line at the top.
 *
 * The use cases are the same ones the JSON surface calls; only the answer
 * changes, from a body and a status to a page and a redirect.
 */

import {ScreenSupport} from './screen-support.js';

/** The dependencies the screens need. */
const NEEDED = ['events', 'clock', 'localInstant', 'pages', 'timeText'];

/** Where a person goes when the event is not there, or when they are not an admin. */
const ADMIN_PATH = '/admin/events';

/**
 * @typedef {object} EventScreensConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../app/events.js').EventsUseShape} events Use cases.
 * @property {{nowMs: () => number, toIso: (ms: number) => string}} clock Instants.
 * @property {{session: Function}} auth Sessions of the app.
 * @property {{rolesOf: (userId: string) => string[]}} users Roles.
 * @property {{read: (header: string | null) => string | null}} cookie Session cookie.
 * @property {{render: (parts: {title: string, body: *}) => string}} template Document.
 * @property {{toIso: (written: string, zone: string) => string | null,
 *   toWritten: (iso: string, zone: string) => string | null}} localInstant Wall clocks.
 * @property {{eventAdmin: *}} pages The screen of one event.
 * @property {(iso: string, zone: string) => string} timeText Writes an instant.
 */

/**
 * Builds the handlers of the screen of one event.
 *
 * @param {EventScreensConfig} config Dependencies, all of them injected.
 * @returns {Object<string, Function>} Frozen set of named handlers.
 */
const EventScreens = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('EventScreens needs dependencies');

  const {requireAll} = dependencies;
  const deps = requireAll('EventScreens', NEEDED, config ?? {});
  const {events, clock, localInstant, pages, timeText} = deps;
  const {paint, goTo, personOf, textOfField, draftOfForm} = ScreenSupport(config);

  /**
   * Answers why the request may not go on, or nothing when an admin asks.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response | null} The refusal, or `null`.
   */
  const _refusalOf = (c) => {
    const person = personOf(c);

    if (person === null) return goTo(c, '/login');

    return person.isAdmin ? null : goTo(c, ADMIN_PATH);
  };

  /**
   * Reads the settings of an event as the form writes them.
   *
   * @param {*} view What the use case answered.
   * @returns {Record<string, string>} The draft of the form.
   */
  const _writtenOf = (view) => ({
    name: view.name,
    description: view.description,
    instructions: view.instructions,
    privacyPolicy: view.privacyPolicy,
    startsAt: localInstant.toWritten(view.startsAt, view.timezone) ?? '',
    endsAt: localInstant.toWritten(view.endsAt, view.timezone) ?? '',
    timezone: view.timezone,
    requestTtlMinutes: String(view.requestTtlMinutes),
    panelLoansLimit: String(view.panelLoansLimit),
    panelRankingLimit: String(view.panelRankingLimit),
    allowLocal: view.allowLocal ? 'on' : 'off',
    allowGoogle: view.allowGoogle ? 'on' : 'off',
    allowFacebook: view.allowFacebook ? 'on' : 'off',
    slotStart: '',
    slotEnd: '',
  });

  /**
   * Binds the zone to a window, leaving a function of the window: the zone is
   * the same for every window of the event.
   *
   * @param {string} zone IANA zone name of the event.
   * @returns {(slot: {id: string, startsAt: string, endsAt: string}) => *} The builder.
   */
  const _slotWith = (zone) => (slot) => ({
    id: slot.id,
    startsText: timeText(slot.startsAt, zone),
    endsText: timeText(slot.endsAt, zone),
  });

  /**
   * Paints the screen of one event with what the last action left behind.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {string} id Event identifier.
   * @param {{draft?: Record<string, string>, errors?: Array<{field: string, code: string}>,
   *   refused?: boolean, slotDraft?: Record<string, string>,
   *   slotError?: {field: string, code: string} | null, notice?: string | null}} [extra]
   *   What to paint besides the event.
   * @returns {Response} The page, or a redirect when the event is not there.
   */
  const _paintEventAdmin = (c, id, extra = {}) => {
    const found = events.adminView(id, clock.toIso(clock.nowMs()));

    if (!found.ok) return goTo(c, ADMIN_PATH);

    const view = /** @type {*} */ (found.value);

    return paint(c, pages.eventAdmin, {
      id: view.id,
      name: view.name,
      state: view.state,
      startsText: timeText(view.startsAt, view.timezone),
      endsText: timeText(view.endsAt, view.timezone),
      draft: extra.draft ?? _writtenOf(view),
      errors: extra.errors ?? [],
      refused: extra.refused ?? false,
      slots: view.slots.map(_slotWith(view.timezone)),
      slotDraft: extra.slotDraft ?? {startsAt: '', endsAt: ''},
      slotError: extra.slotError ?? null,
      notice: extra.notice ?? null,
      closedByHand: view.closedByHand,
    });
  };

  /**
   * Serves the screen of one event.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The page or a refusal.
   */
  const handleAdminEvent = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    return _paintEventAdmin(c, c.req.param('id') ?? '');
  };

  /**
   * Rewrites the settings of an event.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The screen, or the form with its mistakes.
   */
  const handleAdminUpdate = async (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const id = c.req.param('id') ?? '';
    const {draft, written} = draftOfForm(await c.req.parseBody());
    const updated = events.update(id, draft);

    if (!updated.ok) {
      return updated.error.code === 'NOT_FOUND'
        ? goTo(c, ADMIN_PATH)
        : _paintEventAdmin(c, id, {draft: written,
          errors: updated.error.params?.fields ?? [], refused: true});
    }

    return goTo(c, `/admin/events/${id}`);
  };

  /**
   * Adds a window to an event.
   *
   * The zone is read from the event, not from the form: the person writes a wall
   * clock and the event says what it means.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The screen, or the form with its mistake.
   */
  const handleAdminAddSlot = async (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const id = c.req.param('id') ?? '';
    const found = events.adminView(id, clock.toIso(clock.nowMs()));

    if (!found.ok) return goTo(c, ADMIN_PATH);

    const body = await c.req.parseBody();
    const zone = /** @type {*} */ (found.value).timezone;
    const typed = {startsAt: textOfField(body, 'startsAt'), endsAt: textOfField(body, 'endsAt')};
    const added = events.addSlot(id, {
      startsAt: localInstant.toIso(typed.startsAt, zone) ?? '',
      endsAt: localInstant.toIso(typed.endsAt, zone) ?? '',
    });

    if (!added.ok) {
      return added.error.code === 'NOT_FOUND'
        ? goTo(c, ADMIN_PATH)
        : _paintEventAdmin(c, id, {slotDraft: typed,
          slotError: {field: 'slot', code: String(added.error.params?.field ?? '')}});
    }

    return goTo(c, `/admin/events/${id}`);
  };

  /**
   * Takes a window out of an event.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The screen.
   */
  const handleAdminRemoveSlot = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const id = c.req.param('id') ?? '';
    const removed = events.removeSlot(id, c.req.param('slotId') ?? '');

    return removed.ok
      ? goTo(c, `/admin/events/${id}`)
      : _paintEventAdmin(c, id, {notice: removed.error.code});
  };

  /**
   * Closes an event by hand, until the end of the window in course.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The screen.
   */
  const handleAdminClose = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const id = c.req.param('id') ?? '';
    const closed = events.close(id, clock.toIso(clock.nowMs()));

    return closed.ok
      ? goTo(c, `/admin/events/${id}`)
      : _paintEventAdmin(c, id, {notice: closed.error.code});
  };

  /**
   * Lifts the manual close of an event.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The screen.
   */
  const handleAdminReopen = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const id = c.req.param('id') ?? '';
    const reopened = events.reopen(id);

    return reopened.ok
      ? goTo(c, `/admin/events/${id}`)
      : _paintEventAdmin(c, id, {notice: reopened.error.code});
  };

  return Object.freeze({
    handleAdminEvent,
    handleAdminUpdate,
    handleAdminAddSlot,
    handleAdminRemoveSlot,
    handleAdminClose,
    handleAdminReopen,
  });
};

export {EventScreens};
