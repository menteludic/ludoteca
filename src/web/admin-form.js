/**
 * The form that writes a new event (RF-301, RF-309, RF-310).
 *
 * It guides before it refuses: every label says whether the field is required,
 * each one carries a hint of what it expects and the rules the browser can
 * check on its own, and a refusal is listed in a summary at the top whose lines
 * link to their field. The browser refuses what it can, the server refuses the
 * rest (the group of ways of signing in, which the browser cannot require), and
 * the same sentences describe both.
 *
 * The module paints, it does not decide: the fields that are wrong and the code
 * of the reason for each arrive from the rules; this module only turns a code
 * into the sentence of the catalogue.
 */

/**
 * @typedef {object} Refusal
 * @property {string} field Input that has to be corrected.
 * @property {string} code Reason, key of the sentence.
 * @property {{min?: number, max?: number}} [params] Values the sentence needs.
 */
/**
 * @typedef {object} AdminView
 * @property {Record<string, string>} draft What was typed, kept after a refusal.
 * @property {Refusal[]} errors Every field the rules refused, in form order.
 * @property {boolean} refused True when the rules refused the draft.
 */

/** The rules the number fields carry, so the browser refuses before the server. */
const TTL_RULES = {min: '1', max: '120', step: '1'};
const PANEL_RULES = {min: '1', max: '20', step: '1'};

/**
 * Builds the form of a new event.
 *
 * @param {{html: {h: Function},
 *   messages: {web: {admin: Record<string, *>}}}} config Texts and nodes.
 * @returns {{body: (view: AdminView) => *}} Frozen module.
 */
