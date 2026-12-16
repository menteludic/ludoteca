/**
 * The routes of an event (RF-301..RF-310).
 *
 * A mount, like the authentication ones: the paths are named here and the
 * answers live in `event-actions.js`. The public page is one of these routes and
 * not a second server: what changes is that its handler asks for no session.
 */

import {EventActions} from './event-actions.js';
import {EventGuard} from './event-guard.js';

/**
 * @typedef {object} EventRoutesConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../app/events.js').EventsUseShape} events Use cases.
 * @property {import('../infra/sqlite/users.js').UsersShape} users Accounts and roles.
 * @property {{session: (input: {token: string, at: number})
 *   => import('../domain/result.js').Outcome}} auth Sessions of the app.
 * @property {{read: (header: string | null) => string | null}} cookie Session cookie.
 * @property {{nowMs: () => number, toIso: (ms: number) => string}} clock Instants.
 * @property {{build: (code: string, detail: string) => object}} problem Problem body.
 * @property {{problems: {details: Record<string, string>}}} messages Texts.
 * @property {(iso: string, zone: string) => string} timeText Writes an instant.
 * @property {{title: (view: *) => string, body: (view: *) => *}} page Body and title
 *   of the public page of an event.
 * @property {{render: (parts: {title: string, body: *}) => string}} template The
 *   document around any page.
 */

/**
 * Builds the mount of the event routes.
 *
 * @param {EventRoutesConfig} config Dependencies.
 * @returns {{mount: (app: import('hono').Hono) => import('hono').Hono}} Frozen mount.
 */
const EventRoutes = (config) => {
  const guard = EventGuard(config);
  const actions = EventActions({
    dependencies: config.dependencies,
    events: config.events,
    guard,
    page: config.page,
    template: config.template,
  });

  /**
   * Registers the routes on the application.
   *
   * @param {import('hono').Hono} app Application.
   * @returns {import('hono').Hono} The same application, with the routes.
   */
  const mount = (app) => {
    app.get('/events', actions.handleListEvents);
    app.post('/events', actions.handleCreateEvent);
    app.get('/events/open', actions.handleOpenEvent);
    app.get('/events/:id', actions.handlePublicEvent);
    app.patch('/events/:id', actions.handleUpdateEvent);
    app.post('/events/:id/slots', actions.handleAddSlot);
    app.delete('/events/:id/slots/:slotId', actions.handleRemoveSlot);
    app.post('/events/:id/close', actions.handleCloseEvent);
    app.post('/events/:id/reopen', actions.handleReopenEvent);

    return app;
  };

  return Object.freeze({mount});
};

export {EventRoutes};