/**
 * HAMSA-Suite — Corporate Action Lifecycle, Venue Policy & Source Document Models
 * Direct TypeScript equivalent of:
 * - `src/hamsa/domain/lifecycle.py`
 * - `src/hamsa/domain/source.py`
 * - `src/hamsa/domain/market_data.py`
 * - `src/hamsa/screening/corporate_actions.py`
 * - `src/hamsa/screening/venue.py`
 */

import { Decimal } from 'decimal.js';
import { HamsaDecimal } from './math.js';
import {
  assertTimezoneAwareTimestamp,
  isExactEodCutoffIst,
  toIstComponents,
} from './calendar.js';
import { QualityStatus, type QualityStatusType } from './financials.js';

export const RelationshipType = {
  SAME_LEGAL_ISSUER_IDENTIFIER_CHANGE: 'same_legal_issuer_identifier_change',
  PREDECESSOR_OF: 'predecessor_of',
  SUCCESSOR_OF: 'successor_of',
  MERGED_INTO: 'merged_into',
  DEMERGED_INTO: 'demerged_into',
  SPUN_OUT_TO: 'spun_out_to',
} as const;
export type RelationshipTypeValue = (typeof RelationshipType)[keyof typeof RelationshipType];

export const LifecycleReviewStatus = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
} as const;
export type LifecycleReviewStatusType =
  (typeof LifecycleReviewStatus)[keyof typeof LifecycleReviewStatus];

export const CorporateActionType = {
  SPLIT: 'split',
  BONUS: 'bonus',
  RIGHTS: 'rights',
  MERGER: 'merger',
  DEMERGER: 'demerger',
  SYMBOL_CHANGE: 'symbol_change',
  ISIN_CHANGE: 'isin_change',
  SUSPENSION: 'suspension',
  DELISTING: 'delisting',
  RELISTING: 'relisting',
} as const;
export type CorporateActionTypeValue =
  (typeof CorporateActionType)[keyof typeof CorporateActionType];

export interface EntityRelationship {
  readonly relationshipId: string;
  readonly fromEntityId: string;
  readonly toEntityId: string;
  readonly relationshipType: RelationshipTypeValue;
  readonly effectiveDate: string;
  readonly announcedAt: string;
  readonly sourceDocumentId: string;
  readonly reviewStatus: LifecycleReviewStatusType;
  readonly reviewedBy?: string | null;
  readonly reviewedAt?: string | null;
}

export interface CorporateActionEventRevision {
  readonly eventId: string;
  readonly revisionNumber: number;
  readonly securityId: string;
  readonly actionType: CorporateActionTypeValue;
  readonly sourceDocumentId: string;
  readonly publishedAt: string | null;
  readonly publicationDate: string;
  readonly sourceDocumentDate: string;
  readonly exDate?: string | null;
  readonly recordDate?: string | null;
  readonly effectiveDate?: string | null;
  readonly termsComplete?: boolean;
  readonly termsJson?: string;
  readonly supersedesEventRevisionId?: string | null;
}

export interface AdjustmentFactorRevisionProps {
  readonly factorId: string;
  readonly securityId: string;
  readonly eventRevisionId: string;
  readonly effectiveDate: string;
  readonly priceFactor: Decimal.Value;
  readonly volumeFactor: Decimal.Value;
  readonly factorVersion: string;
  readonly formulaVersion: string;
  readonly methodologyReviewStatus: LifecycleReviewStatusType;
  readonly termsComplete: boolean;
  readonly publicationDate: string;
  readonly publicationPrecision: 'timestamp' | 'date_only';
  readonly publiclyAvailableAt: string | null;
  readonly publicAvailabilitySession: string;
  readonly availabilityCalendarVersion: string;
  readonly sourceDocumentId: string;
  readonly inputObservationIds: readonly string[];
}

export class AdjustmentFactorRevision {
  public readonly factorId: string;
  public readonly securityId: string;
  public readonly eventRevisionId: string;
  public readonly effectiveDate: string;
  public readonly priceFactor: Decimal;
  public readonly volumeFactor: Decimal;
  public readonly factorVersion: string;
  public readonly formulaVersion: string;
  public readonly methodologyReviewStatus: LifecycleReviewStatusType;
  public readonly termsComplete: boolean;
  public readonly publicationDate: string;
  public readonly publicationPrecision: 'timestamp' | 'date_only';
  public readonly publiclyAvailableAt: string | null;
  public readonly publicAvailabilitySession: string;
  public readonly availabilityCalendarVersion: string;
  public readonly sourceDocumentId: string;
  public readonly inputObservationIds: readonly string[];