const AdminForm = (config) => {
  if (config === undefined || config.html === undefined || config.messages === undefined) {
    throw new Error('AdminForm needs the html helpers and the messages');
  }

  const {h} = config.html;
  const texts = /** @type {Record<string, *>} */ (config.messages.web.admin);

  /**
   * Reads a sentence of the catalogue.
   *
   * @param {string} key Name of the sentence.
   * @returns {string} The sentence.
   */
  const text = (key) => /** @type {string} */ (texts[key] ?? '');

  const hints = /** @type {Record<string, string>} */ (texts.hints ?? {});
  const reasons = /** @type {Record<string, string>} */ (texts.errors ?? {});
  const zones = /** @type {string[]} */ (texts.zones ?? []);

  /**
   * Reads the help of a field.
   *
   * @param {string} name Field.
   * @returns {string} Its hint, or nothing.
   */
  const hintOf = (name) => hints[name] ?? '';

  /**
   * Fills the holes of a sentence of the catalogue.
   *
   * @param {string} sentence Sentence with `{name}` style holes.
   * @param {Record<string, *>} values What goes in each hole.
   * @returns {string} The sentence, ready to be written as text.
   */
  const filled = (sentence, values) => Object.entries(values)
    .reduce((written, [key, value]) => written.replace(`{${key}}`, String(value)), sentence);

  /**
   * Writes the sentence of one refusal.
   *
   * @param {Refusal} error One refusal.
   * @returns {string} The sentence.
   */
  const sentenceOf = (error) => filled(reasons[error.code] ?? '', error.params ?? {});

  /** The label each field carries, so the summary can name it. */
  const LABELS = /** @type {Record<string, string>} */ ({
    name: text('name'),
    description: text('description'),
    instructions: text('instructions'),
    privacyPolicy: text('privacy'),
    startsAt: text('starts'),
    endsAt: text('ends'),
    timezone: text('timezone'),
    requestTtlMinutes: text('ttl'),
    panelLoansLimit: text('panel'),
    panelRankingLimit: text('ranking'),
    access: text('accessHeading'),
  });

  /**
   * Reads the label of a field.
   *
   * @param {string} field Input name.
   * @returns {string} Its label, or nothing when it has none.
   */
  const labelOf = (field) => LABELS[field] ?? '';

  /**
   * Finds the refusal of a field, when the rules refused it.
   *
   * @param {Refusal[]} errors Every refusal.
   * @param {string} name Field.
   * @returns {Refusal | null} Its refusal, or `null`.
   */
  const refusalOf = (errors, name) => {
    const isAbout = (/** @type {Refusal} */ error) => error.field === name;

    return errors.find(isAbout) ?? null;
  };

  /**
   * Builds the ids an input points at, so a reader hears its help and its error.
   *
   * @param {Refusal[]} errors Every refusal.
   * @param {string} name Field.
   * @returns {string | null} The ids, or `null` when there is nothing to hear.
   */
  const describedByOf = (errors, name) => {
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
  const markOf = (isRequired) => (isRequired
    ? h('span.mark', {attrs: {'aria-hidden': 'true'}}, ' *')
    : h('span.opt', ` (${text('optional')})`));

  /**
   * Builds one labelled field with its help, its rules and its mistake.
   *
   * @param {{name: string, label: string, kind?: string, value: string,
   *   errors: Refusal[], isRequired?: boolean,
   *   rules?: Record<string, string>}} field Field.
   * @returns {*} The block.
   */
  const fieldOf = ({name, label, kind = 'text', value, errors, isRequired = true, rules = {}}) => {
    const hint = hintOf(name);
    const refusal = refusalOf(errors, name);
    const described = describedByOf(errors, name);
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
      h('label', {attrs: {for: name}}, [label, markOf(isRequired)]),
      input,
      hint === '' ? null : h('p.hint', {attrs: {id: `${name}-hint`}}, hint),
      refusal === null
        ? null
        : h('em.error', {attrs: {id: `${name}-error`, role: 'alert'}}, sentenceOf(refusal)),
    ]);
  };

  /**
   * Builds one checkbox.
   *
   * @param {{name: string, label: string, checked: boolean}} box Box.
   * @returns {*} The block.
   */
  const boxOf = ({name, label, checked}) => h('div.field.check', [
    h('input', {attrs: {id: name, name, type: 'checkbox', value: 'on',
      ...(checked ? {checked: 'checked'} : {})}}),
    h('label', {attrs: {for: name}}, label),
  ]);

  /**
   * Builds the group of ways of signing in, with its own mistake.
   *
   * The browser cannot require "at least one of these", so the group is the one
   * place where only the server can refuse: it does, and the sentence lands
   * under the legend.
   *
   * @param {{draft: Record<string, string>, errors: Refusal[]}} view What is typed.
   * @returns {*} The group.
   */
  const accessOf = ({draft, errors}) => {
    const refusal = refusalOf(errors, 'access');
    const hint = hintOf('access');

    return h('fieldset', {attrs: refusal === null
      ? {}
      : {'aria-describedby': 'access-error'}}, [
      h('legend', text('accessHeading')),
      hint === '' ? null : h('p.hint', hint),
      boxOf({name: 'allowLocal', label: text('allowLocal'), checked: draft.allowLocal !== 'off'}),
      boxOf({name: 'allowGoogle', label: text('allowGoogle'), checked: draft.allowGoogle === 'on'}),
      boxOf({name: 'allowFacebook', label: text('allowFacebook'),
        checked: draft.allowFacebook === 'on'}),
      refusal === null
        ? null
        : h('em.error', {attrs: {id: 'access-error', role: 'alert'}}, sentenceOf(refusal)),
    ]);
  };

  /**
   * Builds one line of the summary: the label of the field and its sentence.
   *
   * @param {Refusal} error One refusal.
   * @returns {*} The line.
   */
  const summaryLineOf = (error) => h('li', h('a', {attrs: {href: `#${error.field}`}},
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
    h('ul', errors.map(summaryLineOf)),
  ]));

  /**
   * Builds one option of the list of zones.
   *
   * @param {string} zone A zone the calendar knows.
   * @returns {*} The option.
   */
  const zoneOf = (zone) => h('option', {attrs: {value: zone}});

  /**
   * Builds the section of the form, with what was typed.
   *
   * @param {AdminView} view What the screen knows.
   * @returns {*} The section.
   */
  const body = ({draft, errors, refused}) => h('section', [
    h('h2', text('newHeading')),
    summaryOf(errors),
    refused && errors.length === 0
      ? h('p.state', {attrs: {'data-open': 'false', role: 'alert'}}, text('refused'))
      : null,
    h('p.note', text('requiredNote')),
    h('form', {attrs: {method: 'post', action: '/admin/events'}}, [
      fieldOf({name: 'name', label: text('name'), value: draft.name ?? '', errors}),
      fieldOf({name: 'description', label: text('description'), kind: 'area',
        value: draft.description ?? '', errors}),
      fieldOf({name: 'instructions', label: text('instructions'), kind: 'area',
        value: draft.instructions ?? '', errors}),
      fieldOf({name: 'privacyPolicy', label: text('privacy'), kind: 'area',
        value: draft.privacyPolicy ?? '', errors}),
      fieldOf({name: 'startsAt', label: text('starts'), kind: 'datetime-local',
        value: draft.startsAt ?? '', errors}),
      fieldOf({name: 'endsAt', label: text('ends'), kind: 'datetime-local',
        value: draft.endsAt ?? '', errors}),
      fieldOf({name: 'timezone', label: text('timezone'), value: draft.timezone ?? '',
        errors, rules: {list: 'zones'}}),
      h('datalist', {attrs: {id: 'zones'}}, zones.map(zoneOf)),
      fieldOf({name: 'requestTtlMinutes', label: text('ttl'), kind: 'number',
        value: draft.requestTtlMinutes ?? '', errors, rules: TTL_RULES}),
      fieldOf({name: 'panelLoansLimit', label: text('panel'), kind: 'number',
        value: draft.panelLoansLimit ?? '', errors, rules: PANEL_RULES}),
      fieldOf({name: 'panelRankingLimit', label: text('ranking'), kind: 'number',
        value: draft.panelRankingLimit ?? '', errors, rules: PANEL_RULES}),
      accessOf({draft, errors}),
      h('h3', text('slotHeading')),
      fieldOf({name: 'slotStart', label: text('slotStarts'), kind: 'datetime-local',
        value: draft.slotStart ?? '', errors, isRequired: false}),
      fieldOf({name: 'slotEnd', label: text('slotEnds'), kind: 'datetime-local',
        value: draft.slotEnd ?? '', errors, isRequired: false}),
      h('p', h('button', {attrs: {type: 'submit'}}, text('submit'))),
    ]),
  ]);

  return Object.freeze({body});
};

export {AdminForm};
