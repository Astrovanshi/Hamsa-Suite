/**
 * HAMSA-Suite — DuckDBRepository Core Append Methods
 * Direct TypeScript equivalent of lines 333-975 of `src/hamsa/storage/duckdb_repository.py`:
 * - `appendFinancialObservation`
 * - `appendSecurityIdentityCandidate`
 * - `appendSecurityIdentifierReview`
 * - `appendExchangeListingRevision`
 * - `appendEodPriceObservation`
 */

import crypto from 'node:crypto';
import {
  FinancialObservationRevision,
  HamsaDecimal,
  UNIT_CONVERSION_TOLERANCE,
  isValidIsin,
} from '@hamsa/domain';
import { RepositoryIntegrityError } from '@hamsa/shared';
import type { SqlParamValue } from './duckdb-client.js';
import {
  admissionId,
  ensureAwareTimestamp,
  parseDbTimestampEpochMs,
  sameInstant,
  type DuckDBQueryExecutor,
} from './duckdb-repo-types.js';

export async function requireSourceForExchange(
  executor: DuckDBQueryExecutor,
  sourceDocumentId: string,
  exchange: string,
): Promise<unknown[]> {
  if (exchange !== 'NSE' && exchange !== 'BSE') {
    throw new RepositoryIntegrityError('exchange must be NSE or BSE');
  }
  const source = await executor.fetchone(
    `SELECT provider, dataset, source_identifier, checksum_sha256,
            CAST(source_document_date AS VARCHAR), CAST(publication_date AS VARCHAR),
            CAST(ingestion_timestamp AS VARCHAR)
     FROM source_document_revision WHERE source_document_id = ?`,
    [sourceDocumentId],
  );
  if (!source) {
    throw new RepositoryIntegrityError('source document is not registered');
  }
  if (String(source[0]).toUpperCase() !== exchange) {
    throw new RepositoryIntegrityError('source document venue does not match the listing venue');
  }
  return source;
}

export async function ensureExtractionRevisionForObservation(
  executor: DuckDBQueryExecutor,
  sourceDocumentId: string,
  parserVersion: string,
  extractionTimestampIso: string,
  replayTimestampIso: string | null = null,
): Promise<string> {
  const existing = await executor.fetchone(
    `SELECT processing_revision_id FROM source_document_processing_revision
     WHERE source_document_id = ? AND parser_version = ? AND status = 'succeeded'
     ORDER BY attempt_number DESC LIMIT 1`,
    [sourceDocumentId, parserVersion],
  );
  if (existing) {
    return String(existing[0]);
  }
  const latest = await executor.fetchone(
    `SELECT processing_revision_id, attempt_number FROM source_document_processing_revision
     WHERE source_document_id = ? ORDER BY attempt_number DESC LIMIT 1`,
    [sourceDocumentId],
  );
  const hashHex = crypto
    .createHash('sha256')
    .update(Buffer.from(`${sourceDocumentId}|${parserVersion}|${extractionTimestampIso}`, 'utf-8'))
    .digest('hex')
    .slice(0, 32);
  const revisionId = `proc-${hashHex}`;
  const attemptNumber = latest ? Number(latest[1]) + 1 : 1;
  const supersedesId = latest ? String(latest[0]) : null;

  await executor.exec(
    `INSERT INTO source_document_processing_revision
     (processing_revision_id, source_document_id, parser_version, attempt_number,
      started_at, completed_at, replay_timestamp, status,
      accepted_count, rejected_count, quarantined_count, error_summary, supersedes_processing_revision_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'succeeded', 1, 0, 0, NULL, ?)`,
    [
      revisionId,
      sourceDocumentId,
      parserVersion,
      attemptNumber,
      extractionTimestampIso,
      extractionTimestampIso,
      replayTimestampIso,
      supersedesId,
    ],
  );
  return revisionId;
}

