/**
 * HAMSA-Suite — Point-in-Time Trading Calendar & 15:30 IST Cutoff Rules
 * Direct TypeScript equivalent of `src/hamsa/domain/trading_calendar.py`.
 */

export const MARKET_TIMEZONE_IANA = 'Asia/Kolkata';
export const MARKET_TIMEZONE_OFFSET_MINUTES = 330; // UTC+05:30
export const EOD_CUTOFF_HOUR_IST = 15;
export const EOD_CUTOFF_MINUTE_IST = 30;

export interface TradingCalendar {
  isTradingSession(dayIso: string): boolean;
  nextTradingSession(dayIso: string): string;
}

export interface PublicAvailabilityInput {
  readonly publicationDate: string; // YYYY-MM-DD
  readonly publishedAtIso?: string | null; // ISO-8601 timestamp
}

/**
 * Convert a Date or ISO timestamp into its IST (`UTC+05:30`) date (`YYYY-MM-DD`), hour, and minute.
 */
export function toIstComponents(instant: Date | string): {
  dateIso: string;
  hour: number;
  minute: number;
  second: number;
} {
  const dt = typeof instant === 'string' ? new Date(instant) : instant;
  const istMillis = dt.getTime() + MARKET_TIMEZONE_OFFSET_MINUTES * 60 * 1000;
  const istDate = new Date(istMillis);
  const year = istDate.getUTCFullYear();
  const month = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istDate.getUTCDate()).padStart(2, '0');
  return {
    dateIso: `${year}-${month}-${day}`,
    hour: istDate.getUTCHours(),
    minute: istDate.getUTCMinutes(),
    second: istDate.getUTCSeconds(),
  };
}

/**
 * Determine the first trading session on which a filing/observation is eligible:
 * - Date-only precision (`publishedAtIso == null`): never assumed available before market close;
 *   becomes eligible on `calendar.nextTradingSession(publicationDate)`.
 * - Timestamp precision: if `local.dateIso` is a trading session and time <= 15:30:00 IST,
 *   eligible on `local.dateIso`; otherwise `calendar.nextTradingSession(local.dateIso)`.
 * Reference: `src/hamsa/domain/trading_calendar.py:34-47`
 */
export function firstEligibleSession(
  availability: PublicAvailabilityInput,
  calendar: TradingCalendar,
): string {
  if (!availability.publishedAtIso) {
    return calendar.nextTradingSession(availability.publicationDate);
  }
  const ist = toIstComponents(availability.publishedAtIso);
  const atOrBeforeCutoff =
    ist.hour < EOD_CUTOFF_HOUR_IST ||
    (ist.hour === EOD_CUTOFF_HOUR_IST &&
      ist.minute === EOD_CUTOFF_MINUTE_IST &&
      ist.second === 0);

  if (calendar.isTradingSession(ist.dateIso) && atOrBeforeCutoff) {
    return ist.dateIso;
  }
  return calendar.nextTradingSession(ist.dateIso);
}
