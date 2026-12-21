/**
 * HAMSA-Suite — Hamsa 11 Qualitative Filter Catalog & Human Review Types
 * Direct TypeScript equivalent of `src/hamsa/domain/filters.py`.
 */

export const FilterKey = {
  GAP: 'gap',
  CHOKE_POINT: 'choke_point',
  TURBO: 'turbo',
  REAL_BUYERS: 'real_buyers',
  STACK: 'stack',
  TRIGGER: 'trigger',
  JOCKEY: 'jockey',
  THIN_FLOAT: 'thin_float',
  CEILING: 'ceiling',
  WHAT_KILLS_IT: 'what_kills_it',
  EXTREME_LIQUIDITY: 'extreme_liquidity',
} as const;
export type FilterKeyType = (typeof FilterKey)[keyof typeof FilterKey];

export const ReviewStatus = {
  PASS: 'Pass',
  UNPROVEN: 'Unproven',
  FAIL: 'Fail',
} as const;
export type ReviewStatusType = (typeof ReviewStatus)[keyof typeof ReviewStatus];

export interface FilterDefinition {
  readonly key: FilterKeyType;
  readonly name: string;
  readonly prompt: string;
}

export const FILTERS: readonly FilterDefinition[] = Object.freeze([
  {
    key: FilterKey.GAP,
    name: 'Gap',
    prompt: 'Market perception versus what the business is becoming.',
  },
  {
    key: FilterKey.CHOKE_POINT,
    name: 'Choke Point',
    prompt: 'Durable moat/bottleneck and replication difficulty within approximately 18 months.',
  },
  {
    key: FilterKey.TURBO,
    name: 'Turbo',
    prompt: 'Operating leverage and fixed-cost absorption.',
  },
  {
    key: FilterKey.REAL_BUYERS,
    name: 'Real Buyers',
    prompt:
      'Actual cash, customer advances, executable orders and collections, not just MoUs.',
  },
  {
    key: FilterKey.STACK,
    name: 'Stack',
    prompt: 'At least three mutually reinforcing advantages.',
  },
  {
    key: FilterKey.TRIGGER,
    name: 'Trigger',
    prompt: 'Dated, observable catalyst that could force rerating.',
  },
  {
    key: FilterKey.JOCKEY,
    name: 'Jockey',
    prompt:
      'Management execution, capital allocation, integrity, incentives, ownership and promoter pledges.',
  },
  {
    key: FilterKey.THIN_FLOAT,
    name: 'Thin Float',
    prompt: 'Genuine tradable supply and potential overhang.',
  },
  {
    key: FilterKey.CEILING,
    name: 'Ceiling',
    prompt: 'Obtainable market and realistic long-term growth potential.',
  },
  {
    key: FilterKey.WHAT_KILLS_IT,
    name: 'What Kills It',
    prompt: 'Explicit thesis killers, permanent impairment risks and pre-mortem.',
  },
  {
    key: FilterKey.EXTREME_LIQUIDITY,
    name: 'Extreme Liquidity',
    prompt:
      'Forced/structural selling versus fundamental selling, measured against actual absorption capacity.',
  },
]);

export interface EvidenceReference {
  readonly sourceDocumentId: string;
  readonly sourceIdentifier: string;
  readonly checksumSha256: string;
  readonly locator: string;
  readonly note: string;
}

export interface FilterReview {
  readonly issuerEntityId: string;
  readonly filterKey: FilterKeyType;
  readonly status: ReviewStatusType;
  readonly reviewer: string;
  readonly reviewedAt: string;
  readonly rationale: string;
  readonly evidence: readonly EvidenceReference[];
}