  constructor(props: AdjustmentFactorRevisionProps) {
    if (
      !props.termsComplete ||
      props.methodologyReviewStatus !== LifecycleReviewStatus.APPROVED
    ) {
      throw new Error('adjustment factors require complete terms and approved methodology');
    }
    const pf = new HamsaDecimal(props.priceFactor);
    const vf = new HamsaDecimal(props.volumeFactor);
    if (pf.lte(0) || vf.lte(0)) {
      throw new Error('adjustment factors must be positive');
    }
    if (props.publicationPrecision === 'timestamp') {
      if (!props.publiclyAvailableAt) {
        throw new Error('timestamp precision requires a reliable publication timestamp');
      }
      const ist = toIstComponents(props.publiclyAvailableAt);
      if (ist.dateIso !== props.publicationDate) {
        throw new Error('published_at must match publication_date in Asia/Kolkata');
      }
    } else if (props.publicationPrecision === 'date_only') {
      if (props.publiclyAvailableAt !== null && props.publiclyAvailableAt !== undefined) {
        throw new Error('date-only publication must not claim a reliable timestamp');
      }
    } else {
      throw new Error('unsupported publication precision');
    }
    if (!props.availabilityCalendarVersion || !props.sourceDocumentId) {
      throw new Error('corporate-action factors require calendar and source-document references');
    }

    this.factorId = props.factorId;
    this.securityId = props.securityId;
    this.eventRevisionId = props.eventRevisionId;
    this.effectiveDate = props.effectiveDate;
    this.priceFactor = pf;
    this.volumeFactor = vf;
    this.factorVersion = props.factorVersion;
    this.formulaVersion = props.formulaVersion;
    this.methodologyReviewStatus = props.methodologyReviewStatus;
    this.termsComplete = props.termsComplete;
    this.publicationDate = props.publicationDate;
    this.publicationPrecision = props.publicationPrecision;
    this.publiclyAvailableAt = props.publiclyAvailableAt;
    this.publicAvailabilitySession = props.publicAvailabilitySession;
    this.availabilityCalendarVersion = props.availabilityCalendarVersion;
    this.sourceDocumentId = props.sourceDocumentId;
    this.inputObservationIds = Object.freeze([...props.inputObservationIds]);
    Object.freeze(this);
  }
}

/**
 * Select approved corporate-action factors whose public-availability session has arrived.
 * Reference: `src/hamsa/screening/corporate_actions.py:11-32`
 */
export function factorsForHistoricalScreen(
  factors: Iterable<AdjustmentFactorRevision>,
  options: {
    securityId: string;
    asOfSession: string;
    cutoff: string;
    calendarVersion: string;
  },
): AdjustmentFactorRevision[] {
  assertTimezoneAwareTimestamp(options.cutoff, 'screen cutoff');
  const cutoffCheck = isExactEodCutoffIst(options.cutoff);
  if (!cutoffCheck.valid || cutoffCheck.dateIso !== options.asOfSession) {
    throw new Error('corporate-action screen cutoff must be 15:30 Asia/Kolkata on as_of_session');
  }
  const selected: AdjustmentFactorRevision[] = [];
  for (const factor of factors) {
    if (
      factor.securityId === options.securityId &&
      factor.effectiveDate <= options.asOfSession &&
      factor.availabilityCalendarVersion === options.calendarVersion &&
      factor.publicAvailabilitySession <= options.asOfSession
    ) {
      selected.push(factor);
    }
  }
  selected.sort((a, b) => {
    if (a.effectiveDate !== b.effectiveDate) return a.effectiveDate.localeCompare(b.effectiveDate);
    if (a.factorVersion !== b.factorVersion) return a.factorVersion.localeCompare(b.factorVersion);
    return a.factorId.localeCompare(b.factorId);
  });
  return selected;
}

/**
 * Select approved corporate-action factors for retrospective return analysis.
 * Reference: `src/hamsa/screening/corporate_actions.py:35-49`
 */
