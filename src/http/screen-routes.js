import {CatalogueScreens} from './catalogue-screens.js';
import {EventScreens} from './event-screens.js';
import {ScreenActions} from './screen-actions.js';

/** Status that says the same address has moved, for a browser that guessed it. */
const MOVED = 302;

/**
 * Where the screens hang from.
 *
 * The root leads to the administration, because the only person who types the
 * address by hand is the one who runs the event; everybody else arrives with a
 * link to the public page of an event.
 */

/**
 * Builds the mount of the screens.
 *
 * @param {import('./screen-actions.js').ScreenActionsConfig} config Dependencies.
 * @returns {{mount: (app: import('hono').Hono) => import('hono').Hono}} Frozen mount.
 */
const ScreenRoutes = (config) => {
  const actions = /** @type {Record<string, Function>} */ (ScreenActions(config));
  const events = /** @type {Record<string, Function>} */ (EventScreens(config));
  const catalogue = /** @type {Record<string, Function>} */ (CatalogueScreens(config));

  /**
   * Sends the root to the administration: the person who types the address is
   * the one who organizes the event.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The redirect.
   */
  const _handleRoot = (c) => c.redirect('/admin/events', MOVED);

  /**
   * Registers the screens on the application.
   *
   * @param {import('hono').Hono} app Application.
   * @returns {import('hono').Hono} The same application, with the screens.
   */
  const mount = (app) => {
    /**
     * Registers a named handler as a route, which is all a route is.
     *
     * @param {Function | undefined} handler Named handler.
     * @returns {any} The same handler, for the router.
     */
    const _asRoute = (handler) => handler;

    app.get('/', _asRoute(_handleRoot));
    app.get('/login', _asRoute(actions.handleLoginForm));
    app.post('/login', _asRoute(actions.handleLoginSubmit));
    app.post('/logout', _asRoute(actions.handleLogout));
    app.get('/admin/events', _asRoute(actions.handleAdminList));
    app.post('/admin/events', _asRoute(actions.handleAdminCreate));
    app.get('/admin/events/:id', _asRoute(events.handleAdminEvent));
    app.post('/admin/events/:id', _asRoute(events.handleAdminUpdate));
    app.post('/admin/events/:id/slots', _asRoute(events.handleAdminAddSlot));
    app.post('/admin/events/:id/slots/:slotId', _asRoute(events.handleAdminRemoveSlot));
    app.post('/admin/events/:id/close', _asRoute(events.handleAdminClose));
    app.post('/admin/events/:id/reopen', _asRoute(events.handleAdminReopen));
    app.get('/admin/catalogue', _asRoute(catalogue.handleCatalogue));
    app.post('/admin/catalogue', _asRoute(catalogue.handleGameCreate));
    app.get('/admin/catalogue/export', _asRoute(catalogue.handleCatalogueExport));
    app.post('/admin/catalogue/:id/duplicate', _asRoute(catalogue.handleGameDuplicate));
    app.post('/admin/catalogue/:id/retire', _asRoute(catalogue.handleGameRetire));

    return app;
  };

  return Object.freeze({mount});
};

export {ScreenRoutes};