export async function appendFinancialObservationImpl(
  executor: DuckDBQueryExecutor,
  observation: FinancialObservationRevision,
  options: {
    lineageInputs?: ReadonlyArray<readonly [string, string]>;
    extractionRevisionId?: string | null;
  } = {},
): Promise<string> {
  const source = await executor.fetchone(
    `SELECT d.checksum_sha256,
            CAST(d.source_document_date AS VARCHAR),
            CAST(d.publication_date AS VARCHAR),
            CAST(d.published_at AS VARCHAR),
            CAST(d.ingestion_timestamp AS VARCHAR),
            d.parser_version
     FROM source_document_revision d
     WHERE d.source_document_id = ?`,
    [observation.sourceDocumentId],
  );
  if (!source) {
    throw new RepositoryIntegrityError(
      'financial observation references an unknown source document',
    );
  }
  const [, documentDate, publicationDate, publishedAt, ingestedAt] = source;
  if (
    String(documentDate) !== observation.sourceDocumentDate ||
    String(publicationDate) !== observation.publicationDate
  ) {
    throw new RepositoryIntegrityError(
      'financial observation publication/document dates disagree with its source document',
    );
  }
  if (!sameInstant(observation.publishedAt, publishedAt)) {
    throw new RepositoryIntegrityError(
      'financial observation publication timestamp disagrees with its source document',
    );
  }
  const obsIngestedMs = ensureAwareTimestamp(
    observation.ingestionTimestamp,
    'ingestion_timestamp',
  ).getTime();
  if (obsIngestedMs < parseDbTimestampEpochMs(ingestedAt)) {
    throw new RepositoryIntegrityError(
      'financial observation ingestion precedes its source document ingestion',
    );
  }

  const metric = await executor.fetchone(
    'SELECT canonical_unit, dimension FROM financial_metric_definition WHERE metric = ?',
    [observation.metric],
  );
  if (!metric) {
    throw new RepositoryIntegrityError('financial observation references an unknown metric');
  }
  if (String(metric[0]) !== observation.canonicalUnit) {
    throw new RepositoryIntegrityError(
      'financial observation canonical unit disagrees with metric definition',
    );
  }

  if (observation.conversionRuleId !== null) {
    const rule = await executor.fetchone(
      `SELECT source_unit, canonical_unit, dimension,
              CAST(multiplier AS VARCHAR), CAST(additive_offset AS VARCHAR), review_status
       FROM unit_conversion_rule_revision WHERE conversion_rule_id = ?`,
      [observation.conversionRuleId],
    );
    if (!rule || String(rule[5]) !== 'approved') {
      throw new RepositoryIntegrityError(
        'financial observation references an unknown or unapproved unit conversion rule',
      );
    }
    if (
      String(rule[0]) !== observation.rawUnit ||
      String(rule[1]) !== observation.canonicalUnit ||
      String(rule[2]) !== String(metric[1])
    ) {
      throw new RepositoryIntegrityError(
        'unit conversion rule units or dimension disagree with financial observation',
      );
    }
    if (observation.rawValue !== null && observation.canonicalValue !== null) {
      const expected = observation.rawValue
        .times(new HamsaDecimal(String(rule[3])))
        .plus(new HamsaDecimal(String(rule[4])));
      if (observation.canonicalValue.minus(expected).abs().gt(UNIT_CONVERSION_TOLERANCE)) {
        throw new RepositoryIntegrityError(
          'financial observation canonical_value disagrees with conversion rule calculation',
        );
      }
    }
  }

  const issuer = await executor.fetchone(
    'SELECT 1 FROM issuer_entity WHERE entity_id = ?',
    [observation.subjectId],
  );
  if (!issuer) {
    throw new RepositoryIntegrityError('financial observation references an unknown issuer entity');
  }

  const dupObs = await executor.fetchone(
    'SELECT 1 FROM financial_observation_revision WHERE observation_id = ?',
    [observation.observationId],
  );
  if (dupObs) {
    throw new RepositoryIntegrityError(
      'observation_id already exists; revisions require a new ID',
    );
  }

  if (observation.supersedesObservationId) {
    const parent = await executor.fetchone(
      `SELECT subject_entity_id, metric, CAST(period_start AS VARCHAR),
              CAST(period_end AS VARCHAR), reporting_scope, revision_number
       FROM financial_observation_revision WHERE observation_id = ?`,
      [observation.supersedesObservationId],
    );
    if (!parent) {
      throw new RepositoryIntegrityError('superseded observation does not exist');
    }
    const parentPeriodStart = parent[2] !== null ? String(parent[2]) : null;
    if (
      String(parent[0]) !== observation.subjectId ||
      String(parent[1]) !== observation.metric ||
      parentPeriodStart !== observation.periodStart ||
      String(parent[3]) !== observation.periodEnd ||
      String(parent[4]) !== observation.reportingScope
    ) {
      throw new RepositoryIntegrityError(
        'a revision must supersede the same financial natural key',
      );
    }
    if (observation.revisionNumber !== Number(parent[5]) + 1) {
      throw new RepositoryIntegrityError(
        'revision_number must increment its superseded revision by one',
      );
    }
    const branched = await executor.fetchone(
      'SELECT 1 FROM financial_observation_revision WHERE supersedes_observation_id = ?',
      [observation.supersedesObservationId],
    );
    if (branched) {
      throw new RepositoryIntegrityError('superseded revision already has a successor');
    }
  } else if (observation.revisionNumber !== 1) {
    throw new RepositoryIntegrityError('an initial observation must start at revision_number 1');
  }

  const inputs = options.lineageInputs ?? [];
  if (observation.formulaVersion && inputs.length === 0) {
    throw new RepositoryIntegrityError(
      'derived financial observations require explicit lineage inputs',
    );
  }
  if (inputs.length > 0 && !observation.formulaVersion) {
    throw new RepositoryIntegrityError('lineage inputs require a formula_version');
  }
  for (const [inputId, inputType] of inputs) {
    const found = await executor.fetchone(
      'SELECT 1 FROM normalized_observation_registry WHERE observation_id = ? AND observation_type = ?',
      [inputId, inputType],
    );
    if (!found) {
      throw new RepositoryIntegrityError(
        `unknown or mismatched lineage input: ${inputId} (${inputType})`,
      );
    }
  }

  await executor.transaction(async () => {
    let extRevId = options.extractionRevisionId ?? null;
    if (!extRevId) {
      extRevId = await ensureExtractionRevisionForObservation(
        executor,
        observation.sourceDocumentId,
        observation.parserVersion,
        observation.extractionTimestamp,
        observation.replayTimestamp,
      );
    } else {
      const proc = await executor.fetchone(
        `SELECT source_document_id, parser_version, status FROM source_document_processing_revision
         WHERE processing_revision_id = ?`,
        [extRevId],
      );
      if (
        !proc ||
        String(proc[0]) !== observation.sourceDocumentId ||
        String(proc[1]) !== observation.parserVersion ||
        (String(proc[2]) !== 'started' && String(proc[2]) !== 'succeeded')
      ) {
        throw new RepositoryIntegrityError(
          'normalized observation references an invalid extraction revision',
        );
      }
    }

    await executor.exec(
      `INSERT INTO normalized_observation_registry
       (observation_id, observation_type, source_document_id, source_identifier,
        checksum_sha256, parser_version, extraction_timestamp, extraction_locator, formula_version, extraction_revision_id)
       SELECT ?, 'financial', d.source_document_id, d.source_identifier, d.checksum_sha256,
              ?, ?, ?, ?, ?
       FROM source_document_revision d WHERE d.source_document_id = ?`,
      [
        observation.observationId,
        observation.parserVersion,
        observation.extractionTimestamp,
        observation.sourceLocator,
        observation.formulaVersion,
        extRevId,
        observation.sourceDocumentId,
      ],
    );

    await executor.exec(
      `INSERT INTO financial_observation_revision (
         observation_id, observation_type, subject_entity_id, metric, raw_value, raw_unit,
         canonical_value, canonical_unit, conversion_rule_id, period_start, period_end,
         source_document_date, publication_date, published_at, publication_precision,
         ingestion_timestamp, revision_number, source_document_id, as_reported_status,
         quality_status, quality_reason, reporting_scope, parser_version,
         extraction_timestamp, extraction_locator, formula_version, supersedes_observation_id, replay_timestamp
       ) VALUES (?, 'financial', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        observation.observationId,
        observation.subjectId,
        observation.metric,
        observation.rawValue,
        observation.rawUnit,
        observation.canonicalValue,
        observation.canonicalUnit,
        observation.conversionRuleId,
        observation.periodStart,
        observation.periodEnd,
        observation.sourceDocumentDate,
        observation.publicationDate,
        observation.publishedAt,
        observation.publicationPrecision,
        observation.ingestionTimestamp,
        observation.revisionNumber,
        observation.sourceDocumentId,
        observation.asReportedStatus,
        observation.qualityStatus,
        observation.qualityReason,
        observation.reportingScope,
        observation.parserVersion,
        observation.extractionTimestamp,
        observation.sourceLocator,
        observation.formulaVersion,
        observation.supersedesObservationId,
        observation.replayTimestamp,
      ],
    );

    for (const [inputId, inputType] of inputs) {
      await executor.exec(
        `INSERT INTO observation_lineage_input
         (derived_observation_id, derived_observation_type, input_observation_id,
          input_observation_type, formula_version)
         VALUES (?, 'financial', ?, ?, ?)`,
        [observation.observationId, inputId, inputType, observation.formulaVersion],
      );
    }
  });

  return observation.observationId;
}

export async function appendSecurityIdentityCandidateImpl(
  executor: DuckDBQueryExecutor,
  params: {
    issuerEntityId: string;
    securityId: string;
    listingId: string;
    exchange: string;
    exchangeInstrumentId: string;
    isin: string;
    legalName: string;
    identityObservedFrom: string; // YYYY-MM-DD
    sourceDocumentId: string;
    sourceLocator: string;
    shareClass?: string | null;
  },
): Promise<{
  issuer_entity_id: string;
  security_id: string;
  listing_id: string;
  identifier_revision_id: string;
}> {
  if (
    ![
      params.issuerEntityId,
      params.securityId,
      params.listingId,
      params.exchangeInstrumentId,
      params.legalName,
      params.sourceLocator,
    ].every((v) => String(v ?? '').trim().length > 0)
  ) {
    throw new RepositoryIntegrityError(
      'identity candidate requires IDs, instrument reference, name, and source locator',
    );
  }
  const isin = params.isin.trim().toUpperCase();
  if (!isValidIsin(isin)) {
    throw new RepositoryIntegrityError('identity candidate ISIN is invalid');
  }
  await requireSourceForExchange(executor, params.sourceDocumentId, params.exchange);
  const nowIso = new Date().toISOString();
  let mappingId = admissionId(
    'idmap',
    params.securityId,
    isin,
    params.identityObservedFrom,
    params.sourceDocumentId,
  );
  const nameId = admissionId(
    'issuername',
    params.issuerEntityId,
    params.legalName,
    params.identityObservedFrom,
    params.sourceDocumentId,
  );

  await executor.transaction(async () => {
    const issuer = await executor.fetchone(
      'SELECT 1 FROM issuer_entity WHERE entity_id = ?',
      [params.issuerEntityId],
    );
    if (!issuer) {
      await executor.exec('INSERT INTO issuer_entity VALUES (?, ?)', [
        params.issuerEntityId,
        nowIso,
      ]);
    }
    const security = await executor.fetchone(
      'SELECT issuer_entity_id FROM equity_security WHERE security_id = ?',
      [params.securityId],
    );
    if (security && String(security[0]) !== params.issuerEntityId) {
      throw new RepositoryIntegrityError('security ID is already attached to a different issuer');
    }
    if (!security) {
      await executor.exec('INSERT INTO equity_security VALUES (?, ?, ?, ?)', [
        params.securityId,
        params.issuerEntityId,
        params.shareClass ?? null,
        nowIso,
      ]);
    }

    const existingListing = await executor.fetchone(
      'SELECT listing_id, security_id FROM exchange_listing WHERE exchange = ? AND exchange_instrument_id = ?',
      [params.exchange, params.exchangeInstrumentId],
    );
    if (existingListing) {
      if (
        String(existingListing[0]) !== params.listingId ||
        String(existingListing[1]) !== params.securityId
      ) {
        throw new RepositoryIntegrityError(
          'exchange instrument already maps to a conflicting listing/security',
        );
      }
    } else {
      const listingById = await executor.fetchone(
        'SELECT security_id, exchange, exchange_instrument_id FROM exchange_listing WHERE listing_id = ?',
        [params.listingId],
      );
      if (
        listingById &&
        (String(listingById[0]) !== params.securityId ||
          String(listingById[1]) !== params.exchange ||
          String(listingById[2]) !== params.exchangeInstrumentId)
      ) {
        throw new RepositoryIntegrityError(
          'listing ID is already attached to a different security or instrument',
        );
      }
      if (!listingById) {
        await executor.exec('INSERT INTO exchange_listing VALUES (?, ?, ?, ?, ?)', [
          params.listingId,
          params.securityId,
          params.exchange,
          params.exchangeInstrumentId,
          nowIso,
        ]);
      }
    }

    const nameExists = await executor.fetchone(
      'SELECT 1 FROM issuer_name_revision WHERE name_revision_id = ?',
      [nameId],
    );
    if (!nameExists) {
      await executor.exec(
        'INSERT INTO issuer_name_revision VALUES (?, ?, ?, ?, NULL, ?, NULL)',
        [
          nameId,
          params.issuerEntityId,
          params.legalName.trim(),
          params.identityObservedFrom,
          params.sourceDocumentId,
        ],
      );
    }

    const overlap = await executor.fetchall(
      `SELECT security_id, identifier_revision_id, mapping_review_status
       FROM security_identifier_revision
       WHERE identifier_type = 'ISIN' AND identifier_value = ?
         AND effective_from <= DATE '9999-12-31'
         AND COALESCE(effective_to, DATE '9999-12-31') >= ?`,
      [isin, params.identityObservedFrom],
    );
    if (overlap.some((row) => String(row[0]) !== params.securityId)) {
      throw new RepositoryIntegrityError(
        'ISIN overlaps a different security mapping; resolve the conflict before creating a candidate',
      );
    }

    const existingMapping = await executor.fetchone(
      `SELECT identifier_revision_id, source_document_id, mapping_review_status
       FROM security_identifier_revision
       WHERE security_id = ? AND identifier_type = 'ISIN'
         AND identifier_value = ? AND effective_from = ?`,
      [params.securityId, isin, params.identityObservedFrom],
    );
    if (existingMapping) {
      if (String(existingMapping[1]) !== params.sourceDocumentId) {
        throw new RepositoryIntegrityError(
          'identity mapping already exists for this effective date with different evidence',
        );
      }
      mappingId = String(existingMapping[0]);
    } else {
      await executor.exec(
        `INSERT INTO security_identifier_revision
         (identifier_revision_id, security_id, identifier_type, identifier_value, effective_from, effective_to,
          source_document_id, mapping_review_status, reviewed_by, reviewed_at, supersedes_identifier_revision_id,
          parser_version, extraction_timestamp, extraction_locator, extraction_revision_id)
         VALUES (?, ?, 'ISIN', ?, ?, NULL, ?, 'pending', NULL, NULL, NULL, 'admission-workflow-v1', ?, ?, NULL)`,
        [
          mappingId,
          params.securityId,
          isin,
          params.identityObservedFrom,
          params.sourceDocumentId,
          nowIso,
          params.sourceLocator,
        ],
      );
    }
  });

  return {
    issuer_entity_id: params.issuerEntityId,
    security_id: params.securityId,
    listing_id: params.listingId,
    identifier_revision_id: mappingId,
  };
}

export async function appendSecurityIdentifierReviewImpl(
  executor: DuckDBQueryExecutor,
  params: {
    identifierRevisionId: string;
    reviewStatus: string;
    reviewer: string | null;
    reviewerActorType: string | null;
    evidenceSourceDocumentId: string;
    evidenceLocator: string;
    rationale?: string;
    supersedesReviewId?: string | null;
  },
): Promise<string> {
  const candidate = await executor.fetchone(
    `SELECT security_id, identifier_type, identifier_value,
            CAST(effective_from AS VARCHAR), CAST(effective_to AS VARCHAR)
     FROM security_identifier_revision WHERE identifier_revision_id = ?`,
    [params.identifierRevisionId],
  );
  if (!candidate) {
    throw new RepositoryIntegrityError('identifier review references an unknown mapping revision');
  }
  const securityId = String(candidate[0]);
  const identifierType = String(candidate[1]);
  const identifierValue = String(candidate[2]);
  const effectiveFrom = candidate[3] !== null ? String(candidate[3]) : null;
  const effectiveTo = candidate[4] !== null ? String(candidate[4]) : null;

  if (identifierType !== 'ISIN') {
    throw new RepositoryIntegrityError('security admission review supports ISIN mappings only');
  }
  if (!['pending', 'approved', 'rejected'].includes(params.reviewStatus)) {
    throw new RepositoryIntegrityError(
      'identifier review status must be pending, approved, or rejected',
    );
  }
  if (params.reviewStatus === 'approved' && !String(params.evidenceLocator ?? '').trim()) {
    throw new RepositoryIntegrityError('identifier review requires a precise evidence locator');
  }

  const listingExchanges = await executor.fetchall(
    'SELECT DISTINCT exchange FROM exchange_listing WHERE security_id = ?',
    [securityId],
  );
  if (listingExchanges.length !== 1) {
    throw new RepositoryIntegrityError('identifier review requires exactly one venue context');
  }
  const exchange = String(listingExchanges[0]![0]);
  await requireSourceForExchange(executor, params.evidenceSourceDocumentId, exchange);

  const reviewer = params.reviewer ? params.reviewer.trim() : null;
  if ((params.reviewStatus === 'approved' || params.reviewStatus === 'rejected') && !reviewer) {
    throw new RepositoryIntegrityError('approved/rejected identity review requires a named reviewer');
  }
  if (
    (params.reviewStatus === 'approved' || params.reviewStatus === 'rejected') &&
    !['human', 'system', 'provider'].includes(String(params.reviewerActorType ?? ''))
  ) {
    throw new RepositoryIntegrityError(
      'approved/rejected identity review requires actor type human, system, or provider',
    );
  }

  if (params.supersedesReviewId !== undefined && params.supersedesReviewId !== null) {
    const priorReview = await executor.fetchone(
      `SELECT review_id FROM security_identifier_revision_review
       WHERE review_id = ? AND identifier_revision_id = ?`,
      [params.supersedesReviewId, params.identifierRevisionId],
    );
    if (!priorReview) {
      throw new RepositoryIntegrityError(
        'supersedes_review_id does not exist or belongs to a different candidate',
      );
    }
    const alreadySuperseded = await executor.fetchone(
      'SELECT 1 FROM security_identifier_revision_review WHERE supersedes_review_id = ?',
      [params.supersedesReviewId],
    );
    if (alreadySuperseded) {
      throw new RepositoryIntegrityError(
        'the referenced review has already been superseded; it cannot acquire a second successor',
      );
    }
  } else {
    const active = await executor.fetchone(
      `SELECT review_id FROM security_identifier_revision_review
       WHERE identifier_revision_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM security_identifier_revision_review s
           WHERE s.supersedes_review_id = security_identifier_revision_review.review_id
         )`,
      [params.identifierRevisionId],
    );
    if (active) {
      throw new RepositoryIntegrityError(
        'an active review already exists for this candidate; provide supersedes_review_id to replace it',
      );
    }
  }

  if (params.reviewStatus === 'approved') {
    if (!effectiveFrom || (effectiveTo !== null && effectiveFrom > effectiveTo)) {
      throw new RepositoryIntegrityError('approved ISIN mapping requires a valid effective interval');
    }
    const conflicts = await executor.fetchall(
      `SELECT r.review_id FROM security_identifier_revision_review r
       JOIN security_identifier_revision i
         ON i.identifier_revision_id = r.identifier_revision_id
       WHERE i.identifier_type = 'ISIN' AND i.identifier_value = ?
         AND i.effective_from <= COALESCE(CAST(? AS DATE), DATE '9999-12-31')
         AND COALESCE(i.effective_to, DATE '9999-12-31') >= CAST(? AS DATE)
         AND r.review_status = 'approved'
         AND i.identifier_revision_id <> ?
         AND NOT EXISTS (
           SELECT 1 FROM security_identifier_revision_review s
           WHERE s.supersedes_review_id = r.review_id
         )`,
      [identifierValue, effectiveTo, effectiveFrom, params.identifierRevisionId],
    );
    if (conflicts.length > 0) {
      throw new RepositoryIntegrityError(
        'approved ISIN mapping overlaps an existing approved mapping; no latest-row-wins',
      );
    }
  }

  const nowIso = new Date().toISOString();
  const reviewId = admissionId(
    'idrev',
    params.identifierRevisionId,
    params.reviewStatus,
    params.evidenceSourceDocumentId,
    nowIso,
  );

  await executor.transaction(async () => {
    await executor.exec(
      `INSERT INTO security_identifier_revision_review
       (review_id, identifier_revision_id, review_status, recorded_at,
        reviewed_by, reviewer_actor_type, reviewed_at, evidence_source_document_id, evidence_locator,
        rationale, supersedes_review_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        reviewId,
        params.identifierRevisionId,
        params.reviewStatus,
        nowIso,
        params.reviewStatus !== 'pending' ? reviewer : null,
        params.reviewStatus !== 'pending' ? params.reviewerActorType : null,
        params.reviewStatus !== 'pending' ? nowIso : null,
        params.reviewStatus !== 'pending' ? params.evidenceSourceDocumentId : null,
        params.reviewStatus !== 'pending' ? params.evidenceLocator : null,
        params.rationale ? params.rationale : null,
        params.supersedesReviewId ?? null,
      ],
    );
  });
  return reviewId;
}