export function factorsForRetrospectiveReturn(
  factors: Iterable<AdjustmentFactorRevision>,
  options: {
    securityId: string;
    throughDate: string;
  },
): AdjustmentFactorRevision[] {
  const selected: AdjustmentFactorRevision[] = [];
  for (const factor of factors) {
    if (
      factor.securityId === options.securityId &&
      factor.effectiveDate <= options.throughDate &&
      factor.termsComplete &&
      factor.methodologyReviewStatus === LifecycleReviewStatus.APPROVED
    ) {
      selected.push(factor);
    }
  }
  selected.sort((a, b) => {
    if (a.effectiveDate !== b.effectiveDate) return a.effectiveDate.localeCompare(b.effectiveDate);
    if (a.factorVersion !== b.factorVersion) return a.factorVersion.localeCompare(b.factorVersion);
    return a.factorId.localeCompare(b.factorId);
  });
  return selected;
}

/**
 * Compute adjusted price without mutating raw price.
 * Reference: `src/hamsa/screening/corporate_actions.py:52-67`
 */
export function adjustedPrice(
  rawPrice: Decimal.Value,
  options: {
    priceDate: string;
    factors: Iterable<AdjustmentFactorRevision>;
  },
): Decimal {
  let factorProduct = new HamsaDecimal(1);
  for (const factor of options.factors) {
    if (
      factor.termsComplete &&
      factor.methodologyReviewStatus === LifecycleReviewStatus.APPROVED &&
      options.priceDate < factor.effectiveDate
    ) {
      factorProduct = factorProduct.times(factor.priceFactor);
    }
  }
  return new HamsaDecimal(rawPrice).times(factorProduct);
}

// ============================================================================
// SourceDocumentRevision (`src/hamsa/domain/source.py`)
// ============================================================================

export interface SourceDocumentRevisionProps {
  readonly sourceDocumentId: string;
  readonly provider: string;
  readonly dataset: string;
  readonly sourceIdentifier: string;
  readonly sourceFileId: string;
  readonly checksumSha256: string;
  readonly revisionNumber: number;
  readonly sourceDocumentDate: string;
  readonly publicationDate: string;
  readonly publishedAt: string | null;
  readonly ingestionTimestamp: string;
  readonly parserVersion: string;
  readonly extractionTimestamp: string;
  readonly extractionLocator: string;
  readonly supersedesSourceDocumentId?: string | null;
}

export class SourceDocumentRevision {
  public readonly sourceDocumentId: string;
  public readonly provider: string;
  public readonly dataset: string;
  public readonly sourceIdentifier: string;
  public readonly sourceFileId: string;
  public readonly checksumSha256: string;
  public readonly revisionNumber: number;
  public readonly sourceDocumentDate: string;
  public readonly publicationDate: string;
  public readonly publishedAt: string | null;
  public readonly ingestionTimestamp: string;
  public readonly parserVersion: string;
  public readonly extractionTimestamp: string;
  public readonly extractionLocator: string;
  public readonly supersedesSourceDocumentId: string | null;

  constructor(props: SourceDocumentRevisionProps) {
    if (props.revisionNumber < 1) {
      throw new Error('source document revision_number must be positive');
    }
    if (!/^[0-9a-fA-F]{64}$/.test(props.checksumSha256)) {
      throw new Error('checksum_sha256 must be a 64-character hexadecimal SHA-256');
    }
    if (
      !props.provider ||
      !props.dataset ||
      !props.sourceIdentifier ||
      !props.sourceFileId ||
      !props.parserVersion ||
      !props.extractionLocator
    ) {
      throw new Error('source identity, file, parser, and extraction locator are required');
    }
    if (props.publishedAt !== null && props.publishedAt !== undefined) {
      const ist = toIstComponents(props.publishedAt);
      if (ist.dateIso !== props.publicationDate) {
        throw new Error('published_at must match publication_date in Asia/Kolkata');
      }
    }
    assertTimezoneAwareTimestamp(props.ingestionTimestamp, 'ingestion_timestamp');
    assertTimezoneAwareTimestamp(props.extractionTimestamp, 'extraction_timestamp');

    this.sourceDocumentId = props.sourceDocumentId;
    this.provider = props.provider;
    this.dataset = props.dataset;
    this.sourceIdentifier = props.sourceIdentifier;
    this.sourceFileId = props.sourceFileId;
    this.checksumSha256 = props.checksumSha256;
    this.revisionNumber = props.revisionNumber;
    this.sourceDocumentDate = props.sourceDocumentDate;
    this.publicationDate = props.publicationDate;
    this.publishedAt = props.publishedAt ?? null;
    this.ingestionTimestamp = props.ingestionTimestamp;
    this.parserVersion = props.parserVersion;
    this.extractionTimestamp = props.extractionTimestamp;
    this.extractionLocator = props.extractionLocator;
    this.supersedesSourceDocumentId = props.supersedesSourceDocumentId ?? null;
    Object.freeze(this);
  }
}

