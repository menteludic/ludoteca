/**
 * The pieces every form of the administration shares: one labelled field with
 * its help, its native rules and its mistake, and the summary of everything the
 * rules refused — each line a link to the field it is about.
 *
 * It is one module because two screens ask the same questions — the form of an
 * event and the form of a game — and a second copy would be a second place to
 * fix the day the standard moves.
 *
 * The sentences arrive as the block the screen reads (`web.admin`,
 * `web.catalogue`), so the same machinery writes both and neither keeps its own.
 */

/**
 * @typedef {object} Refusal
 * @property {string} field Input that has to be corrected.
 * @property {string} code Reason, key of the sentence.
 * @property {{min?: number, max?: number}} [params] Values the sentence needs.
 */

/**
 * @typedef {object} FieldRow
 * @property {string} name Input name.
 * @property {string} label Its label.
 * @property {string} [kind] Input type, or `area` for a textarea.
 * @property {Record<string, string>} [rules] Native rules the input carries.
 * @property {boolean} [isRequired] False when the rules allow it empty.
 */

/**
 * @typedef {object} FormFieldsConfig
 * @property {{h: Function}} html Nodes.
 * @property {Record<string, *>} texts The block of sentences the form reads.
 * @property {Record<string, string>} labels The label of each field, by name.
 */

/**
 * Builds the shared pieces of a form.
 *
 * @param {FormFieldsConfig} config Texts, nodes and the labels.
 * @returns {FormFieldsShape} Frozen module.
 */
