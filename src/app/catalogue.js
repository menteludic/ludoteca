/**
 * What an organizer does with the catalogue (RF-203..RF-211).
 *
 * The rules live in `domain/catalogue-form.js` (what a hand-written game has to
 * carry), `domain/catalogue-copy.js` (what a second copy is called) and
 * `domain/catalogue-csv.js` (how the file is written); this file only decides
 * the order they are asked in and turns the answer into one of the two outcomes
 * the routes know: a value or a code from the catalogue.
 *
 * Two decisions are made here and nowhere else:
 *
 * - A game that is in somebody's hands is not taken out of the catalogue
 *   (`GAME_ON_LOAN`): the loan has to come back first.
 * - The list the screen shows carries whether a game is out of the catalogue and
 *   whether it is on loan right now, which is what stops somebody from trying.
 */

/** The dependencies the use cases need. */
const NEEDED = ['admin', 'form', 'copy', 'csv', 'result', 'clock'];

/**
 * @typedef {import('../infra/sqlite/game-row.js').Game} Game
 */

/**
 * @typedef {object} CatalogueUseConfig
 * @property {import('../domain/dependencies.js').DependenciesShape} dependencies Checks.
 * @property {import('../infra/sqlite/game-admin.js').GameAdminShape} admin Repository.
 * @property {import('../domain/catalogue-form.js').CatalogueFormShape} form Rules of a draft.
 * @property {import('../domain/catalogue-copy.js').CatalogueCopyShape} copy Names of copies.
 * @property {import('../domain/catalogue-csv.js').CatalogueCsvShape} csv The file.
 * @property {import('../domain/result.js').ResultShape} result Value or code.
 * @property {() => string} clock Current instant, ISO.
 */

/**
 * Builds the use cases.
 *
 * @param {CatalogueUseConfig} config Dependencies, all of them injected.
 * @returns {CatalogueUseShape} Frozen module.
 */
const Catalogue = (config) => {
  const {dependencies} = config ?? {};

  if (dependencies === undefined) throw new Error('Catalogue needs dependencies');

  const {requireAll} = dependencies;

  const deps = requireAll('Catalogue', NEEDED, config ?? {});
  const {admin, form, copy, csv, result, clock} = deps;
  const {ok, fail} = result;

  /**
   * Refuses a draft, naming every field that is wrong, or says it is fine.
   *
   * The first field travels on its own as well, so the JSON surface keeps a
   * `field` to answer with; the whole list is what the screen needs to list
   * every mistake in its summary.
   *
   * @param {Record<string, *>} draft Fields of the game.
   * @returns {import('../domain/result.js').Outcome | null} The refusal, or `null`.
   */
  const refusedDraft = (draft) => {
    const found = form.refusals(draft);
    const first = found[0];

    return first === undefined
      ? null
      : fail('VALIDATION', {field: first.field, fields: found});
  };

  /**
   * Reads the numbers of a game, which is what a copy keeps.
   *
   * @param {Game} game Game as the repository hands it out.
   * @returns {object} The fields a copy carries over.
   */
  const fieldsOf = (game) => ({
    year: game.year,
    minPlayers: game.minPlayers,
    maxPlayers: game.maxPlayers,
    minMinutes: game.minMinutes,
    maxMinutes: game.maxMinutes,
    isExpansion: game.isExpansion,
  });

  /**
   * Reads the catalogue for the administration screen.
   *
   * @param {string} term What was typed; empty means the whole catalogue.
   * @returns {object[]} One line per game.
   */
  const list = (term) => admin.searchAll(term).map((/** @type {Game} */ game) => ({
    id: game.id,
    name: game.name,
    year: game.year,
    isExpansion: game.isExpansion,
    retired: game.retired,
    onLoan: admin.isOnLoan(game.id),
  }));

  /**
   * Writes a game by hand, or answers every field it is refused for.
   *
   * @param {Record<string, *>} draft Fields of the game.
   * @returns {import('../domain/result.js').Outcome} The identifier or the refusal.
   */
  const create = (draft) => {
    const refusal = refusedDraft(draft);

    if (refusal !== null) return refusal;

    return ok({id: admin.insertOne(form.entryOf(draft), clock())});
  };

  /**
   * Writes a second copy of a game the association already owns (RN-17, RN-18).
   *
   * The copy carries the numbers of the original, because it is the same game in
   * another box, and a name that says which one it is.
   *
   * @param {string} id Game being copied.
   * @returns {import('../domain/result.js').Outcome} The identifier of the copy, or the reason.
   */
  const duplicate = (id) => {
    const game = admin.findById(id);

    if (game === null) return fail('NOT_FOUND');

    const base = copy.baseOf(game.name);
    const name = copy.nextCopyName(base, admin.namesLike(base));

    return ok({id: admin.insertOne({...fieldsOf(game), name}, clock())});
  };

  /**
   * Takes a game out of the catalogue, or puts it back.
   *
   * @param {string} id Game identifier.
   * @param {boolean} retired True to take it out, false to put it back.
   * @returns {import('../domain/result.js').Outcome} True, or the reason.
   */
  const setRetired = (id, retired) => {
    const game = admin.findById(id);

    if (game === null) return fail('NOT_FOUND');

    if (retired === true && admin.isOnLoan(id)) return fail('GAME_ON_LOAN');

    return admin.setRetired({id, retired: retired === true}) ? ok(true) : fail('NOT_FOUND');
  };

  /**
   * Writes the whole catalogue as a file somebody takes away.
   *
   * @returns {string} The table, line by line.
   */
  const exportCsv = () => csv.render(admin.all());

  return Object.freeze({list, create, duplicate, setRetired, exportCsv});
};

/**
 * @typedef {object} CatalogueUseShape
 * @property {(term: string) => object[]} list
 * @property {(draft: Record<string, *>) => import('../domain/result.js').Outcome} create
 * @property {(id: string) => import('../domain/result.js').Outcome} duplicate
 * @property {(id: string, retired: boolean) => import('../domain/result.js').Outcome} setRetired
 * @property {() => string} exportCsv
 */

export {Catalogue};
