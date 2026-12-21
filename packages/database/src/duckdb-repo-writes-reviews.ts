/**
 * HAMSA-Suite — DuckDBRepository Classification Reviews, Reconciliation, Screen Runs & v11-v13 Replacements
 * Direct TypeScript equivalent of lines 1332-1824 and 2323-2619 of `src/hamsa/storage/duckdb_repository.py`.
 */

import { HamsaDecimal, isExactEodCutoffIst } from '@hamsa/domain';
import { RepositoryIntegrityError } from '@hamsa/shared';
import type { SqlParamValue } from './duckdb-client.js';
import { isSourceAvailableAtCutoff } from './duckdb-repo-pit.js';
import {
  RECONCILIATION_COMPARATORS,
  canonicalJsonText,
  computeEodReconciliationStreamId,
  ensureAwareTimestamp,
  parseDbTimestampEpochMs,
  type DuckDBQueryExecutor,
} from './duckdb-repo-types.js';
import { ensureExtractionRevisionForObservation } from './duckdb-repo-writes-core.js';

async function requireExchangeEvidence(
  executor: DuckDBQueryExecutor,
  listingId: string,
  sourceDocumentId: string,
): Promise<void> {
  const listing = await executor.fetchone(
    'SELECT exchange FROM exchange_listing WHERE listing_id = ?',
    [listingId],
  );
  const doc = await executor.fetchone(
    'SELECT provider, CAST(ingestion_timestamp AS VARCHAR) FROM source_document_revision WHERE source_document_id = ?',
    [sourceDocumentId],
  );
  if (!listing || !doc) {
    throw new RepositoryIntegrityError('review evidence or listing does not exist');
  }
  if (!String(doc[0]).toUpperCase().startsWith(String(listing[0]))) {
    throw new RepositoryIntegrityError(
      'review evidence provider does not match the listing exchange',
    );
  }
  if (parseDbTimestampEpochMs(doc[1]) > Date.now() + 5000) {
    throw new RepositoryIntegrityError('review evidence has not yet been ingested by HAMSA');
  }
}

