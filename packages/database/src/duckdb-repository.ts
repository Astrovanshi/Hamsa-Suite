/**
 * HAMSA-Suite — Complete DuckDB Analytical Repository (`DuckDBRepository`)
 * Direct TypeScript equivalent of `src/hamsa/storage/duckdb_repository.py`.
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FinancialObservationRevision, HamsaDecimal } from '@hamsa/domain';
import { RepositoryIntegrityError } from '@hamsa/shared';
import { HamsaDuckDBClient, type SqlParamValue } from './duckdb-client.js';
import {
  computeSecurityAdmissionChecklist,
  computeUniverseDisposition,
  isSourceAvailableAtCutoff,
  isSourceAvailableForChecklist,
  queryCorporateActionEventsAsOf,
  queryDeliveryObservationsAsOf,
  queryEodObservationsAsOf,
  queryFinancialObservationsAsOf,
  type SourceAvailabilityOptions,
} from './duckdb-repo-pit.js';
import {
  BASELINE_SCHEMA_CHECKSUM,
  CURRENT_SCHEMA_FILE_CHECKSUM,
  MIGRATION_IDS,
  RECONCILIATION_COMPARATORS,
  SCHEMA_NAME,
  SCHEMA_VERSION,
  VERSION_TO_MIGRATION,
  computeEodReconciliationStreamId,
  resolveDefaultSqlPath,
  type DuckDBQueryExecutor,
} from './duckdb-repo-types.js';
import {
  appendEodPriceObservationImpl,
  appendExchangeListingRevisionImpl,
  appendFinancialObservationImpl,
  appendSecurityIdentifierReviewImpl,
  appendSecurityIdentityCandidateImpl,
} from './duckdb-repo-writes-core.js';
import {
  appendEodObservationReconciliationImpl,
  appendExchangeListingRevisionReviewImpl,
  appendListingClassificationReviewRevisionImpl,
  appendListingClassificationSnapshotImpl,
  appendScreenRunImpl,
  appendUnitConversionRuleImpl,
  replaceEligibleUniverseImpl,
  replaceShareholdingPatternRevisionsImpl,
  replaceStructuralUnlockLedgerImpl,
  replaceTaxonomyDefinitionsAndMappingsImpl,
} from './duckdb-repo-writes-reviews.js';
import {
  registerLocalCrosscheckFile,
  registerLocalExchangeSource,
  type RegisterLocalCrosscheckFileOptions,
  type RegisterLocalExchangeSourceOptions,
  type RegisteredSource,
} from './source-registry.js';

export interface DuckDBRepositoryOptions {
  readonly schemaPath?: string;
  readonly readOnly?: boolean;
  readonly maxMemory?: string;
  readonly threads?: number;
}

interface ActiveTxContext {
  depth: number;
  rollbackOnly: boolean;
}

export class DuckDBRepository implements DuckDBQueryExecutor {
  public static readonly SCHEMA_NAME = SCHEMA_NAME;
  public static readonly SCHEMA_VERSION = SCHEMA_VERSION;
  public static readonly BASELINE_MIGRATION = MIGRATION_IDS.BASELINE;
  public static readonly V2_MIGRATION = MIGRATION_IDS.V2;
  public static readonly V3_MIGRATION = MIGRATION_IDS.V3;
  public static readonly V4_MIGRATION = MIGRATION_IDS.V4;
  public static readonly V5_MIGRATION = MIGRATION_IDS.V5;
  public static readonly V6_MIGRATION = MIGRATION_IDS.V6;
  public static readonly V7_MIGRATION = MIGRATION_IDS.V7;
  public static readonly V8_MIGRATION = MIGRATION_IDS.V8;
  public static readonly V9_MIGRATION = MIGRATION_IDS.V9;
  public static readonly V10_MIGRATION = MIGRATION_IDS.V10;
  public static readonly V11_MIGRATION = MIGRATION_IDS.V11;
  public static readonly V12_MIGRATION = MIGRATION_IDS.V12;
  public static readonly CURRENT_MIGRATION = MIGRATION_IDS.V13;
  public static readonly BASELINE_SCHEMA_CHECKSUM = BASELINE_SCHEMA_CHECKSUM;
  public static readonly CURRENT_SCHEMA_FILE_CHECKSUM = CURRENT_SCHEMA_FILE_CHECKSUM;
  public static readonly RECONCILIATION_COMPARATORS = RECONCILIATION_COMPARATORS;

  public static eodReconciliationStreamId(
    exchange: string,
    listingId: string,
    tradeDateIso: string,
  ): string {
    return computeEodReconciliationStreamId(exchange, listingId, tradeDateIso);
  }

  public static async create(
    databasePath = ':memory:',
    options: DuckDBRepositoryOptions = {},
  ): Promise<DuckDBRepository> {
    const repo = new DuckDBRepository(databasePath, options);
    await repo.initialize();
    return repo;
  }

  public static async openReadOnly(
    databasePath: string,
    options: Omit<DuckDBRepositoryOptions, 'readOnly'> = {},
  ): Promise<DuckDBRepository> {
    return DuckDBRepository.create(databasePath, { ...options, readOnly: true });
  }

  public readonly databasePath: string;
  public readonly schemaPath: string;
  public readonly readOnly: boolean;
  private readonly client: HamsaDuckDBClient;
  private initialized = false;
  private uowTxActive = false;
  private uowRollbackOnly = false;
  private txMutexChain: Promise<void> = Promise.resolve();
  private readonly txContext = new AsyncLocalStorage<ActiveTxContext>();

  constructor(databasePath = ':memory:', options: DuckDBRepositoryOptions = {}) {
    this.databasePath = databasePath;
    this.schemaPath = options.schemaPath
      ? path.resolve(options.schemaPath)
      : resolveDefaultSqlPath(path.join('schemas', 'duckdb_schema.sql'));
    this.readOnly = options.readOnly ?? false;
    this.client = new HamsaDuckDBClient({
      dbPath: this.databasePath,
      readOnly: this.readOnly,
      maxMemory: options.maxMemory,
      threads: options.threads,
    });
  }

  private resolveMigrationsDir(): string {
    const schemaDir = path.dirname(this.schemaPath);
    const siblingMigs = path.join(schemaDir, 'migrations');
    if (fs.existsSync(siblingMigs)) {
      return siblingMigs;
    }
    return path.resolve(schemaDir, '../migrations');
  }

  public inTransaction(): boolean {
    return this.uowTxActive || this.txContext.getStore() !== undefined;
  }

  public async beginUowTransaction(): Promise<void> {
    await this.initialize();
    if (this.inTransaction()) {
      throw new RepositoryIntegrityError('DuckDBRepository already has an active transaction.');
    }
    await this.client.exec('BEGIN TRANSACTION');
    this.uowTxActive = true;
    this.uowRollbackOnly = false;
  }

  public async commitUowTransaction(): Promise<void> {
    if (!this.uowTxActive) {
      throw new RepositoryIntegrityError('No active UoW DuckDB transaction to commit.');
    }
    try {
      if (this.uowRollbackOnly) {
        await this.client.exec('ROLLBACK');
        throw new RepositoryIntegrityError(
          'UoW DuckDB transaction is rollback-only after a nested write failure.',
        );
      }
      await this.client.exec('COMMIT');
    } finally {
      this.uowTxActive = false;
      this.uowRollbackOnly = false;
    }
  }

  public async rollbackUowTransaction(): Promise<void> {
    if (!this.uowTxActive) {
      return;
    }
    try {
      await this.client.exec('ROLLBACK');
    } catch {
      // Ignore if already rolled back
    } finally {
      this.uowTxActive = false;
      this.uowRollbackOnly = false;
    }
  }

  public async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }
    await this.client.connect();
    if (this.readOnly) {
      this.initialized = true;
      return;
    }

    try {
      const schemaBytes = fs.readFileSync(this.schemaPath);
      await this.client.exec(schemaBytes.toString('utf-8'));

      const meta = await this.client.fetchone(
        'SELECT current_version, current_migration FROM schema_metadata WHERE schema_name = ?',
        [SCHEMA_NAME],
      );
      if (!meta) {
        throw new RepositoryIntegrityError(
          'schema metadata row is missing after schema initialization',
        );
      }

      let version = Number(meta[0]);
      let migration = String(meta[1]);
      const expectedMigration = VERSION_TO_MIGRATION[version];
      if (!expectedMigration || migration !== expectedMigration) {
        throw new RepositoryIntegrityError(
          `unsupported schema metadata: version=${version}, migration=${migration}`,
        );
      }

      const existingBaseline = await this.client.fetchone(
        'SELECT migration_checksum_sha256 FROM schema_migration WHERE migration_id = ?',
        [MIGRATION_IDS.BASELINE],
      );
      const currentFileHash = crypto.createHash('sha256').update(schemaBytes).digest('hex');

      if (!existingBaseline) {
        await this.client.exec(
          `INSERT INTO schema_migration
           (migration_id, from_version, to_version, migration_checksum_sha256, applied_at, applied_by)
           VALUES (?, 0, 1, ?, CURRENT_TIMESTAMP, 'hamsa-storage')`,
          [MIGRATION_IDS.BASELINE, BASELINE_SCHEMA_CHECKSUM],
        );
      } else {
        const recChecksum = String(existingBaseline[0]);
        if (
          recChecksum !== BASELINE_SCHEMA_CHECKSUM &&
          recChecksum !== CURRENT_SCHEMA_FILE_CHECKSUM &&
          recChecksum !== currentFileHash
        ) {
          throw new RepositoryIntegrityError(
            'baseline schema checksum differs from the supported v1 migration record',
          );
        }
      }

      const migrationSequence: ReadonlyArray<readonly [string, number, number]> = [
        [MIGRATION_IDS.V2, 1, 2],
        [MIGRATION_IDS.V3, 2, 3],
        [MIGRATION_IDS.V4, 3, 4],
        [MIGRATION_IDS.V5, 4, 5],
        [MIGRATION_IDS.V6, 5, 6],
        [MIGRATION_IDS.V7, 6, 7],
        [MIGRATION_IDS.V8, 7, 8],
        [MIGRATION_IDS.V9, 8, 9],
        [MIGRATION_IDS.V10, 9, 10],
        [MIGRATION_IDS.V11, 10, 11],
        [MIGRATION_IDS.V12, 11, 12],
        [MIGRATION_IDS.V13, 12, 13],
      ];

      const migrationsDir = this.resolveMigrationsDir();
      for (const [migId, fromVer, toVer] of migrationSequence) {
        await this.applyOrVerifyMigration({
          migrationsDir,
          migrationId: migId,
          fromVersion: fromVer,
          toVersion: toVer,
          currentVersion: version,
          currentMigration: migration,
        });
        const updatedMeta = await this.client.fetchone(
          'SELECT current_version, current_migration FROM schema_metadata WHERE schema_name = ?',
          [SCHEMA_NAME],
        );
        version = Number(updatedMeta![0]);
        migration = String(updatedMeta![1]);
      }

      this.initialized = true;
    } catch (err) {
      this.close();
      throw err;
    }
  }

  private async applyOrVerifyMigration(params: {
    migrationsDir: string;
    migrationId: string;
    fromVersion: number;
    toVersion: number;
    currentVersion: number;
    currentMigration: string;
  }): Promise<void> {
    const migPath = path.join(params.migrationsDir, `${params.migrationId}.sql`);
    const migBytes = fs.readFileSync(migPath);
    const migChecksum = crypto.createHash('sha256').update(migBytes).digest('hex');

    const recorded = await this.client.fetchone(
      'SELECT migration_checksum_sha256 FROM schema_migration WHERE migration_id = ?',
      [params.migrationId],
    );

    if (params.currentVersion === params.fromVersion) {
      if (recorded) {
        throw new RepositoryIntegrityError(
          `schema has a ${params.migrationId} migration row while metadata still reports v${params.fromVersion}`,
        );
      }
      await this.rawTransaction(async () => {
        await this.client.exec(migBytes.toString('utf-8'));
        await this.client.exec(
          `INSERT INTO schema_migration
           (migration_id, from_version, to_version, migration_checksum_sha256, applied_at, applied_by)
           VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, 'hamsa-storage')`,
          [params.migrationId, params.fromVersion, params.toVersion, migChecksum],
        );
        await this.client.exec(
          `UPDATE schema_metadata
           SET current_version = ?, current_migration = ?, updated_at = CURRENT_TIMESTAMP
           WHERE schema_name = ?`,
          [params.toVersion, params.migrationId, SCHEMA_NAME],
        );
      });
    } else if (params.currentVersion === params.toVersion) {
      if (
        params.currentMigration !== params.migrationId ||
        !recorded ||
        String(recorded[0]) !== migChecksum
      ) {
        throw new RepositoryIntegrityError(
          `schema ${params.migrationId} checksum is missing or differs; explicit migration required`,
        );
      }
    } else if (params.currentVersion > params.toVersion) {
      if (!recorded || String(recorded[0]) !== migChecksum) {
        throw new RepositoryIntegrityError(
          `schema ${params.migrationId} checksum is missing or differs; explicit migration required`,
        );
      }
    } else {
      throw new RepositoryIntegrityError(
        `cannot apply ${params.migrationId} from schema version ${params.currentVersion}`,
      );
    }
  }

  /**
   * Execute `fn` inside a serialized DuckDB transaction:
   * - If `uowTxActive` is true (`CrossDatabaseUnitOfWork` owns the outer transaction),
   *   participates in the UoW transaction and marks `uowRollbackOnly = true` on error.
   * - If called nested inside an already-running `rawTransaction` in the same `AsyncLocalStorage`
   *   context, increments `store.depth` and participates in the outer transaction.
   * - If called concurrently from separate async contexts (`Promise.all`), serializes via
   *   `txMutexChain` so concurrent transactions never interleave on the shared connection.
   */
  private async rawTransaction<T>(fn: () => Promise<T>): Promise<T> {
    if (this.uowTxActive) {
      try {
        return await fn();
      } catch (err) {
        this.uowRollbackOnly = true;
        throw err;
      }
    }

    const existingStore = this.txContext.getStore();
    if (existingStore) {
      existingStore.depth += 1;
      try {
        const res = await fn();
        existingStore.depth -= 1;
        return res;
      } catch (err) {
        existingStore.depth -= 1;
        existingStore.rollbackOnly = true;
        throw err;
      }
    }

    let releaseLock!: () => void;
    const prevChain = this.txMutexChain;
    this.txMutexChain = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    await prevChain;
    const newStore: ActiveTxContext = { depth: 1, rollbackOnly: false };
    try {
      return await this.txContext.run(newStore, async () => {
        await this.client.exec('BEGIN TRANSACTION');
        try {
          const result = await fn();
          if (newStore.rollbackOnly) {
            await this.client.exec('ROLLBACK');
            throw new RepositoryIntegrityError(
              'transaction is rollback-only after a nested write failure',
            );
          }
          await this.client.exec('COMMIT');
          return result;
        } catch (err) {
          try {
            await this.client.exec('ROLLBACK');
          } catch {
            // Ignore rollback failure
          }
          throw err;
        }
      });
    } finally {
      releaseLock();
    }
  }

  public async transaction<T>(fn: () => Promise<T>): Promise<T> {
    await this.initialize();
    return this.rawTransaction(fn);
  }

  public async fetchall(sql: string, params?: readonly SqlParamValue[]): Promise<unknown[][]> {
    await this.initialize();
    return this.client.fetchall(sql, params);
  }

  public async fetchone(sql: string, params?: readonly SqlParamValue[]): Promise<unknown[] | null> {
    await this.initialize();
    return this.client.fetchone(sql, params);
  }

  public async exec(sql: string, params?: readonly SqlParamValue[]): Promise<void> {
    await this.initialize();
    return this.client.exec(sql, params);
  }

  public async executemany(
    sql: string,
    rows: readonly (readonly SqlParamValue[])[],
  ): Promise<void> {
    await this.initialize();
    return this.client.executemany(sql, rows);
  }

  // ============================================================================
  // Repository Methods
  // ============================================================================

  public async appendFinancialObservation(
    observation: FinancialObservationRevision,
    options: {
      lineageInputs?: ReadonlyArray<readonly [string, string]>;
      extractionRevisionId?: string | null;
    } = {},
  ): Promise<string> {
    await this.initialize();
    return appendFinancialObservationImpl(this, observation, options);
  }

  public async registerLocalSourceDocument(
    sourcePath: string,
    options: RegisterLocalExchangeSourceOptions,
  ): Promise<RegisteredSource> {
    await this.initialize();
    return registerLocalExchangeSource(this, sourcePath, options);
  }

  public async registerLocalCrosscheckFile(
    sourcePath: string,
    options: RegisterLocalCrosscheckFileOptions,
  ): Promise<RegisteredSource> {
    await this.initialize();
    return registerLocalCrosscheckFile(this, sourcePath, options);
  }

  public async appendSecurityIdentityCandidate(params: {
    issuerEntityId: string;
    securityId: string;
    listingId: string;
    exchange: string;
    exchangeInstrumentId: string;
    isin: string;
    legalName: string;
    identityObservedFrom: string;
    sourceDocumentId: string;
    sourceLocator: string;
    shareClass?: string | null;
  }): Promise<{
    issuer_entity_id: string;
    security_id: string;
    listing_id: string;
    identifier_revision_id: string;
  }> {
    await this.initialize();
    return appendSecurityIdentityCandidateImpl(this, params);
  }

  public async appendSecurityIdentifierReview(params: {
    identifierRevisionId: string;
    reviewStatus: string;
    reviewer: string | null;
    reviewerActorType: string | null;
    evidenceSourceDocumentId: string;
    evidenceLocator: string;
    rationale?: string;
    supersedesReviewId?: string | null;
  }): Promise<string> {
    await this.initialize();
    return appendSecurityIdentifierReviewImpl(this, params);
  }

  public async appendExchangeListingRevision(revision: Record<string, unknown>): Promise<string> {
    await this.initialize();
    return appendExchangeListingRevisionImpl(this, revision);
  }

  public async appendEodPriceObservation(observation: Record<string, unknown>): Promise<string> {
    await this.initialize();
    return appendEodPriceObservationImpl(this, observation);
  }

  public async eodObservationsAsOf(options: {
    exchange: string;
    tradeDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
    parserVersion?: string | null;
    listingId?: string | null;
  }): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    return queryEodObservationsAsOf(this, options);
  }

  public async financialObservationsAsOf(options: {
    exchange: string;
    sessionDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
    parserVersion?: string | null;
    subjectEntityId?: string | null;
  }): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    return queryFinancialObservationsAsOf(this, options);
  }

  public async deliveryObservationsAsOf(options: {
    exchange: string;
    tradeDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
    parserVersion?: string | null;
    listingId?: string | null;
  }): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    return queryDeliveryObservationsAsOf(this, options);
  }

  public async corporateActionEventsAsOf(options: {
    exchange: string;
    sessionDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
    issuerEntityId?: string | null;
    securityId?: string | null;
  }): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    return queryCorporateActionEventsAsOf(this, options);
  }

  public async appendListingClassificationSnapshot(
    snapshot: Record<string, unknown>,
  ): Promise<string> {
    await this.initialize();
    return appendListingClassificationSnapshotImpl(this, snapshot);
  }

  public async appendListingClassificationReviewRevision(
    review: Record<string, unknown>,
  ): Promise<string> {
    await this.initialize();
    return appendListingClassificationReviewRevisionImpl(this, review);
  }

  public async appendExchangeListingRevisionReview(
    review: Record<string, unknown>,
  ): Promise<string> {
    await this.initialize();
    return appendExchangeListingRevisionReviewImpl(this, review);
  }

  public async appendEodObservationReconciliation(params: {
    reconciliationId: string;
    comparisonStreamId: string;
    comparatorVersion: string;
    matchStatus: string;
    officialObservationId?: string | null;
    secondaryObservationId?: string | null;
    notComparedReasonCode?: string | null;
    supersedesReconciliationId?: string | null;
  }): Promise<readonly [string, string]> {
    await this.initialize();
    return appendEodObservationReconciliationImpl(this, params);
  }

  public async sourceAvailable(
    sourceDocumentId: string,
    options: SourceAvailabilityOptions,
  ): Promise<boolean> {
    await this.initialize();
    return isSourceAvailableAtCutoff(this, sourceDocumentId, options);
  }

  public async sourceAvailableForChecklist(
    sourceDocumentId: string,
    options: Omit<SourceAvailabilityOptions, 'calendarVersion'> & {
      readonly calendarVersion: string | null;
    },
  ): Promise<boolean> {
    await this.initialize();
    return isSourceAvailableForChecklist(this, sourceDocumentId, options);
  }

  public async deriveUniverseDisposition(options: {
    listingId: string;
    observationDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
  }): Promise<string> {
    await this.initialize();
    return computeUniverseDisposition(this, options);
  }

  public async securityAdmissionChecklist(options: {
    listingId: string;
    observationDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string | null;
  }): Promise<Record<string, unknown>> {
    await this.initialize();
    return computeSecurityAdmissionChecklist(this, options);
  }

  public async sourceDocumentsForReview(
    exchange?: string | null,
  ): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    if (exchange !== undefined && exchange !== null && exchange !== 'NSE' && exchange !== 'BSE') {
      throw new RepositoryIntegrityError('exchange must be NSE or BSE');
    }
    let query = `
      SELECT d.source_document_id, d.provider, d.dataset, d.source_identifier, d.checksum_sha256,
             CAST(d.source_document_date AS VARCHAR), CAST(d.publication_date AS VARCHAR),
             CAST(d.published_at AS VARCHAR), d.parser_version, d.extraction_locator,
             f.original_filename, f.archive_path, CAST(f.metadata_json AS VARCHAR)
      FROM source_document_revision d JOIN raw_source_file f USING (source_file_id)`;
    const params: SqlParamValue[] = [];
    if (exchange) {
      query += ' WHERE d.provider = ?';
      params.push(exchange);
    }
    query += ' ORDER BY d.ingestion_timestamp DESC, d.source_identifier';
    const rows = await this.fetchall(query, params);
    return rows.map((row) => {
      let metadata: Record<string, unknown> = {};
      try {
        metadata = JSON.parse(String(row[12] ?? '{}')) as Record<string, unknown>;
      } catch {
        metadata = {};
      }
      return {
        source_document_id: String(row[0]),
        provider: String(row[1]),
        dataset: String(row[2]),
        source_identifier: String(row[3]),
        checksum_sha256: String(row[4]),
        source_document_date: String(row[5]),
        publication_date: String(row[6]),
        published_at: row[7] !== null ? String(row[7]) : null,
        parser_version: String(row[8]),
        document_locator: String(row[9]),
        original_filename: String(row[10]),
        archive_path: String(row[11]),
        source_locator: metadata['source_locator'] ?? null,
        source_origin: metadata['source_origin'] ?? 'not_recorded',
      };
    });
  }

  public async securityAdmissionCandidates(): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    const rows = await this.fetchall(`
      SELECT i.entity_id, n.legal_name, e.security_id, e.share_class, l.listing_id, l.exchange,
             l.exchange_instrument_id, s.identifier_value
      FROM issuer_entity i
      LEFT JOIN issuer_name_revision n ON n.entity_id = i.entity_id
      LEFT JOIN equity_security e ON e.issuer_entity_id = i.entity_id
      LEFT JOIN exchange_listing l ON l.security_id = e.security_id
      LEFT JOIN security_identifier_revision s ON s.security_id = e.security_id AND s.identifier_type = 'ISIN'
      ORDER BY coalesce(n.legal_name, i.entity_id), e.security_id, l.exchange, l.exchange_instrument_id
    `);
    const keys = [
      'issuer_entity_id',
      'legal_name',
      'security_id',
      'share_class',
      'listing_id',
      'exchange',
      'exchange_instrument_id',
      'isin',
    ];
    return rows.map((row) =>
      Object.fromEntries(keys.map((k, idx) => [k, row[idx] ?? null])),
    );
  }

  public async securityIdentityRevisions(
    securityId?: string | null,
  ): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    let query = `
      SELECT i.identifier_revision_id, i.security_id, i.identifier_type, i.identifier_value,
             CAST(i.effective_from AS VARCHAR), CAST(i.effective_to AS VARCHAR),
             i.source_document_id, i.mapping_review_status,
             r.review_status, r.reviewed_by, CAST(r.reviewed_at AS VARCHAR),
             r.evidence_locator, i.supersedes_identifier_revision_id, r.review_id
      FROM security_identifier_revision i
      LEFT JOIN security_identifier_revision_review r
        ON r.identifier_revision_id = i.identifier_revision_id
       AND NOT EXISTS (
         SELECT 1 FROM security_identifier_revision_review s
         WHERE s.supersedes_review_id = r.review_id
       )`;
    const params: SqlParamValue[] = [];
    if (securityId) {
      query += ' WHERE i.security_id = ?';
      params.push(securityId);
    }
    query += ' ORDER BY i.effective_from, i.identifier_revision_id';
    const rows = await this.fetchall(query, params);
    const keys = [
      'identifier_revision_id',
      'security_id',
      'identifier_type',
      'identifier_value',
      'effective_from',
      'effective_to',
      'source_document_id',
      'candidate_status',
      'review_status',
      'reviewer',
      'reviewed_at',
      'evidence_locator',
      'supersedes_identifier_revision_id',
      'active_review_id',
    ];
    return rows.map((row) =>
      Object.fromEntries(keys.map((k, idx) => [k, row[idx] ?? null])),
    );
  }

  public async exchangeListingRevisions(
    listingId?: string | null,
  ): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    let query = `
      SELECT r.listing_revision_id, r.listing_id, r.symbol, r.series, r.status,
             CAST(r.effective_from AS VARCHAR), CAST(r.effective_to AS VARCHAR),
             r.source_document_id, r.extraction_locator, r.supersedes_listing_revision_id,
             v.review_status, v.reviewed_by, v.evidence_source_document_id, v.evidence_locator,
             v.listing_revision_review_id
      FROM exchange_listing_revision r
      LEFT JOIN exchange_listing_revision_review v
        ON v.listing_revision_id = r.listing_revision_id
       AND NOT EXISTS (
         SELECT 1 FROM exchange_listing_revision_review n
         WHERE n.supersedes_review_id = v.listing_revision_review_id
       )`;
    const params: SqlParamValue[] = [];
    if (listingId) {
      query += ' WHERE r.listing_id = ?';
      params.push(listingId);
    }
    query += ' ORDER BY r.effective_from, r.listing_revision_id';
    const rows = await this.fetchall(query, params);
    const keys = [
      'listing_revision_id',
      'listing_id',
      'symbol',
      'series',
      'status',
      'effective_from',
      'effective_to',
      'source_document_id',
      'extraction_locator',
      'supersedes_listing_revision_id',
      'review_status',
      'reviewer',
      'review_evidence_source_document_id',
      'review_evidence_locator',
      'active_review_id',
    ];
    return rows.map((row) =>
      Object.fromEntries(keys.map((k, idx) => [k, row[idx] ?? null])),
    );
  }

  public async classificationSnapshots(
    listingId?: string | null,
  ): Promise<Array<Record<string, unknown>>> {
    await this.initialize();
    let query = `
      SELECT s.listing_classification_snapshot_id, s.listing_id, s.exchange, s.source_document_id,
             CAST(s.source_snapshot_date AS VARCHAR), s.raw_isin, s.raw_symbol, s.raw_series, s.raw_listing_status,
             s.raw_instrument_class_value, s.raw_platform_class_value, CAST(s.source_fields_json AS VARCHAR),
             s.extraction_locator, r.classification_review_revision_id, r.instrument_review_status,
             r.instrument_class, CAST(r.instrument_valid_from AS VARCHAR), CAST(r.instrument_valid_to AS VARCHAR),
             r.instrument_evidence_source_document_id, r.instrument_evidence_locator, r.instrument_reviewed_by,
             r.platform_review_status, r.platform_class,
             CAST(r.platform_valid_from AS VARCHAR), CAST(r.platform_valid_to AS VARCHAR),
             r.platform_evidence_source_document_id, r.platform_evidence_locator, r.platform_reviewed_by,
             r.supersedes_review_revision_id
      FROM listing_classification_snapshot s
      LEFT JOIN listing_classification_review_revision r
        ON r.listing_classification_snapshot_id = s.listing_classification_snapshot_id
       AND NOT EXISTS (
         SELECT 1 FROM listing_classification_review_revision n
         WHERE n.supersedes_review_revision_id = r.classification_review_revision_id
       )`;
    const params: SqlParamValue[] = [];
    if (listingId) {
      query += ' WHERE s.listing_id = ?';
      params.push(listingId);
    }
    query += ' ORDER BY s.source_snapshot_date, s.listing_classification_snapshot_id';
    const rows = await this.fetchall(query, params);
    const keys = [
      'snapshot_id',
      'listing_id',
      'exchange',
      'source_document_id',
      'source_snapshot_date',
      'raw_isin',
      'raw_symbol',
      'raw_series',
      'raw_listing_status',
      'raw_instrument_class',
      'raw_platform_class',
      'source_fields',
      'extraction_locator',
      'review_revision_id',
      'instrument_review_status',
      'instrument_class',
      'instrument_valid_from',
      'instrument_valid_to',
      'instrument_evidence_source_document_id',
      'instrument_evidence_locator',
      'instrument_reviewer',
      'platform_review_status',
      'platform_class',
      'platform_valid_from',
      'platform_valid_to',
      'platform_evidence_source_document_id',
      'platform_evidence_locator',
      'platform_reviewer',
      'supersedes_review_revision_id',
    ];
    return rows.map((row) =>
      Object.fromEntries(keys.map((k, idx) => [k, row[idx] ?? null])),
    );
  }

  public async appendUnitConversionRule(params: {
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
  }): Promise<string> {
    await this.initialize();
    return appendUnitConversionRuleImpl(this, params);
  }

  public async appendScreenRun(params: {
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
  }): Promise<string> {
    await this.initialize();
    return appendScreenRunImpl(this, params);
  }

  public async replaceEligibleUniverse(
    rows: ReadonlyArray<readonly SqlParamValue[]>,
  ): Promise<number> {
    await this.initialize();
    return replaceEligibleUniverseImpl(this, rows);
  }

  public async replaceTaxonomyDefinitionsAndMappings(
    groupDefinitions: ReadonlyArray<readonly SqlParamValue[]>,
    securityMappings: ReadonlyArray<readonly SqlParamValue[]>,
  ): Promise<readonly [number, number]> {
    await this.initialize();
    return replaceTaxonomyDefinitionsAndMappingsImpl(this, groupDefinitions, securityMappings);
  }

  public async replaceStructuralUnlockLedger(
    rows: ReadonlyArray<readonly SqlParamValue[]>,
  ): Promise<number> {
    await this.initialize();
    return replaceStructuralUnlockLedgerImpl(this, rows);
  }

  public async replaceShareholdingPatternRevisions(
    rows: ReadonlyArray<readonly SqlParamValue[]>,
  ): Promise<number> {
    await this.initialize();
    return replaceShareholdingPatternRevisionsImpl(this, rows);
  }

  public close(): void {
    this.uowTxActive = false;
    this.uowRollbackOnly = false;
    this.client.close();
  }
}
