/**
 * Centralized 12-hour & timezone-aware time formatting utilities for Atmos.
 * Uses explicit IANA timezone (never assuming browser local time when target timezone is given).
 */

export function formatTime12h(isoOrTime, includeMinutes = true) {
  if (!isoOrTime || typeof isoOrTime !== 'string') return '';
  const trimmed = isoOrTime.trim();
  if (!trimmed) return '';

  let timePart = trimmed;
  if (trimmed.includes('T')) {
    timePart = trimmed.split('T')[1].slice(0, 5);
  } else if (trimmed.length > 5 && trimmed.includes(' ')) {
    timePart = trimmed.split(' ')[1].slice(0, 5);
  }

  const [rawH, rawM] = timePart.split(':');
  const h = parseInt(rawH, 10);
  const m = parseInt(rawM || '0', 10);
  if (isNaN(h)) return trimmed;

  const normH = ((h % 24) + 24) % 24;
  const period = normH >= 12 ? 'PM' : 'AM';
  const h12 = normH % 12 === 0 ? 12 : normH % 12;

  if (!includeMinutes) {
    return `${h12} ${period}`;
  }

  const minsPadded = String(isNaN(m) ? 0 : Math.min(59, Math.max(0, m))).padStart(2, '0');
  return `${h12}:${minsPadded} ${period}`;
}

function normalizeValidTimezone(timezone) {
  if (!timezone || timezone === 'auto') return undefined;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    return undefined;
  }
}

export function formatClockTime12h(isoOrDate, timezone) {
  if (!isoOrDate) return '--:--';
  try {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (isNaN(d.getTime())) return '--:--';
    const validTz = normalizeValidTimezone(timezone);
    /** @type {Intl.DateTimeFormatOptions} */
    const opts = {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    };
    if (validTz) {
      opts.timeZone = validTz;
    }
    return new Intl.DateTimeFormat('en-US', opts).format(d);
  } catch {
    return '--:--';
  }
}

/**
 * Formats a timestamp with both local 12h clock and concise timezone/UTC label (e.g. "7:15 PM CST (UTC-6)" or "7:15 PM UTC+4").
 * @param {string | number | Date} isoOrDate
 * @param {string | undefined} [timezone]
 */
export function formatTimezoneTimestamp(isoOrDate, timezone) {
  if (!isoOrDate) return '--:--';
  try {
    const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
    if (isNaN(d.getTime())) return '--:--';
    const resolvedTz =
      normalizeValidTimezone(timezone) ||
      Intl.DateTimeFormat().resolvedOptions().timeZone ||
      'UTC';

    const clockStr = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: resolvedTz,
    }).format(d);

    let shortAbbr = '';
    try {
      const shortParts = new Intl.DateTimeFormat('en-US', {
        timeZone: resolvedTz,
        timeZoneName: 'short',
      }).formatToParts(d);
      shortAbbr = shortParts.find((p) => p.type === 'timeZoneName')?.value || '';
    } catch {
      shortAbbr = '';
    }

    let utcOffset = '';
    try {
      const offParts = new Intl.DateTimeFormat('en-US', {
        timeZone: resolvedTz,
        timeZoneName: 'shortOffset',
      }).formatToParts(d);
      const rawOff = offParts.find((p) => p.type === 'timeZoneName')?.value || '';
      if (rawOff) {
        utcOffset = rawOff.replace(/^GMT/i, 'UTC');
      }
    } catch {
      utcOffset = '';
    }

    const isGenericGmt = !shortAbbr || /^GMT([+-]|$)/i.test(shortAbbr) || /^UTC([+-]|$)/i.test(shortAbbr);
    if (!isGenericGmt && utcOffset) {
      return `${clockStr} ${shortAbbr} (${utcOffset})`;
    }
    if (!isGenericGmt) {
      return `${clockStr} ${shortAbbr}`;
    }
    if (utcOffset) {
      return `${clockStr} ${utcOffset}`;
    }
    return clockStr;
  } catch {
    return '--:--';
  }
}
