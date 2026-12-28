/**
 * The events table and its slots: what the application reads and writes.
 *
 * An event is stored with its settings — the ways of signing in, the blocking
 * time, the panel limits — because they are changed per event and not per
 * installation. Its slots are a list of windows, ordered by when they start, so
 * whoever reads the event does not have to order them again.
 *
 * The manual close is a column and not a flag: it holds until the end of the
 * slot in course (RN-22), and the instant it holds until is written here so the
 * rule that reads it needs no clock.
 */

/** The columns of an event, as the module hands them out. */
const SELECT_EVENT = `
  SELECT id, name, description, instructions, privacy_policy, starts_at, ends_at,
         timezone, allow_local, allow_google, allow_facebook, request_ttl_minutes,
         panel_loans_limit, panel_ranking_limit, manual_closed_until, created_by, created_at
  FROM events
`;
const SELECT_BY_ID = `${SELECT_EVENT} WHERE id = ?`;
const SELECT_ALL = `${SELECT_EVENT} ORDER BY starts_at DESC`;
const SELECT_SLOTS = `
  SELECT id, event_id, starts_at, ends_at FROM time_slots
  WHERE event_id = ? ORDER BY starts_at
`;
const INSERT_EVENT = `
  INSERT INTO events (id, name, description, instructions, privacy_policy, starts_at,
    ends_at, timezone, allow_local, allow_google, allow_facebook, request_ttl_minutes,
    panel_loans_limit, panel_ranking_limit, created_by, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;
const UPDATE_EVENT = `
  UPDATE events SET name = ?, description = ?, instructions = ?, privacy_policy = ?,
    starts_at = ?, ends_at = ?, timezone = ?, allow_local = ?, allow_google = ?,
    allow_facebook = ?, request_ttl_minutes = ?, panel_loans_limit = ?,
    panel_ranking_limit = ?
  WHERE id = ?
`;
const INSERT_SLOT = `
  INSERT INTO time_slots (id, event_id, starts_at, ends_at) VALUES (?, ?, ?, ?)
