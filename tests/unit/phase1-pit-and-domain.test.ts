/**
 * HAMSA-Suite — Phase 1 Point-in-Time, Provenance, Corporate Action & Venue Domain Tests
 * Direct parity port of:
 * - `tests/test_point_in_time.py` (11 tests)
 * - `tests/test_provenance_quality.py` (8 tests)
 * - `tests/test_corporate_actions_venue.py` (10 tests)
 */

import { describe, expect, it } from 'vitest';
import {
  AdjustmentFactorRevision,
  AsReportedStatus,
  AvailabilityMode,
  FinancialObservationRevision,
  HamsaDecimal,
  LifecycleReviewStatus,
  PublicationPrecision,
  QualityStatus,
  SourceDocumentRevision,
  adjustedPrice,
  applyStaleness,
  asReportedSnapshot,
  combineTradedActivity,
  convertUnit,
  factorsForHistoricalScreen,
  factorsForRetrospectiveReturn,
  firstEligibleSession,
  isExactDuplicate,
  qualityForValue,
  selectPrice,
  type EodPriceObservation,
  type TradingCalendar,
  type VenuePolicy,
} from '@hamsa/domain';

const FRI = '2024-01-05';
const SPECIAL = '2024-01-07';
const MON = '2024-01-08';

const SYNTHETIC_CALENDAR: TradingCalendar = {
  version: 'synthetic-v1',
  isTradingSession(day: string): boolean {
    return day === FRI || day === SPECIAL || day === MON || day === '2024-01-09';
  },
  nextTradingSession(after: string): string {
    const sessions = [FRI, SPECIAL, MON, '2024-01-09'];
    const next = sessions.find((s) => s > after);
    if (!next) {
      throw new Error('no later session in synthetic calendar');
    }
    return next;
  },
};

function makeFact(
  observationId: string,
  overrides: {
    publishedAt?: string | null;
    publicationDate?: string;
    precision?: 'timestamp' | 'date_only';
    ingestion?: string;
    revision?: number;
    supersedes?: string | null;
    value?: string | null;
    status?: 'observed' | 'missing' | 'stale' | 'invalid' | 'conflicted' | 'not_applicable';
    sourceDoc?: string;
    periodStart?: string | null;
  } = {},
): FinancialObservationRevision {
  const precision = overrides.precision ?? PublicationPrecision.TIMESTAMP;
  const publishedAt =
    overrides.publishedAt !== undefined
      ? overrides.publishedAt
      : precision === PublicationPrecision.TIMESTAMP
        ? '2024-01-05T12:00:00+05:30'
        : null;
  const val = overrides.value !== undefined ? overrides.value : '100';

  return new FinancialObservationRevision({
    observationId,
    subjectId: 'issuer-1',
    metric: 'revenue',
    rawValue: val,
    rawUnit: 'INR crore',
    canonicalValue: val,
    canonicalUnit: 'INR',
    periodStart: overrides.periodStart ?? null,
    periodEnd: '2023-12-31',
    sourceDocumentDate: '2024-01-04',
    publicationDate: overrides.publicationDate ?? FRI,
    publicationPrecision: precision,
    publishedAt,
    ingestionTimestamp: overrides.ingestion ?? '2024-01-05T10:00:00+05:30',
    revisionNumber: overrides.revision ?? 1,
    sourceDocumentId: overrides.sourceDoc ?? `doc-${observationId}`,
    asReportedStatus:
      (overrides.revision ?? 1) === 1
        ? AsReportedStatus.ORIGINAL
        : AsReportedStatus.RESTATEMENT,
    qualityStatus: overrides.status ?? QualityStatus.OBSERVED,
    sourceLocator: 'page:1/table:1/row:1',
    supersedesObservationId: overrides.supersedes ?? null,
    parserVersion: 'synthetic-parser-1',
    extractionTimestamp: '2024-01-05T10:00:00+05:30',
  });
}

