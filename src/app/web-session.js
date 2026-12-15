/**
 * The session a browser opens when it signs in (SEC-02, RN-27).
 *
 * A web session lives seven days from the moment it is opened. It is the counter
 * session the one that has an absolute life and a window of inactivity: the two
 * rules are not the same, and mixing them would be a silent bug.
 */

/** The dependencies every session needs. */
const NEEDED = ['sessions'];

/** Seconds in the units the cookie age speaks in. */
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const SECONDS_PER_HOUR = MINUTES_PER_HOUR * SECONDS_PER_MINUTE;
const SECONDS_PER_DAY = HOURS_PER_DAY * SECONDS_PER_HOUR;

/** A session opened from a browser lives the seven days of SEC-02. */
const WEB_LIFETIME_DAYS = 7;
const WEB_SESSION_SECONDS = WEB_LIFETIME_DAYS * SECONDS_PER_DAY;

/**
 * @typedef {object} WebSessionConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../infra/auth/sessions.js').SessionsShape} sessions Opaque sessions.
 */

/**
 * Builds the web session rules.
 *
 * @param {WebSessionConfig} config Dependencies, all of them injected.
 * @returns {WebSessionShape} Frozen module.
 */
const WebSession = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('WebSession needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('WebSession', NEEDED, config ?? {});
  const {sessions} = deps;

  /**
   * Opens a web session and answers what the interface needs to set the cookie.
   *
   * @param {string} userId Account identifier.
   * @param {number} at Instant of the sign in.
   * @returns {{userId: string, token: string, maxAgeSeconds: number}} The session.
   */
  const open = (userId, at) => {
    const session = sessions.start({userId, kind: sessions.kinds.WEB, at});

    return {userId, token: session.token, maxAgeSeconds: WEB_SESSION_SECONDS};
  };

  /**
   * Reads how long a web session lives, in seconds.
   *
   * @returns {number} Seconds of SEC-02.
   */
  const lifetimeSeconds = () => WEB_SESSION_SECONDS;

  return Object.freeze({open, lifetimeSeconds});
};

/**
 * @typedef {object} WebSessionShape
 * @property {(userId: string, at: number) => {userId: string, token: string,
 *   maxAgeSeconds: number}} open
 * @property {() => number} lifetimeSeconds
 */

export {WebSession};