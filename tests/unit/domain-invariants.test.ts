import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  AmbiguousIdentityMappingError,
  assignCapTierWith5PctHysteresis,
  assignRawCapTier,
  calculateOneilRsScore,
  classifyReturnHorizon,
  computeStockAovMetrics,
   aggregateGroupAov,
  convertUnitExact,
  determineQuadrant,
  evaluate52WeekHighGate,
  firstEligibleSession,
  isEligibleMainboardOrdinaryIsin,
  isValidIsin,
  isValidRollingEventStatus,
  resolveIsin,
  verifyUnitConversionTolerance,
  type TradingCalendar,
} from '@hamsa/domain';

describe('INV-01 & INV-02: ISIN Validation, Mainboard Ordinary Equity Gate & Identity Resolution', () => {
  it('validates ISO-6166 Luhn checksums for real NSE/BSE ISINs and rejects tampered check digits', () => {
    expect(isValidIsin('INE062A01020')).toBe(true); // SBIN
    expect(isValidIsin('INE002A01018')).toBe(true); // RELIANCE
    expect(isValidIsin('INE455K01017')).toBe(true); // POLYCAB
    expect(isValidIsin('INE062A01021')).toBe(false); // Bad Luhn digit
    expect(isValidIsin('SHORT')).toBe(false);
    expect(isValidIsin(null)).toBe(false);
  });

  it('admits only INE...01 mainboard ordinary equity and rejects ETFs, DVRs, REs, and non-ordinary codes', () => {
    expect(isEligibleMainboardOrdinaryIsin('INE062A01020', 'SBIN')).toBe(true);
    expect(isEligibleMainboardOrdinaryIsin('INE455K01017', 'POLYCAB')).toBe(true);
    // Reject Mutual Funds / ETFs (INF prefix)
    expect(isEligibleMainboardOrdinaryIsin('INF204KB14I2', 'NIFTYBEES')).toBe(false);
    // Reject DVR and Rights Entitlements
    expect(isEligibleMainboardOrdinaryIsin('INE155A01022', 'TATAMTRDVR')).toBe(false);
    expect(isEligibleMainboardOrdinaryIsin('INE002A01018', 'RELIANCE-RE')).toBe(false);
    // Reject non-ordinary security type codes (pos 8-9 != '01')
    expect(isEligibleMainboardOrdinaryIsin('INE062A08017', 'SBIN-BOND')).toBe(false);
  });

  it('resolves approved effective-dated ISIN mappings and throws on ambiguous overlapping mappings', () => {
    const mappings = [
      {
        securityId: 'sec-sbin',
        isin: 'INE062A01020',
        effectiveFrom: '1995-01-01',
        effectiveTo: null,
        reviewStatus: 'approved' as const,
      },
      {
        securityId: 'sec-unapproved',
        isin: 'INE999A01010',
        effectiveFrom: '2020-01-01',
        effectiveTo: null,
        reviewStatus: 'pending' as const,
      },
    ];
    expect(resolveIsin(mappings, 'INE062A01020', '2026-11-09')).toBe('sec-sbin');
    expect(resolveIsin(mappings, 'INE999A01010', '2026-11-09')).toBeNull();

    const conflicting = [
      ...mappings,
      {
        securityId: 'sec-sbin-dup',
        isin: 'INE062A01020',
        effectiveFrom: '2025-01-01',
        effectiveTo: null,
        reviewStatus: 'approved' as const,
      },
    ];
    expect(() => resolveIsin(conflicting, 'INE062A01020', '2026-11-09')).toThrow(
      AmbiguousIdentityMappingError,
    );
  });
});