export async function appendListingClassificationSnapshotImpl(
  executor: DuckDBQueryExecutor,
  snapshot: Record<string, unknown>,
): Promise<string> {
  const required = [
    'listing_classification_snapshot_id',
    'listing_id',
    'exchange',
    'source_document_id',
    'source_snapshot_date',
    'parser_version',
    'extraction_locator',
  ];
  const missing = required.filter((k) => !(k in snapshot));
  if (missing.length > 0) {
    throw new RepositoryIntegrityError(
      `classification snapshot missing fields: ${missing.join(', ')}`,
    );
  }

  const allowed = new Set([
    ...required,
    'raw_exchange_instrument_id',
    'raw_isin',
    'raw_symbol',
    'raw_series',
    'raw_listing_status',
    'raw_instrument_class_value',
    'raw_platform_class_value',
    'source_fields_json',
    'supersedes_snapshot_id',
  ]);
  const unexpected = Object.keys(snapshot)
    .filter((k) => !allowed.has(k))
    .sort();
  if (unexpected.length > 0) {
    throw new RepositoryIntegrityError(
      `unsupported classification snapshot fields: ${unexpected.join(', ')}`,
    );
  }

  const sid = String(snapshot['listing_classification_snapshot_id']);
  const listingId = String(snapshot['listing_id']);
  const exchange = String(snapshot['exchange']);
  const extractionAtIso = new Date().toISOString();
  const locator = String(snapshot['extraction_locator']);
  if (!locator) {
    throw new RepositoryIntegrityError(
      'classification snapshot extraction_locator cannot be empty',
    );
  }

  const listing = await executor.fetchone(
    'SELECT security_id, exchange, exchange_instrument_id FROM exchange_listing WHERE listing_id = ?',
    [listingId],
  );
  if (!listing) {
    throw new RepositoryIntegrityError('classification snapshot references an unknown listing');
  }
  if (String(listing[1]) !== exchange) {
    throw new RepositoryIntegrityError(
      'classification snapshot exchange disagrees with exchange_listing',
    );
  }
  const rawInstrumentId =
    snapshot['raw_exchange_instrument_id'] !== undefined &&
    snapshot['raw_exchange_instrument_id'] !== null
      ? String(snapshot['raw_exchange_instrument_id'])
      : null;
  if (rawInstrumentId !== null && rawInstrumentId !== String(listing[2])) {
    throw new RepositoryIntegrityError(
      'snapshot instrument identifier disagrees with exchange_listing',
    );
  }

  const rawIsin =
    snapshot['raw_isin'] !== undefined && snapshot['raw_isin'] !== null
      ? String(snapshot['raw_isin']).trim().toUpperCase()
      : null;
  const snapDateStr = String(snapshot['source_snapshot_date']);

  if (rawIsin !== null) {
    const mapped = await executor.fetchall(
      `SELECT i.security_id FROM security_identifier_revision i
       LEFT JOIN security_identifier_revision_review r
         ON r.identifier_revision_id = i.identifier_revision_id
        AND NOT EXISTS (
          SELECT 1 FROM security_identifier_revision_review s
          WHERE s.supersedes_review_id = r.review_id
        )
       WHERE i.identifier_type = 'ISIN' AND i.identifier_value = ?
         AND r.review_status = 'approved'
         AND i.effective_from <= ? AND (i.effective_to IS NULL OR i.effective_to >= ?)`,
      [rawIsin, snapDateStr, snapDateStr],
    );
    if (mapped.length !== 1 || String(mapped[0]![0]) !== String(listing[0])) {
      throw new RepositoryIntegrityError(
        'snapshot ISIN has missing, conflicting, or mismatched approved identity mapping',
      );
    }
  }

  const source = await executor.fetchone(
    `SELECT source_identifier, checksum_sha256, provider, CAST(ingestion_timestamp AS VARCHAR)
     FROM source_document_revision WHERE source_document_id = ?`,
    [String(snapshot['source_document_id'])],
  );
  if (!source) {
    throw new RepositoryIntegrityError(
      'classification snapshot references an unknown source document',
    );
  }
  if (!String(source[2]).toUpperCase().startsWith(exchange)) {
    throw new RepositoryIntegrityError(
      'classification snapshot source provider does not match its exchange',
    );
  }
  if (parseDbTimestampEpochMs(source[3]) > Date.parse(extractionAtIso) + 5000) {
    throw new RepositoryIntegrityError(
      'classification snapshot extraction precedes source-document ingestion',
    );
  }

  const dupObs = await executor.fetchone(
    'SELECT 1 FROM normalized_observation_registry WHERE observation_id = ?',
    [sid],
  );
  if (dupObs) {
    throw new RepositoryIntegrityError('classification snapshot observation ID already exists');
  }

  const supersedesId =
    snapshot['supersedes_snapshot_id'] !== undefined &&
    snapshot['supersedes_snapshot_id'] !== null
      ? String(snapshot['supersedes_snapshot_id'])
      : null;
  if (supersedesId) {
    const prior = await executor.fetchone(
      'SELECT listing_id FROM listing_classification_snapshot WHERE listing_classification_snapshot_id = ?',
      [supersedesId],
    );
    if (!prior || String(prior[0]) !== listingId) {
      throw new RepositoryIntegrityError(
        'classification snapshot may only supersede a snapshot for the same listing',
      );
    }
    const hasSuccessor = await executor.fetchone(
      'SELECT 1 FROM listing_classification_snapshot WHERE supersedes_snapshot_id = ?',
      [supersedesId],
    );
    if (hasSuccessor) {
      throw new RepositoryIntegrityError(
        'classification snapshot supersession chain already has a successor',
      );
    }
  }

  const rawSourceFields = snapshot['source_fields_json'] ?? {};
  let sourceFieldsJson: string;
  if (typeof rawSourceFields === 'string') {
    try {
      JSON.parse(rawSourceFields);
      sourceFieldsJson = rawSourceFields;
    } catch {
      throw new RepositoryIntegrityError('source_fields_json is not valid JSON');
    }
  } else {
    sourceFieldsJson = canonicalJsonText(rawSourceFields);
  }

  await executor.transaction(async () => {
    const extRevId = await ensureExtractionRevisionForObservation(
      executor,
      String(snapshot['source_document_id']),
      String(snapshot['parser_version']),
      extractionAtIso,
      null,
    );
    await executor.exec(
      `INSERT INTO normalized_observation_registry
       (observation_id, observation_type, source_document_id, source_identifier, checksum_sha256,
        parser_version, extraction_timestamp, extraction_locator, extraction_revision_id)
       VALUES (?, 'classification', ?, ?, ?, ?, ?, ?, ?)`,
      [
        sid,
        String(snapshot['source_document_id']),
        String(source[0]),
        String(source[1]),
        String(snapshot['parser_version']),
        extractionAtIso,
        locator,
        extRevId,
      ],
    );
    await executor.exec(
      `INSERT INTO listing_classification_snapshot
       (listing_classification_snapshot_id, observation_type, listing_id, exchange, source_document_id,
        source_snapshot_date, raw_exchange_instrument_id, raw_isin, raw_symbol, raw_series, raw_listing_status,
        raw_instrument_class_value, raw_platform_class_value, source_fields_json, parser_version,
        extraction_timestamp, extraction_locator, supersedes_snapshot_id)
       VALUES (?, 'classification', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sid,
        listingId,
        exchange,
        String(snapshot['source_document_id']),
        snapDateStr,
        rawInstrumentId,
        rawIsin,
        snapshot['raw_symbol'] !== undefined && snapshot['raw_symbol'] !== null
          ? String(snapshot['raw_symbol'])
          : null,
        snapshot['raw_series'] !== undefined && snapshot['raw_series'] !== null
          ? String(snapshot['raw_series'])
          : null,
        snapshot['raw_listing_status'] !== undefined && snapshot['raw_listing_status'] !== null
          ? String(snapshot['raw_listing_status'])
          : null,
        snapshot['raw_instrument_class_value'] !== undefined &&
        snapshot['raw_instrument_class_value'] !== null
          ? String(snapshot['raw_instrument_class_value'])
          : null,
        snapshot['raw_platform_class_value'] !== undefined &&
        snapshot['raw_platform_class_value'] !== null
          ? String(snapshot['raw_platform_class_value'])
          : null,
        sourceFieldsJson,
        String(snapshot['parser_version']),
        extractionAtIso,
        locator,
        supersedesId,
      ],
    );
  });

  return sid;
}

export async function appendListingClassificationReviewRevisionImpl(
  executor: DuckDBQueryExecutor,
  review: Record<string, unknown>,
): Promise<string> {
  const required = [
    'classification_review_revision_id',
    'listing_classification_snapshot_id',
    'listing_id',
    'rationale',
  ];
  const missing = required.filter((k) => !(k in review));
  if (missing.length > 0) {
    throw new RepositoryIntegrityError(
      `classification review missing fields: ${missing.join(', ')}`,
    );
  }
  const reviewId = String(review['classification_review_revision_id']);
  const snapshotId = String(review['listing_classification_snapshot_id']);
  const listingId = String(review['listing_id']);

  const snapMatch = await executor.fetchone(
    `SELECT 1 FROM listing_classification_snapshot
     WHERE listing_classification_snapshot_id = ? AND listing_id = ?`,
    [snapshotId, listingId],
  );
  if (!snapMatch) {
    throw new RepositoryIntegrityError('classification review target snapshot/listing mismatch');
  }

  const supersedesId =
    review['supersedes_review_revision_id'] !== undefined &&
    review['supersedes_review_revision_id'] !== null
      ? String(review['supersedes_review_revision_id'])
      : null;

  if (supersedesId) {
    const parent = await executor.fetchone(
      `SELECT listing_classification_snapshot_id, listing_id
       FROM listing_classification_review_revision
       WHERE classification_review_revision_id = ?`,
      [supersedesId],
    );
    if (!parent || String(parent[0]) !== snapshotId) {
      throw new RepositoryIntegrityError(
        'review supersession must target an event for the same subject',
      );
    }
    if (String(parent[1]) !== listingId) {
      throw new RepositoryIntegrityError(
        'classification review supersession changed listing target',
      );
    }
    const hasSuccessor = await executor.fetchone(
      'SELECT 1 FROM listing_classification_review_revision WHERE supersedes_review_revision_id = ?',
      [supersedesId],
    );
    if (hasSuccessor) {
      throw new RepositoryIntegrityError('review chain already has a successor');
    }
  } else {
    const active = await executor.fetchone(
      `SELECT classification_review_revision_id FROM listing_classification_review_revision r
       WHERE r.listing_classification_snapshot_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM listing_classification_review_revision n
           WHERE n.supersedes_review_revision_id = r.classification_review_revision_id
         )`,
      [snapshotId],
    );
    if (active) {
      throw new RepositoryIntegrityError(
        'an active classification review already exists for this snapshot; provide supersedes_review_revision_id to replace it',
      );
    }
  }

  const nowIso = new Date().toISOString();
  const values: SqlParamValue[] = [
    reviewId,
    snapshotId,
    listingId,
    'hamsa-storage',
    nowIso,
    String(review['rationale']),
  ];

  for (const dimension of ['instrument', 'platform'] as const) {
    const status = String(review[`${dimension}_review_status`] ?? 'pending');
    const klass =
      review[`${dimension}_class`] !== undefined && review[`${dimension}_class`] !== null
        ? String(review[`${dimension}_class`])
        : null;
    let validFrom =
      review[`${dimension}_valid_from`] !== undefined &&
      review[`${dimension}_valid_from`] !== null
        ? String(review[`${dimension}_valid_from`])
        : null;
    let validTo =
      review[`${dimension}_valid_to`] !== undefined && review[`${dimension}_valid_to`] !== null
        ? String(review[`${dimension}_valid_to`])
        : null;
    let evidenceId =
      review[`${dimension}_evidence_source_document_id`] !== undefined &&
      review[`${dimension}_evidence_source_document_id`] !== null
        ? String(review[`${dimension}_evidence_source_document_id`])
        : null;
    let evidenceLocator =
      review[`${dimension}_evidence_locator`] !== undefined &&
      review[`${dimension}_evidence_locator`] !== null
        ? String(review[`${dimension}_evidence_locator`])
        : null;
    let reviewer =
      review[`${dimension}_reviewed_by`] !== undefined &&
      review[`${dimension}_reviewed_by`] !== null
        ? String(review[`${dimension}_reviewed_by`])
        : null;
    let reviewedAt: string | null = null;

    if (status === 'approved') {
      if (!reviewer || !reviewer.trim() || !evidenceId || !evidenceLocator || !evidenceLocator.trim()) {
        throw new RepositoryIntegrityError(
          `approved ${dimension} classification requires reviewer and evidence locator`,
        );
      }
      await requireExchangeEvidence(executor, listingId, evidenceId);
      if (validFrom === null || (validTo !== null && validFrom > validTo)) {
        throw new RepositoryIntegrityError(
          `approved ${dimension} classification requires a valid applicability interval`,
        );
      }
      reviewedAt = nowIso;
    } else if (status === 'pending') {
      reviewer = null;
      reviewedAt = null;
      validFrom = null;
      validTo = null;
      evidenceId = null;
      evidenceLocator = null;
    } else if (status === 'rejected') {
      if (!reviewer) {
        throw new RepositoryIntegrityError(
          `rejected ${dimension} classification requires a reviewer`,
        );
      }
      reviewedAt = nowIso;
      validFrom = null;
      validTo = null;
    } else {
      throw new RepositoryIntegrityError(`unsupported ${dimension} review status: ${status}`);
    }

    values.push(
      status,
      klass,
      validFrom,
      validTo,
      evidenceId,
      evidenceLocator,
      reviewer,
      reviewedAt,
    );
  }
  values.push(supersedesId);

  const placeholders = values.map(() => '?').join(', ');
  await executor.transaction(async () => {
    await executor.exec(
      `INSERT INTO listing_classification_review_revision VALUES (${placeholders})`,
      values,
    );
  });
  return reviewId;
}

export async function appendExchangeListingRevisionReviewImpl(
  executor: DuckDBQueryExecutor,
  review: Record<string, unknown>,
): Promise<string> {
  const required = [
    'listing_revision_review_id',
    'listing_revision_id',
    'review_status',
    'rationale',
  ];
  const missing = required.filter((k) => !(k in review));
  if (missing.length > 0) {
    throw new RepositoryIntegrityError(
      `listing revision review missing fields: ${missing.join(', ')}`,
    );
  }
  const reviewId = String(review['listing_revision_review_id']);
  const revisionId = String(review['listing_revision_id']);
  const revRow = await executor.fetchone(
    `SELECT l.listing_id, l.symbol, l.series, l.status,
            CAST(l.effective_from AS VARCHAR), CAST(l.effective_to AS VARCHAR)
     FROM exchange_listing_revision l WHERE l.listing_revision_id = ?`,
    [revisionId],
  );
  if (!revRow) {
    throw new RepositoryIntegrityError('listing review references an unknown listing revision');
  }
  const listingId = String(revRow[0]);
  const status = String(review['review_status']);
  const nowIso = new Date().toISOString();

  let evidenceId =
    review['evidence_source_document_id'] !== undefined &&
    review['evidence_source_document_id'] !== null
      ? String(review['evidence_source_document_id'])
      : null;
  let locator =
    review['evidence_locator'] !== undefined && review['evidence_locator'] !== null
      ? String(review['evidence_locator'])
      : null;
  let reviewer =
    review['reviewed_by'] !== undefined && review['reviewed_by'] !== null
      ? String(review['reviewed_by'])
      : null;

  if (status === 'approved') {
    if (!evidenceId || !locator || !locator.trim() || !reviewer || !reviewer.trim()) {
      throw new RepositoryIntegrityError(
        'approved listing revision review requires reviewer and evidence locator',
      );
    }
    await requireExchangeEvidence(executor, listingId, evidenceId);
  } else if (status === 'pending') {
    evidenceId = null;
    locator = null;
    reviewer = null;
  } else if (status === 'rejected') {
    if (!reviewer) {
      throw new RepositoryIntegrityError('rejected listing revision review requires a reviewer');
    }
  } else {
    throw new RepositoryIntegrityError(`unsupported listing revision review status: ${status}`);
  }

  const supersedesId =
    review['supersedes_review_id'] !== undefined && review['supersedes_review_id'] !== null
      ? String(review['supersedes_review_id'])
      : null;

  if (supersedesId) {
    const parent = await executor.fetchone(
      'SELECT listing_revision_id FROM exchange_listing_revision_review WHERE listing_revision_review_id = ?',
      [supersedesId],
    );
    if (!parent || String(parent[0]) !== revisionId) {
      throw new RepositoryIntegrityError(
        'listing review supersession must target the same listing revision',
      );
    }
    const hasSuccessor = await executor.fetchone(
      'SELECT 1 FROM exchange_listing_revision_review WHERE supersedes_review_id = ?',
      [supersedesId],
    );
    if (hasSuccessor) {
      throw new RepositoryIntegrityError(
        'listing revision review chain already has a successor',
      );
    }
  } else {
    const active = await executor.fetchone(
      `SELECT listing_revision_review_id FROM exchange_listing_revision_review r
       WHERE r.listing_revision_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM exchange_listing_revision_review n
           WHERE n.supersedes_review_id = r.listing_revision_review_id
         )`,
      [revisionId],
    );
    if (active) {
      throw new RepositoryIntegrityError(
        'an active listing review already exists for this revision; provide supersedes_review_id to replace it',
      );
    }
  }

  await executor.transaction(async () => {
    await executor.exec(
      `INSERT INTO exchange_listing_revision_review
       (listing_revision_review_id, listing_revision_id, review_status, recorded_by, recorded_at,
        reviewed_by, reviewed_at, evidence_source_document_id, evidence_locator, rationale, supersedes_review_id)
       VALUES (?, ?, ?, 'hamsa-storage', ?, ?, ?, ?, ?, ?, ?)`,
      [
        reviewId,
        revisionId,
        status,
        nowIso,
        reviewer,
        reviewer ? nowIso : null,
        evidenceId,
        locator,
        String(review['rationale']),
        supersedesId,
      ],
    );
  });
  return reviewId;
}

interface EodComparisonSubject {
  readonly exchange: string;
  readonly listingId: string;
  readonly securityId: string;
  readonly tradeDate: string;
  readonly unitsKey: string;
  readonly fields: Record<string, string | null>;
  readonly qualityStatus: string;
}

async function loadEodObservationForComparison(
  executor: DuckDBQueryExecutor,
  observationId: string,
  role: 'official' | 'secondary',
): Promise<EodComparisonSubject> {
  const row = await executor.fetchone(
    `SELECT o.exchange, o.listing_id, o.security_id, CAST(o.trade_date AS VARCHAR),
            o.price_unit, o.volume_unit, o.turnover_unit,
            CAST(o.open_raw AS VARCHAR), CAST(o.high_raw AS VARCHAR),
            CAST(o.low_raw AS VARCHAR), CAST(o.close_raw AS VARCHAR),
            CAST(o.volume_raw AS VARCHAR), CAST(o.turnover_raw AS VARCHAR),
            o.quality_status, d.provider, d.dataset
     FROM eod_price_observation_revision o
     JOIN source_document_revision d ON d.source_document_id = o.source_document_id
     WHERE o.observation_id = ?`,
    [observationId],
  );
  if (!row) {
    throw new RepositoryIntegrityError(`unknown EOD observation: ${observationId}`);
  }
  const exchange = String(row[0]);
  const provider = String(row[14]).toUpperCase();
  if (role === 'official' && !provider.startsWith(exchange)) {
    throw new RepositoryIntegrityError(
      'official reconciliation side does not have matching exchange provenance',
    );
  }
  if (role === 'secondary' && (provider.startsWith('NSE') || provider.startsWith('BSE'))) {
    throw new RepositoryIntegrityError(
      'secondary reconciliation side has official-exchange provenance',
    );
  }

  return {
    exchange,
    listingId: String(row[1]),
    securityId: String(row[2]),
    tradeDate: String(row[3]),
    unitsKey: `${String(row[4])}|${String(row[5])}|${String(row[6])}`,
    fields: {
      open_raw: row[7] !== null ? String(row[7]) : null,
      high_raw: row[8] !== null ? String(row[8]) : null,
      low_raw: row[9] !== null ? String(row[9]) : null,
      close_raw: row[10] !== null ? String(row[10]) : null,
      volume_raw: row[11] !== null ? String(row[11]) : null,
      turnover_raw: row[12] !== null ? String(row[12]) : null,
    },
    qualityStatus: String(row[13]),
  };
}

export async function appendEodObservationReconciliationImpl(
  executor: DuckDBQueryExecutor,
  params: {
    reconciliationId: string;
    comparisonStreamId: string;
    comparatorVersion: string;
    matchStatus: string;
    officialObservationId?: string | null;
    secondaryObservationId?: string | null;
    notComparedReasonCode?: string | null;
    supersedesReconciliationId?: string | null;
  },
): Promise<readonly [string, string]> {
  const comparatorFields = RECONCILIATION_COMPARATORS[params.comparatorVersion];
  if (!comparatorFields) {
    throw new RepositoryIntegrityError(
      `unsupported comparator version: ${params.comparatorVersion}`,
    );
  }
  if (!['matched', 'unmatched_official', 'unmatched_secondary'].includes(params.matchStatus)) {
    throw new RepositoryIntegrityError(
      `unsupported reconciliation match_status: ${params.matchStatus}`,
    );
  }

  const officialId = params.officialObservationId ?? null;
  const secondaryId = params.secondaryObservationId ?? null;
  if (params.matchStatus === 'matched') {
    if (!officialId || !secondaryId || officialId === secondaryId) {
      throw new RepositoryIntegrityError(
        'matched reconciliation requires distinct official and secondary observations',
      );
    }
  } else if (params.matchStatus === 'unmatched_official') {
    if (!officialId || secondaryId) {
      throw new RepositoryIntegrityError('unmatched_official requires only an official observation');
    }
  } else if (!secondaryId || officialId) {
    throw new RepositoryIntegrityError(
      'unmatched_secondary requires only a secondary observation',
    );
  }

  const subjectId = (officialId ?? secondaryId)!;
  const subjectRole: 'official' | 'secondary' = officialId ? 'official' : 'secondary';
  const subject = await loadEodObservationForComparison(executor, subjectId, subjectRole);

  if (params.matchStatus === 'matched') {
    const otherId = (subjectRole === 'official' ? secondaryId : officialId)!;
    const otherRole: 'official' | 'secondary' =
      subjectRole === 'official' ? 'secondary' : 'official';
    const other = await loadEodObservationForComparison(executor, otherId, otherRole);
    if (
      subject.exchange !== other.exchange ||
      subject.listingId !== other.listingId ||
      subject.securityId !== other.securityId ||
      subject.tradeDate !== other.tradeDate
    ) {
      throw new RepositoryIntegrityError(
        'reconciliation observations must match exchange, listing, security, and trade date',
      );
    }
  }

  const expectedStream = computeEodReconciliationStreamId(
    subject.exchange,
    subject.listingId,
    subject.tradeDate,
  );
  if (params.comparisonStreamId !== expectedStream) {
    throw new RepositoryIntegrityError(
      'comparison stream does not match observation exchange, listing, session, and roles',
    );
  }

  const supersedesId = params.supersedesReconciliationId ?? null;
  if (supersedesId) {
    const parent = await executor.fetchone(
      `SELECT comparison_stream_id, official_observation_id, secondary_observation_id
       FROM eod_observation_reconciliation WHERE reconciliation_id = ?`,
      [supersedesId],
    );
    if (!parent || String(parent[0]) !== params.comparisonStreamId) {
      throw new RepositoryIntegrityError(
        'reconciliation supersession must stay within one comparison stream',
      );
    }
    const parentSubjId = String(parent[1] ?? parent[2]);
    const parentRole: 'official' | 'secondary' = parent[1] ? 'official' : 'secondary';
    const parentSubj = await loadEodObservationForComparison(executor, parentSubjId, parentRole);
    if (
      parentSubj.exchange !== subject.exchange ||
      parentSubj.listingId !== subject.listingId ||
      parentSubj.securityId !== subject.securityId ||
      parentSubj.tradeDate !== subject.tradeDate
    ) {
      throw new RepositoryIntegrityError(
        'reconciliation supersession must preserve exchange, listing, security, and session',
      );
    }
    const hasSuccessor = await executor.fetchone(
      'SELECT 1 FROM eod_observation_reconciliation WHERE supersedes_reconciliation_id = ?',
      [supersedesId],
    );
    if (hasSuccessor) {
      throw new RepositoryIntegrityError('reconciliation result already has a successor');
    }
  }

  const leaves = await executor.fetchall(
    `SELECT reconciliation_id FROM eod_observation_reconciliation r
     WHERE comparison_stream_id = ? AND NOT EXISTS (
       SELECT 1 FROM eod_observation_reconciliation n
       WHERE n.supersedes_reconciliation_id = r.reconciliation_id
     )`,
    [params.comparisonStreamId],
  );
  if (leaves.length > 1) {
    throw new RepositoryIntegrityError(
      'comparison stream has multiple active reconciliation leaves',
    );
  }
  if (leaves.length > 0 && (!supersedesId || String(leaves[0]![0]) !== supersedesId)) {
    throw new RepositoryIntegrityError(
      'new comparison must supersede the active result in its stream',
    );
  }
  if (leaves.length === 0 && supersedesId) {
    throw new RepositoryIntegrityError('cannot supersede a non-leaf reconciliation result');
  }

  let comparedFieldsJson: string | null = null;
  let differencesJson: string | null = null;
  let reason = params.notComparedReasonCode ?? null;
  let outcome: string;

  if (params.matchStatus === 'matched') {
    const official = await loadEodObservationForComparison(executor, officialId!, 'official');
    const secondary = await loadEodObservationForComparison(executor, secondaryId!, 'secondary');
    if (official.unitsKey !== secondary.unitsKey) {
      throw new RepositoryIntegrityError(
        'reconciliation canonical price, volume, or turnover units differ',
      );
    }

    const qualityReasons: Record<string, string> = {
      missing: 'missing_comparable_value',
      not_applicable: 'not_applicable_value',
      invalid: 'invalid_source_value',
      stale: 'stale_source_value',
      conflicted: 'conflicted_source_value',
    };
    const invalidQ = [official.qualityStatus, secondary.qualityStatus].find(
      (q) => q !== 'observed',
    );
    let valuesMap: Record<string, { official: string; secondary: string; delta: string }> = {};
    let diffsMap: Record<string, { official: string; secondary: string; delta: string }> = {};

    if (invalidQ !== undefined) {
      reason = qualityReasons[invalidQ] ?? 'invalid_source_value';
    } else {
      for (const field of comparatorFields) {
        const offVal = official.fields[field];
        const secVal = secondary.fields[field];
        if (offVal === null || offVal === undefined || secVal === null || secVal === undefined) {
          reason = 'missing_comparable_value';
          valuesMap = {};
          diffsMap = {};
          break;
        }
        const left = new HamsaDecimal(offVal);
        const right = new HamsaDecimal(secVal);
        const offScale = offVal.includes('.') ? (offVal.split('.')[1]?.length ?? 0) : 0;
        const secScale = secVal.includes('.') ? (secVal.split('.')[1]?.length ?? 0) : 0;
        const scale = Math.max(offScale, secScale, left.decimalPlaces(), right.decimalPlaces());
        const delta = right.minus(left);
        const item = {
          official: left.toFixed(scale),
          secondary: right.toFixed(scale),
          delta: delta.toFixed(scale),
        };
        valuesMap[field] = item;
        if (!delta.isZero()) {
          diffsMap[field] = item;
        }
      }
    }

    if (Object.keys(valuesMap).length > 0) {
      comparedFieldsJson = canonicalJsonText(valuesMap);
      differencesJson = canonicalJsonText(diffsMap);
      outcome = Object.keys(diffsMap).length > 0 ? 'discrepancy' : 'exact_match';
      reason = null;
    } else {
      outcome = 'not_compared';
      if (reason === null) {
        reason = 'missing_comparable_value';
      }
    }
  } else {
    outcome = 'not_compared';
    if (!reason) {
      throw new RepositoryIntegrityError('unmatched reconciliation requires a reason code');
    }
  }

  const nowIso = new Date().toISOString();
  await executor.transaction(async () => {
    await executor.exec(
      `INSERT INTO eod_observation_reconciliation
       (reconciliation_id, comparison_stream_id, comparator_version, official_observation_id,
        secondary_observation_id, match_status, comparison_outcome, compared_fields_json, differences_json,
        not_compared_reason_code, compared_at, supersedes_reconciliation_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.reconciliationId,
        params.comparisonStreamId,
        params.comparatorVersion,
        officialId,
        secondaryId,
        params.matchStatus,
        outcome,
        comparedFieldsJson,
        differencesJson,
        reason,
        nowIso,
        supersedesId,
      ],
    );
  });

  return [params.reconciliationId, outcome] as const;
}

