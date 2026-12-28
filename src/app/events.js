/**
 * What an organizer does with an event (RF-301..RF-310).
 *
 * The rules live in `domain/event-config.js` and `domain/event-state.js`; this
 * file only decides the order in which they are asked and turns the answer into
 * one of the two outcomes the routes know: a value or a code from the catalogue.
 *
 * The public view is built here and not in the route, because it is a decision:
 * the page anybody can open carries the name, the description, the instructions
 * and whether it is open — and nothing else. The panel limits, the blocking time
 * and who created it stay behind the session.
 */

/** The dependencies the use cases need. */
const NEEDED = ['events', 'config', 'slots', 'state', 'result', 'clock'];

/**
 * @typedef {object} EventsUseConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../infra/sqlite/events.js').EventsShape} events Repository.
 * @property {import('../domain/event-config.js').EventConfigShape} config Rules of a draft.
 * @property {import('../domain/event-slots.js').EventSlotsShape} slots Rules of a window.
 * @property {import('../domain/event-state.js').EventStateShape} state When it is open.
 * @property {import('../domain/result.js').ResultShape} result Value or code.
 * @property {() => string} clock Current instant, ISO.
 */

/**
 * Builds the use cases.
 *
 * @param {EventsUseConfig} config Dependencies, all of them injected.
 * @returns {EventsUseShape} Frozen module.
 */
