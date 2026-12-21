/**
 * HAMSA-Suite — Exact Financial Decimal Arithmetic & Analytical Horizon / Hysteresis Rules
 * Direct TypeScript equivalent of:
 * - `src/hamsa/ingestion/quality.py:47-61` & `src/hamsa/storage/duckdb_repository.py:387-389`
 * - `src/hamsa/screening/canonical_market_series.py:978-1021` (5% Cap-Tier Hysteresis)
 * - `src/hamsa/screening/advanced_trading_signals.py:210-311` (64 Obs = 63 Intervals Rule)
 * - `src/hamsa/screening/custom_lab_and_calibration.py:156-209` (252 Obs 52W High & 20 Obs Delivery Gates)
 * - `src/hamsa/domain/rrg_engine.py:23-90` (RRG Quadrant & O'Neil RS Score)
 */

import { Decimal } from 'decimal.js';
import type { CapTier, RrgQuadrant } from '@hamsa/shared';

export const HamsaDecimal = Decimal.clone({
  precision: 38,
  rounding: Decimal.ROUND_HALF_EVEN,
});

export const UNIT_CONVERSION_TOLERANCE = new HamsaDecimal('0.000000000001'); // 1e-12

/**
 * Exact unit conversion: canonical = raw * multiplier + additiveOffset.
 * Never coerces null (missing) to zero.
 */
export function convertUnitExact(
  rawValue: Decimal.Value | null | undefined,
  multiplier: Decimal.Value,
  additiveOffset: Decimal.Value = 0,
): Decimal | null {
  if (rawValue === null || rawValue === undefined) {
    return null;
  }
  const raw = new HamsaDecimal(rawValue);
  const mult = new HamsaDecimal(multiplier);
  const offset = new HamsaDecimal(additiveOffset);
  return raw.times(mult).plus(offset);
}

/**
 * Verify that an observed canonical value matches raw * multiplier + offset within 1e-12.
 * Reference: `src/hamsa/storage/duckdb_repository.py:387-389`
 */
export function verifyUnitConversionTolerance(
  observedCanonical: Decimal.Value,
  rawValue: Decimal.Value,
  multiplier: Decimal.Value,
  additiveOffset: Decimal.Value = 0,
): boolean {
  const expected = convertUnitExact(rawValue, multiplier, additiveOffset);
  if (!expected) {
    return false;
  }
  const actual = new HamsaDecimal(observedCanonical);
  return actual.minus(expected).abs().lessThanOrEqualTo(UNIT_CONVERSION_TOLERANCE);
}

/**
 * Assign raw market-cap tier from 1-based market-cap rank.
 * Reference: `src/hamsa/screening/canonical_market_series.py:978-987`
 */
export function assignRawCapTier(rank: number): CapTier {
  if (rank <= 100) return 'LARGECAP_100';
  if (rank <= 250) return 'MIDCAP_150';
  if (rank <= 500) return 'SMALLCAP_250';
  if (rank <= 750) return 'MICROCAP_250';
  return 'NANO_TAIL';
}

/**
 * Apply 5% rank hysteresis buffer around tier boundaries:
 * - Boundary 100 (`LARGECAP_100` <-> `MIDCAP_150`): exit > 105, entry <= 95
 * - Boundary 250 (`MIDCAP_150` <-> `SMALLCAP_250`): exit > 262, entry <= 238
 * - Boundary 500 (`SMALLCAP_250` <-> `MICROCAP_250`): exit > 525, entry <= 475
 * - Boundary 750 (`MICROCAP_250` <-> `NANO_TAIL`): exit > 787, entry <= 713
 * Reference: `src/hamsa/screening/canonical_market_series.py:990-1021`
 */
export function assignCapTierWith5PctHysteresis(priorRank: number, currentRank: number): CapTier {
  const priorTier = assignRawCapTier(priorRank);
  if (priorTier === 'LARGECAP_100') {
    return currentRank <= 105 ? 'LARGECAP_100' : assignRawCapTier(currentRank);
  }
  if (priorTier === 'MIDCAP_150') {
    if (currentRank <= 95) return 'LARGECAP_100';
    if (currentRank <= 262) return 'MIDCAP_150';
    return assignRawCapTier(currentRank);
  }
  if (priorTier === 'SMALLCAP_250') {
    if (currentRank <= 238) return 'MIDCAP_150';
    if (currentRank <= 525) return 'SMALLCAP_250';
    return assignRawCapTier(currentRank);
  }
  if (priorTier === 'MICROCAP_250') {
    if (currentRank <= 475) return 'SMALLCAP_250';
    if (currentRank <= 787) return 'MICROCAP_250';
    return 'NANO_TAIL';
  }
  // NANO_TAIL
  if (currentRank <= 713) {
    return assignRawCapTier(currentRank);
  }
  return 'NANO_TAIL';
}