export async function appendUnitConversionRuleImpl(
  executor: DuckDBQueryExecutor,
  params: {
    conversionRuleId: string;
    sourceUnit: string;
    canonicalUnit: string;
    dimension: string;
    multiplier: string | number | InstanceType<typeof HamsaDecimal>;
    additiveOffset?: string | number | InstanceType<typeof HamsaDecimal>;
    ruleDescription: string;
    ruleVersion: string;
    reviewStatus?: string;
    sourceDocumentId?: string | null;
  },
): Promise<string> {
  if (
    ![
      params.conversionRuleId,
      params.sourceUnit,
      params.canonicalUnit,
      params.dimension,
      params.ruleDescription,
      params.ruleVersion,
    ].every((v) => String(v ?? '').trim().length > 0)
  ) {
    throw new RepositoryIntegrityError(
      'unit conversion rule requires non-empty identifiers, units, dimension, description, and version',
    );
  }
  const reviewStatus = params.reviewStatus ?? 'pending';
  if (!['pending', 'approved', 'rejected'].includes(reviewStatus)) {
    throw new RepositoryIntegrityError(
      'unit conversion rule review_status must be pending, approved, or rejected',
    );
  }
  if (reviewStatus === 'approved' && !params.sourceDocumentId) {
    throw new RepositoryIntegrityError(
      'approved unit conversion rule requires a source_document_id',
    );
  }
  if (params.sourceDocumentId) {
    const src = await executor.fetchone(
      'SELECT 1 FROM source_document_revision WHERE source_document_id = ?',
      [params.sourceDocumentId],
    );
    if (!src) {
      throw new RepositoryIntegrityError(
        'unit conversion rule references an unknown source document',
      );
    }
  }
  const unitRow = await executor.fetchone(
    'SELECT dimension FROM canonical_unit WHERE unit_code = ?',
    [params.canonicalUnit],
  );
  if (!unitRow || String(unitRow[0]) !== params.dimension) {
    throw new RepositoryIntegrityError(
      'canonical_unit does not exist or disagrees with dimension',
    );
  }

  const multDec = new HamsaDecimal(params.multiplier);
  const offsetDec = new HamsaDecimal(params.additiveOffset ?? '0');
  if (!multDec.isFinite() || multDec.lte(0) || !offsetDec.isFinite()) {
    throw new RepositoryIntegrityError(
      'unit conversion multiplier must be positive finite and offset finite',
    );
  }

  const nowIso = new Date().toISOString();
  await executor.transaction(async () => {
    await executor.exec(
      `INSERT INTO unit_conversion_rule_revision
       (conversion_rule_id, source_unit, canonical_unit, dimension, multiplier, additive_offset,
        rule_description, rule_version, review_status, source_document_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.conversionRuleId,
        params.sourceUnit.trim(),
        params.canonicalUnit.trim(),
        params.dimension.trim(),
        multDec,
        offsetDec,
        params.ruleDescription.trim(),
        params.ruleVersion.trim(),
        reviewStatus,
        params.sourceDocumentId ?? null,
        nowIso,
      ],
    );
  });
  return params.conversionRuleId;
}

export async function appendScreenRunImpl(
  executor: DuckDBQueryExecutor,
  params: {
    runId: string;
    engine: string;
    profileId: string;
    profileVersion: string;
    businessClass: string;
    configuration: Record<string, unknown>;
    venuePolicyId: string;
    venuePolicyVersion: string;
    primaryExchange: string;
    fallbackExchange?: string | null;
    combinedActivityAllowed?: boolean;
    combinedActivityRule?: string | null;
    asOfSession: string;
    cutoff: string | Date;
    availabilityMode: string;
    exchangeCalendarVersion: string;
    codeVersion: string;
    createdBy: string;
    results: ReadonlyArray<Record<string, unknown>>;
  },
): Promise<string> {
  const cutoffDt = ensureAwareTimestamp(params.cutoff, 'cutoff');
  const cutoffIso = cutoffDt.toISOString();
  if (
    ![
      'compounders',
      'earnings_inflection',
      'capex_conversion',
      'cash_quality',
      'extreme_sell_side_liquidity',
    ].includes(params.engine)
  ) {
    throw new RepositoryIntegrityError('unsupported screen engine');
  }
  if (params.businessClass !== 'financial' && params.businessClass !== 'industrial') {
    throw new RepositoryIntegrityError(
      'screen profile business_class must be financial or industrial',
    );
  }
  if (params.primaryExchange !== 'NSE' && params.primaryExchange !== 'BSE') {
    throw new RepositoryIntegrityError('primary_exchange must be NSE or BSE');
  }
  if (
    params.availabilityMode !== 'public_as_of' &&
    params.availabilityMode !== 'hamsa_known_as_of'
  ) {
    throw new RepositoryIntegrityError('invalid screen availability_mode');
  }

  const cutoffCheck = isExactEodCutoffIst(cutoffDt);
  if (!cutoffCheck.valid || cutoffCheck.dateIso !== params.asOfSession) {
    throw new RepositoryIntegrityError(
      'screen run cutoff must be 15:30 Asia/Kolkata on as_of_session',
    );
  }

  const session = await executor.fetchone(
    `SELECT s.is_trading_session, s.source_document_id, d.provider
     FROM exchange_trading_session s
     LEFT JOIN source_document_revision d USING (source_document_id)
     WHERE s.exchange = ? AND s.session_date = ? AND s.calendar_version = ?`,
    [params.primaryExchange, params.asOfSession, params.exchangeCalendarVersion],
  );
  if (
    !session ||
    !session[0] ||
    !session[1] ||
    !session[2] ||
    !String(session[2]).toUpperCase().startsWith(params.primaryExchange)
  ) {
    throw new RepositoryIntegrityError(
      'screen run requires a sourced open trading session in the selected calendar',
    );
  }
  if (
    !(await isSourceAvailableAtCutoff(executor, String(session[1]), {
      exchange: params.primaryExchange,
      screenDate: params.asOfSession,
      cutoff: cutoffDt,
      availabilityMode: params.availabilityMode,
      calendarVersion: params.exchangeCalendarVersion,
    }))
  ) {
    throw new RepositoryIntegrityError(
      'selected exchange calendar source was not available at screen cutoff',
    );
  }

  const nowIso = new Date().toISOString();
  const configJson = canonicalJsonText(params.configuration);
  const combinedAllowed = params.combinedActivityAllowed ?? false;
  const fallbackExchange = params.fallbackExchange ?? null;
  const combinedRule = params.combinedActivityRule ?? null;

  await executor.transaction(async () => {
    const existingVenue = await executor.fetchone(
      `SELECT primary_exchange, fallback_exchange, combined_activity_allowed, combined_activity_rule
       FROM venue_policy_revision WHERE policy_id = ? AND version = ?`,
      [params.venuePolicyId, params.venuePolicyVersion],
    );
    if (!existingVenue) {
      await executor.exec(
        `INSERT INTO venue_policy_revision
         (policy_id, version, primary_exchange, fallback_exchange, combined_activity_allowed,
          combined_activity_rule, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          params.venuePolicyId,
          params.venuePolicyVersion,
          params.primaryExchange,
          fallbackExchange,
          combinedAllowed,
          combinedRule,
          nowIso,
          params.createdBy,
        ],
      );
    } else if (
      String(existingVenue[0]) !== params.primaryExchange ||
      (existingVenue[1] !== null ? String(existingVenue[1]) : null) !== fallbackExchange ||
      Boolean(existingVenue[2]) !== combinedAllowed ||
      (existingVenue[3] !== null ? String(existingVenue[3]) : null) !== combinedRule
    ) {
      throw new RepositoryIntegrityError('venue policy version already exists with different rules');
    }

    const existingProfile = await executor.fetchone(
      `SELECT business_class, CAST(configuration_json AS VARCHAR), venue_policy_id, venue_policy_version
       FROM screen_profile_revision WHERE profile_id = ? AND version = ? AND engine = ?`,
      [params.profileId, params.profileVersion, params.engine],
    );
    if (!existingProfile) {
      await executor.exec(
        `INSERT INTO screen_profile_revision
         (profile_id, version, business_class, engine, enabled, configuration_json,
          venue_policy_id, venue_policy_version, created_at, created_by)
         VALUES (?, ?, ?, ?, TRUE, ?, ?, ?, ?, ?)`,
        [
          params.profileId,
          params.profileVersion,
          params.businessClass,
          params.engine,
          configJson,
          params.venuePolicyId,
          params.venuePolicyVersion,
          nowIso,
          params.createdBy,
        ],
      );
    } else {
      const existingConfig = canonicalJsonText(JSON.parse(String(existingProfile[1])));
      if (
        String(existingProfile[0]) !== params.businessClass ||
        existingConfig !== configJson ||
        String(existingProfile[2]) !== params.venuePolicyId ||
        String(existingProfile[3]) !== params.venuePolicyVersion
      ) {
        throw new RepositoryIntegrityError(
          'screen profile version already exists with different configuration',
        );
      }
    }

    await executor.exec(
      `INSERT INTO screen_run
       (run_id, engine, profile_id, profile_version, as_of_session, cutoff, availability_mode,
        exchange_calendar_version, code_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.runId,
        params.engine,
        params.profileId,
        params.profileVersion,
        params.asOfSession,
        cutoffIso,
        params.availabilityMode,
        params.exchangeCalendarVersion,
        params.codeVersion,
        nowIso,
      ],
    );

    for (const item of params.results) {
      const resultId = String(item['result_id']);
      const subjectId = String(item['subject_entity_id']);
      const inputsJson = canonicalJsonText(item['inputs'] ?? {});

      await executor.exec(
        `INSERT INTO screen_result
         (result_id, run_id, subject_entity_id, calculation_expression, evaluated_inputs_json, result, explanation)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          resultId,
          params.runId,
          subjectId,
          String(item['calculation_expression']),
          inputsJson,
          String(item['result']),
          String(item['explanation']),
        ],
      );

      const docIds = Array.from(
        new Set(((item['source_document_ids'] as string[] | undefined) ?? []).map(String)),
      );
      for (const docId of docIds) {
        await executor.exec(
          'INSERT INTO screen_result_source_document (result_id, source_document_id) VALUES (?, ?)',
          [resultId, docId],
        );
      }

      const obsIds = Array.from(
        new Set(((item['source_observation_ids'] as string[] | undefined) ?? []).map(String)),
      );
      for (const obsId of obsIds) {
        const reg = await executor.fetchone(
          'SELECT observation_type FROM normalized_observation_registry WHERE observation_id = ?',
          [obsId],
        );
        if (!reg) {
          throw new RepositoryIntegrityError(
            `screen result references unknown observation: ${obsId}`,
          );
        }
        await executor.exec(
          'INSERT INTO screen_result_source_observation (result_id, observation_id, observation_type) VALUES (?, ?, ?)',
          [resultId, obsId, String(reg[0])],
        );
      }
    }
  });

  return params.runId;
}

