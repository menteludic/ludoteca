/**
 * Reading a wall clock as an instant: what a form means when it says 09:00.
 *
 * A browser sends `2026-12-19T09:00` from a `datetime-local` field: no zone, on
 * purpose, because the person means nine in the morning of the event. Turning
 * that into an instant needs the zone, and the zone is the event's.
 *
 * The calendar is injected and used twice: the second pass is what settles the
 * two nights a year when a wall clock reads twice or skips an hour. The two
 * candidates are the offset on either side of the written clock, subtracted from
 * it — one step, with its own name.
 */

import * as R from 'ramda';

/** Length of `YYYY-MM-DDTHH:mm`, the text a `datetime-local` field sends. */
const MINUTE_PRECISION = 16;

/** Half a day, in milliseconds: far enough to catch the offset on either side. */
const HALF_DAY_MS = 43_200_000;

/**
 * @typedef {object} LocalInstantConfig
 * @property {{formatParts: (ms: number, zone: string) => Array<{type: string,
 *   value: string}>, fromUtcFields: (fields: {year: number, month: number, day: number,
 *   hour: number, minute: number, second?: number}) => number,
 *   toIso: (ms: number) => string, toMs: (value: string) => number}} time Calendar.
 */

/**
 * Builds the reader of wall clocks.
 *
 * @param {LocalInstantConfig} config Calendar, injected.
 * @returns {{toIso: (written: string, zone: string) => string | null,
 *   toWritten: (iso: string, zone: string) => string | null}} Frozen module.
 */
const LocalInstant = (config) => {
  if (config === undefined || config.time === undefined) {
    throw new Error('LocalInstant needs the calendar');
  }

  const {time} = config;

  /**
   * Reads the part of a formatted instant that is of one kind.
   *
   * Ramda reads `propEq` with the value first, then the key: the value is the
   * kind being looked for, the key is the field the formatter names it in.
   *
   * @param {Array<{type: string, value: string}>} parts Formatted parts.
   * @param {string} type Kind of part.
   * @returns {{type: string, value: string} | undefined} The part, when it is there.
   */
  const _partOf = (parts, type) => R.find(R.propEq(type, 'type'), parts);

  /**
   * Reads one part of a formatted instant as a number.
   *
   * @param {Array<{type: string, value: string}>} parts Formatted parts.
   * @param {string} type Kind of part.
   * @returns {number} Its value as a number.
   */
  const _valueOf = (parts, type) => Number(_partOf(parts, type)?.value ?? '0');

  /**
   * Turns the wall clock of one zone at an instant into the instant a browser
   * would have written as UTC, so the two can be compared.
   *
   * @param {number} ms Epoch milliseconds.
   * @param {string} zone IANA zone name.
   * @returns {number} The same wall clock, read as UTC.
   */
  const _wallClockUtcOf = (ms, zone) => {
    const parts = time.formatParts(ms, zone);

    return time.fromUtcFields({
      year: _valueOf(parts, 'year'),
      month: _valueOf(parts, 'month'),
      day: _valueOf(parts, 'day'),
      hour: _valueOf(parts, 'hour'),
      minute: _valueOf(parts, 'minute'),
      second: _valueOf(parts, 'second'),
    });
  };

  /**
   * How far the wall clock of a zone is from UTC at one instant.
   *
   * @param {number} ms Epoch milliseconds.
   * @param {string} zone IANA zone name.
   * @returns {number} The offset in milliseconds.
   */
  const _offsetAt = (ms, zone) => _wallClockUtcOf(ms, zone) - ms;

  /**
   * Builds the instants a written clock may mean: the offset half a day before
   * and half a day after, subtracted from the clock that was written.
   *
   * @param {number} naive The written clock, read as UTC.
   * @param {string} zone IANA zone name.
   * @returns {number[]} The candidates.
   */
  const _candidatesOf = (naive, zone) => R.map(R.subtract(naive), [
    _offsetAt(naive - HALF_DAY_MS, zone),
    _offsetAt(naive + HALF_DAY_MS, zone),
  ]);

  /**
   * Reads `2026-12-19T09:00` as nine in the morning of that zone.
   *
   * The candidate that reads back the hour that was written wins. When the
   * clocks skip an hour neither reads it back: the later candidate answers, so a
   * time that does not exist lands after the jump instead of before it.
   *
   * @param {string} written What the form sent.
   * @param {string} zone IANA zone name of the event.
   * @returns {string | null} The instant, or `null` when it cannot be read.
   */
  const toIso = (written, zone) => {
    const naive = time.toMs(`${written.length === MINUTE_PRECISION ? `${written}:00` : written}Z`);

    if (Number.isNaN(naive)) return null;

    const candidates = _candidatesOf(naive, zone);

    /**
     * Tells whether an instant reads back as the clock that was written.
     *
     * @param {number} candidate Instant to check.
     * @returns {boolean} True when it reads back.
     */
    const _readsBack = (candidate) => _wallClockUtcOf(candidate, zone) === naive;
    const exact = candidates.find(_readsBack);

    return time.toIso(exact ?? Math.max(...candidates));
  };

  /**
   * Reads one part of a formatted instant, as it was written.
   *
   * @param {Array<{type: string, value: string}>} parts Formatted parts.
   * @param {string} type Kind of part.
   * @returns {string} Its text, zero-padded as the formatter wrote it.
   */
  const _textOf = (parts, type) => _partOf(parts, type)?.value ?? '';

  /**
   * Writes an instant as the wall clock of a zone, the text a `datetime-local`
   * field shows: `YYYY-MM-DDTHH:mm`. It is the reverse of `toIso`, and the only
   * thing the administration needs to pre-fill the form with what is stored.
   *
   * @param {string} iso Instant.
   * @param {string} zone IANA zone name of the event.
   * @returns {string | null} The text, or `null` when the instant cannot be read.
   */
  const toWritten = (iso, zone) => {
    const ms = time.toMs(iso);

    if (!Number.isFinite(ms)) return null;

    const parts = time.formatParts(ms, zone);

    return `${_textOf(parts, 'year')}-${_textOf(parts, 'month')}-${_textOf(parts, 'day')}`
      + `T${_textOf(parts, 'hour')}:${_textOf(parts, 'minute')}`;
  };

  return Object.freeze({toIso, toWritten});
};

export {LocalInstant};
