/**
 * HAMSA-Suite — Point-in-Time Trading Calendar & 15:30 IST Cutoff Rules
 * Direct TypeScript equivalent of `src/hamsa/domain/trading_calendar.py`.
 */

export const MARKET_TIMEZONE_IANA = 'Asia/Kolkata';
export const MARKET_TIMEZONE_OFFSET_MINUTES = 330; // UTC+05:30
export const EOD_CUTOFF_HOUR_IST = 15;
export const EOD_CUTOFF_MINUTE_IST = 30;
export const EOD_CUTOFF_TIME_STR = '15:30:00';
export const EOD_CUTOFF_DAY_MS_IST =
  (EOD_CUTOFF_HOUR_IST * 60 + EOD_CUTOFF_MINUTE_IST) * 60 * 1000; // 55,800,000 ms

export const AvailabilityMode = {
  PUBLIC_AS_OF: 'public_as_of',
  HAMSA_KNOWN_AS_OF: 'hamsa_known_as_of',
} as const;
export type AvailabilityModeType = (typeof AvailabilityMode)[keyof typeof AvailabilityMode];

export interface TradingCalendar {
  readonly version?: string;
  isTradingSession(dayIso: string): boolean;
  nextTradingSession(dayIso: string): string;
}

export interface PublicAvailabilityInput {
  readonly publicationDate: string; // YYYY-MM-DD
  readonly publishedAtIso?: string | null; // Timezone-aware ISO-8601 timestamp
}

/**
 * Verify that an ISO timestamp string carries an explicit timezone offset (`Z` or `[+-]HH:MM` or `[+-]HHMM` or `[+-]HH`).
 * Rejects naive timestamps (`2024-01-05T12:00:00`) matching Python's `tzinfo is None or utcoffset() is None`.
 */
export function isTimezoneAwareIsoString(value: string): boolean {
  const trimmed = value.trim();
  return /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(trimmed);
}

function extractSubMillisecondNanos(instant: Date | string): number {
  if (typeof instant !== 'string') {
    return 0;
  }
  const m = instant.match(/\.(\d+)/);
  if (!m || !m[1] || m[1].length <= 3) {
    return 0;
  }
  const subMsDigits = m[1].slice(3, 9).padEnd(6, '0');
  return Number.parseInt(subMsDigits, 10) || 0;
}

export function assertTimezoneAwareTimestamp(
  value: string | Date | null | undefined,
  label = 'timestamp',
): Date {
  if (value === null || value === undefined) {
    throw new Error(`${label} must be timezone-aware`);
  }
  if (typeof value === 'string') {
    if (!isTimezoneAwareIsoString(value)) {
      throw new Error(`${label} must be timezone-aware`);
    }
    const normalized = value.trim().replace(' ', 'T');
    const fixedOffset = normalized.replace(/([+-]\d{2})$/, '$1:00');
    const dt = new Date(fixedOffset);
    if (Number.isNaN(dt.getTime())) {
      throw new Error(`Invalid ISO timestamp for ${label}: ${value}`);
    }
    return dt;
  }
  if (Number.isNaN(value.getTime())) {
    throw new Error(`Invalid Date object for ${label}`);
  }
  return value;
}

/**
 * Convert a Date or timezone-aware ISO timestamp into its IST (`UTC+05:30`) calendar components.
 */
export function toIstComponents(instant: Date | string): {
  dateIso: string;
  hour: number;
  minute: number;
  second: number;
  millisecond: number;
  subMillisecondNanos: number;
  dayMilliseconds: number;
  epochMs: number;
} {
  const dt = assertTimezoneAwareTimestamp(instant, 'publication timestamp');
  const epochMs = dt.getTime();
  const subMillisecondNanos = extractSubMillisecondNanos(instant);
  const istMillis = epochMs + MARKET_TIMEZONE_OFFSET_MINUTES * 60 * 1000;
  const istDate = new Date(istMillis);
  const year = istDate.getUTCFullYear();
  const month = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istDate.getUTCDate()).padStart(2, '0');
  const hour = istDate.getUTCHours();
  const minute = istDate.getUTCMinutes();
  const second = istDate.getUTCSeconds();
  const millisecond = istDate.getUTCMilliseconds();
  const dayMilliseconds = ((hour * 60 + minute) * 60 + second) * 1000 + millisecond;

  return {
    dateIso: `${year}-${month}-${day}`,
    hour,
    minute,
    second,
    millisecond,
    subMillisecondNanos,
    dayMilliseconds,
    epochMs,
  };
}

/**
 * Return the canonical `15:30:00+05:30` ISO cutoff string for an exchange session date (`YYYY-MM-DD`).
 * Reference: `src/hamsa/storage/as_reported.py:16-22`
 */
export function eodCutoffForSession(sessionDateIso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionDateIso)) {
    throw new Error(`Invalid session date (expected YYYY-MM-DD): ${sessionDateIso}`);
  }
  return `${sessionDateIso}T15:30:00+05:30`;
}

/**
 * Check whether a timezone-aware timestamp is at exact `15:30:00.000000` Asia/Kolkata time.
 */
export function isExactEodCutoffIst(cutoff: string | Date): {
  valid: boolean;
  dateIso: string;
} {
  const ist = toIstComponents(cutoff);
  const valid =
    ist.dayMilliseconds === EOD_CUTOFF_DAY_MS_IST && ist.subMillisecondNanos === 0;
  return { valid, dateIso: ist.dateIso };
}

/**
 * Determine the first trading session on which a filing/observation is eligible:
 * - Date-only precision (`publishedAtIso == null`): never assumed available before market close;
 *   becomes eligible on `calendar.nextTradingSession(publicationDate)`.
 * - Timestamp precision: requires timezone-aware timestamp; if `local.dateIso` is a trading session
 *   and time <= 15:30:00.000000 IST, eligible on `local.dateIso`; otherwise `calendar.nextTradingSession(local.dateIso)`.
 * Reference: `src/hamsa/domain/trading_calendar.py:34-47`
 */
export function firstEligibleSession(
  availability: PublicAvailabilityInput,
  calendar: TradingCalendar,
): string {
  if (availability.publishedAtIso === null || availability.publishedAtIso === undefined) {
    return calendar.nextTradingSession(availability.publicationDate);
  }
  const ist = toIstComponents(availability.publishedAtIso);
  const atOrBeforeCutoff =
    ist.dayMilliseconds < EOD_CUTOFF_DAY_MS_IST ||
    (ist.dayMilliseconds === EOD_CUTOFF_DAY_MS_IST && ist.subMillisecondNanos === 0);

  if (calendar.isTradingSession(ist.dateIso) && atOrBeforeCutoff) {
    return ist.dateIso;
  }
  return calendar.nextTradingSession(ist.dateIso);
}