export function isExactDuplicate(
  existing: SourceDocumentRevision,
  incoming: SourceDocumentRevision,
): boolean {
  return (
    existing.provider === incoming.provider &&
    existing.dataset === incoming.dataset &&
    existing.sourceIdentifier === incoming.sourceIdentifier &&
    existing.checksumSha256 === incoming.checksumSha256
  );
}

// ============================================================================
// Venue Selection & Activity Combination (`src/hamsa/screening/venue.py`)
// ============================================================================

export interface EodPriceObservation {
  readonly observationId: string;
  readonly securityId: string;
  readonly listingId: string;
  readonly exchange: string;
  readonly tradeDate: string;
  readonly open: Decimal | null;
  readonly high: Decimal | null;
  readonly low: Decimal | null;
  readonly close: Decimal | null;
  readonly volume: number | null;
  readonly turnover: Decimal | null;
  readonly sourceDocumentId: string;
  readonly sourceIdentifier: string;
  readonly checksumSha256: string;
  readonly parserVersion: string;
  readonly extractionTimestamp: string;
  readonly extractionLocator: string;
  readonly qualityStatus: QualityStatusType;
  readonly supersedesObservationId?: string | null;
}

export interface VenuePolicy {
  readonly primaryExchange: string;
  readonly fallbackExchanges: readonly string[];
  readonly allowCombinedActivity?: boolean;
}

export interface SelectedVenuePrice {
  readonly observation: EodPriceObservation;
  readonly selectedExchange: string;
  readonly usedFallback: boolean;
}

export interface CombinedActivity {
  readonly securityId: string;
  readonly tradeDate: string;
  readonly exchanges: readonly string[];
  readonly totalVolume: number;
  readonly totalTurnover: Decimal;
}

export function selectPrice(
  observations: Iterable<EodPriceObservation>,
  options: { policy: VenuePolicy },
): SelectedVenuePrice | null {
  const grouped = new Map<string, EodPriceObservation[]>();
  for (const row of observations) {
    const list = grouped.get(row.exchange) ?? [];
    list.push(row);
    grouped.set(row.exchange, list);
  }
  const order = [options.policy.primaryExchange, ...options.policy.fallbackExchanges];
  for (let idx = 0; idx < order.length; idx++) {
    const exch = order[idx]!;
    const candidates = grouped.get(exch) ?? [];
    if (candidates.length === 1) {
      const row = candidates[0]!;
      if (row.qualityStatus === QualityStatus.OBSERVED && row.close !== null) {
        return {
          observation: row,
          selectedExchange: exch,
          usedFallback: idx > 0,
        };
      }
    }
  }
  return null;
}

export function combineTradedActivity(
  observations: Iterable<EodPriceObservation>,
  options: { policy: VenuePolicy; comparable: boolean },
): CombinedActivity | null {
  if (!options.policy.allowCombinedActivity || !options.comparable) {
    return null;
  }
  const rows = Array.from(observations);
  if (rows.length === 0) {
    return null;
  }
  if (rows.some((r) => r.qualityStatus !== QualityStatus.OBSERVED)) {
    return null;
  }
  const exchanges = new Set(rows.map((r) => r.exchange));
  if (exchanges.size !== rows.length) {
    return null;
  }
  const securities = new Set(rows.map((r) => r.securityId));
  const dates = new Set(rows.map((r) => r.tradeDate));
  if (securities.size !== 1 || dates.size !== 1) {
    return null;
  }
  if (rows.some((r) => r.volume === null || r.turnover === null)) {
    return null;
  }
  let totalVolume = 0;
  let totalTurnover = new HamsaDecimal(0);
  for (const r of rows) {
    totalVolume += r.volume!;
    totalTurnover = totalTurnover.plus(r.turnover!);
  }
  return {
    securityId: rows[0]!.securityId,
    tradeDate: rows[0]!.tradeDate,
    exchanges: Array.from(exchanges).sort(),
    totalVolume,
    totalTurnover,
  };
}