const FormFields = (config) => {
  if (config === undefined || config.html === undefined || config.texts === undefined) {
    throw new Error('FormFields needs the html helpers and the texts');
  }

  const {h} = config.html;
  const texts = config.texts;
  const hints = /** @type {Record<string, string>} */ (texts.hints ?? {});
  const reasons = /** @type {Record<string, string>} */ (texts.errors ?? {});

  /**
   * Reads a sentence of the catalogue.
   *
   * @param {string} key Name of the sentence.
   * @returns {string} The sentence.
   */
  const text = (key) => /** @type {string} */ (texts[key] ?? '');

  /**
   * Reads the help of a field.
   *
   * @param {string} name Field.
   * @returns {string} Its help, or nothing.
   */
  const hintOf = (name) => hints[name] ?? '';

  /**
   * Reads the label of a field, so the summary can name it.
   *
   * @param {string} field Field.
   * @returns {string} Its label, or nothing.
   */
  const labelOf = (field) => config.labels[field] ?? '';

  /**
   * Fills the holes of a sentence of the catalogue.
   *
   * @param {string} sentence Sentence with `{name}` style holes.
   * @param {Record<string, *>} values What goes in each hole.
   * @returns {string} The sentence, ready to be written as text.
   */
  const _filled = (sentence, values) => Object.entries(values)
    .reduce((written, [key, value]) => written.replace(`{${key}}`, String(value)), sentence);

  /**
   * Writes the sentence of one refusal.
   *
   * @param {Refusal} error One refusal.
   * @returns {string} The sentence.
   */
  const sentenceOf = (error) => _filled(reasons[error.code] ?? '', error.params ?? {});

  /**
   * Finds the refusal of a field, when the rules refused it.
   *
   * @param {Refusal[]} errors Every refusal.
   * @param {string} name Field.
   * @returns {Refusal | null} Its refusal, or `null`.
   */
  const refusalOf = (errors, name) => errors.find(
    (/** @type {Refusal} */ error) => error.field === name,
  ) ?? null;

  /**
   * Builds the ids an input points at, so a reader hears its help and its error.
   *
   * @param {Refusal[]} errors Every refusal.
   * @param {string} name Field.
   * @returns {string | null} The ids, or `null` when there is nothing to hear.
   */
  const _describedByOf = (errors, name) => {
    const ids = [];

    if (hintOf(name) !== '') ids.push(`${name}-hint`);
    if (refusalOf(errors, name) !== null) ids.push(`${name}-error`);

    return ids.length === 0 ? null : ids.join(' ');
  };

  /**
   * Marks a required field with an asterisk, or names an optional one.
   *
   * @param {boolean} isRequired Whether the rules require it.
   * @returns {*} The mark.
   */
  const _markOf = (isRequired) => (isRequired
    ? h('span.mark', {attrs: {'aria-hidden': 'true'}}, ' *')
    : h('span.opt', ` (${text('optional')})`));

  /**
   * Builds one labelled field with its help, its rules and its mistake.
   *
   * @param {FieldRow & {value: string, errors: Refusal[]}} field Field.
   * @returns {*} The block.
   */
  const fieldOf = ({name, label, kind = 'text', value, errors, isRequired = true, rules = {}}) => {
    const hint = hintOf(name);
    const refusal = refusalOf(errors, name);
    const described = _describedByOf(errors, name);
    const base = {
      id: name,
      name,
      ...(isRequired ? {required: 'required'} : {}),
      ...(described === null ? {} : {'aria-describedby': described}),
      ...(refusal === null ? {} : {'aria-invalid': 'true'}),
    };

    const input = kind === 'area'
      ? h('textarea', {attrs: {...base, rows: '3'}}, value)
      : h('input', {attrs: {...base, type: kind, value, ...rules}});

    return h('div.field', [
      h('label', {attrs: {for: name}}, [label, _markOf(isRequired)]),
      input,
      hint === '' ? null : h('p.hint', {attrs: {id: `${name}-hint`}}, hint),
      refusal === null
        ? null
        : h('em.error', {attrs: {id: `${name}-error`, role: 'alert'}}, sentenceOf(refusal)),
    ]);
  };

  const _summaryLineOf = (/** @type {Refusal} */ error) => h('li', h('a',
    {attrs: {href: `#${error.field}`}},
    `${labelOf(error.field)}: ${sentenceOf(error)}`));

  /**
   * Builds the summary of everything the rules refused, each line a link.
   *
   * @param {Refusal[]} errors Every refusal.
   * @returns {*} The summary, or nothing when the draft was fine.
   */
  const summaryOf = (errors) => (errors.length === 0 ? null : h('div.summary', {
    attrs: {id: 'resumen', role: 'alert', tabindex: '-1'},
  }, [
    h('h2', text('summaryHeading')),
    h('ul', errors.map(_summaryLineOf)),
  ]));

  /**
   * Binds the draft and the errors to a table of fields, leaving a function of
   * the table: both are the same for every row.
   *
   * @param {Record<string, string>} draft What is typed.
   * @param {Refusal[]} errors The refusals.
   * @returns {(rows: FieldRow[]) => *[]} The builder of the blocks.
   */
  const rowsWith = (draft, errors) => (rows) => rows.map((row) => fieldOf({...row,
    value: draft[row.name] ?? '', errors}));

  /**
   * Writes the line that says what was refused when no field is to blame.
   *
   * @param {boolean} refused True when the rules refused the draft.
   * @param {Refusal[]} errors Every refusal.
   * @returns {*} The line, or nothing.
   */
  const refusedNoteOf = (refused, errors) => (refused && errors.length === 0
    ? h('p.state', {attrs: {'data-open': 'false', role: 'alert'}}, text('refused'))
    : null);

  return Object.freeze({text, hintOf, sentenceOf, refusalOf, fieldOf, summaryOf, rowsWith,
    refusedNoteOf, labelOf});
};

/**
 * @typedef {object} FormFieldsShape
 * @property {(key: string) => string} text
 * @property {(name: string) => string} hintOf
 * @property {(error: Refusal) => string} sentenceOf
 * @property {(errors: Refusal[], name: string) => Refusal | null} refusalOf
 * @property {(field: FieldRow & {value: string, errors: Refusal[]}) => *} fieldOf
 * @property {(errors: Refusal[]) => *} summaryOf
 * @property {(draft: Record<string, string>, errors: Refusal[])
 *   => (rows: FieldRow[]) => *[]} rowsWith
 * @property {(refused: boolean, errors: Refusal[]) => *} refusedNoteOf
 * @property {(field: string) => string} labelOf
 */

export {FormFields};
