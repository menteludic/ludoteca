/**
 * Reading an instant the way a person reads it on the page of an event.
 *
 * The parts come from `Intl` through the calendar that was injected, and the
 * month names are Spanish because the page is: the catalogue of texts carries
 * them, so a change of wording stays in one file.
 */

/** Months as the page writes them, from January to December. */
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun',
  'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Builds the reader of instants for the page.
 *
 * @param {{time: {formatParts: (ms: number, zone: string) => Array<{type: string,
 *   value: string}>, toMs: (value: *) => number}}} config Calendar, injected.
 * @returns {{textOf: (iso: string, zone: string) => string}} Frozen module.
 */
const InstantText = (config) => {
  if (config === undefined || config.time === undefined) {
    throw new Error('InstantText needs the calendar');
  }

  const {time} = config;

  /**
   * Keeps the value of one part of a formatted instant.
   *
   * @param {Array<{type: string, value: string}>} parts Formatted parts.
   * @param {string} type Kind of part (`day`, `month`, `hour`…).
   * @returns {string} Its value, or an empty text.
   */
  const _partOf = (parts, type) => (parts.find((part) => part.type === type)?.value ?? '');

  /**
   * Writes an instant as the day and the time, in the zone of the event.
   *
   * @param {string} iso Instant, ISO.
   * @param {string} zone IANA zone name.
   * @returns {string} For example `19 dic, 11:00`.
   */
  const textOf = (iso, zone) => {
    const parts = time.formatParts(time.toMs(iso), zone);
    const day = _partOf(parts, 'day').replace(/^0/, '');
    const month = MONTHS[Number(_partOf(parts, 'month')) - 1] ?? '';
    const hour = _partOf(parts, 'hour');

    return `${day} ${month}, ${hour}:${_partOf(parts, 'minute')}`;
  };

  return Object.freeze({textOf});
};

export {InstantText};