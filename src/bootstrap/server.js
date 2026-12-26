/**
 * Application start-up. The only place with global effects: it reads the
 * environment, opens the database, wires the modules and serves.
 */

import {createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';

import {serve} from '@hono/node-server';

import {AccountForm} from '../domain/account-form.js';
import {Auth} from '../app/auth.js';
import {WebSession} from '../app/web-session.js';
import {Profile} from '../app/profile.js';
import {Recovery} from '../app/recovery.js';
import {ResetRules} from '../domain/reset-rules.js';
import {Resets} from '../infra/auth/resets.js';
import {Events as EventsUse} from '../app/events.js';
import {Health} from '../app/health.js';
import {Dni} from '../domain/dni.js';
import {Problems} from '../domain/problems.js';
import {Result} from '../domain/result.js';
import {SessionRules} from '../domain/session-rules.js';
import {Utilities} from '../domain/utilities.js';
import {App} from '../http/app.js';
import {AuthRoutes} from '../http/auth-routes.js';
import {EventRoutes} from '../http/event-routes.js';
import {EventPage} from '../web/event-page.js';
import {LoginPage} from '../web/login-page.js';
import {AdminPage} from '../web/admin-page.js';
import {AdminForm} from '../web/admin-form.js';
import {EventAdminPage} from '../web/event-admin-page.js';
import {NotFoundPage} from '../web/not-found-page.js';
import {ScreenRoutes} from '../http/screen-routes.js';
import {LocalInstant} from '../domain/local-instant.js';
import {PageTemplate} from '../web/page-template.js';
import {Html} from '../web/html.js';
import {InstantText} from '../web/instant-text.js';
import {Dependencies} from '../domain/dependencies.js';
import {EventConfig} from '../domain/event-config.js';
import {EventSlots} from '../domain/event-slots.js';
import {EventState} from '../domain/event-state.js';
import {Problem} from '../http/problem.js';
import {SessionCookie} from '../http/session-cookie.js';
import {Passwords} from '../infra/auth/passwords.js';
import {Sessions} from '../infra/auth/sessions.js';
import {DniCipher} from '../infra/crypto/dni-cipher.js';
import {KeyMaterial} from '../infra/crypto/key-material.js';
import {Database} from '../infra/sqlite/database.js';
import {Events as EventsTable} from '../infra/sqlite/events.js';
import {Migrations} from '../infra/sqlite/migrations.js';
import {Users} from '../infra/sqlite/users.js';
import {JsDate} from '../infra/time/js-date.js';

/** The clock and the calendar of the process, captured once and passed down. */
const time = JsDate({Date, Intl});

/**
 * Reads the wall clock as an ISO instant.
 *
 * @returns {string} Current instant.
 */
const clock = () => time.toIso(time.nowMs());

/** Port the container listens on when nothing says otherwise (ADR-019). */
const DEFAULT_PORT = 4000;

const PORT = Number(process.env.PORT ?? DEFAULT_PORT);
const VERSION = process.env.APP_VERSION ?? 'dev';
const DATABASE_PATH = process.env.DATABASE_PATH ?? '/data/ludoteca.db';

/** Bytes of the key that encrypts identifiers at rest (SEC-13). */
const DNI_KEY_BYTES = 32;

/** The checks every factory asks about its dependencies, built once here. */
const dependencies = Dependencies();

/** Reads the key material of the environment. */
const keyMaterial = KeyMaterial();

/**
 * Reads the key of the identifier from the environment, in hexadecimal or in
 * base64.
 *
 * A key that is not there, or does not measure what it has to measure, stops the
 * start up: an application that silently stores identifiers in clear is worse
 * than one that does not start.
 *
 * @returns {Buffer} 32 bytes.
 */
const dniKey = () => {
  const key = keyMaterial.keyFrom(process.env.DNI_KEY);

  if (key === null) {
    throw new Error(`DNI_KEY must be ${DNI_KEY_BYTES} bytes, in hexadecimal (64 characters) `
      + 'or in base64 (44 characters)');
  }

  return key;
};

/** Public address the letters link to. */
const BASE_URL = process.env.BASE_URL ?? 'http://localhost:4000';

/** The cookie is Secure unless a plain http test server says otherwise. */
const SECURE_COOKIE = (process.env.COOKIE_SECURE ?? 'true') !== 'false';

/**
 * Reads the interface catalogue once at start-up.
 *
 * @returns {{mail: {reset: {subject: string, body: string}},
 *   problems: {titles: Record<string, string>,
 *   details: Record<string, string>}}} Messages.
 */
/**
 * Reads the catalogue of texts the screens and the letters use.
 *
 * @returns {{problems: {titles: Record<string, string>, details: Record<string, string>},
 *   mail: {reset: {subject: string, body: string}},
 *   web: {event: Record<string, string>, common: Record<string, string>,
 *   login: Record<string, string>, admin: Record<string, string>,
 *   notFound: Record<string, string>}}} The texts.
 */
const readMessages = () => JSON.parse(
  readFileSync(new URL('../web/ui/es.json', import.meta.url), 'utf8'),
);

/**
 * Writes one JSON log line, without personal data.
 *
 * @param {object} event Event fields.
 * @returns {void}
 */
const log = (event) => console.log(JSON.stringify({at: clock(), ...event}));

const messages = readMessages();
const database = Database({path: DATABASE_PATH});
const migrations = Migrations({database, clock});
const health = Health();
const problems = Problems();
const problem = Problem({problems, titles: messages.problems.titles});

const utilities = Utilities();
const dni = Dni();
const cipher = DniCipher({
  crypto: {createCipheriv, createDecipheriv, randomBytes}, key: dniKey(),
});
const passwords = Passwords({
  crypto: {scryptSync, randomBytes, timingSafeEqual}, utilities,
});
const rules = SessionRules({utilities});
const sessions = Sessions({
  database, crypto: {randomBytes, createHash}, clock: time, utilities, rules,
});
const users = Users({database, newId: () => randomUUID()});
const form = AccountForm({dependencies, passwords, utilities});
const webSession = WebSession({dependencies, sessions});
const auth = Auth({
  dependencies,
  form, webSession, users, passwords, sessions, result: Result(), clock: time, utilities,
});
const profile = Profile({
  dependencies, users, dni, cipher, result: Result(), clock: time,
});

/**
 * Declares in the log the letter that would leave. There is no provider yet, and
 * a forgotten password must be visible as what it is instead of looking sent.
 *
 * @param {{to: string, subject: string}} letter Letter that would leave.
 * @returns {void}
 */
const noteUndelivered = (letter) => log({
  event: 'mail.not-sent', to: letter.to, subject: letter.subject,
});

/** Where a letter would go. */
const mail = {send: noteUndelivered};

const recovery = Recovery({
  dependencies,
  resets: Resets({dependencies, database, crypto: {randomBytes, createHash}}),
  rules: ResetRules({dependencies, time}),
  users,
  passwords,
  mail,
  messages,
  result: Result(),
  clock: time,
  utilities,
  baseUrl: BASE_URL,
});

/**
 * Schema version applied, or 0 when the database has not been migrated yet.
 *
 * @returns {number} Applied version.
 */
const schema = () => {
  try {
    return migrations.version();
  } catch {
    return 0;
  }
};

/** The rules of an event and when it is open, built once and shared. */
const eventConfig = EventConfig({time});
const eventSlots = EventSlots({time});
const eventState = EventState({time});

const eventsTable = EventsTable({dependencies, database, newId: () => randomUUID()});

const events = EventsUse({
  dependencies,
  events: eventsTable,
  config: eventConfig,
  slots: eventSlots,
  state: eventState,
  result: Result(),
  clock,
});

/** The session cookie, built once and used by every mount. */
const sessionCookie = SessionCookie({name: 'ludoteca_session', secure: SECURE_COOKIE});

const html = Html();
const template = PageTemplate({html});

/** The screens, built once: a page is not rebuilt per request. */
const screens = {
  login: LoginPage({html, messages}),
  admin: AdminPage({html, messages, form: AdminForm({html, messages})}),
  eventAdmin: EventAdminPage({html, messages, form: AdminForm({html, messages})}),
  notFound: NotFoundPage({html, messages}),
};

const {handler} = App({
  clock: time,
  requestId: () => randomUUID(),
  log,
  messages,
  problem,
  notFound: screens.notFound,
  template,
  health: async () => health.build({
    version: VERSION,
    dbOk: database.isHealthy(),
    schema: schema(),
    now: clock(),
  }),
});

AuthRoutes({
  dependencies,
  auth,
  profile,
  recovery,
  cookie: sessionCookie,
  clock: time,
  problem,
  messages,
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
  cookie: sessionCookie,
  clock: time,
  problem,
  messages,
}).mount(handler);

ScreenRoutes({
  dependencies,
  events,
  auth,
  users,
  cookie: sessionCookie,
  sessionCookie,
  clock: time,
  template,
  pages: screens,
  localInstant: LocalInstant({time}),
  timeText: instantText.textOf,
}).mount(handler);

serve({fetch: handler.fetch, port: PORT, hostname: '0.0.0.0'}, (info) => {
  log({event: 'listening', port: info.port, version: VERSION});
});