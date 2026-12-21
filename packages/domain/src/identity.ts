/**
 * HAMSA-Suite — Security Identity, ISIN Validation & Rolling Continuity Gates
 * Direct TypeScript equivalent of:
 * - `src/hamsa/domain/security.py` (`is_valid_isin`)
 * - `src/hamsa/screening/trading_analytics.py` (`is_eligible_mainboard_ordinary_isin`)
 * - `src/hamsa/screening/canonical_market_series.py` (`is_valid_rolling_event_status`)
 * - `src/hamsa/domain/identity.py` (`resolve_isin`, `AmbiguousIdentityMapping`)
 */

import { HamsaError } from '@hamsa/shared';

export class AmbiguousIdentityMappingError extends HamsaError {
  constructor(message: string) {
    super(message, 'AMBIGUOUS_IDENTITY_MAPPING');
  }
}

export interface SecurityIdentifierMapping {
  readonly securityId: string;
  readonly isin: string;
  readonly effectiveFrom: string; // YYYY-MM-DD
  readonly effectiveTo: string | null; // YYYY-MM-DD or null
  readonly reviewStatus: 'pending' | 'approved' | 'rejected';
}

/**
 * ISO 6166 Luhn check-digit validation for 12-character ISIN strings.
 * Reference: `src/hamsa/domain/security.py:59-76`
 */
export function isValidIsin(value: string | null | undefined): boolean {
  if (!value || value.length !== 12) {
    return false;
  }
  const countryPrefix = value.slice(0, 2);
  const body = value.slice(2, 11);
  const checkDigit = value.slice(11, 12);

  if (!/^[A-Z]{2}$/.test(countryPrefix)) {
    return false;
  }
  if (!/^[A-Z0-9]{9}$/.test(body)) {
    return false;
  }
  if (!/^[0-9]$/.test(checkDigit)) {
    return false;
  }

  let expanded = '';
  for (const ch of value) {
    if (ch >= '0' && ch <= '9') {
      expanded += ch;
    } else {
      expanded += String(ch.charCodeAt(0) - 55);
    }
  }

  const digits = Array.from(expanded, (d) => Number.parseInt(d, 10));
  let checksum = 0;
  const rev = [...digits].reverse();
  for (let idx = 0; idx < rev.length; idx++) {
    const d = rev[idx]!;
    if (idx % 2 === 1) {
      const doubled = d * 2;
      checksum += doubled > 9 ? Math.floor(doubled / 10) + (doubled % 10) : doubled;
    } else {
      checksum += d;
    }
  }

  return checksum % 10 === 0;
}

/**
 * Verify ISIN is an Indian corporate mainboard ordinary equity share (`INE...` with NSDL
 * security-type code `isin.slice(7, 9) === '01'`), excluding ETFs (`INF...`), DVR (`*DVR`),
 * Rights Entitlements (`*-RE`), preference shares, warrants, and debt instruments.
 * Reference: `src/hamsa/screening/trading_analytics.py:34-44`
 */
export function isEligibleMainboardOrdinaryIsin(
  isin: string | null | undefined,
  symbol?: string | null,
): boolean {
  if (!isin || isin.length !== 12) {
    return false;
  }
  if (symbol) {
    const symUp = symbol.trim().toUpperCase();
    if (symUp.endsWith('DVR') || symUp.includes('-RE')) {
      return false;
    }
  }
  return isin.startsWith('INE') && isin.slice(7, 9) === '01';
}

/**
 * Explicit allowlist predicate for verified continuous EOD event statuses.
 * Any null, unknown, unverified dataset gap (`UNVERIFIED_NOV10_DEC04_GAP`),
 * unverified discontinuity (`UNVERIFIED_GAP_DISCONTINUITY`), unadjusted corporate
 * action (`UNADJUSTED_%`), rights issue (`OFFICIAL_RIGHTS_UNADJUSTED`), relisting,
 * or conflicting duplicate (`CONFLICTING_DUPLICATE_OBSERVATION`) returns `false`.
 * Reference: `src/hamsa/screening/canonical_market_series.py:64-80`
 */
export function isValidRollingEventStatus(status: string | null | undefined): boolean {
  if (!status) {
    return false;
  }
  if (status === 'NORMAL' || status === 'FIRST_DAY_NORMAL') {
    return true;
  }
  if (
    status.startsWith('VERIFIED_MASTER_EX_DATE(') ||
    status.startsWith('VERIFIED_ISIN_AND_EXACT_CAPITAL_SPLIT(') ||
    status.startsWith('SNAPPED_MASTER(')
  ) {
    return true;
  }
  return false;
}

/**
 * Resolve an ISIN to its approved security_id on a specific date without guessing or merging.
 * Reference: `src/hamsa/domain/identity.py:24-40`
 */
export function resolveIsin(
  mappings: readonly SecurityIdentifierMapping[],
  isin: string,
  onDate: string,
): string | null {
  const matches = mappings.filter(
    (m) =>
      m.isin === isin &&
      m.reviewStatus === 'approved' &&
      m.effectiveFrom <= onDate &&
      (m.effectiveTo === null || m.effectiveTo >= onDate),
  );
  const uniqueSecurityIds = new Set(matches.map((m) => m.securityId));
  if (uniqueSecurityIds.size > 1) {
    throw new AmbiguousIdentityMappingError(
      `ISIN ${isin} maps to multiple approved securities on ${onDate}`,
    );
  }
  return matches.length > 0 ? matches[0]!.securityId : null;
}