`;
const DELETE_SLOT = 'DELETE FROM time_slots WHERE id = ?';
const CLOSE_UNTIL = 'UPDATE events SET manual_closed_until = ? WHERE id = ?';
const REOPEN = 'UPDATE events SET manual_closed_until = NULL WHERE id = ?';

/** The dependencies the repository needs. */
const NEEDED = ['database', 'newId'];

/**
 * @typedef {object} EventDraft
 * @property {string} name Name shown.
 * @property {string} description What the event is, in a sentence.
 * @property {string} instructions What the player has to do.
 * @property {string} privacyPolicy What is done with the personal data.
 * @property {string} startsAt First instant, ISO.
 * @property {string} endsAt Last instant, ISO.
 * @property {string} timezone Zone the times are read in.
 * @property {boolean} allowLocal True when an account of the app may sign in.
 * @property {boolean} allowGoogle True when Google may.
 * @property {boolean} allowFacebook True when Facebook may.
 * @property {number} requestTtlMinutes Minutes a request waits (RN-29).
 * @property {number} panelLoansLimit Items in the loans list (RF-310).
 * @property {number} panelRankingLimit Items in the ranking list (RF-310).
 * @property {string | null} [createdBy] Account that created it.
 */

/**
 * @typedef {EventDraft & {id: string, manualClosedUntil: string | null,
 *   createdAt: string, slots: Slot[]}} Event
 */

/**
 * @typedef {{id: string, startsAt: string, endsAt: string}} Slot
 */

/**
 * Builds the events repository.
 *
 * @param {{dependencies: import('../../domain/dependencies.js').DependenciesShape,
 *   database: import('./database.js').DatabaseShape, newId: () => string}} config
 *   Dependencies, all of them injected.
 * @returns {{create: (draft: EventDraft, now: string) => string,
 *   update: (id: string, draft: EventDraft) => boolean,
 *   findById: (id: string) => Event | null, all: () => Event[],
 *   addSlot: (eventId: string, slot: {startsAt: string, endsAt: string}) => string,
 *   removeSlot: (slotId: string) => boolean,
 *   closeUntil: (id: string, until: string) => boolean,
 *   reopen: (id: string) => boolean}} Frozen module.
 */
const Events = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Events needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Events', NEEDED, config ?? {});
  const {database, newId} = deps;

  /**
   * Reads the columns an insert or an update writes, in the order both expect.
   *
   * @param {EventDraft} draft Fields of the event.
   * @returns {*[]} The values.
   */
  const _valuesOf = (draft) => [
    draft.name, draft.description, draft.instructions, draft.privacyPolicy,
    draft.startsAt, draft.endsAt, draft.timezone,
    draft.allowLocal ? 1 : 0, draft.allowGoogle ? 1 : 0, draft.allowFacebook ? 1 : 0,
    draft.requestTtlMinutes, draft.panelLoansLimit, draft.panelRankingLimit,
  ];

  /**
   * Turns one row into the shape the module hands out.
   *
   * @param {object} row Row as the database returns it.
   * @param {Slot[]} slots Its slots.
   * @returns {Event} The event.
   */
  const _toEvent = (row, slots) => {
    const stored = /** @type {{id: string, name: string, description: string | null,
      instructions: string | null, privacy_policy: string | null, starts_at: string,
      ends_at: string, timezone: string, allow_local: number, allow_google: number,
      allow_facebook: number, request_ttl_minutes: number, panel_loans_limit: number,
      panel_ranking_limit: number, manual_closed_until: string | null,
      created_by: string | null, created_at: string}} */ (row);

    return {
      id: stored.id,
      name: stored.name,
      description: stored.description ?? '',
      instructions: stored.instructions ?? '',
      privacyPolicy: stored.privacy_policy ?? '',
      startsAt: stored.starts_at,
      endsAt: stored.ends_at,
      timezone: stored.timezone,
      allowLocal: stored.allow_local === 1,
      allowGoogle: stored.allow_google === 1,
      allowFacebook: stored.allow_facebook === 1,
      requestTtlMinutes: stored.request_ttl_minutes,
      panelLoansLimit: stored.panel_loans_limit,
      panelRankingLimit: stored.panel_ranking_limit,
      manualClosedUntil: stored.manual_closed_until,
      createdBy: stored.created_by,
      createdAt: stored.created_at,
      slots,
    };
  };

  /**
   * Turns one slot row into the shape the module hands out.
   *
   * @param {object} row Row as the database returns it.
   * @returns {Slot} The slot.
   */
  const _toSlot = (row) => {
    const stored = /** @type {{id: string, starts_at: string, ends_at: string}} */ (row);

    return {id: stored.id, startsAt: stored.starts_at, endsAt: stored.ends_at};
  };

  /**
   * Reads the slots of an event, ordered by when they start.
   *
   * @param {string} eventId Event identifier.
   * @returns {Slot[]} Its slots.
   */
  const _slotsOf = (eventId) => /** @type {Slot[]} */ (
    database.prepare(SELECT_SLOTS).all(eventId)).map(_toSlot);

  /**
   * Reads one event with its slots.
   *
   * @param {string} id Event identifier.
   * @returns {Event | null} The event, or `null`.
   */
  const findById = (id) => {
    const row = database.prepare(SELECT_BY_ID).get(id);

    return row === undefined ? null : _toEvent(row, _slotsOf(id));
  };

  /**
   * Writes a new event.
   *
   * @param {EventDraft} draft Fields of the event.
   * @param {string} now When it is created, ISO.
   * @returns {string} Its identifier.
   */
  const create = (draft, now) => {
    const id = newId();

    database.prepare(INSERT_EVENT).run(
      id, ..._valuesOf(draft), draft.createdBy ?? null, now,
    );

    return id;
  };

  /**
   * Rewrites the fields of an event. Its slots are another thing.
   *
   * @param {string} id Event identifier.
   * @param {EventDraft} draft Fields of the event.
   * @returns {boolean} True when there was an event to update.
   */
  const update = (id, draft) => {
    const result = /** @type {{changes: number | bigint}} */ (
      database.prepare(UPDATE_EVENT).run(..._valuesOf(draft), id));

    return Number(result.changes) > 0;
  };

  /**
   * Reads every event, the newest first, each one with its slots.
   *
   * @returns {Event[]} All the events.
   */
  const all = () => /** @type {object[]} */ (database.prepare(SELECT_ALL).all())
    .map((row) => {
      const stored = /** @type {{id: string}} */ (row);

      return _toEvent(row, _slotsOf(stored.id));
    });

  /**
   * Adds a window to an event.
   *
   * @param {string} eventId Event identifier.
   * @param {{startsAt: string, endsAt: string}} slot The window.
   * @returns {string} Identifier of the new slot.
   */
  const addSlot = (eventId, slot) => {
    const id = newId();

    database.prepare(INSERT_SLOT).run(id, eventId, slot.startsAt, slot.endsAt);

    return id;
  };

  /**
   * Takes a window out of its event.
   *
   * @param {string} slotId Slot identifier.
   * @returns {boolean} True when there was a slot to remove.
   */
  const removeSlot = (slotId) => {
    const result = /** @type {{changes: number | bigint}} */ (
      database.prepare(DELETE_SLOT).run(slotId));

    return Number(result.changes) > 0;
  };

  /**
   * Closes the event until an instant, keeping the author out of this module.
   *
   * @param {string} id Event identifier.
   * @param {string} until End of the close, ISO.
   * @returns {boolean} True when there was an event to close.
   */
  const closeUntil = (id, until) => {
    const result = /** @type {{changes: number | bigint}} */ (
      database.prepare(CLOSE_UNTIL).run(until, id));

    return Number(result.changes) > 0;
  };

  /**
   * Lifts the manual close of an event (RF-304).
   *
   * @param {string} id Event identifier.
   * @returns {boolean} True when there was an event to reopen.
   */
  const reopen = (id) => {
    const result = /** @type {{changes: number | bigint}} */ (
      database.prepare(REOPEN).run(id));

    return Number(result.changes) > 0;
  };

  return Object.freeze({create, update, findById, all, addSlot, removeSlot, closeUntil, reopen});
};

/**
 * @typedef {object} EventsShape
 * @property {(draft: EventDraft, now: string) => string} create
 * @property {(id: string, draft: EventDraft) => boolean} update
 * @property {(id: string) => Event | null} findById
 * @property {() => Event[]} all
 * @property {(eventId: string, slot: {startsAt: string, endsAt: string}) => string} addSlot
 * @property {(slotId: string) => boolean} removeSlot
 * @property {(id: string, until: string) => boolean} closeUntil
 * @property {(id: string) => boolean} reopen
 */

export {Events};