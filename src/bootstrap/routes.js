/**
 * What the application answers and where: the pages, the mounts and the server
 * itself.
 *
 * `server.js` reads the environment and builds the pieces; this file puts them
 * in front of the network, which is the half that has to know about routes,
 * status codes and who may ask. Splitting the two is what keeps the start-up
 * readable once there is more than one screen.
 */

import {randomUUID} from 'node:crypto';

import {serve} from '@hono/node-server';

import {AdminForm} from '../web/admin-form.js';
import {AdminPage} from '../web/admin-page.js';
import {App} from '../http/app.js';
import {AuthRoutes} from '../http/auth-routes.js';
import {CataloguePage} from '../web/catalogue-page.js';
import {EventAdminPage} from '../web/event-admin-page.js';
import {EventPage} from '../web/event-page.js';
import {EventRoutes} from '../http/event-routes.js';
import {Html} from '../web/html.js';
import {InstantText} from '../web/instant-text.js';
import {LocalInstant} from '../domain/local-instant.js';
import {LoginPage} from '../web/login-page.js';
import {NotFoundPage} from '../web/not-found-page.js';
import {PageTemplate} from '../web/page-template.js';
import {ScreenRoutes} from '../http/screen-routes.js';

/** The interface listens on every address of the container (ADR-019). */
const HOST = '0.0.0.0';

/**
 * @typedef {object} ServerConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {*} time Clock and calendar, as the routes read it.
 * @property {() => string} clock Current instant, ISO.
 * @property {(event: object) => void} log One JSON line, without personal data.
 * @property {*} problem Problem bodies.
 * @property {*} messages Texts.
 * @property {*} health Health body.
 * @property {*} database Open database.
 * @property {() => number} schema Applied schema version.
 * @property {*} auth Sessions of the app.
 * @property {*} profile What a person does with their own account.
 * @property {*} recovery Forgotten passwords.
 * @property {*} events Use cases of an event.
 * @property {*} catalogue Use cases of the catalogue.
 * @property {*} users Accounts and roles.
 * @property {*} cookie Session cookie.
 * @property {*} attemptCookie Cookie of the attempt in flight with Google.
 * @property {*} googleLogin The two halves of the way in with Google.
 * @property {number} port Port to listen on.
 * @property {string} version Version served.
 */

/**
 * Builds the pages, mounts every route and starts listening.
 *
 * @param {ServerConfig} config Everything already built, injected.
 * @returns {object} The handler that answers, for whoever wants to ask it.
 */
const startServer = (config) => {
  const {dependencies, time, clock, log, problem, messages, health, database, schema, auth,
    profile, recovery, events, catalogue, users, cookie, attemptCookie, googleLogin, port,
    version} = config;

  const html = Html();
  const template = PageTemplate({html});

  /** The screens, built once: a page is not rebuilt per request. */
  const pages = {
    login: LoginPage({html, messages}),
    admin: AdminPage({html, messages, form: AdminForm({html, messages})}),
    eventAdmin: EventAdminPage({html, messages, form: AdminForm({html, messages})}),
    catalogue: CataloguePage({html, messages}),
    notFound: NotFoundPage({html, messages}),
  };

  const {handler} = App({
    clock: time,
    requestId: () => randomUUID(),
    log,
    messages,
    problem,
    notFound: pages.notFound,
    template,
    health: async () => health.build({version, dbOk: database.isHealthy(), schema: schema(),
      now: clock()}),
  });

  AuthRoutes({
    dependencies, auth, profile, recovery, cookie, attemptCookie, googleLogin,
    clock: time, problem, messages, log,
  }).mount(handler);

  const instantText = InstantText({time});

  EventRoutes({
    dependencies,
    events,
    page: EventPage({html, messages}),
    template,
    timeText: instantText.textOf,
    users,
    auth,
    cookie,
    clock: time,
    problem,
    messages,
  }).mount(handler);

  ScreenRoutes({
    dependencies,
    events,
    catalogue,
    auth,
    users,
    cookie,
    sessionCookie: cookie,
    clock: time,
    template,
    pages,
    localInstant: LocalInstant({time}),
    timeText: instantText.textOf,
  }).mount(handler);

  serve({fetch: handler.fetch, port, hostname: HOST}, (info) => {
    log({event: 'listening', port: info.port, version});
  });

  return handler;
};

export {startServer};