export async function replaceEligibleUniverseImpl(
  executor: DuckDBQueryExecutor,
  rows: ReadonlyArray<readonly SqlParamValue[]>,
): Promise<number> {
  for (const r of rows) {
    const isin = String(r[0] ?? '');
    const sym = String(r[1] ?? '');
    if (!isin.startsWith('INE') || isin.length !== 12 || isin.slice(7, 9) !== '01') {
      throw new RepositoryIntegrityError(
        `Invalid mainboard ordinary equity ISIN in eligible_universe: ${isin}`,
      );
    }
    if (!sym) {
      throw new RepositoryIntegrityError('Symbol cannot be empty in eligible_universe');
    }
  }

  await executor.transaction(async () => {
    await executor.exec('DROP INDEX IF EXISTS idx_elig_univ_sym');
    await executor.exec('DELETE FROM eligible_universe');
    if (rows.length > 0) {
      await executor.executemany(
        'INSERT INTO eligible_universe VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        rows,
      );
    }
    await executor.exec(
      'CREATE INDEX IF NOT EXISTS idx_elig_univ_sym ON eligible_universe(symbol, min_history_ok)',
    );
  });
  return rows.length;
}

export async function replaceTaxonomyDefinitionsAndMappingsImpl(
  executor: DuckDBQueryExecutor,
  groupDefinitions: ReadonlyArray<readonly SqlParamValue[]>,
  securityMappings: ReadonlyArray<readonly SqlParamValue[]>,
): Promise<readonly [number, number]> {
  await executor.transaction(async () => {
    await executor.exec('DROP INDEX IF EXISTS uq_sec_group');
    await executor.exec('DROP INDEX IF EXISTS idx_sec_group_grp');
    await executor.exec('DROP INDEX IF EXISTS idx_unlock_date');
    await executor.exec('DROP INDEX IF EXISTS idx_group_tax');
    await executor.exec('DELETE FROM security_industry_group_mapping');
    await executor.exec('DELETE FROM structural_unlock_ledger');
    await executor.exec('DELETE FROM industry_group_definition');
    if (groupDefinitions.length > 0) {
      await executor.executemany(
        `INSERT INTO industry_group_definition (
          group_id, group_code, group_name, parent_sector, taxonomy_type, oneil_group_number, description
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        groupDefinitions,
      );
    }
    if (securityMappings.length > 0) {
      await executor.executemany(
        `INSERT INTO security_industry_group_mapping (
          mapping_id, isin, symbol, group_id, is_primary, thematic_tags, effective_from, effective_to, reviewed_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        securityMappings,
      );
    }
    await executor.exec(
      'CREATE INDEX IF NOT EXISTS idx_group_tax ON industry_group_definition(taxonomy_type, parent_sector)',
    );
    await executor.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_sec_group ON security_industry_group_mapping(isin, group_id)',
    );
    await executor.exec(
      'CREATE INDEX IF NOT EXISTS idx_sec_group_grp ON security_industry_group_mapping(group_id)',
    );
  });
  return [groupDefinitions.length, securityMappings.length] as const;
}