const Events = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Events needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Events', NEEDED, config ?? {});
  const {events, config: rules, slots: slotRules, state, result, clock} = deps;
  const {ok, fail} = result;

  /**
   * Refuses a draft, naming every field that is wrong, or says it is fine.
   *
   * The first field travels on its own as well, so the JSON surface keeps the
   * `field` it has always answered with; the whole list is what the screen
   * needs to list every mistake in its summary.
   *
   * @param {object} draft Fields of the event.
   * @returns {Outcome | null} The refusal, or `null` when the draft passes.
   */
  const _refusedDraft = (draft) => {
    const found = rules.refusals(draft);
    const first = found[0];

    return first === undefined
      ? null
      : fail('VALIDATION', {field: first.field, fields: found});
  };

  /**
   * Creates an event, or answers every field it is refused for.
   *
   * @param {object} draft Fields of the event.
   * @param {string | null} createdBy Account that writes it.
   * @returns {Outcome} The identifier or the refusal.
   */
  const create = (draft, createdBy = null) => {
    const refusal = _refusedDraft(draft);

    if (refusal !== null) return refusal;

    return ok({id: events.create({...draft, createdBy}, clock())});
  };

  /**
   * Rewrites an event, if its draft passes and it is there.
   *
   * @param {string} id Event identifier.
   * @param {object} draft Fields of the event.
   * @returns {Outcome} True, or the reason.
   */
  const update = (id, draft) => {
    const refusal = _refusedDraft(draft);

    if (refusal !== null) return refusal;

    return events.update(id, draft) ? ok(true) : fail('NOT_FOUND');
  };

  /**
   * Adds a window to an event, if it fits and does not overlap another.
   *
   * @param {string} eventId Event identifier.
   * @param {{startsAt: string, endsAt: string}} slot The window.
   * @returns {Outcome} Its identifier, or the reason.
   */
  const addSlot = (eventId, slot) => {
    const event = events.findById(eventId);

    if (event === null) return fail('NOT_FOUND');

    const refused = slotRules.slotRefusal(event, event.slots, slot);

    if (refused !== null) return fail('VALIDATION', {field: refused});

    return ok({id: events.addSlot(eventId, slot)});
  };

  /**
   * Takes a window out of an event.
   *
   * The event is asked first so a slot of another event cannot be removed by
   * naming it: the pair has to exist.
   *
   * @param {string} eventId Event identifier.
   * @param {string} slotId Slot identifier.
   * @returns {Outcome} True, or `NOT_FOUND`.
   */
  const removeSlot = (eventId, slotId) => {
    const event = events.findById(eventId);

    if (event === null || !event.slots.some(
      (/** @type {{id: string}} */ slot) => slot.id === slotId)) {
      return fail('NOT_FOUND');
    }

    return events.removeSlot(slotId) ? ok(true) : fail('NOT_FOUND');
  };

  /**
   * Closes an event by hand until the end of the slot in course (RN-22).
   *
   * With no slot in course there is nothing to close: the event is already
   * closed, and saying so is more useful than writing a date nobody reads.
   *
   * @param {string} eventId Event identifier.
   * @param {string} at Instant of the close.
   * @returns {Outcome} Until when it is closed, or the reason.
   */
  const close = (eventId, at) => {
    const event = events.findById(eventId);

    if (event === null) return fail('NOT_FOUND');

    const slot = state.slotInCourse(event.slots, at);

    if (slot === null) return fail('EVENT_CLOSED');

    return events.closeUntil(eventId, slot.endsAt) ? ok({until: slot.endsAt}) : fail('NOT_FOUND');
  };

  /**
   * Lifts a manual close before its time.
   *
   * @param {string} eventId Event identifier.
   * @returns {Outcome} True, or `NOT_FOUND`.
   */
  const reopen = (eventId) => (events.reopen(eventId) ? ok(true) : fail('NOT_FOUND'));

  /**
   * Says which event is open at an instant, and whether more than one wanted to
   * be (RF-305): the rule keeps one, and somebody has to be told about the other.
   *
   * @param {string} at Instant to look at.
   * @returns {{open: object | null, contenders: number, needsAttention: boolean}} State.
   */
  const stateAt = (at) => {
    const all = events.all();
    const open = state.openEventOf(all, at);
    const contenders = all.filter((/** @type {Event} */ event) => state.isOpen({
      event, slots: event.slots, at,
    })).length;

    return {open, contenders, needsAttention: contenders > 1};
  };

  /**
   * Reads every event with the state it has at an instant, for the list the
   * administration shows: the name, the dates, whether it is open and how many
   * slots it has. The rest of the settings are not read by that screen.
   *
   * @param {string} at Instant the list is asked at.
   * @returns {object[]} One line per event, newest first.
   */
  const list = (at) => events.all().map((/** @type {Event} */ event) => ({
    id: event.id,
    name: event.name,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    timezone: event.timezone,
    slots: event.slots.length,
    state: state.isOpen({event, slots: event.slots, at}) ? 'open' : 'closed',
  }));

  /**
   * Builds what the page without a session shows (RF-307).
   *
   * @param {string} eventId Event identifier.
   * @param {string} at Instant the page is asked at.
   * @returns {Outcome} The public view, or `NOT_FOUND`.
   */
  const publicView = (eventId, at) => {
    const event = events.findById(eventId);

    if (event === null) return fail('NOT_FOUND');

    const isOpen = state.isOpen({event, slots: event.slots, at});

    return ok({
      id: event.id,
      name: event.name,
      description: event.description,
      instructions: event.instructions,
      privacyPolicy: event.privacyPolicy,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      timezone: event.timezone,
      state: isOpen ? 'open' : 'closed',
      nextSlot: state.nextSlot(event.slots, at),
    });
  };

  /**
   * Builds what the administration screen of one event shows: everything its
   * form edits, its windows with their identifiers, and whether it is open.
   *
   * The panel limits, the blocking time and the ways of signing in stay behind
   * the session, which is why this view exists and the public one does not carry
   * them.
   *
   * @param {string} eventId Event identifier.
   * @param {string} at Instant the screen is asked at.
   * @returns {Outcome} The view, or `NOT_FOUND`.
   */
  const adminView = (eventId, at) => {
    const event = events.findById(eventId);

    if (event === null) return fail('NOT_FOUND');

    return ok({
      id: event.id,
      name: event.name,
      description: event.description,
      instructions: event.instructions,
      privacyPolicy: event.privacyPolicy,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      timezone: event.timezone,
      allowLocal: event.allowLocal,
      allowGoogle: event.allowGoogle,
      allowFacebook: event.allowFacebook,
      requestTtlMinutes: event.requestTtlMinutes,
      panelLoansLimit: event.panelLoansLimit,
      panelRankingLimit: event.panelRankingLimit,
      slots: event.slots.map((/** @type {{id: string, startsAt: string, endsAt: string}} */ slot) =>
        ({id: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt})),
      state: state.isOpen({event, slots: event.slots, at}) ? 'open' : 'closed',
      closedByHand: event.manualClosedUntil !== null,
    });
  };

  return Object.freeze({create, update, addSlot, removeSlot, close, reopen, stateAt, list,
    publicView, adminView});
};

/**
 * @typedef {import('../infra/sqlite/events.js').Event} Event
 */

/**
 * @typedef {import('../domain/result.js').Outcome} Outcome
 */

/**
 * @typedef {object} EventsUseShape
 * @property {(draft: object, createdBy?: string | null) => Outcome} create
 * @property {(id: string, draft: object) => Outcome} update
 * @property {(eventId: string, slot: {startsAt: string, endsAt: string}) => Outcome} addSlot
 * @property {(eventId: string, slotId: string) => Outcome} removeSlot
 * @property {(eventId: string, at: string) => Outcome} close
 * @property {(eventId: string) => Outcome} reopen
 * @property {(at: string) => {open: object | null, contenders: number,
 *   needsAttention: boolean}} stateAt
 * @property {(at: string) => object[]} list
 * @property {(eventId: string, at: string) => Outcome} publicView
 * @property {(eventId: string, at: string) => Outcome} adminView
 */

export {Events};