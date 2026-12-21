/**
 * HAMSA-Suite — Append-Only SQLite Dossier & Human Review Repository (`DossierReviewRepository`)
 * Direct TypeScript equivalent of `src/hamsa/dossiers/repository.py`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  FILTERS,
  ReviewStatus,
  assertTimezoneAwareTimestamp,
  isTimezoneAwareIsoString,
  type EvidenceReference,
} from '@hamsa/domain';
import { resolveDefaultSqlPath } from './duckdb-repo-types.js';
import type { DuckDBRepository } from './duckdb-repository.js';
import { HamsaSqliteClient } from './sqlite-client.js';

function assertIsoDate(value: string, label = 'date'): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`Invalid ${label} format (expected YYYY-MM-DD): ${value}`);
  }
  const dt = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== value) {
    throw new Error(`Invalid calendar ${label}: ${value}`);
  }
  return value;
}

function normalizeUtcIso(value?: string | Date | null): string {
  if (value === undefined || value === null) {
    return new Date().toISOString();
  }
  const dt = assertTimezoneAwareTimestamp(value, 'recorded_at');
  return dt.toISOString();
}

function toEpochMs(isoText: unknown): number {
  const s = String(isoText ?? '').trim().replace(' ', 'T');
  const fixed = s.replace(/([+-]\d{2})$/, '$1:00');
  return new Date(fixed).getTime();
}

export interface DossierReviewRepositoryOptions {
  readonly schemaPath?: string;
  readonly analyticsRepository?: DuckDBRepository | null;
  readonly readOnly?: boolean;
}

export class DossierReviewRepository {
  public static readonly ENGINE_EVIDENCE_KEYS: readonly string[] = Object.freeze([
    'commissioning',
    'demand',
    'customer_evidence',
    'documented_expansion',
    'forced_selling',
    'absorption_capacity',
  ]);

  public static openReadOnly(
    databasePath: string,
    options: Omit<DossierReviewRepositoryOptions, 'readOnly'> = {},
  ): DossierReviewRepository {
    return new DossierReviewRepository(databasePath, { ...options, readOnly: true });
  }

  public readonly path: string;
  public readonly schemaPath: string;
  public readonly readOnly: boolean;
  public analyticsRepository: DuckDBRepository | null;
  public readonly client: HamsaSqliteClient;

  constructor(databasePath: string, options: DossierReviewRepositoryOptions = {}) {
    this.path = databasePath;
    this.schemaPath = options.schemaPath
      ? path.resolve(options.schemaPath)
      : resolveDefaultSqlPath(path.join('schemas', 'sqlite_schema.sql'));
    this.readOnly = options.readOnly ?? false;
    this.analyticsRepository = options.analyticsRepository ?? null;
    this.client = new HamsaSqliteClient({
      dbPath: this.path,
      readOnly: this.readOnly,
    });
    this.client.connect();
    if (!this.readOnly) {
      const schemaSql = fs.readFileSync(this.schemaPath, 'utf-8');
      this.client.exec(schemaSql);
    }
  }

  private async requireEntity(entityId: string): Promise<void> {
    if (!this.analyticsRepository) {
      throw new Error('issuer entity is not registered in the analytical database');
    }
    const row = await this.analyticsRepository.fetchone(
      'SELECT 1 FROM issuer_entity WHERE entity_id = ?',
      [entityId],
    );
    if (!row) {
      throw new Error('issuer entity is not registered in the analytical database');
    }
  }

  public currentReviews(entityId: string): Record<string, Record<string, unknown>> {
    const rows = this.client.queryAll<Record<string, unknown>>(
      `SELECT r.* FROM filter_review r
       WHERE r.entity_id = ? AND NOT EXISTS (
         SELECT 1 FROM filter_review n WHERE n.supersedes_review_id = r.review_id
       )
       ORDER BY r.reviewed_at, r.review_id`,
      entityId,
    );
    const byFilter = new Map<string, Array<Record<string, unknown>>>();
    for (const row of rows) {
      const fk = String(row['filter_key']);
      const list = byFilter.get(fk) ?? [];
      list.push(row);
      byFilter.set(fk, list);
    }
    for (const items of byFilter.values()) {
      if (items.length > 1) {
        throw new Error(
          'review history contains branching current records; manual repair required',
        );
      }
    }
    const out: Record<string, Record<string, unknown>> = {};
    for (const [k, items] of byFilter.entries()) {
      out[k] = items[0]!;
    }
    return out;
  }

  public history(entityId: string, filterKey?: string | null): Array<Record<string, unknown>> {
    if (filterKey) {
      return this.client.queryAll<Record<string, unknown>>(
        'SELECT * FROM filter_review WHERE entity_id = ? AND filter_key = ? ORDER BY reviewed_at, review_id',
        entityId,
        filterKey,
      );
    }
    return this.client.queryAll<Record<string, unknown>>(
      'SELECT * FROM filter_review WHERE entity_id = ? ORDER BY reviewed_at, review_id',
      entityId,
    );
  }

  public async appendReview(params: {
    entityId: string;
    filterKey: string;
    status: string;
    reviewer: string;
    rationale: string;
    evidence?: Iterable<EvidenceReference>;
  }): Promise<string> {
    const allowedKeys = new Set<string>(FILTERS.map((f) => f.key));
    if (!allowedKeys.has(params.filterKey)) {
      throw new Error('unknown Hamsa 11 filter key');
    }
    const allowedStatuses = new Set<string>([
      ReviewStatus.PASS,
      ReviewStatus.UNPROVEN,
      ReviewStatus.FAIL,
    ]);
    if (!allowedStatuses.has(params.status)) {
      throw new Error('status must be Pass, Unproven, or Fail');
    }
    if (!params.reviewer.trim() || !params.rationale.trim()) {
      throw new Error('reviewer and rationale are required');
    }
    await this.requireEntity(params.entityId);

    const reviewedAtIso = new Date().toISOString();
    const evidenceList = Array.from(params.evidence ?? []);
    if (
      (params.status === ReviewStatus.PASS || params.status === ReviewStatus.FAIL) &&
      evidenceList.length === 0
    ) {
      throw new Error(
        'Pass and Fail assessments require at least one verified source citation',
      );
    }

    for (const item of evidenceList) {
      if (!item.sourceDocumentId || !item.sourceIdentifier || !item.locator || !item.note) {
        throw new Error('evidence requires source, source identifier, locator, and note');
      }
      if (item.checksumSha256.length !== 64) {
        throw new Error('evidence source checksum must be SHA-256');
      }
      if (!this.analyticsRepository) {
        throw new Error('cannot validate evidence without the analytical repository');
      }
      const source = await this.analyticsRepository.fetchone(
        'SELECT source_identifier, checksum_sha256 FROM source_document_revision WHERE source_document_id = ?',
        [item.sourceDocumentId],
      );
      if (
        !source ||
        String(source[0]) !== item.sourceIdentifier ||
        String(source[1]) !== item.checksumSha256
      ) {
        throw new Error('evidence does not match the referenced analytical source document');
      }
    }

    const current = this.currentReviews(params.entityId)[params.filterKey];
    const reviewId = `review-${crypto.randomUUID().replace(/-/g, '')}`;

    try {
      this.client.transaction(() => {
        this.client.run(
          `INSERT INTO filter_review
           (review_id, entity_id, filter_key, status, reviewer, reviewed_at, rationale, supersedes_review_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          reviewId,
          params.entityId,
          params.filterKey,
          params.status,
          params.reviewer.trim(),
          reviewedAtIso,
          params.rationale.trim(),
          current ? String(current['review_id']) : null,
        );
        for (const item of evidenceList) {
          this.client.run(
            `INSERT INTO filter_review_evidence
             (review_id, source_document_id, source_identifier, checksum_sha256, locator, note)
             VALUES (?, ?, ?, ?, ?, ?)`,
            reviewId,
            item.sourceDocumentId,
            item.sourceIdentifier,
            item.checksumSha256,
            item.locator,
            item.note,
          );
        }
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(`review append failed: ${msg}`);
    }
    return reviewId;
  }

  public evidenceFor(reviewId: string): Array<Record<string, unknown>> {
    return this.client.queryAll<Record<string, unknown>>(
      'SELECT * FROM filter_review_evidence WHERE review_id = ? ORDER BY source_document_id, locator',
      reviewId,
    );
  }

  private latestLeaf(
    table: 'research_watchlist_revision' | 'company_research_note_revision',
    idColumn: string,
    supersedesColumn: string,
    entityId: string,
  ): Record<string, unknown> | null {
    const rows = this.client.queryAll<Record<string, unknown>>(
      `SELECT * FROM ${table} r WHERE entity_id = ? AND NOT EXISTS (
         SELECT 1 FROM ${table} n WHERE n.${supersedesColumn} = r.${idColumn}
       )
       ORDER BY recorded_at DESC, ${idColumn} DESC`,
      entityId,
    );
    if (rows.length > 1) {
      throw new Error(`${table} has multiple current leaves; manual review required`);
    }
    return rows[0] ?? null;
  }

  public async appendWatchlistEvent(params: {
    entityId: string;
    status: string;
    reviewer: string;
    rationale: string;
    recordedAt?: string | Date | null;
  }): Promise<string> {
    const allowed = new Set(['watch', 'research_priority', 'cooling', 'rejected']);
    if (!allowed.has(params.status) || !params.reviewer.trim() || !params.rationale.trim()) {
      throw new Error('watchlist event needs a valid status, reviewer, and rationale');
    }
    await this.requireEntity(params.entityId);
    const recordedAtIso = normalizeUtcIso(params.recordedAt);
    const current = this.latestLeaf(
      'research_watchlist_revision',
      'revision_id',
      'supersedes_revision_id',
      params.entityId,
    );
    const revisionId = `watch-${crypto.randomUUID().replace(/-/g, '')}`;

    this.client.transaction(() => {
      this.client.run(
        `INSERT INTO research_watchlist_revision
         (revision_id, entity_id, status, reviewer, recorded_at, rationale, supersedes_revision_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        revisionId,
        params.entityId,
        params.status,
        params.reviewer.trim(),
        recordedAtIso,
        params.rationale.trim(),
        current ? String(current['revision_id']) : null,
      );
    });
    return revisionId;
  }

  public async appendCompanyResearchNote(params: {
    entityId: string;
    businessThesis: string;
    thesisKillers: string;
    reviewer: string;
    nextReviewDate?: string | null;
    evidence?: Iterable<EvidenceReference>;
    recordedAt?: string | Date | null;
  }): Promise<string> {
    if (
      !params.reviewer.trim() ||
      !params.businessThesis.trim() ||
      !params.thesisKillers.trim()
    ) {
      throw new Error('research note requires thesis, thesis killers, and reviewer');
    }
    await this.requireEntity(params.entityId);
    if (params.nextReviewDate) {
      assertIsoDate(params.nextReviewDate, 'next_review_date');
    }
    const recordedAtIso = normalizeUtcIso(params.recordedAt);
    const evidenceList = Array.from(params.evidence ?? []);
    if (evidenceList.length === 0) {
      throw new Error(
        'business thesis and thesis killers must retain at least one source citation',
      );
    }

    for (const item of evidenceList) {
      if (!this.analyticsRepository) {
        throw new Error('cannot validate evidence without the analytical repository');
      }
      const source = await this.analyticsRepository.fetchone(
        'SELECT source_identifier, checksum_sha256 FROM source_document_revision WHERE source_document_id = ?',
        [item.sourceDocumentId],
      );
      if (
        !source ||
        String(source[0]) !== item.sourceIdentifier ||
        String(source[1]) !== item.checksumSha256 ||
        !item.locator.trim() ||
        !item.note.trim()
      ) {
        throw new Error('research note evidence does not match a source document');
      }
    }

    const current = this.latestLeaf(
      'company_research_note_revision',
      'note_revision_id',
      'supersedes_note_revision_id',
      params.entityId,
    );
    const noteId = `note-${crypto.randomUUID().replace(/-/g, '')}`;

    this.client.transaction(() => {
      this.client.run(
        `INSERT INTO company_research_note_revision
         (note_revision_id, entity_id, business_thesis, thesis_killers, next_review_date, reviewer,
          recorded_at, supersedes_note_revision_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        noteId,
        params.entityId,
        params.businessThesis.trim(),
        params.thesisKillers.trim(),
        params.nextReviewDate ?? null,
        params.reviewer.trim(),
        recordedAtIso,
        current ? String(current['note_revision_id']) : null,
      );
      for (const item of evidenceList) {
        this.client.run(
          `INSERT INTO company_research_note_evidence
           (note_revision_id, source_document_id, source_identifier, checksum_sha256, locator, note)
           VALUES (?, ?, ?, ?, ?, ?)`,
          noteId,
          item.sourceDocumentId,
          item.sourceIdentifier,
          item.checksumSha256,
          item.locator,
          item.note,
        );
      }
    });
    return noteId;
  }

  public watchlist(): Array<Record<string, unknown>> {
    return this.client.queryAll<Record<string, unknown>>(
      `SELECT r.* FROM research_watchlist_revision r WHERE NOT EXISTS (
         SELECT 1 FROM research_watchlist_revision n WHERE n.supersedes_revision_id = r.revision_id
       )
       ORDER BY r.recorded_at DESC, r.revision_id`,
    );
  }

  public latestCompanyNote(entityId: string): Record<string, unknown> | null {
    return this.latestLeaf(
      'company_research_note_revision',
      'note_revision_id',
      'supersedes_note_revision_id',
      entityId,
    );
  }

  public latestCompanyResearchNote(entityId: string): Record<string, unknown> | null {
    return this.latestCompanyNote(entityId);
  }

  public researchNoteEvidence(noteRevisionId: string): Array<Record<string, unknown>> {
    return this.client.queryAll<Record<string, unknown>>(
      'SELECT * FROM company_research_note_evidence WHERE note_revision_id = ? ORDER BY source_document_id, locator',
      noteRevisionId,
    );
  }

  public companyResearchNoteEvidence(noteRevisionId: string): Array<Record<string, unknown>> {
    return this.researchNoteEvidence(noteRevisionId);
  }

  public async appendBusinessClassificationReview(params: {
    entityId: string;
    businessClass: string;
    validFrom: string;
    validTo?: string | null;
    reviewer: string;
    rationale: string;
    sourceDocumentId: string;
    locator: string;
    reviewStatus?: string;
    reviewedAt?: string | Date | null;
  }): Promise<string> {
    const reviewStatus = params.reviewStatus ?? 'approved';
    if (
      (params.businessClass !== 'financial' && params.businessClass !== 'industrial') ||
      (reviewStatus !== 'approved' && reviewStatus !== 'rejected')
    ) {
      throw new Error(
        'business class must be financial/industrial and status approved/rejected',
      );
    }
    await this.requireEntity(params.entityId);
    const start = assertIsoDate(params.validFrom, 'valid_from');
    const end = params.validTo ? assertIsoDate(params.validTo, 'valid_to') : null;
    if (end !== null && end < start) {
      throw new Error('business-class applicability interval is invalid');
    }
    if (!params.reviewer.trim() || !params.rationale.trim() || !params.locator.trim()) {
      throw new Error('classification review requires reviewer, rationale, and source locator');
    }
    if (!this.analyticsRepository) {
      throw new Error('cannot approve a classification without analytical source validation');
    }
    const source = await this.analyticsRepository.fetchone(
      'SELECT source_identifier, checksum_sha256 FROM source_document_revision WHERE source_document_id = ?',
      [params.sourceDocumentId],
    );
    if (!source) {
      throw new Error('classification evidence source is not registered');
    }

    const decisionIso = normalizeUtcIso(params.reviewedAt);
    const currentRows = this.client.queryAll<Record<string, unknown>>(
      `SELECT r.* FROM issuer_business_classification_review_revision r
       WHERE r.entity_id = ? AND NOT EXISTS (
         SELECT 1 FROM issuer_business_classification_review_revision n
         WHERE n.supersedes_review_revision_id = r.review_revision_id
       )
       ORDER BY r.recorded_at, r.review_revision_id`,
      params.entityId,
    );

    let parent: Record<string, unknown> | null = null;
    for (const row of currentRows) {
      const otherStart = String(row['valid_from']);
      const otherEnd = row['valid_to'] !== null ? String(row['valid_to']) : null;
      if (start === otherStart && end === otherEnd) {
        if (String(row['review_status']) === 'approved' || parent === null) {
          parent = row;
        }
        continue;
      }
      if (String(row['review_status']) !== 'approved') {
        continue;
      }
      if (start <= (otherEnd ?? '9999-12-31') && otherStart <= (end ?? '9999-12-31')) {
        throw new Error(
          'approved issuer business-class intervals overlap; resolve with an evidence-backed interval review',
        );
      }
    }

    const revisionId = `business-class-${crypto.randomUUID().replace(/-/g, '')}`;
    const nowIso = params.reviewedAt ? decisionIso : new Date().toISOString();

    this.client.transaction(() => {
      this.client.run(
        `INSERT INTO issuer_business_classification_review_revision
         (review_revision_id, entity_id, business_class, valid_from, valid_to, review_status, reviewer,
          reviewed_at, recorded_at, rationale, evidence_source_document_id, evidence_source_identifier,
          evidence_checksum_sha256, evidence_locator, supersedes_review_revision_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        revisionId,
        params.entityId,
        params.businessClass,
        start,
        end,
        reviewStatus,
        params.reviewer.trim(),
        decisionIso,
        nowIso,
        params.rationale.trim(),
        params.sourceDocumentId,
        String(source[0]),
        String(source[1]),
        params.locator.trim(),
        parent ? String(parent['review_revision_id']) : null,
      );
    });
    return revisionId;
  }

  /**
   * Determine point-in-time issuer business classification:
   * 1. Fetch ALL reviews for `entity_id` covering `sessionDate` across all statuses (`approved` and `rejected`).
   * 2. Filter by `recorded_at <= cutoff` (so future supersessions do not leak into historical screens).
   * 3. Determine supersession relationships across ALL statuses (so a `rejected` review properly
   *    supersedes an earlier `approved` review).
   * 4. Filter unsuperseded leaves to `review_status === 'approved'` and `reviewed_at <= cutoff`.
   * 5. Verify source document availability at `cutoff`.
   * Reference: `src/hamsa/dossiers/repository.py:270-288`
   */
  public async businessClassAsOf(params: {
    entityId: string;
    sessionDate: string;
    cutoff: string | Date;
    exchange: string;
    availabilityMode: string;
    calendarVersion: string;
  }): Promise<string> {
    if (!this.analyticsRepository) {
      return 'unclassified';
    }
    if (typeof params.cutoff === 'string' && !isTimezoneAwareIsoString(params.cutoff)) {
      return 'unclassified';
    }
    const cutoffDt = assertTimezoneAwareTimestamp(params.cutoff, 'cutoff');
    const cutoffMs = cutoffDt.getTime();

    const allRows = this.client.queryAll<Record<string, unknown>>(
      `SELECT r.* FROM issuer_business_classification_review_revision r
       WHERE r.entity_id = ?`,
      params.entityId,
    );

    const recordedByCutoff = allRows.filter((r) => toEpochMs(r['recorded_at']) <= cutoffMs);
    const supersededIds = new Set<string>();
    for (const r of recordedByCutoff) {
      if (r['supersedes_review_revision_id']) {
        supersededIds.add(String(r['supersedes_review_revision_id']));
      }
    }

    const approvedLeaves = recordedByCutoff.filter((r) => {
      if (supersededIds.has(String(r['review_revision_id']))) {
        return false;
      }
      if (String(r['review_status']) !== 'approved') {
        return false;
      }
      if (toEpochMs(r['reviewed_at']) > cutoffMs) {
        return false;
      }
      const validFrom = String(r['valid_from']);
      const validTo = r['valid_to'] !== null ? String(r['valid_to']) : null;
      return (
        validFrom <= params.sessionDate &&
        (validTo === null || validTo >= params.sessionDate)
      );
    });

    const eligible: string[] = [];
    for (const row of approvedLeaves) {
      const avail = await this.analyticsRepository.sourceAvailable(
        String(row['evidence_source_document_id']),
        {
          exchange: params.exchange,
          screenDate: params.sessionDate,
          cutoff: cutoffDt,
          availabilityMode: params.availabilityMode,
          calendarVersion: params.calendarVersion,
        },
      );
      if (avail) {
        eligible.push(String(row['business_class']));
      }
    }
    return eligible.length === 1 ? eligible[0]! : 'unclassified';
  }

  public async appendEngineEvidenceReview(params: {
    entityId: string;
    evidenceKey: string;
    reviewStatus: string;
    validFrom: string;
    validTo?: string | null;
    reviewer: string;
    rationale: string;
    sourceDocumentId?: string | null;
    locator?: string | null;
    reviewedAt?: string | Date | null;
  }): Promise<string> {
    if (!DossierReviewRepository.ENGINE_EVIDENCE_KEYS.includes(params.evidenceKey)) {
      throw new Error(`unsupported engine evidence key: ${params.evidenceKey}`);
    }
    if (!['approved', 'rejected', 'unproven'].includes(params.reviewStatus)) {
      throw new Error('engine evidence review_status must be approved, rejected, or unproven');
    }
    await this.requireEntity(params.entityId);
    const start = assertIsoDate(params.validFrom, 'valid_from');
    const end = params.validTo ? assertIsoDate(params.validTo, 'valid_to') : null;
    if (end !== null && end < start) {
      throw new Error('engine evidence applicability interval is invalid');
    }
    if (!params.reviewer.trim() || !params.rationale.trim()) {
      throw new Error('engine evidence review requires reviewer and rationale');
    }

    let sourceDocId: string | null = params.sourceDocumentId ?? null;
    let sourceIdentifier: string | null = null;
    let sourceChecksum: string | null = null;
    let cleanLocator: string | null = null;

    if (params.reviewStatus === 'approved' || params.reviewStatus === 'rejected') {
      if (!sourceDocId || !params.locator || !params.locator.trim()) {
        throw new Error(
          'approved/rejected engine evidence review requires source_document_id and locator',
        );
      }
      if (!this.analyticsRepository) {
        throw new Error('cannot validate engine evidence source without analytical repository');
      }
      const source = await this.analyticsRepository.fetchone(
        'SELECT source_identifier, checksum_sha256 FROM source_document_revision WHERE source_document_id = ?',
        [sourceDocId],
      );
      if (!source) {
        throw new Error('engine evidence source document is not registered');
      }
      sourceIdentifier = String(source[0]);
      sourceChecksum = String(source[1]);
      cleanLocator = params.locator.trim();
    } else if (sourceDocId) {
      if (!this.analyticsRepository) {
        throw new Error('cannot validate engine evidence source without analytical repository');
      }
      const source = await this.analyticsRepository.fetchone(
        'SELECT source_identifier, checksum_sha256 FROM source_document_revision WHERE source_document_id = ?',
        [sourceDocId],
      );
      if (!source) {
        throw new Error('engine evidence source document is not registered');
      }
      sourceIdentifier = String(source[0]);
      sourceChecksum = String(source[1]);
      cleanLocator = (params.locator ?? '').trim() || null;
    } else {
      sourceDocId = null;
    }

    const currentRows = this.client.queryAll<Record<string, unknown>>(
      `SELECT r.* FROM engine_evidence_review_revision r
       WHERE r.entity_id = ? AND r.evidence_key = ?
         AND NOT EXISTS (
           SELECT 1 FROM engine_evidence_review_revision n
           WHERE n.supersedes_review_revision_id = r.review_revision_id
         )
       ORDER BY r.recorded_at, r.review_revision_id`,
      params.entityId,
      params.evidenceKey,
    );

    let parent: Record<string, unknown> | null = null;
    for (const row of currentRows) {
      const otherStart = String(row['valid_from']);
      const otherEnd = row['valid_to'] !== null ? String(row['valid_to']) : null;
      if (start <= (otherEnd ?? '9999-12-31') && otherStart <= (end ?? '9999-12-31')) {
        if (start === otherStart && end === otherEnd) {
          parent = row;
        } else if (
          String(row['review_status']) !== 'unproven' &&
          params.reviewStatus !== 'unproven'
        ) {
          throw new Error(
            'engine evidence intervals overlap for the same key; supersede the exact interval or separate ranges',
          );
        }
      }
    }

    const revisionId = `engev-${crypto.randomUUID().replace(/-/g, '')}`;
    const nowIso = normalizeUtcIso(params.reviewedAt);

    this.client.transaction(() => {
      this.client.run(
        `INSERT INTO engine_evidence_review_revision
         (review_revision_id, entity_id, evidence_key, review_status, valid_from, valid_to,
          reviewer, reviewed_at, recorded_at, rationale, evidence_source_document_id,
          evidence_source_identifier, evidence_checksum_sha256, evidence_locator,
          supersedes_review_revision_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        revisionId,
        params.entityId,
        params.evidenceKey,
        params.reviewStatus,
        start,
        end,
        params.reviewer.trim(),
        nowIso,
        nowIso,
        params.rationale.trim(),
        sourceDocId,
        sourceIdentifier,
        sourceChecksum,
        cleanLocator,
        parent ? String(parent['review_revision_id']) : null,
      );
    });
    return revisionId;
  }

  public currentEngineEvidenceReviews(entityId: string): Array<Record<string, unknown>> {
    return this.client.queryAll<Record<string, unknown>>(
      `SELECT r.* FROM engine_evidence_review_revision r
       WHERE r.entity_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM engine_evidence_review_revision n
           WHERE n.supersedes_review_revision_id = r.review_revision_id
         )
       ORDER BY r.evidence_key, r.valid_from, r.recorded_at`,
      entityId,
    );
  }

  public async engineEvidenceAsOf(params: {
    entityId: string;
    sessionDate: string;
    cutoff: string | Date;
    exchange: string;
    availabilityMode: string;
    calendarVersion: string;
  }): Promise<readonly [Record<string, boolean | null>, Record<string, readonly string[]>]> {
    if (!this.analyticsRepository) {
      return [{}, {}];
    }
    if (typeof params.cutoff === 'string' && !isTimezoneAwareIsoString(params.cutoff)) {
      return [{}, {}];
    }
    const cutoffDt = assertTimezoneAwareTimestamp(params.cutoff, 'cutoff');
    const cutoffMs = cutoffDt.getTime();

    const allRows = this.client.queryAll<Record<string, unknown>>(
      `SELECT r.* FROM engine_evidence_review_revision r
       WHERE r.entity_id = ?
       ORDER BY r.evidence_key, r.recorded_at, r.review_revision_id`,
      params.entityId,
    );

    const recordedByCutoff = allRows.filter((r) => toEpochMs(r['recorded_at']) <= cutoffMs);
    const supersededIds = new Set<string>();
    for (const r of recordedByCutoff) {
      if (r['supersedes_review_revision_id']) {
        supersededIds.add(String(r['supersedes_review_revision_id']));
      }
    }
    const leaves = recordedByCutoff.filter((r) => {
      if (supersededIds.has(String(r['review_revision_id']))) {
        return false;
      }
      if (toEpochMs(r['reviewed_at']) > cutoffMs) {
        return false;
      }
      const validFrom = String(r['valid_from']);
      const validTo = r['valid_to'] !== null ? String(r['valid_to']) : null;
      return (
        validFrom <= params.sessionDate &&
        (validTo === null || validTo >= params.sessionDate)
      );
    });

    const byKey = new Map<string, Array<Record<string, unknown>>>();
    for (const row of leaves) {
      const docId =
        row['evidence_source_document_id'] !== null &&
        row['evidence_source_document_id'] !== undefined
          ? String(row['evidence_source_document_id'])
          : null;
      if (docId) {
        const avail = await this.analyticsRepository.sourceAvailable(docId, {
          exchange: params.exchange,
          screenDate: params.sessionDate,
          cutoff: cutoffDt,
          availabilityMode: params.availabilityMode,
          calendarVersion: params.calendarVersion,
        });
        if (!avail) {
          continue;
        }
      }
      const key = String(row['evidence_key']);
      const list = byKey.get(key) ?? [];
      list.push(row);
      byKey.set(key, list);
    }

    const evidenceMap: Record<string, boolean | null> = {};
    const sourcesMap: Record<string, readonly string[]> = {};
    for (const [key, candidates] of byKey.entries()) {
      if (candidates.length !== 1) {
        evidenceMap[key] = null;
        continue;
      }
      const row = candidates[0]!;
      const docId =
        row['evidence_source_document_id'] !== null &&
        row['evidence_source_document_id'] !== undefined
          ? String(row['evidence_source_document_id'])
          : null;
      if (String(row['review_status']) === 'approved' && docId) {
        evidenceMap[key] = true;
        sourcesMap[key] = [docId];
      } else if (String(row['review_status']) === 'rejected' && docId) {
        evidenceMap[key] = false;
        sourcesMap[key] = [docId];
      } else {
        evidenceMap[key] = null;
      }
    }
    return [evidenceMap, sourcesMap] as const;
  }

  public getAppSetting(key: string): string | null {
    const row = this.client.queryGet<{ value: string }>(
      'SELECT value FROM app_setting WHERE key = ?',
      key,
    );
    return row ? row.value : null;
  }

  public setAppSetting(key: string, value: string): void {
    const nowIso = new Date().toISOString();
    this.client.run(
      `INSERT INTO app_setting (key, value, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      key,
      value,
      nowIso,
    );
  }

  public close(): void {
    this.client.close();
  }
}
