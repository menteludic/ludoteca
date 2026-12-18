/**
 * How an event is wired: the table, its rules and its use cases.
 *
 * Both edges — the server that answers requests and the command that writes the
 * first event — need the same three pieces in the same order, and the order is a
 * rule (the use case reads the rules and the state, never the table directly).
 * Written once here, so an edge that forgets `state` fails to build instead of
 * failing on the day of the event.
 */

import {Events as EventsUse} from '../app/events.js';
import {EventConfig} from '../domain/event-config.js';
import {EventState} from '../domain/event-state.js';
import {Result} from '../domain/result.js';
import {Events as EventsTable} from '../infra/sqlite/events.js';

/** The dependencies the wiring needs. */
const NEEDED = ['dependencies', 'database', 'time', 'clock', 'newId'];

/**
 * @typedef {object} EventsWiringConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../infra/sqlite/database.js').DatabaseShape} database Open database.
 * @property {{nowMs: () => number, toIso: (ms: number) => string,
 *   toMs: (value: string) => number, formatParts: Function}} time Calendar.
 * @property {() => string} clock Current instant, ISO.
 * @property {() => string} newId Identifier generator.
 */

/**
 * Builds the event pieces an edge needs.
 *
 * @param {EventsWiringConfig} config Dependencies, all of them injected.
 * @returns {{table: *, use: *}} Frozen module: the repository and the use cases.
 */
const EventsWiring = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('EventsWiring needs dependencies');

  const {requireAll} = dependencies;
  const deps = requireAll('EventsWiring', NEEDED, config ?? {});
  const {database, time, clock, newId} = deps;

  const table = EventsTable({dependencies, database, newId});
  const use = EventsUse({
    dependencies,
    events: table,
    config: EventConfig({time}),
    state: EventState({time}),
    result: Result(),
    clock,
  });

  return Object.freeze({table, use});
};

export {EventsWiring};