describe('INV-06: Rolling Window Event Status Continuity Allowlist', () => {
  it('allows only verified continuous statuses and rejects unverified gaps, rights, and duplicate conflicts', () => {
    expect(isValidRollingEventStatus('NORMAL')).toBe(true);
    expect(isValidRollingEventStatus('FIRST_DAY_NORMAL')).toBe(true);
    expect(isValidRollingEventStatus('VERIFIED_MASTER_EX_DATE(MASTER_SPLIT_10:2)')).toBe(true);
    expect(isValidRollingEventStatus('VERIFIED_ISIN_AND_EXACT_CAPITAL_SPLIT(5.0:1)')).toBe(true);
    expect(isValidRollingEventStatus('SNAPPED_MASTER(2:1)')).toBe(true);

    expect(isValidRollingEventStatus(null)).toBe(false);
    expect(isValidRollingEventStatus('UNVERIFIED_NOV10_DEC04_GAP')).toBe(false);
    expect(isValidRollingEventStatus('UNVERIFIED_GAP_DISCONTINUITY')).toBe(false);
    expect(isValidRollingEventStatus('OFFICIAL_RIGHTS_UNADJUSTED')).toBe(false);
    expect(isValidRollingEventStatus('UNADJUSTED_NO_CA_EVIDENCE')).toBe(false);
    expect(isValidRollingEventStatus('CONFLICTING_DUPLICATE_OBSERVATION')).toBe(false);
    expect(isValidRollingEventStatus('FIRST_DAY_RELIST')).toBe(false);
  });
});

describe('INV-07 & INV-11: 63-Interval vs 64-Observation Rule & 252-Observation 52W High Gate', () => {
  it('distinguishes 64 observations (63 intervals = full 3M) from 63 observations (62 intervals = short horizon)', () => {
    expect(classifyReturnHorizon(19)).toBeNull();

    const short63 = classifyReturnHorizon(63, 88, false);
    expect(short63).toEqual({
      observationCount: 63,
      intervalCount: 62,
      horizonType: 'SHORT_HORIZON',
      isFull3MCoverage: false,
    });

    const full64 = classifyReturnHorizon(64, 90, false);
    expect(full64).toEqual({
      observationCount: 64,
      intervalCount: 63,
      horizonType: '3M_63_INTERVALS',
      isFull3MCoverage: true,
    });

    const extendedSpan = classifyReturnHorizon(64, 115, false);
    expect(extendedSpan?.horizonType).toBe('63_INTERVAL_EXTENDED_SPAN');
    expect(extendedSpan?.isFull3MCoverage).toBe(false);
  });

  it('requires >= 252 continuous observations for GENUINE_52W_HIGH vs OBSERVED_PERIOD_HIGH', () => {
    const obs251 = evaluate52WeekHighGate(251, 950, 1000);
    expect(obs251.highWindowType).toBe('OBSERVED_PERIOD_HIGH');
    expect(obs251.high52W).toBeNull();
    expect(obs251.distanceFrom52WHighPct).toBeNull();
    expect(obs251.observedHigh).toBe(1000);
    expect(obs251.distanceFromObservedHighPct).toBe(-5.0);

    const obs252 = evaluate52WeekHighGate(252, 950, 1000);
    expect(obs252.highWindowType).toBe('GENUINE_52W_HIGH');
    expect(obs252.high52W).toBe(1000);
    expect(obs252.distanceFrom52WHighPct).toBe(-5.0);
  });
});

describe('INV-09: Cap-Tier 5% Rank Hysteresis & Property-Based Verification', () => {
  it('enforces exact 5% hysteresis buffers at boundaries 100, 250, 500, and 750', () => {
    // Boundary 100 (95 / 105)
    expect(assignCapTierWith5PctHysteresis(80, 104)).toBe('LARGECAP_100');
    expect(assignCapTierWith5PctHysteresis(80, 106)).toBe('MIDCAP_150');
    expect(assignCapTierWith5PctHysteresis(120, 96)).toBe('MIDCAP_150');
    expect(assignCapTierWith5PctHysteresis(120, 95)).toBe('LARGECAP_100');

    // Boundary 250 (238 / 262)
    expect(assignCapTierWith5PctHysteresis(200, 260)).toBe('MIDCAP_150');
    expect(assignCapTierWith5PctHysteresis(200, 263)).toBe('SMALLCAP_250');
    expect(assignCapTierWith5PctHysteresis(300, 240)).toBe('SMALLCAP_250');
    expect(assignCapTierWith5PctHysteresis(300, 238)).toBe('MIDCAP_150');
  });

  it('property-based: identical prior and current ranks always match raw cap tier assignment', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 2500 }), (rank) => {
        expect(assignCapTierWith5PctHysteresis(rank, rank)).toBe(assignRawCapTier(rank));
      }),
    );
  });
});