describe('Point-in-Time Publication Calendar & As-Reported Snapshot Parity (test_point_in_time.py)', () => {
  it('timestamp at 15:30 IST cutoff is eligible same session', () => {
    expect(
      firstEligibleSession(
        { publicationDate: FRI, publishedAtIso: '2024-01-05T15:30:00+05:30' },
        SYNTHETIC_CALENDAR,
      ),
    ).toBe(FRI);
  });

  it('after cutoff uses next exchange session including special Sunday session', () => {
    expect(
      firstEligibleSession(
        { publicationDate: FRI, publishedAtIso: '2024-01-05T15:31:00+05:30' },
        SYNTHETIC_CALENDAR,
      ),
    ).toBe(SPECIAL);
  });

  it('date-only precision uses next exchange session, not next calendar day', () => {
    expect(
      firstEligibleSession(
        { publicationDate: FRI, publishedAtIso: null },
        SYNTHETIC_CALENDAR,
      ),
    ).toBe(SPECIAL);
  });

  it('naive publication timestamp without timezone offset is rejected', () => {
    expect(() =>
      firstEligibleSession(
        { publicationDate: FRI, publishedAtIso: '2024-01-05T12:00:00' },
        SYNTHETIC_CALENDAR,
      ),
    ).toThrow(/timezone-aware/i);
  });

  it('date-only and after-close observations are not visible same day, but visible on next session', () => {
    const rows = [
      makeFact('date-only', {
        precision: PublicationPrecision.DATE_ONLY,
        publishedAt: null,
      }),
      makeFact('after-close', {
        publishedAt: '2024-01-05T15:31:00+05:30',
      }),
    ];

    expect(
      asReportedSnapshot(rows, {
        asOfSession: FRI,
        mode: AvailabilityMode.PUBLIC_AS_OF,
        calendar: SYNTHETIC_CALENDAR,
      }),
    ).toEqual([]);

    const onSpecial = asReportedSnapshot(rows, {
      asOfSession: SPECIAL,
      mode: AvailabilityMode.PUBLIC_AS_OF,
      calendar: SYNTHETIC_CALENDAR,
    });
    expect(new Set(onSpecial.map((r) => r.observationId))).toEqual(
      new Set(['date-only', 'after-close']),
    );
  });

  it('public backfill and hamsa_known_as_of mode are independent', () => {
    const backfill = makeFact('backfill', {
      publishedAt: '2024-01-05T12:00:00+05:30',
      ingestion: '2024-01-08T16:00:00+05:30',
    });

    const pub = asReportedSnapshot([backfill], {
      asOfSession: FRI,
      mode: AvailabilityMode.PUBLIC_AS_OF,
      calendar: SYNTHETIC_CALENDAR,
    });
    const known = asReportedSnapshot([backfill], {
      asOfSession: FRI,
      mode: AvailabilityMode.HAMSA_KNOWN_AS_OF,
      calendar: SYNTHETIC_CALENDAR,
    });

    expect(pub.map((r) => r.observationId)).toEqual(['backfill']);
    expect(known).toEqual([]);
  });

  it('restated fact only replaces original after its publication session', () => {
    const original = makeFact('original', {
      publishedAt: '2024-01-05T12:00:00+05:30',
      value: '100',
    });
    const restatement = makeFact('restatement', {
      publishedAt: '2024-01-08T10:00:00+05:30',
      publicationDate: MON,
      ingestion: '2024-01-08T11:00:00+05:30',
      revision: 2,
      supersedes: 'original',
      value: '80',
    });

    const fri = asReportedSnapshot([original, restatement], {
      asOfSession: FRI,
      mode: AvailabilityMode.PUBLIC_AS_OF,
      calendar: SYNTHETIC_CALENDAR,
    });
    const mon = asReportedSnapshot([original, restatement], {
      asOfSession: MON,
      mode: AvailabilityMode.PUBLIC_AS_OF,
      calendar: SYNTHETIC_CALENDAR,
    });

    expect(fri.map((r) => r.observationId)).toEqual(['original']);
    expect(mon.map((r) => r.observationId)).toEqual(['restatement']);
    expect(original.canonicalValue?.toString()).toBe('100');
  });

  it('unsuperseded conflicting observations are both retained and promoted to CONFLICTED', () => {
    const first = makeFact('filing-a', { value: '100', sourceDoc: 'a' });
    const second = makeFact('filing-b', { value: '120', sourceDoc: 'b' });

    const snapshot = asReportedSnapshot([first, second], {
      asOfSession: FRI,
      mode: AvailabilityMode.PUBLIC_AS_OF,
      calendar: SYNTHETIC_CALENDAR,
    });
    expect(new Set(snapshot.map((r) => r.observationId))).toEqual(
      new Set(['filing-a', 'filing-b']),
    );
    expect(snapshot.every((r) => r.qualityStatus === QualityStatus.CONFLICTED)).toBe(true);
    expect(snapshot.every((r) => r.canonicalValue !== null)).toBe(true);
  });

  it('distinct period_start values with same period_end are separate series', () => {
    const quarter = makeFact('quarter', { value: '100', periodStart: null });
    const year = quarter.withOverrides({
      observationId: 'year',
      periodStart: '2023-01-01',
      canonicalValue: '400',
    });

    const rows = asReportedSnapshot([quarter, year], {
      asOfSession: FRI,
      mode: AvailabilityMode.PUBLIC_AS_OF,
      calendar: SYNTHETIC_CALENDAR,
    });
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((r) => r.periodStart))).toEqual(new Set([null, '2023-01-01']));
  });

  it('rejects naive ingestion_timestamp and non-session screen dates', () => {
    expect(() => makeFact('naive', { ingestion: '2024-01-05T10:00:00' })).toThrow(
      /timezone-aware/i,
    );
    expect(() =>
      asReportedSnapshot([], {
        asOfSession: '2024-01-06',
        mode: AvailabilityMode.PUBLIC_AS_OF,
        calendar: SYNTHETIC_CALENDAR,
      }),
    ).toThrow(/not a trading session/i);
  });
});

