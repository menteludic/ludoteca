/**
 * What each answer of the event routes does (RF-301..RF-310).
 *
 * Every handler has a name and lives here, away from the paths, so it can be
 * called with a context built by hand instead of through a server.
 *
 * The administrator routes ask for a session and for a role; the guard does it,
 * once, so no handler forgets. The public one asks for neither, because it is
 * the page somebody opens from a poster (RF-307).
 */

import {z} from 'zod';

/** What a successful create answers. */
const CREATED = 201;
/** What a successful read answers. */
const OK_STATUS = 200;

/** The draft of an event, as it may arrive from the administration form. */
const DRAFT = z.object({
  name: z.string(),
  description: z.string(),
  instructions: z.string(),
  privacyPolicy: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  timezone: z.string(),
  allowLocal: z.boolean(),
  allowGoogle: z.boolean(),
  allowFacebook: z.boolean(),
  requestTtlMinutes: z.number(),
  panelLoansLimit: z.number(),
  panelRankingLimit: z.number(),
});

/** A window of an event, as it may arrive from the form. */
const SLOT = z.object({startsAt: z.string(), endsAt: z.string()});

/** The dependencies the handlers need. */
const NEEDED = ['events', 'guard', 'page', 'template'];

/**
 * @typedef {object} EventActionsConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../app/events.js').EventsUseShape} events Use cases.
 * @property {import('./event-guard.js').EventGuardShape} guard Session, role and answers.
 * @property {{title: (view: *) => string, body: (view: *) => *}} page Body and title
 *   of the public page of an event.
 * @property {{render: (parts: {title: string, body: *}) => string}} template The
 *   document around any page.
 */

/**
 * Builds the handlers of the event routes.
 *
 * @param {EventActionsConfig} config Dependencies, all of them injected.
 * @returns {{handleListEvents: (c: *) => Response,
 *   handleCreateEvent: (c: *) => Promise<Response>,
 *   handleUpdateEvent: (c: *) => Promise<Response>,
 *   handleAddSlot: (c: *) => Promise<Response>,
 *   handleRemoveSlot: (c: *) => Response,
 *   handleCloseEvent: (c: *) => Response,
 *   handleReopenEvent: (c: *) => Response,
 *   handleOpenEvent: (c: *) => Response,
 *   handlePublicEvent: (c: *) => Promise<Response>}} Frozen set of handlers.
 */
const EventActions = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('EventActions needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('EventActions', NEEDED, config ?? {});
  const {events, guard, page, template} = deps;

  /**
   * Answers why there is nobody behind the request, when there is nobody.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response | null} The refusal, or `null` when an administrator asks.
   */
  const _refusalOf = (c) => {
    const who = guard.adminOf(c);

    return guard.hasUser(who) ? null : /** @type {{refusal: Response}} */ (who).refusal;
  };

  /**
   * Lists the events, the newest first (administration).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The list.
   */
  const handleListEvents = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    return c.json({events: events.list(guard.instant())}, /** @type {any} */ (OK_STATUS));
  };

  /**
   * Creates an event (RF-301).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} Created, with its identifier.
   */
  const handleCreateEvent = async (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const parsed = DRAFT.safeParse(await guard.bodyOf(c));

    if (!parsed.success) return guard.answerSchema(c, parsed);

    const who = /** @type {{userId: string}} */ (guard.adminOf(c));

    return guard.answerOutcome(c, events.create(parsed.data, who.userId), CREATED,
      (/** @type {*} */ value) => ({event: value}));
  };

  /**
   * Rewrites an event (RF-301).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The outcome.
   */
  const handleUpdateEvent = async (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const parsed = DRAFT.safeParse(await guard.bodyOf(c));

    if (!parsed.success) return guard.answerSchema(c, parsed);

    return guard.answerOutcome(c, events.update(c.req.param('id') ?? '', parsed.data),
      OK_STATUS, () => ({}));
  };

  /**
   * Adds a window to an event (RF-302).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} Created, with the identifier of the slot.
   */
  const handleAddSlot = async (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const parsed = SLOT.safeParse(await guard.bodyOf(c));

    if (!parsed.success) return guard.answerSchema(c, parsed);

    return guard.answerOutcome(c, events.addSlot(c.req.param('id') ?? '', parsed.data),
      CREATED, (/** @type {*} */ value) => ({slot: value}));
  };

  /**
   * Takes a window out of an event.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The outcome.
   */
  const handleRemoveSlot = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    return guard.answerOutcome(c, events.removeSlot(c.req.param('id') ?? '',
      c.req.param('slotId') ?? ''), OK_STATUS, () => ({}));
  };

  /**
   * Closes an event by hand, until the end of the slot in course (RF-304).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} Until when it is closed.
   */
  const handleCloseEvent = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    const _closedUntilOf = (/** @type {*} */ value) => ({
      closedUntil: /** @type {{until: string}} */ (value).until,
    });

    return guard.answerOutcome(c, events.close(c.req.param('id') ?? '', guard.instant()),
      OK_STATUS, _closedUntilOf);
  };

  /**
   * Lifts a manual close (RF-304).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The outcome.
   */
  const handleReopenEvent = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    return guard.answerOutcome(c, events.reopen(c.req.param('id') ?? ''), OK_STATUS, () => ({}));
  };

  /**
   * Says which event is open right now, and whether two wanted to be (RF-305).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The event that is open, if any.
   */
  const handleOpenEvent = (c) => {
    const refusal = _refusalOf(c);

    if (refusal !== null) return refusal;

    return c.json(events.stateAt(guard.instant()), /** @type {any} */ (OK_STATUS));
  };

  /**
   * Tells whether the caller is a browser that wants the page, not the data.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {boolean} True when it asks for HTML.
   */
  const _wantsHtml = (c) => (c.req.header('accept') ?? '').includes('text/html');

  /**
   * Adds the instants written the way the page shows them, in the zone of the
   * event: the page paints, it does not decide what an instant is.
   *
   * @param {*} view What the public view answered.
   * @param {import('./event-guard.js').EventGuardShape} guard Helpers of the routes.
   * @returns {*} The same view, with its times written.
   */
  const _withTimes = (view, guard) => {
    const zone = view.timezone;

    return {
      ...view,
      startsAtText: guard.timeText(view.startsAt, zone),
      endsAtText: guard.timeText(view.endsAt, zone),
      nextSlot: view.nextSlot === null
        ? null
        : {
          ...view.nextSlot,
          startsText: guard.timeText(view.nextSlot.startsAt, zone),
          endsText: guard.timeText(view.nextSlot.endsAt, zone),
        },
    };
  };

  /**
   * Serves the page of the event without a session (RF-307).
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The page or the data.
   */
  const handlePublicEvent = async (c) => {
    const outcome = events.publicView(c.req.param('id') ?? '', guard.instant());

    if (!outcome.ok) return guard.answerProblem(c, outcome.error.code, outcome.error.params);

    const view = /** @type {*} */ (outcome.value);

    // A browser asks for HTML, and that is the page over the poster (RF-307).
    if (_wantsHtml(c)) {
      const written = _withTimes(view, guard);

      return c.html(template.render({title: page.title(written), body: page.body(written)}));
    }

    return c.json({event: view}, /** @type {any} */ (OK_STATUS));
  };

  return Object.freeze({
    handleListEvents, handleCreateEvent, handleUpdateEvent, handleAddSlot, handleRemoveSlot,
    handleCloseEvent, handleReopenEvent, handlePublicEvent, handleOpenEvent,
  });
};

export {EventActions};