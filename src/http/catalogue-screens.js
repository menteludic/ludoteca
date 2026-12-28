/**
 * The screens of the catalogue: the list with its box to search it, and the
 * three buttons that change it — write a game by hand, make another copy, take
 * one out of the catalogue or put it back (RF-203..RF-211).
 *
 * The way in is the one of the other screens of the administration: a form is
 * posted, the server answers with a redirect or with the same page and the
 * mistakes next to their fields, and a refusal that names no field is announced
 * at the top. What changes here is that one of the answers is a file.
 */

import {ScreenSupport} from './screen-support.js';

/** Where the catalogue hangs from. */
const LIST_PATH = '/admin/catalogue';

/** Where somebody who is not an organizer is sent. */
const EVENTS_PATH = '/admin/events';

/** Where somebody without a session is sent. */
const LOGIN_PATH = '/login';

/** Status of a page that is fine to read. */
const PAGE_OK = 200;

/** The dependencies the screens need. */
const NEEDED = ['catalogue', 'auth', 'users', 'cookie', 'clock', 'template', 'pages',
  'localInstant'];

/** The fields of the manual form that arrive as text. */
const TEXTS = ['name', 'year', 'minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes'];

/**
 * @typedef {object} CatalogueScreensConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../app/catalogue.js').CatalogueUseShape} catalogue Use cases.
 * @property {{session: Function}} auth Sessions of the app.
 * @property {{rolesOf: (userId: string) => string[]}} users Roles.
 * @property {{read: (header: string | null) => string | null}} cookie Session cookie.
 * @property {{nowMs: () => number, toIso: (ms: number) => string}} clock Instants.
 * @property {{render: (parts: {title: string, body: *}) => string}} template Document.
 * @property {{catalogue: *}} pages The screen of the catalogue.
 * @property {{toIso: (written: string, zone: string) => string | null,
 *   toWritten: (iso: string, zone: string) => string | null}} localInstant Wall clocks.
 */

/**
 * Builds the handlers of the catalogue screens.
 *
 * @param {CatalogueScreensConfig} config Dependencies, all of them injected.
 * @returns {CatalogueScreensShape} Frozen module.
 */
const CatalogueScreens = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('CatalogueScreens needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('CatalogueScreens', NEEDED, config ?? {});
  const {catalogue, pages} = deps;

  const {paint, goTo, personOf, textOfField} = ScreenSupport(config);
  const page = pages.catalogue;

  /**
   * Reads the form of a game as the draft the rules expect.
   *
   * @param {Record<string, *>} body Parsed form.
   * @returns {Record<string, string>} What was typed, to paint it again.
   */
  const _draftOf = (body) => {
    /** @type {Record<string, string>} */
    const written = {isExpansion: body.isExpansion === 'on' ? 'on' : 'off'};

    TEXTS.forEach((name) => {
      written[name] = textOfField(body, name);
    });

    return written;
  };

  /**
   * Paints the catalogue, with the whole list unless the view says otherwise.
   *
   * @param {import('hono').Context} c Hono context.
   * @param {object} view What the screen knows.
   * @returns {Response} The page.
   */
  const _paintCatalogue = (c, view) => paint(c, page, {
    term: '',
    games: catalogue.list(''),
    draft: page.emptyDraft,
    errors: [],
    refused: false,
    notice: null,
    ...view,
  });

  /**
   * Reads who is asking, or says where the browser has to go.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response | null} The redirect, or `null` when it is an organizer.
   */
  const _turnedAway = (c) => {
    const person = personOf(c);

    if (person === null) return goTo(c, LOGIN_PATH);

    return person.isAdmin ? null : goTo(c, EVENTS_PATH);
  };

  /**
   * Shows the catalogue, narrowed by what the box asked.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The page.
   */
  const handleCatalogue = (c) => {
    const away = _turnedAway(c);

    if (away !== null) return away;

    const term = c.req.query('q') ?? '';

    return _paintCatalogue(c, {term, games: catalogue.list(term)});
  };

  /**
   * Writes a game by hand, or paints the form with what the rules refused.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The redirect or the page.
   */
  const handleGameCreate = async (c) => {
    const away = _turnedAway(c);

    if (away !== null) return away;

    const draft = _draftOf(await c.req.parseBody());
    const created = catalogue.create(draft);

    if (created.ok) return goTo(c, LIST_PATH);

    const fields = created.error.params?.fields ?? [];

    return fields.length === 0
      ? _paintCatalogue(c, {draft, notice: created.error.code})
      : _paintCatalogue(c, {draft, errors: fields, refused: true});
  };

  /**
   * Writes another copy of a game.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The redirect or the page.
   */
  const handleGameDuplicate = (c) => {
    const away = _turnedAway(c);

    if (away !== null) return away;

    const outcome = catalogue.duplicate(c.req.param('id'));

    return outcome.ok ? goTo(c, LIST_PATH) : _paintCatalogue(c, {notice: outcome.error.code});
  };

  /**
   * Takes a game out of the catalogue, or puts it back.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Promise<Response>} The redirect or the page.
   */
  const handleGameRetire = async (c) => {
    const away = _turnedAway(c);

    if (away !== null) return away;

    const body = await c.req.parseBody();
    const outcome = catalogue.setRetired(c.req.param('id'), body.retired === '1');

    return outcome.ok ? goTo(c, LIST_PATH) : _paintCatalogue(c, {notice: outcome.error.code});
  };

  /**
   * Hands over the whole catalogue as a file somebody takes away.
   *
   * @param {import('hono').Context} c Hono context.
   * @returns {Response} The file.
   */
  const handleCatalogueExport = (c) => {
    const away = _turnedAway(c);

    if (away !== null) return away;

    return c.body(catalogue.exportCsv(), /** @type {any} */ (PAGE_OK), {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="catalogo.csv"',
    });
  };

  return Object.freeze({handleCatalogue, handleGameCreate, handleGameDuplicate, handleGameRetire,
    handleCatalogueExport});
};

/**
 * @typedef {object} CatalogueScreensShape
 * @property {(c: *) => Response} handleCatalogue
 * @property {(c: *) => Promise<Response>} handleGameCreate
 * @property {(c: *) => Response} handleGameDuplicate
 * @property {(c: *) => Promise<Response>} handleGameRetire
 * @property {(c: *) => Response} handleCatalogueExport
 */

export {CatalogueScreens};