describe('Provenance, Quality & Corporate Action / Venue Parity (test_provenance_quality.py & test_corporate_actions_venue.py)', () => {
  it('validates SourceDocumentRevision duplicate vs revision semantics and quality/staleness rules', () => {
    const makeDoc = (sourceId: string, checksum: string, revision = 1, dataset = 'filings') =>
      new SourceDocumentRevision({
        sourceDocumentId: `doc-${sourceId}-${revision}`,
        provider: 'exchange',
        dataset,
        sourceIdentifier: sourceId,
        sourceFileId: `file-${revision}`,
        checksumSha256: checksum,
        revisionNumber: revision,
        sourceDocumentDate: '2024-01-01',
        publicationDate: '2024-01-02',
        publishedAt: '2024-01-02T12:00:00+05:30',
        ingestionTimestamp: '2024-01-02T13:00:00+05:30',
        parserVersion: 'parser-2.1',
        extractionTimestamp: '2024-01-02T13:01:00+05:30',
        extractionLocator: 'page:4/table:2/row:7',
        supersedesSourceDocumentId: revision > 1 ? `doc-${sourceId}-${revision - 1}` : null,
      });

    const original = makeDoc('filing-17', 'a'.repeat(64));
    const duplicate = makeDoc('filing-17', 'a'.repeat(64));
    const correction = makeDoc('filing-17', 'b'.repeat(64), 2);
    const diffDataset = makeDoc('filing-17', 'a'.repeat(64), 1, 'announcements');

    expect(isExactDuplicate(original, duplicate)).toBe(true);
    expect(isExactDuplicate(original, correction)).toBe(false);
    expect(isExactDuplicate(original, diffDataset)).toBe(false);

    // Null stays MISSING, never 0
    expect(qualityForValue(null)).toBe(QualityStatus.MISSING);
    expect(qualityForValue('0')).toBe(QualityStatus.OBSERVED);

    const win = { metric: 'revenue', source: 'company_filing', maxAgeDays: 365 };
    expect(
      applyStaleness(QualityStatus.OBSERVED, {
        observationDate: '2023-01-01',
        asOfDate: '2024-01-05',
        window: win,
      }),
    ).toBe(QualityStatus.STALE);
    expect(
      applyStaleness(QualityStatus.MISSING, {
        observationDate: '2023-01-01',
        asOfDate: '2024-01-05',
        window: win,
      }),
    ).toBe(QualityStatus.MISSING);
    expect(
      applyStaleness(QualityStatus.OBSERVED, {
        observationDate: '2024-01-06',
        asOfDate: '2024-01-05',
        window: win,
      }),
    ).toBe(QualityStatus.INVALID);

    const converted = convertUnit('12.5', {
      rawUnit: 'INR crore',
      canonicalUnit: 'INR',
      multiplier: '10000000',
      additiveOffset: '0',
      ruleDocumented: true,
      unitsCompatible: true,
    });
    expect(converted?.toString()).toBe('125000000');

    expect(() =>
      convertUnit('7', {
        rawUnit: 'unknown',
        canonicalUnit: 'INR',
        multiplier: '1',
        ruleDocumented: false,
        unitsCompatible: false,
      }),
    ).toThrow(/undocumented or incompatible/i);
  });

  it('selects point-in-time vs retrospective corporate action factors and selects/combines venue prices', () => {
    const f1 = new AdjustmentFactorRevision({
      factorId: 'f-split',
      securityId: 'sec-1',
      eventRevisionId: 'ev-1',
      effectiveDate: '2024-01-08',
      priceFactor: '0.5',
      volumeFactor: '2',
      factorVersion: 'v1',
      formulaVersion: 'split-v1',
      methodologyReviewStatus: LifecycleReviewStatus.APPROVED,
      termsComplete: true,
      publicationDate: '2024-01-05',
      publicationPrecision: 'timestamp',
      publiclyAvailableAt: '2024-01-05T12:00:00+05:30',
      publicAvailabilitySession: '2024-01-05',
      availabilityCalendarVersion: 'cal-v1',
      sourceDocumentId: 'doc-1',
      inputObservationIds: ['obs-1'],
    });

    const histBeforeEx = factorsForHistoricalScreen([f1], {
      securityId: 'sec-1',
      asOfSession: '2024-01-05',
      cutoff: '2024-01-05T15:30:00+05:30',
      calendarVersion: 'cal-v1',
    });
    expect(histBeforeEx).toHaveLength(0);

    const histOnEx = factorsForHistoricalScreen([f1], {
      securityId: 'sec-1',
      asOfSession: '2024-01-08',
      cutoff: '2024-01-08T15:30:00+05:30',
      calendarVersion: 'cal-v1',
    });
    expect(histOnEx).toHaveLength(1);

    const retro = factorsForRetrospectiveReturn([f1], {
      securityId: 'sec-1',
      throughDate: '2024-01-10',
    });
    expect(retro).toHaveLength(1);

    const adjBefore = adjustedPrice('200', { priceDate: '2024-01-05', factors: retro });
    const adjOnEx = adjustedPrice('100', { priceDate: '2024-01-08', factors: retro });
    expect(adjBefore.toString()).toBe('100');
    expect(adjOnEx.toString()).toBe('100');

    // Venue selection & activity combination
    const nseObs: EodPriceObservation = {
      observationId: 'obs-nse',
      securityId: 'sec-1',
      listingId: 'list-nse',
      exchange: 'NSE',
      tradeDate: '2024-01-05',
      open: new HamsaDecimal('100'),
      high: new HamsaDecimal('105'),
      low: new HamsaDecimal('99'),
      close: new HamsaDecimal('102'),
      volume: 1000,
      turnover: new HamsaDecimal('102000'),
      sourceDocumentId: 'doc-nse',
      sourceIdentifier: 'bhav-nse',
      checksumSha256: 'a'.repeat(64),
      parserVersion: 'v1',
      extractionTimestamp: '2024-01-05T16:00:00+05:30',
      extractionLocator: 'row:1',
      qualityStatus: QualityStatus.OBSERVED,
    };
    const bseObs: EodPriceObservation = {
      ...nseObs,
      observationId: 'obs-bse',
      listingId: 'list-bse',
      exchange: 'BSE',
      close: new HamsaDecimal('101.85'),
      volume: 400,
      turnover: new HamsaDecimal('40740'),
    };

    const policy: VenuePolicy = {
      primaryExchange: 'NSE',
      fallbackExchanges: ['BSE'],
      allowCombinedActivity: true,
    };

    const selected = selectPrice([nseObs, bseObs], { policy });
    expect(selected?.selectedExchange).toBe('NSE');
    expect(selected?.usedFallback).toBe(false);
    expect(selected?.observation.close?.toString()).toBe('102');

    const fallbackSelected = selectPrice([bseObs], { policy });
    expect(fallbackSelected?.selectedExchange).toBe('BSE');
    expect(fallbackSelected?.usedFallback).toBe(true);

    const combined = combineTradedActivity([nseObs, bseObs], { policy, comparable: true });
    expect(combined?.totalVolume).toBe(1400);
    expect(combined?.totalTurnover.toString()).toBe('142740');
    expect(combined?.exchanges).toEqual(['BSE', 'NSE']);
  });
});
