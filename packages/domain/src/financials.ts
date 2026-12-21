/**
 * HAMSA-Suite — Point-in-Time Financial Observations, Quality Status & Unit Conversion
 * Direct TypeScript equivalent of:
 * - `src/hamsa/domain/financials.py`
 * - `src/hamsa/ingestion/quality.py`
 */

import { Decimal } from 'decimal.js';
import { HamsaDecimal } from './math.js';
import { assertTimezoneAwareTimestamp, toIstComponents } from './calendar.js';

export const PublicationPrecision = {
  TIMESTAMP: 'timestamp',
  DATE_ONLY: 'date_only',
} as const;
export type PublicationPrecisionType =
  (typeof PublicationPrecision)[keyof typeof PublicationPrecision];

export const AsReportedStatus = {
  ORIGINAL: 'original',
  RESTATEMENT: 'restatement',
  RECAST: 'recast',
  PROVIDER_BACKFILL: 'provider_backfill',
} as const;
export type AsReportedStatusType = (typeof AsReportedStatus)[keyof typeof AsReportedStatus];

export const QualityStatus = {
  OBSERVED: 'observed',
  MISSING: 'missing',
  STALE: 'stale',
  INVALID: 'invalid',
  CONFLICTED: 'conflicted',
  NOT_APPLICABLE: 'not_applicable',
} as const;
export type QualityStatusType = (typeof QualityStatus)[keyof typeof QualityStatus];

export interface FinancialObservationRevisionProps {
  readonly observationId: string;
  readonly subjectId: string;
  readonly metric: string;
  readonly rawValue: Decimal.Value | null;
  readonly rawUnit: string | null;
  readonly canonicalValue: Decimal.Value | null;
  readonly canonicalUnit: string;
  readonly periodEnd: string; // YYYY-MM-DD
  readonly sourceDocumentDate: string; // YYYY-MM-DD
  readonly publicationDate: string; // YYYY-MM-DD
  readonly publicationPrecision: PublicationPrecisionType;
  readonly publishedAt: string | null; // ISO-8601 aware or null
  readonly ingestionTimestamp: string; // ISO-8601 aware
  readonly revisionNumber: number;
  readonly sourceDocumentId: string;
  readonly asReportedStatus: AsReportedStatusType;
  readonly qualityStatus: QualityStatusType;
  readonly sourceLocator: string;
  readonly parserVersion: string;
  readonly extractionTimestamp: string; // ISO-8601 aware
  readonly supersedesObservationId?: string | null;
  readonly periodStart?: string | null; // YYYY-MM-DD or null
  readonly reportingScope?: string;
  readonly qualityReason?: string | null;
  readonly formulaVersion?: string | null;
  readonly replayTimestamp?: string | null;
  readonly conversionRuleId?: string | null;
}

export class FinancialObservationRevision {
  public readonly observationId: string;
  public readonly subjectId: string;
  public readonly metric: string;
  public readonly rawValue: Decimal | null;
  public readonly rawUnit: string | null;
  public readonly canonicalValue: Decimal | null;
  public readonly canonicalUnit: string;
  public readonly periodEnd: string;
  public readonly sourceDocumentDate: string;
  public readonly publicationDate: string;
  public readonly publicationPrecision: PublicationPrecisionType;
  public readonly publishedAt: string | null;
  public readonly ingestionTimestamp: string;
  public readonly revisionNumber: number;
  public readonly sourceDocumentId: string;
  public readonly asReportedStatus: AsReportedStatusType;
  public readonly qualityStatus: QualityStatusType;
  public readonly sourceLocator: string;
  public readonly parserVersion: string;
  public readonly extractionTimestamp: string;
  public readonly supersedesObservationId: string | null;
  public readonly periodStart: string | null;
  public readonly reportingScope: string;
  public readonly qualityReason: string | null;
  public readonly formulaVersion: string | null;
  public readonly replayTimestamp: string | null;
  public readonly conversionRuleId: string | null;

