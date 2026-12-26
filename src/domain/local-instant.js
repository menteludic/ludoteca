/**
 * Reading a wall clock as an instant: what a form means when it says 09:00.
 *
 * A browser sends `2026-12-19T09:00` from a `datetime-local` field: no zone, on
 * purpose, because the person means nine in the morning of the event. Turning
 * that into an instant needs the zone, and the zone is the event's.
 *
 * The calendar is injected and used twice: the second pass is what settles the
 * two nights a year when a wall clock reads twice or skips an hour.
 */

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
   * Reads one part of a formatted instant.
   *
   * @param {Array<{type: string, value: string}>} parts Formatted parts.
   * @param {string} type Kind of part.
   * @returns {number} Its value as a number.
   */
  const valueOf = (parts, type) => Number(
    parts.find((part) => part.type === type)?.value ?? '0',
  );

  /**
   * Turns the wall clock of one zone at an instant into the instant a browser
   * would have written as UTC, so the two can be compared.
   *
   * @param {number} ms Epoch milliseconds.
   * @param {string} zone IANA zone name.
   * @returns {number} The same wall clock, read as UTC.
   */
  const wallClockUtcOf = (ms, zone) => {
    const parts = time.formatParts(ms, zone);

    return time.fromUtcFields({
      year: valueOf(parts, 'year'),
      month: valueOf(parts, 'month'),
      day: valueOf(parts, 'day'),
      hour: valueOf(parts, 'hour'),
      minute: valueOf(parts, 'minute'),
      second: valueOf(parts, 'second'),
    });
  };

  /**
   * How far the wall clock of a zone is from UTC at one instant.
   *
   * @param {number} ms Epoch milliseconds.
   * @param {string} zone IANA zone name.
   * @returns {number} The offset in milliseconds.
   */
  const offsetAt = (ms, zone) => wallClockUtcOf(ms, zone) - ms;

  /**
   * Reads `2026-12-19T09:00` as nine in the morning of that zone.
   *
   * Two candidates are built, one with the offset before and one with the offset
   * after, and the one that reads back the hour that was written wins. When the
   * clocks skip an hour neither reads it back: the later candidate answers, so
   * a time that does not exist lands after the jump instead of before it.
   *
   * @param {string} written What the form sent.
   * @param {string} zone IANA zone name of the event.
   * @returns {string | null} The instant, or `null` when it cannot be read.
   */
  const toIso = (written, zone) => {
    const naive = time.toMs(`${written.length === MINUTE_PRECISION ? `${written}:00` : written}Z`);

    if (Number.isNaN(naive)) return null;

    const candidates = [naive - HALF_DAY_MS, naive + HALF_DAY_MS]
      .map((near) => naive - offsetAt(near, zone));
    const exact = candidates.find((candidate) => wallClockUtcOf(candidate, zone) === naive);

    return time.toIso(exact ?? Math.max(...candidates));
  };

  /**
   * Reads one part of a formatted instant, as it was written.
   *
   * @param {Array<{type: string, value: string}>} parts Formatted parts.
   * @param {string} type Kind of part.
   * @returns {string} Its text, zero-padded as the formatter wrote it.
   */
  const textOf = (parts, type) => parts.find((part) => part.type === type)?.value ?? '';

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

    return `${textOf(parts, 'year')}-${textOf(parts, 'month')}-${textOf(parts, 'day')}`
      + `T${textOf(parts, 'hour')}:${textOf(parts, 'minute')}`;
  };

  return Object.freeze({toIso, toWritten});
};

export {LocalInstant};