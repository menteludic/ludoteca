/**
 * Local time and instants, in the zone the event is read in (section 9.2).
 *
 * The database keeps instants; the people who run the event think in the clock
 * on the wall. This module is the only place where the two meet. It does not
 * name `Date` nor `Intl`: the calendar arrives as a dependency (`JsDate` in
 * production, a double in a test), so the zone rules can come from the runtime
 * and this code still calls no global.
 *
 * Two cases that a naive implementation gets wrong, and this one answers:
 *
 * - The hour March skips (02:30 on the last Sunday) does not exist. `toInstant`
 *   returns `null`, so nothing is silently moved to 03:30.
 * - The hour October repeats (02:30 on the last Sunday) exists twice. The answer
 *   is the first one, the summer one, which is the one a person means when they
 *   say "two thirty" before the clock goes back.
 */

import * as R from 'ramda';

/** Milliseconds in one day, used to catch the offsets around a change. */
const MILLIS_PER_DAY = 86_400_000;

/** A day field is written with two digits: `03`, not `3`. */
const DIGITS_IN_A_DAY_FIELD = 2;

/**
 * Builds the module for one zone.
 *
 * @param {{timeZone?: string, time: import('../infra/time/js-date.js').Calendar}} config
 *   Zone to read in (Madrid by default) and the calendar to read it with.
 * @returns {{toInstant: (date: string, clockTime: string) => string | null,
 *   toLocal: (instant: string | number | Date) => {date: string, time: string}}}
 *   Frozen module.
 */
const LocalTime = (config) => {
  if (config === undefined || config.time === undefined) {
    throw new Error('LocalTime needs the calendar');
  }

  const {timeZone = 'Europe/Madrid', time} = config;

  /**
   * Writes a calendar field with two digits, as the wall clock does.
   *
   * @param {number} value A calendar field.
   * @returns {string} Two digits.
   */
  const _pad = (value) => String(value).padStart(DIGITS_IN_A_DAY_FIELD, '0');

  /**
   * Builds the question that tells whether a formatted part is the field asked
   * for.
   *
   * @param {string} type Field name, as the calendar names it.
   * @returns {(part: {type: string, value: string}) => boolean} The question.
   */
  const _isTheField = (type) => (part) => part.type === type;

  /**
   * Reads the calendar fields of an instant, in the configured zone.
   *
   * @param {number} instant Milliseconds since the epoch.
   * @returns {{year: number, month: number, day: number, hour: number,
   *   minute: number, second: number}} Fields as a person would read them.
   */
  const _fields = (instant) => {
    /** @type {Array<{type: string, value: string}>} */
    const parts = time.formatParts(instant, timeZone);
    /**
     * Reads one field of the formatted instant.
     *
     * @param {string} type Field name, as the calendar names it.
     * @returns {number} Its value, or `NaN` when the field is missing.
     */
    const _pick = (type) => Number(parts.find(_isTheField(type))?.value ?? NaN);

    return {
      year: _pick('year'),
      month: _pick('month'),
      day: _pick('day'),
      hour: _pick('hour'),
      minute: _pick('minute'),
      second: _pick('second'),
    };
  };

  /**
   * Tells how far the zone's clock is from UTC at one instant.
   *
   * @param {number} instant Milliseconds since the epoch.
   * @returns {number} Offset in milliseconds.
   */
  const _offsetOf = (instant) => {
    const local = _fields(instant);

    return time.fromUtcFields(local) - instant;
  };

  /**
   * Tells whether a value is a finite number, which `undefined` is not.
   *
   * @param {*} value Anything a split produced.
   * @returns {boolean} True when it can be read as a field of a date.
   */
  const _isNumber = (value) => Number.isFinite(value);

  /**
   * Tells whether every piece of a broken-down date is a number.
   *
   * The check is `isFinite` and not `isNaN`: a missing piece of `12` is
   * `undefined`, and `Number.isNaN(undefined)` is false, so a clock time
   * without minutes went straight to the calendar and threw.
   *
   * @param {*[]} pieces Year, month, day, hour and minute as parsed.
   * @returns {boolean} True when all of them are numbers.
   */
  const _allAreNumbers = R.all(_isNumber);

  /**
   * Builds the question that tells whether an instant reads back as the day and
   * the hour that were asked for. The hours a zone skips do not read back.
   *
   * @param {{year: number, month: number, day: number, clockTime: string}} asked
   *   What the person wrote on the wall.
   * @returns {(instant: number) => boolean} The question.
   */
  const _readsBackAs = (asked) => (instant) => {
    const local = _fields(instant);

    return local.year === asked.year && local.month === asked.month && local.day === asked.day
      && `${_pad(local.hour)}:${_pad(local.minute)}` === asked.clockTime;
  };

  // Reads the first of the instants that fit, or nothing when none does.
  const _firstOf = (/** @type {number[]} */ instants) => (instants.length === 0
    ? null
    : Math.min(...instants));

  /**
   * Turns a date and a time read on the wall into an instant.
   *
   * Two offsets can be in force around a change: the day before and the day
   * after catch both. Every candidate that reads back as the hour asked for is
   * real; the smallest one is the first occurrence, which is the one a person
   * means before the clock goes back. When none reads back, that hour does not
   * exist in this zone.
   *
   * @param {string} date Day, `YYYY-MM-DD`.
   * @param {string} clockTime Time, `HH:mm`.
   * @returns {string | null} ISO instant, or `null` when the hour is skipped.
   */
  const toInstant = (date, clockTime) => {
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = clockTime.split(':').map(Number);

    if (!_allAreNumbers([year, month, day, hour, minute])) return null;

    const wall = time.fromUtcFields({
      year: /** @type {number} */ (year),
      month: /** @type {number} */ (month),
      day: /** @type {number} */ (day),
      hour: /** @type {number} */ (hour),
      minute: /** @type {number} */ (minute),
      second: 0,
    });

    const offsets = R.uniq([
      _offsetOf(wall - MILLIS_PER_DAY),
      _offsetOf(wall),
      _offsetOf(wall + MILLIS_PER_DAY),
    ]);

    const real = offsets
      .map((offset) => wall - offset)
      .filter(_readsBackAs({
        year: /** @type {number} */ (year),
        month: /** @type {number} */ (month),
        day: /** @type {number} */ (day),
        clockTime,
      }));

    const first = _firstOf(real);

    return first === null ? null : time.toIso(first);
  };

  /**
   * Reads an instant in the zone's clock, to show it.
   *
   * @param {string | number | Date} instant Anything that names an instant.
   * @returns {{date: string, time: string}} Day and time on the wall.
   */
  const toLocal = (instant) => {
    const local = _fields(time.toMs(instant));

    return {
      date: `${local.year}-${_pad(local.month)}-${_pad(local.day)}`,
      time: `${_pad(local.hour)}:${_pad(local.minute)}`,
    };
  };

  return Object.freeze({toInstant, toLocal});
};

export {LocalTime};