export async function appendExchangeListingRevisionImpl(
  executor: DuckDBQueryExecutor,
  revision: Record<string, unknown>,
): Promise<string> {
  const required = [
    'listing_revision_id',
    'listing_id',
    'symbol',
    'status',
    'effective_from',
    'source_document_id',
    'extraction_locator',
    'parser_version',
  ];
  const missing = required.filter(
    (k) => !(k in revision) || revision[k] === null || revision[k] === undefined,
  );
  if (missing.length > 0) {
    throw new RepositoryIntegrityError(`listing revision missing fields: ${missing.join(', ')}`);
  }

  const listing = await executor.fetchone(
    'SELECT exchange, exchange_instrument_id FROM exchange_listing WHERE listing_id = ?',
    [String(revision['listing_id'])],
  );
  if (!listing) {
    throw new RepositoryIntegrityError('listing revision references an unknown listing');
  }
  const exchange = String(listing[0]);
  const instrumentId = String(listing[1]);
  await requireSourceForExchange(executor, String(revision['source_document_id']), exchange);

  if (
    !String(revision['extraction_locator']).trim() ||
    !String(revision['parser_version']).trim()
  ) {
    throw new RepositoryIntegrityError('listing revision requires parser and source locator');
  }
  const suppliedInstrumentId =
    revision['exchange_instrument_id'] !== undefined && revision['exchange_instrument_id'] !== null
      ? String(revision['exchange_instrument_id'])
      : instrumentId;
  if (suppliedInstrumentId !== instrumentId) {
    throw new RepositoryIntegrityError(
      'listing revision instrument identifier disagrees with listing identity',
    );
  }

  const status = String(revision['status']);
  if (!['active', 'suspended', 'delisted', 'relisted'].includes(status)) {
    throw new RepositoryIntegrityError('unsupported effective listing status');
  }
  const start = String(revision['effective_from']);
  const end =
    revision['effective_to'] !== undefined && revision['effective_to'] !== null
      ? String(revision['effective_to'])
      : null;
  if (end !== null && start > end) {
    throw new RepositoryIntegrityError('listing revision effective interval is reversed');
  }

  const exact = await executor.fetchone(
    `SELECT listing_revision_id, symbol, series, status,
            CAST(effective_from AS VARCHAR), CAST(effective_to AS VARCHAR),
            source_document_id, extraction_locator
     FROM exchange_listing_revision WHERE listing_id = ? AND effective_from = ?`,
    [String(revision['listing_id']), start],
  );
  const seriesVal =
    revision['series'] !== undefined && revision['series'] !== null
      ? String(revision['series'])
      : null;
  if (exact) {
    const exactEnd = exact[5] !== null ? String(exact[5]) : null;
    const exactSeries = exact[2] !== null ? String(exact[2]) : null;
    if (
      String(exact[1]) === String(revision['symbol']) &&
      exactSeries === seriesVal &&
      String(exact[3]) === status &&
      String(exact[4]) === start &&
      exactEnd === end &&
      String(exact[6]) === String(revision['source_document_id']) &&
      String(exact[7]) === String(revision['extraction_locator'])
    ) {
      return String(exact[0]);
    }
    throw new RepositoryIntegrityError(
      'conflicting listing revision already exists at this effective start',
    );
  }

  const overlaps = await executor.fetchall(
    `SELECT listing_revision_id FROM exchange_listing_revision
     WHERE listing_id = ?
       AND effective_from <= COALESCE(CAST(? AS DATE), DATE '9999-12-31')
       AND COALESCE(effective_to, DATE '9999-12-31') >= CAST(? AS DATE)`,
    [String(revision['listing_id']), end, start],
  );
  if (overlaps.length > 0) {
    throw new RepositoryIntegrityError(
      'listing effective interval overlaps existing history; resolve rather than select latest',
    );
  }

  const nowIso = new Date().toISOString();
  await executor.transaction(async () => {
    await executor.exec(
      `INSERT INTO exchange_listing_revision
       (listing_revision_id, listing_id, symbol, series, status, effective_from, effective_to, source_document_id,
        supersedes_listing_revision_id, parser_version, extraction_timestamp, extraction_locator, extraction_revision_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, NULL)`,
      [
        String(revision['listing_revision_id']),
        String(revision['listing_id']),
        String(revision['symbol']),
        seriesVal,
        status,
        start,
        end,
        String(revision['source_document_id']),
        String(revision['parser_version']),
        nowIso,
        String(revision['extraction_locator']),
      ],
    );
  });

  return String(revision['listing_revision_id']);
}