export async function replaceStructuralUnlockLedgerImpl(
  executor: DuckDBQueryExecutor,
  rows: ReadonlyArray<readonly SqlParamValue[]>,
): Promise<number> {
  await executor.transaction(async () => {
    await executor.exec('DROP INDEX IF EXISTS idx_unlock_date');
    await executor.exec('DELETE FROM structural_unlock_ledger');
    if (rows.length > 0) {
      await executor.executemany(
        `INSERT INTO structural_unlock_ledger (
          unlock_id, isin, symbol, unlock_category, from_state, to_state,
          circular_date, effective_date, status, catalyst_note, group_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        rows,
      );
    }
    await executor.exec(
      'CREATE INDEX IF NOT EXISTS idx_unlock_date ON structural_unlock_ledger(effective_date, unlock_category)',
    );
  });
  return rows.length;
}

export async function replaceShareholdingPatternRevisionsImpl(
  executor: DuckDBQueryExecutor,
  rows: ReadonlyArray<readonly SqlParamValue[]>,
): Promise<number> {
  const seenKeys = new Set<string>();
  for (const r of rows) {
    if (Number(r[4] ?? 0) <= 0) {
      throw new RepositoryIntegrityError(
        `total_outstanding_shares must be > 0 for ${String(r[2])}`,
      );
    }
    const isinKey = `${String(r[1] ?? '').trim().toUpperCase()}|${String(r[3] ?? '').trim()}`;
    if (seenKeys.has(isinKey)) {
      throw new RepositoryIntegrityError(
        `Duplicate (isin, quarter_end) key in shareholding_pattern_revision batch: ${isinKey}`,
      );
    }
    seenKeys.add(isinKey);
  }
  await executor.transaction(async () => {
    await executor.exec('DROP INDEX IF EXISTS uq_shp_isin_quarter');
    await executor.exec('DROP INDEX IF EXISTS idx_shp_symbol_quarter');
    await executor.exec('DELETE FROM shareholding_pattern_revision');
    if (rows.length > 0) {
      await executor.executemany(
        `INSERT INTO shareholding_pattern_revision (
          shp_revision_id, isin, symbol, quarter_end, total_outstanding_shares,
          promoter_shares, promoter_pledged_shares, fii_fpi_shares, dii_mf_insurance_shares,
          sticky_anchor_body_corp_shares, real_loose_float_shares,
          public_retail_hni_shareholders_count, published_at, source_document_id, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        rows,
      );
    }
    await executor.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_shp_isin_quarter ON shareholding_pattern_revision(isin, quarter_end)',
    );
    await executor.exec(
      'CREATE INDEX IF NOT EXISTS idx_shp_symbol_quarter ON shareholding_pattern_revision(symbol, quarter_end)',
    );
  });
  return rows.length;
}