  constructor(props: FinancialObservationRevisionProps) {
    if (props.revisionNumber < 1 || !Number.isInteger(props.revisionNumber)) {
      throw new Error('revision_number must be positive');
    }
    if (props.publicationPrecision === PublicationPrecision.TIMESTAMP) {
      if (!props.publishedAt) {
        throw new Error('timestamp publication precision requires an aware published_at');
      }
      const ist = toIstComponents(props.publishedAt);
      if (ist.dateIso !== props.publicationDate) {
        throw new Error('published_at must match publication_date in Asia/Kolkata');
      }
    } else if (
      props.publicationPrecision === PublicationPrecision.DATE_ONLY &&
      props.publishedAt !== null &&
      props.publishedAt !== undefined
    ) {
      throw new Error('date-only publication precision cannot claim a reliable timestamp');
    }

    assertTimezoneAwareTimestamp(props.ingestionTimestamp, 'ingestion_timestamp');
    assertTimezoneAwareTimestamp(props.extractionTimestamp, 'extraction_timestamp');
    if (props.replayTimestamp !== null && props.replayTimestamp !== undefined) {
      assertTimezoneAwareTimestamp(props.replayTimestamp, 'replay_timestamp');
    }

    if (!props.sourceDocumentId || !props.parserVersion || !props.sourceLocator) {
      throw new Error('source document, parser version, and extraction locator are required');
    }

    const rawDec =
      props.rawValue !== null && props.rawValue !== undefined
        ? new HamsaDecimal(props.rawValue)
        : null;
    const canDec =
      props.canonicalValue !== null && props.canonicalValue !== undefined
        ? new HamsaDecimal(props.canonicalValue)
        : null;

    if (props.qualityStatus === QualityStatus.MISSING && canDec !== null) {
      throw new Error('missing observations cannot carry a canonical value');
    }
    if (props.qualityStatus === QualityStatus.OBSERVED && canDec === null) {
      throw new Error('observed observations require a canonical value');
    }

    this.observationId = props.observationId;
    this.subjectId = props.subjectId;
    this.metric = props.metric;
    this.rawValue = rawDec;
    this.rawUnit = props.rawUnit;
    this.canonicalValue = canDec;
    this.canonicalUnit = props.canonicalUnit;
    this.periodEnd = props.periodEnd;
    this.sourceDocumentDate = props.sourceDocumentDate;
    this.publicationDate = props.publicationDate;
    this.publicationPrecision = props.publicationPrecision;
    this.publishedAt = props.publishedAt ?? null;
    this.ingestionTimestamp = props.ingestionTimestamp;
    this.revisionNumber = props.revisionNumber;
    this.sourceDocumentId = props.sourceDocumentId;
    this.asReportedStatus = props.asReportedStatus;
    this.qualityStatus = props.qualityStatus;
    this.sourceLocator = props.sourceLocator;
    this.parserVersion = props.parserVersion;
    this.extractionTimestamp = props.extractionTimestamp;
    this.supersedesObservationId = props.supersedesObservationId ?? null;
    this.periodStart = props.periodStart ?? null;
    this.reportingScope = props.reportingScope ?? 'consolidated';
    this.qualityReason = props.qualityReason ?? null;
    this.formulaVersion = props.formulaVersion ?? null;
    this.replayTimestamp = props.replayTimestamp ?? null;
    this.conversionRuleId = props.conversionRuleId ?? null;
    Object.freeze(this);
  }

