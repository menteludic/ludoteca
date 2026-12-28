/**
 * The form that writes an event, whether it is new or being edited (RF-301,
 * RF-309, RF-310).
 *
 * It guides before it refuses: every label says whether the field is required,
 * each one carries a hint of what it expects and the rules the browser can check
 * on its own, and a refusal is listed in a summary at the top whose lines link
 * to their field. The browser refuses what it can, the server refuses the rest
 * (the group of ways of signing in, which the browser cannot require), and the
 * same sentences describe both.
 *
 * The pieces every form of the administration shares — the labelled field and
 * the summary — are `form-fields.js`; what is here is the list of fields of an
 * event and the group of ways of signing in.
 *
 * Where the form posts, what its heading says and whether it asks for the first
 * window arrive in the view: the alta and the edition share every field and
 * differ only in those three.
 */

import {FormFields} from './form-fields.js';

/**
 * @typedef {import('./form-fields.js').Refusal} Refusal
 */
/**
 * @typedef {import('./form-fields.js').FieldRow} FieldRow
 */
/**
 * @typedef {object} AdminFormView
 * @property {Record<string, string>} draft What was typed, kept after a refusal.
 * @property {Refusal[]} errors Every field the rules refused, in form order.
 * @property {boolean} refused True when the rules refused the draft.
 * @property {string} [action] Where the form posts.
 * @property {string} [heading] Heading above the form.
 * @property {string} [submit] Text of the button.
 * @property {boolean} [withFirstSlot] True to ask for the first window.
 */

/** Where the form of a new event posts. */
const CREATE_ACTION = '/admin/events';

/** The rules the number fields carry, so the browser refuses before the server. */
const TTL_RULES = {min: '1', max: '120', step: '1'};
const PANEL_RULES = {min: '1', max: '20', step: '1'};

/**
 * Builds the form of an event.
 *
 * @param {{html: {h: Function},
 *   messages: {web: {admin: Record<string, *>}}}} config Texts and nodes.
 * @returns {{body: (view: AdminFormView) => *}} Frozen module.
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
  const _text = (key) => /** @type {string} */ (texts[key] ?? '');

  const zones = /** @type {string[]} */ (texts.zones ?? []);

  /**
   * The fields of the event, in the order the form shows them.
   *
   * @type {FieldRow[]}
   */
  const FIELDS = [
    {name: 'name', label: _text('name')},
    {name: 'description', label: _text('description'), kind: 'area'},
    {name: 'instructions', label: _text('instructions'), kind: 'area'},
    {name: 'privacyPolicy', label: _text('privacy'), kind: 'area'},
    {name: 'startsAt', label: _text('starts'), kind: 'datetime-local'},
    {name: 'endsAt', label: _text('ends'), kind: 'datetime-local'},
    {name: 'timezone', label: _text('timezone'), rules: {list: 'zones'}},
    {name: 'requestTtlMinutes', label: _text('ttl'), kind: 'number', rules: TTL_RULES},
    {name: 'panelLoansLimit', label: _text('panel'), kind: 'number', rules: PANEL_RULES},
    {name: 'panelRankingLimit', label: _text('ranking'), kind: 'number', rules: PANEL_RULES},
  ];

  /** The optional first window, asked only when the event is being created. */
  const SLOT_FIELDS = /** @type {FieldRow[]} */ ([
    {name: 'slotStart', label: _text('slotStarts'), kind: 'datetime-local', isRequired: false},
    {name: 'slotEnd', label: _text('slotEnds'), kind: 'datetime-local', isRequired: false},
  ]);

  /** The label each field carries, so the summary can name it. */
  const LABELS = /** @type {Record<string, string>} */ ({
    ...Object.fromEntries(FIELDS.map((row) => [row.name, row.label])),
    access: _text('accessHeading'),
  });

  const fields = FormFields({html: config.html, texts, labels: LABELS});

  const _boxOf = (/** @type {{name: string, label: string, checked: boolean}} */
    {name, label, checked}) => h('div.field.check', [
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
  const _accessOf = ({draft, errors}) => {
    const refusal = fields.refusalOf(errors, 'access');
    const hint = fields.hintOf('access');

    return h('fieldset', {attrs: refusal === null
      ? {}
      : {'aria-describedby': 'access-error'}}, [
      h('legend', _text('accessHeading')),
      hint === '' ? null : h('p.hint', hint),
      _boxOf({name: 'allowLocal', label: _text('allowLocal'), checked: draft.allowLocal !== 'off'}),
      _boxOf({name: 'allowGoogle', label: _text('allowGoogle'), checked: draft.allowGoogle === 'on'}),
      _boxOf({name: 'allowFacebook', label: _text('allowFacebook'),
        checked: draft.allowFacebook === 'on'}),
      refusal === null
        ? null
        : h('em.error', {attrs: {id: 'access-error', role: 'alert'}}, fields.sentenceOf(refusal)),
    ]);
  };

  const _zoneOf = (/** @type {string} */ zone) => h('option', {attrs: {value: zone}});

  /**
   * Builds the section of the form, with what is typed.
   *
   * @param {AdminFormView} view What the screen knows.
   * @returns {*} The section.
   */
  const body = ({draft, errors, refused, action = CREATE_ACTION, heading = _text('newHeading'),
    submit = _text('submit'), withFirstSlot = true}) => h('section', [
    h('h2', heading),
    fields.summaryOf(errors),
    fields.refusedNoteOf(refused, errors),
    h('p.note', _text('requiredNote')),
    h('form', {attrs: {method: 'post', action}}, [
      ...fields.rowsWith(draft, errors)(FIELDS),
      h('datalist', {attrs: {id: 'zones'}}, zones.map(_zoneOf)),
      _accessOf({draft, errors}),
      ...(withFirstSlot ? [h('h3', _text('slotHeading')),
        ...fields.rowsWith(draft, errors)(SLOT_FIELDS)] : []),
      h('p', h('button', {attrs: {type: 'submit'}}, submit)),
    ]),
  ]);

  return Object.freeze({body});
};

export {AdminForm};