export async function appendEodPriceObservationImpl(
  executor: DuckDBQueryExecutor,
  observation: Record<string, unknown>,
): Promise<string> {
  const required = [
    'observation_id',
    'security_id',
    'listing_id',
    'exchange',
    'trade_date',
    'open_raw',
    'high_raw',
    'low_raw',
    'close_raw',
    'volume_raw',
    'turnover_raw',
    'source_document_id',
    'source_identifier',
    'checksum_sha256',
    'parser_version',
    'extraction_timestamp',
    'extraction_locator',
    'quality_status',
    'extraction_revision_id',
  ];
  const missing = required.filter((f) => !(f in observation));
  if (missing.length > 0) {
    throw new RepositoryIntegrityError(`EOD observation missing fields: ${missing.join(', ')}`);
  }
  const exchange = String(observation['exchange']);
  if (exchange !== 'NSE' && exchange !== 'BSE') {
    throw new RepositoryIntegrityError('EOD observation exchange must be NSE or BSE');
  }
  const extDt = ensureAwareTimestamp(
    observation['extraction_timestamp'] as string | Date,
    'EOD extraction_timestamp',
  );
  const qualityStatus = String(observation['quality_status']);
  if (
    !['observed', 'missing', 'invalid', 'conflicted', 'stale', 'not_applicable'].includes(
      qualityStatus,
    )
  ) {
    throw new RepositoryIntegrityError('unsupported EOD quality_status');
  }

  const listing = await executor.fetchone(
    'SELECT security_id, exchange FROM exchange_listing WHERE listing_id = ?',
    [String(observation['listing_id'])],
  );
  if (
    !listing ||
    String(listing[0]) !== String(observation['security_id']) ||
    String(listing[1]) !== exchange
  ) {
    throw new RepositoryIntegrityError('EOD security/listing/exchange mapping disagrees');
  }

  const source = await executor.fetchone(
    `SELECT provider, dataset, source_identifier, checksum_sha256,
            CAST(ingestion_timestamp AS VARCHAR)
     FROM source_document_revision WHERE source_document_id = ?`,
    [String(observation['source_document_id'])],
  );
  if (!source) {
    throw new RepositoryIntegrityError('EOD observation references an unknown source document');
  }
  if (
    String(source[2]) !== String(observation['source_identifier']) ||
    String(source[3]) !== String(observation['checksum_sha256'])
  ) {
    throw new RepositoryIntegrityError('EOD observation provenance differs from source document');
  }
  if (extDt.getTime() < parseDbTimestampEpochMs(source[4])) {
    throw new RepositoryIntegrityError('EOD extraction precedes source-document ingestion');
  }

  const proc = await executor.fetchone(
    `SELECT source_document_id, parser_version, status FROM source_document_processing_revision
     WHERE processing_revision_id = ?`,
    [String(observation['extraction_revision_id'])],
  );
  if (
    !proc ||
    String(proc[0]) !== String(observation['source_document_id']) ||
    String(proc[1]) !== String(observation['parser_version']) ||
    (String(proc[2]) !== 'started' && String(proc[2]) !== 'succeeded')
  ) {
    throw new RepositoryIntegrityError('EOD observation references an invalid extraction revision');
  }

  const dupObs = await executor.fetchone(
    'SELECT 1 FROM normalized_observation_registry WHERE observation_id = ?',
    [String(observation['observation_id'])],
  );
  if (dupObs) {
    throw new RepositoryIntegrityError('EOD observation ID already exists');
  }

  const parentId =
    observation['supersedes_observation_id'] !== undefined &&
    observation['supersedes_observation_id'] !== null
      ? String(observation['supersedes_observation_id'])
      : null;

  if (parentId) {
    const parent = await executor.fetchone(
      `SELECT p.security_id, p.listing_id, p.exchange, CAST(p.trade_date AS VARCHAR),
              p.source_document_id, d.provider, d.dataset
       FROM eod_price_observation_revision p
       JOIN source_document_revision d USING (source_document_id)
       WHERE p.observation_id = ?`,
      [parentId],
    );
    if (
      !parent ||
      String(parent[0]) !== String(observation['security_id']) ||
      String(parent[1]) !== String(observation['listing_id']) ||
      String(parent[2]) !== exchange ||
      String(parent[3]) !== String(observation['trade_date']) ||
      String(parent[5]) !== String(source[0]) ||
      String(parent[6]) !== String(source[1])
    ) {
      throw new RepositoryIntegrityError(
        'EOD revision must supersede the same provider/listing/session natural key',
      );
    }
    const hasSuccessor = await executor.fetchone(
      'SELECT 1 FROM eod_price_observation_revision WHERE supersedes_observation_id = ?',
      [parentId],
    );
    if (hasSuccessor) {
      throw new RepositoryIntegrityError('EOD observation revision already has a successor');
    }
  } else {
    const prior = await executor.fetchone(
      `SELECT 1 FROM eod_price_observation_revision p
       JOIN source_document_revision d USING (source_document_id)
       WHERE p.listing_id = ? AND p.trade_date = ? AND d.provider = ? AND d.dataset = ?
         AND NOT EXISTS (
           SELECT 1 FROM eod_price_observation_revision c
           WHERE c.supersedes_observation_id = p.observation_id
         )
       LIMIT 1`,
      [
        String(observation['listing_id']),
        String(observation['trade_date']),
        String(source[0]),
        String(source[1]),
      ],
    );
    if (prior) {
      throw new RepositoryIntegrityError(
        'a prior EOD source observation exists; append a linked revision',
      );
    }
  }

  const numericFields: ReadonlyArray<readonly [string, string]> = [
    ['open', 'open_raw'],
    ['high', 'high_raw'],
    ['low', 'low_raw'],
    ['close', 'close_raw'],
    ['volume', 'volume_raw'],
    ['turnover', 'turnover_raw'],
  ];
  for (const [label, key] of numericFields) {
    const rawVal = observation[key];
    if (rawVal !== null && rawVal !== undefined) {
      let dec: InstanceType<typeof HamsaDecimal>;
      try {
        dec = new HamsaDecimal(String(rawVal));
      } catch {
        throw new RepositoryIntegrityError(`invalid EOD ${label} value`);
      }
      if (!dec.isFinite()) {
        throw new RepositoryIntegrityError(`non-finite EOD ${label} value`);
      }
      if ((label === 'volume' || label === 'turnover') && dec.lt(0)) {
        throw new RepositoryIntegrityError(`negative EOD ${label} value`);
      }
    }
  }

  const highRaw = observation['high_raw'];
  const lowRaw = observation['low_raw'];
  if (
    highRaw !== null &&
    highRaw !== undefined &&
    lowRaw !== null &&
    lowRaw !== undefined &&
    new HamsaDecimal(String(highRaw)).lt(new HamsaDecimal(String(lowRaw)))
  ) {
    throw new RepositoryIntegrityError('EOD high is below low');
  }
  if (
    qualityStatus === 'observed' &&
    (observation['close_raw'] === null || observation['close_raw'] === undefined)
  ) {
    throw new RepositoryIntegrityError('observed EOD row requires close');
  }

  const toSqlDecimalParam = (val: unknown): SqlParamValue =>
    val === null || val === undefined ? null : new HamsaDecimal(String(val));

  await executor.transaction(async () => {
    await executor.exec(
      `INSERT INTO normalized_observation_registry
       (observation_id, observation_type, source_document_id, source_identifier, checksum_sha256,
        parser_version, extraction_timestamp, extraction_locator, extraction_revision_id)
       VALUES (?, 'eod_price', ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(observation['observation_id']),
        String(observation['source_document_id']),
        String(observation['source_identifier']),
        String(observation['checksum_sha256']),
        String(observation['parser_version']),
        extDt.toISOString(),
        String(observation['extraction_locator']),
        String(observation['extraction_revision_id']),
      ],
    );

    await executor.exec(
      `INSERT INTO eod_price_observation_revision
       (observation_id, observation_type, security_id, listing_id, exchange, trade_date,
        open_raw, high_raw, low_raw, close_raw, price_unit, volume_raw, volume_unit, turnover_raw, turnover_unit,
        source_document_id, source_identifier, checksum_sha256, parser_version, extraction_timestamp,
        extraction_locator, quality_status, quality_reason, supersedes_observation_id)
       VALUES (?, 'eod_price', ?, ?, ?, ?, ?, ?, ?, ?, 'INR_PER_SHARE', ?, 'SHARES', ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(observation['observation_id']),
        String(observation['security_id']),
        String(observation['listing_id']),
        exchange,
        String(observation['trade_date']),
        toSqlDecimalParam(observation['open_raw']),
        toSqlDecimalParam(observation['high_raw']),
        toSqlDecimalParam(observation['low_raw']),
        toSqlDecimalParam(observation['close_raw']),
        toSqlDecimalParam(observation['volume_raw']),
        toSqlDecimalParam(observation['turnover_raw']),
        String(observation['source_document_id']),
        String(observation['source_identifier']),
        String(observation['checksum_sha256']),
        String(observation['parser_version']),
        extDt.toISOString(),
        String(observation['extraction_locator']),
        qualityStatus,
        observation['quality_reason'] !== undefined && observation['quality_reason'] !== null
          ? String(observation['quality_reason'])
          : null,
        parentId,
      ],
    );
  });

  return String(observation['observation_id']);
}