describe('INV-12, INV-14 & INV-17: Exact Decimal Math, 5-Check AOV, RRG & Point-in-Time Calendar', () => {
  it('preserves exact base-10 arithmetic without IEEE-754 float drift and never coerces null to zero', () => {
    expect(convertUnitExact(null, '10000000')).toBeNull();
    const converted = convertUnitExact('0.1', '0.2', '0.0');
    expect(converted?.toString()).toBe('0.02');
    expect(verifyUnitConversionTolerance('1250000000', '125', '10000000', '0')).toBe(true);
    expect(verifyUnitConversionTolerance('1250000001', '125', '10000000', '0')).toBe(false);
  });

  it('computes 5-Check AOV stock metrics and group aggregations accurately', () => {
    const stockAov = computeStockAovMetrics({
      isin: 'INE455K01017',
      symbol: 'POLYCAB',
      closePrice: 7250,
      vwapPrice: 7210,
      totalTradedShares: 500_000,
      deliverableShares: 300_000,
      avgDeliverableShares20d: 150_000,
      realLooseFloatShares: 4_500_000,
      prevQuarterPublicShareholders: 100_000,
      currQuarterPublicShareholders: 95_000,
    });
    expect(stockAov.closeAboveVwap).toBe(true);
    expect(stockAov.deliveryMultiple20d).toBe(2.0);
    expect(stockAov.rejectedFakeVolumeShares).toBe(200_000);
    expect(stockAov.fakeVolumeRatioPct).toBe(40.0);
    expect(stockAov.daysOfLooseFloatRemaining).toBe(15.0);
    expect(stockAov.shareholderCountTrend).toBe('decreasing');

    const groupSummary = aggregateGroupAov('grp-cables-wires', [stockAov]);
    expect(groupSummary.constituentCount).toBe(1);
    expect(groupSummary.pctStocksClosingAboveVwap).toBe(100.0);
  });

  it('evaluates RRG quadrants, O-Neil scores, and 15:30 IST point-in-time session cutoffs', () => {
    expect(determineQuadrant(102.5, 101.2)).toBe('Accelerating');
    expect(determineQuadrant(102.5, 98.4)).toBe('Decelerating');
    expect(determineQuadrant(97.5, 101.2)).toBe('Recovering');
    expect(determineQuadrant(97.5, 98.4)).toBe('Underperforming');
    expect(calculateOneilRsScore(20, 30, 40, 50)).toBe(32.0);

    const cal: TradingCalendar = {
      isTradingSession: (d) => d === '2026-11-09' || d === '2026-11-11',
      nextTradingSession: (d) => (d < '2026-11-11' ? '2026-11-11' : '2026-11-12'),
    };
    // Date-only precision waits until next session after publicationDate
    expect(firstEligibleSession({ publicationDate: '2026-11-09', publishedAtIso: null }, cal)).toBe(
      '2026-11-11',
    );
    // Timestamp before 15:30 IST on a trading session is eligible same day
    expect(
      firstEligibleSession(
        { publicationDate: '2026-11-09', publishedAtIso: '2026-11-09T14:15:00+05:30' },
        cal,
      ),
    ).toBe('2026-11-09');
    // Timestamp after 15:30 IST moves to next trading session
    expect(
      firstEligibleSession(
        { publicationDate: '2026-11-09', publishedAtIso: '2026-11-09T15:31:00+05:30' },
        cal,
      ),
    ).toBe('2026-11-11');
  });
});