export interface HorizonClassification {
  readonly observationCount: number;
  readonly intervalCount: number;
  readonly horizonType: '3M_63_INTERVALS' | '63_INTERVAL_EXTENDED_SPAN' | 'SHORT_HORIZON';
  readonly isFull3MCoverage: boolean;
}

/**
 * Enforce the N-Intervals vs (N+1)-Observations rule for 3M RS Matrix calculations:
 * - Requires >= 20 continuous observations (returns null for 0..19).
 * - 64 observations -> 63 intervals -> '3M_63_INTERVALS' (when calendarSpanDays <= 100 and !spansGap).
 * - 63 observations -> 62 intervals -> 'SHORT_HORIZON' (isFull3MCoverage = false).
 * Reference: `src/hamsa/screening/advanced_trading_signals.py:210-311`
 */
export function classifyReturnHorizon(
  observationCount: number,
  calendarSpanDays: number = 90,
  spansUnverifiedGap: boolean = false,
): HorizonClassification | null {
  if (observationCount < 20) {
    return null;
  }
  const cappedObs = Math.min(64, observationCount);
  const intervalCount = cappedObs - 1;

  if (intervalCount === 63) {
    if (calendarSpanDays <= 100 && !spansUnverifiedGap) {
      return {
        observationCount: cappedObs,
        intervalCount: 63,
        horizonType: '3M_63_INTERVALS',
        isFull3MCoverage: true,
      };
    }
    return {
      observationCount: cappedObs,
      intervalCount: 63,
      horizonType: '63_INTERVAL_EXTENDED_SPAN',
      isFull3MCoverage: false,
    };
  }

  return {
    observationCount: cappedObs,
    intervalCount,
    horizonType: 'SHORT_HORIZON',
    isFull3MCoverage: false,
  };
}

export interface HighWindowEvaluation {
  readonly high52W: number | null;
  readonly distanceFrom52WHighPct: number | null;
  readonly observedHigh: number;
  readonly distanceFromObservedHighPct: number;
  readonly highWindowType: 'GENUINE_52W_HIGH' | 'OBSERVED_PERIOD_HIGH';
}

/**
 * Enforce the 252-observation gate for genuine 52-week highs vs observed period highs.
 * Reference: `src/hamsa/screening/custom_lab_and_calibration.py:156-177`
 */
export function evaluate52WeekHighGate(
  continuousObservationCount: number,
  currentClose: number,
  maxHighInWindow: number,
): HighWindowEvaluation {
  const safeHigh = Math.max(0.01, maxHighInWindow);
  const observedHigh = Number(maxHighInWindow.toFixed(2));
  const distObs = Number((((currentClose / safeHigh) - 1.0) * 100.0).toFixed(2));

  if (continuousObservationCount >= 252) {
    return {
      high52W: observedHigh,
      distanceFrom52WHighPct: distObs,
      observedHigh,
      distanceFromObservedHighPct: distObs,
      highWindowType: 'GENUINE_52W_HIGH',
    };
  }

  return {
    high52W: null,
    distanceFrom52WHighPct: null,
    observedHigh,
    distanceFromObservedHighPct: distObs,
    highWindowType: 'OBSERVED_PERIOD_HIGH',
  };
}

/**
 * Determine Dext/JdK RRG quadrant from RS-Ratio and RS-Momentum (centered at 100.0).
 * Reference: `src/hamsa/domain/rrg_engine.py:23-27`
 */
export function determineQuadrant(rsRatio: number, rsMomentum: number): RrgQuadrant {
  if (rsRatio >= 100.0 && rsMomentum >= 100.0) return 'Accelerating';
  if (rsRatio >= 100.0 && rsMomentum < 100.0) return 'Decelerating';
  if (rsRatio < 100.0 && rsMomentum >= 100.0) return 'Recovering';
  return 'Underperforming';
}

/**
 * Compute William O'Neil weighted RS score (40% 3M + 20% 6M + 20% 9M + 20% 12M).
 * Reference: `src/hamsa/domain/rrg_engine.py:81-90`
 */
export function calculateOneilRsScore(
  return3m: number,
  return6m: number,
  return9m: number,
  return12m: number,
): number {
  const score = 0.4 * return3m + 0.2 * return6m + 0.2 * return9m + 0.2 * return12m;
  return Number(score.toFixed(2));
}
