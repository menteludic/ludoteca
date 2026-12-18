/**
 * The `event:create` command: the first event of a site, written from a
 * terminal.
 *
 * The screen that writes events from a browser does not exist yet, and the day
 * of an event cannot wait for it: this command creates the event and its first
 * window so the public page has something to show. It is the edge, like
 * `server.js` — it reads arguments, calls the use case and prints one line — and
 * it lives in its own file so it can be tested with doubles.
 */

/** Exit code of a command that did its job. */
const EXIT_OK = 0;

/** Exit code of a command that could not do it: the arguments or the rules. */
const EXIT_REFUSED = 2;

/** The dependencies the command needs. */
const NEEDED = ['events', 'accountOf', 'option', 'clock', 'log', 'zone'];

/** Defaults of a draft, so a terminal line does not have to carry thirteen flags. */
const DEFAULTS = {
  timezone: 'Europe/Madrid',
  requestTtlMinutes: 15,
  panelLoansLimit: 5,
  panelRankingLimit: 5,
  allowLocal: true,
  allowGoogle: false,
  allowFacebook: false,
};

/**
 * @typedef {object} CreateEventConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {{create: (draft: object, createdBy: string | null) => object,
 *   addSlot: (eventId: string, slot: object) => object}} events Event use cases.
 * @property {(email: string) => {id: string} | null} accountOf Account by its address.
 * @property {(args: string[], flag: string) => string | null} option Reads a flag.
 * @property {() => string} clock Current instant, ISO.
 * @property {(event: object) => void} log Writes one log line.
 * @property {string} zone Default zone of an event.
 */

/**
 * Builds the create-event command.
 *
 * @param {CreateEventConfig} config Dependencies, all of them injected.
 * @returns {{run: (args: string[]) => number}} Frozen module.
 */
const CreateEventCommand = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('CreateEventCommand needs dependencies');

  const {requireAll} = dependencies;
  const deps = requireAll('CreateEventCommand', NEEDED, config ?? {});
  const {events, accountOf, option, clock, log, zone} = deps;

  /**
   * Reads a number that was written as text.
   *
   * @param {string | null} written Text of the flag.
   * @param {number} fallback What to use when the flag is not there.
   * @returns {number} The number.
   */
  const numberOr = (written, fallback) => (written === null ? fallback : Number(written));

  /**
   * Builds the draft from the flags, with the defaults of the association.
   *
   * @param {string[]} args Remaining arguments of the command.
   * @returns {object} The draft the use case expects.
   */
  const draftOf = (args) => ({
    name: option(args, '--name') ?? '',
    description: option(args, '--description') ?? '',
    instructions: option(args, '--instructions') ?? '',
    privacyPolicy: option(args, '--privacy') ?? '',
    startsAt: option(args, '--starts') ?? '',
    endsAt: option(args, '--ends') ?? '',
    timezone: option(args, '--zone') ?? zone ?? DEFAULTS.timezone,
    requestTtlMinutes: numberOr(option(args, '--ttl'), DEFAULTS.requestTtlMinutes),
    panelLoansLimit: numberOr(option(args, '--panel'), DEFAULTS.panelLoansLimit),
    panelRankingLimit: numberOr(option(args, '--ranking'), DEFAULTS.panelRankingLimit),
    allowLocal: true,
    allowGoogle: args.includes('--google'),
    allowFacebook: args.includes('--facebook'),
  });

  /**
   * Builds the first window, when the command was given one.
   *
   * @param {string[]} args Remaining arguments of the command.
   * @returns {{startsAt: string, endsAt: string} | null} The window or nothing.
   */
  const slotOf = (args) => {
    const startsAt = option(args, '--slot-start');
    const endsAt = option(args, '--slot-end');

    return startsAt === null || endsAt === null ? null : {startsAt, endsAt};
  };

  /**
   * Creates the event and, if it was asked for, its first window.
   *
   * @param {string[]} args Remaining arguments of the command.
   * @returns {number} Exit code.
   */
  const run = (args) => {
    const email = option(args, '--admin');
    const account = email === null ? null : accountOf(email);
    const created = events.create(draftOf(args), account === null ? null : account.id);

    if (!created.ok) {
      log({command: 'event:create', error: created.error.code,
        field: created.error.params?.field ?? null});

      return EXIT_REFUSED;
    }

    const id = created.value.id;
    const slot = slotOf(args);
    const added = slot === null ? null : events.addSlot(id, slot);

    log({
      command: 'event:create',
      id,
      createdBy: account === null ? null : account.id,
      slot: added === null ? null : added.ok === true ? added.value.id : added.error.code,
      at: clock(),
    });

    return EXIT_OK;
  };

  return Object.freeze({run});
};

export {CreateEventCommand};