  public withOverrides(
    overrides: Partial<FinancialObservationRevisionProps>,
  ): FinancialObservationRevision {
    return new FinancialObservationRevision({
      observationId: overrides.observationId ?? this.observationId,
      subjectId: overrides.subjectId ?? this.subjectId,
      metric: overrides.metric ?? this.metric,
      rawValue: overrides.rawValue !== undefined ? overrides.rawValue : this.rawValue,
      rawUnit: overrides.rawUnit !== undefined ? overrides.rawUnit : this.rawUnit,
      canonicalValue:
        overrides.canonicalValue !== undefined ? overrides.canonicalValue : this.canonicalValue,
      canonicalUnit: overrides.canonicalUnit ?? this.canonicalUnit,
      periodEnd: overrides.periodEnd ?? this.periodEnd,
      sourceDocumentDate: overrides.sourceDocumentDate ?? this.sourceDocumentDate,
      publicationDate: overrides.publicationDate ?? this.publicationDate,
      publicationPrecision: overrides.publicationPrecision ?? this.publicationPrecision,
      publishedAt: overrides.publishedAt !== undefined ? overrides.publishedAt : this.publishedAt,
      ingestionTimestamp: overrides.ingestionTimestamp ?? this.ingestionTimestamp,
      revisionNumber: overrides.revisionNumber ?? this.revisionNumber,
      sourceDocumentId: overrides.sourceDocumentId ?? this.sourceDocumentId,
      asReportedStatus: overrides.asReportedStatus ?? this.asReportedStatus,
      qualityStatus: overrides.qualityStatus ?? this.qualityStatus,
      sourceLocator: overrides.sourceLocator ?? this.sourceLocator,
      parserVersion: overrides.parserVersion ?? this.parserVersion,
      extractionTimestamp: overrides.extractionTimestamp ?? this.extractionTimestamp,
      supersedesObservationId:
        overrides.supersedesObservationId !== undefined
          ? overrides.supersedesObservationId
          : this.supersedesObservationId,
      periodStart: overrides.periodStart !== undefined ? overrides.periodStart : this.periodStart,
      reportingScope: overrides.reportingScope ?? this.reportingScope,
      qualityReason:
        overrides.qualityReason !== undefined ? overrides.qualityReason : this.qualityReason,
      formulaVersion:
        overrides.formulaVersion !== undefined ? overrides.formulaVersion : this.formulaVersion,
      replayTimestamp:
        overrides.replayTimestamp !== undefined ? overrides.replayTimestamp : this.replayTimestamp,
      conversionRuleId:
        overrides.conversionRuleId !== undefined
          ? overrides.conversionRuleId
          : this.conversionRuleId,
    });
  }
}

export interface StalenessWindow {
  readonly metric: string;
  readonly source: string;
  readonly maxAgeDays: number;
}

/**
 * Missing values must stay missing (`QualityStatus.MISSING`), never becoming zero.
 * Reference: `src/hamsa/ingestion/quality.py:24-26`
 */
export function qualityForValue(value: Decimal.Value | null | undefined): QualityStatusType {
  return value === null || value === undefined ? QualityStatus.MISSING : QualityStatus.OBSERVED;
}

/**
 * Evaluate staleness of an observation at `asOfDate` (`YYYY-MM-DD`).
 * Reference: `src/hamsa/ingestion/quality.py:29-44`
 */
export function applyStaleness(
  status: QualityStatusType,
  options: {
    observationDate: string;
    asOfDate: string;
    window: StalenessWindow;
  },
): QualityStatusType {
  if (status !== QualityStatus.OBSERVED) {
    return status;
  }
  const obsMs = Date.parse(`${options.observationDate}T00:00:00Z`);
  const asOfMs = Date.parse(`${options.asOfDate}T00:00:00Z`);
  const ageDays = Math.round((asOfMs - obsMs) / (86400 * 1000));
  if (ageDays < 0) {
    return QualityStatus.INVALID;
  }
  if (ageDays > options.window.maxAgeDays) {
    return QualityStatus.STALE;
  }
  return status;
}

/**
 * Convert a raw value using an explicit documented unit conversion rule.
 * Reference: `src/hamsa/ingestion/quality.py:47-61`
 */
export function convertUnit(
  value: Decimal.Value | null | undefined,
  options: {
    rawUnit: string;
    canonicalUnit: string;
    multiplier: Decimal.Value;
    additiveOffset?: Decimal.Value;
    ruleDocumented: boolean;
    unitsCompatible: boolean;
  },
): Decimal | null {
  if (!options.ruleDocumented || !options.unitsCompatible) {
    throw new Error(
      `undocumented or incompatible unit conversion: ${options.rawUnit} -> ${options.canonicalUnit}`,
    );
  }
  if (value === null || value === undefined) {
    return null;
  }
  const raw = new HamsaDecimal(value);
  const mult = new HamsaDecimal(options.multiplier);
  const offset = new HamsaDecimal(options.additiveOffset ?? 0);
  return raw.times(mult).plus(offset);
}
