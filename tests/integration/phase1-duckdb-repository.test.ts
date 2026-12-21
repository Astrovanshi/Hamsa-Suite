/**
 * HAMSA-Suite — Phase 1 DuckDBRepository Complete Integration & Migration Tests
 * Direct parity port of:
 * - `tests/test_duckdb_integration.py`
 * - `tests/test_schema_v3.py`
 * - `tests/test_p3_repository_boundary.py`
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  AsReportedStatus,
  FinancialObservationRevision,
  HamsaDecimal,
  PublicationPrecision,
  QualityStatus,
} from '@hamsa/domain';
import { RepositoryIntegrityError } from '@hamsa/shared';
import { DuckDBRepository, HamsaDuckDBClient } from '@hamsa/database';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SQL_ROOT = path.resolve(__dirname, '../../sql');
const COMPARATOR = 'eod-raw-ohlcv-turnover-v1';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(Buffer.from(value, 'utf-8')).digest('hex');
}

async function seedSource(
  repo: DuckDBRepository,
  docId: string,
  options: {
    provider?: string;
    dataset?: string;
    published?: string | null;
    ingested?: string;
    parser?: string;
    revision?: number;
    supersedes?: string | null;
  } = {},
): Promise<string> {
  const provider = options.provider ?? 'NSE';
  const dataset = options.dataset ?? 'security_master';
  const published =
    options.published !== undefined ? options.published : '2024-01-05T10:00:00+05:30';
  const ingested = options.ingested ?? '2024-01-05T11:00:00+05:30';
  const parser = options.parser ?? 'parser-1';
  const revision = options.revision ?? 1;
  const pubDate = published ? published.slice(0, 10) : '2024-01-05';
  const fileId = `file-${docId}`;

  await repo.exec(
    `INSERT INTO raw_source_file
     (source_file_id, provider, dataset, original_filename, checksum_sha256, archive_path, captured_at,
      source_as_of_date, license_review_reference, license_status, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'synthetic-test-license', 'approved', NULL)`,
    [
      fileId,
      provider,
      dataset,
      `${docId}.dat`,
      sha256Hex(`raw-${docId}`),
      `archive/${docId}`,
      ingested,
      pubDate,
    ],
  );
  await repo.exec(
    `INSERT INTO source_document_revision
     (source_document_id, provider, dataset, source_identifier, source_file_id, checksum_sha256, revision_number,
      source_document_date, publication_date, published_at, ingestion_timestamp, parser_version,
      extraction_timestamp, extraction_locator, supersedes_source_document_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '$', ?)`,
    [
      docId,
      provider,
      dataset,
      `source-${docId}`,
      fileId,
      sha256Hex(`doc-${docId}`),
      revision,
      pubDate,
      pubDate,
      published,
      ingested,
      parser,
      ingested,
      options.supersedes ?? null,
    ],
  );
  return docId;
}

describe('Phase 1 DuckDBRepository: Schema Migrations v1->v13, Checksums & Rollback', () => {
  it('migrates v1->v13 in-memory and reopens on-disk verifying all 13 migration checksums', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-p1-mig-'));
    try {
      const dbPath = path.join(tmpDir, 'hamsa-v13.duckdb');
      const repo = await DuckDBRepository.create(dbPath);
      const meta = await repo.fetchone(
        'SELECT current_version, current_migration FROM schema_metadata',
      );
      expect(meta).toEqual([13, '0013_canonical_market_series']);

      const migs = await repo.fetchall(
        'SELECT migration_id, from_version, to_version FROM schema_migration ORDER BY to_version',
      );
      expect(migs).toHaveLength(13);
      expect(migs[0]).toEqual(['0001_initial_analytics', 0, 1]);
      expect(migs[12]).toEqual(['0013_canonical_market_series', 12, 13]);
      repo.close();

      // Reopen on disk and verify checksum validation succeeds
      const reopened = await DuckDBRepository.create(dbPath);
      const meta2 = await reopened.fetchone(
        'SELECT current_version, current_migration FROM schema_metadata',
      );
      expect(meta2).toEqual([13, '0013_canonical_market_series']);
      reopened.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects tampered migration checksums and rolls back failed migrations atomically', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-p1-chk-'));
    try {
      // 1. Checksum mismatch rejection
      const dbChecksum = path.join(tmpDir, 'checksum.duckdb');
      const repo1 = await DuckDBRepository.create(dbChecksum);
      await repo1.exec(
        'UPDATE schema_migration SET migration_checksum_sha256 = ? WHERE migration_id = ?',
        ['0'.repeat(64), DuckDBRepository.V3_MIGRATION],
      );
      repo1.close();

      await expect(DuckDBRepository.create(dbChecksum)).rejects.toThrow(/checksum/i);

      // 2. Injected v3 migration failure rolls back DDL and metadata to v2
      const customSqlDir = path.join(tmpDir, 'custom-sql');
      const customMigsDir = path.join(customSqlDir, 'migrations');
      fs.mkdirSync(customMigsDir, { recursive: true });
      fs.copyFileSync(
        path.join(SQL_ROOT, 'schemas', 'duckdb_schema.sql'),
        path.join(customSqlDir, 'duckdb_schema.sql'),
      );
      for (const f of fs.readdirSync(path.join(SQL_ROOT, 'migrations'))) {
        fs.copyFileSync(path.join(SQL_ROOT, 'migrations', f), path.join(customMigsDir, f));
      }
      const v3File = path.join(customMigsDir, `${DuckDBRepository.V3_MIGRATION}.sql`);
      const v3Content = fs.readFileSync(v3File, 'utf-8');
      fs.writeFileSync(
        v3File,
        `${v3Content}\nCREATE TABLE v3_failure_probe (value INTEGER CHECK (value > 0));\nINSERT INTO v3_failure_probe VALUES (-1);\n`,
        'utf-8',
      );

      const dbRollback = path.join(tmpDir, 'rollback.duckdb');
      await expect(
        DuckDBRepository.create(dbRollback, {
          schemaPath: path.join(customSqlDir, 'duckdb_schema.sql'),
        }),
      ).rejects.toThrow();

      const checkClient = new HamsaDuckDBClient({ dbPath: dbRollback, readOnly: true });
      try {
        const meta = await checkClient.fetchone(
          'SELECT current_version, current_migration FROM schema_metadata',
        );
        expect(meta).toEqual([2, '0002_ingestion_processing']);
        const snapTbl = await checkClient.fetchone(
          "SELECT count(*) FROM information_schema.tables WHERE table_name = 'listing_classification_snapshot'",
        );
        expect(Number(snapTbl?.[0] ?? 0)).toBe(0);
      } finally {
        checkClient.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('migrates pre-existing v3 database to v13 preserving traceable legacy approvals/rejections and failing closed on incomplete ones', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-p1-v3-'));
    try {
      const dbPath = path.join(tmpDir, 'preexisting-v3.duckdb');
      const rawClient = new HamsaDuckDBClient({ dbPath, readOnly: false });
      await rawClient.exec(
        fs.readFileSync(path.join(SQL_ROOT, 'schemas', 'duckdb_schema.sql'), 'utf-8'),
      );
      await rawClient.exec(
        "INSERT INTO schema_migration VALUES ('0001_initial_analytics', 0, 1, ?, CURRENT_TIMESTAMP, 'test')",
        [DuckDBRepository.BASELINE_SCHEMA_CHECKSUM],
      );
      for (const [ver, migId] of [
        [2, DuckDBRepository.V2_MIGRATION],
        [3, DuckDBRepository.V3_MIGRATION],
      ] as const) {
        const bytes = fs.readFileSync(path.join(SQL_ROOT, 'migrations', `${migId}.sql`));
        await rawClient.exec(bytes.toString('utf-8'));
        await rawClient.exec(
          'INSERT INTO schema_migration VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?)',
          [migId, ver - 1, ver, crypto.createHash('sha256').update(bytes).digest('hex'), 'test'],
        );
        await rawClient.exec(
          'UPDATE schema_metadata SET current_version = ?, current_migration = ?',
          [ver, migId],
        );
      }

      // Seed legacy v3 rows before v4-v6 run
      await rawClient.exec(
        `INSERT INTO raw_source_file VALUES ('file-leg', 'NSE', 'master', 'leg.dat', ?, 'archive/leg', CURRENT_TIMESTAMP, DATE '2024-01-05', 'test', 'approved', NULL)`,
        [sha256Hex('raw-leg')],
      );
      await rawClient.exec(
        `INSERT INTO source_document_revision
         (source_document_id, provider, dataset, source_identifier, source_file_id, checksum_sha256, revision_number,
          source_document_date, publication_date, published_at, ingestion_timestamp, parser_version, extraction_timestamp, extraction_locator)
         VALUES ('legacy-identity', 'NSE', 'master', 'src-leg', 'file-leg', ?, 1, DATE '2024-01-05', DATE '2024-01-05',
                 TIMESTAMPTZ '2024-01-05 10:00:00+05:30', TIMESTAMPTZ '2024-01-05 11:00:00+05:30', 'legacy',
                 TIMESTAMPTZ '2024-01-05 11:00:00+05:30', '$')`,
        [sha256Hex('doc-leg')],
      );
      await rawClient.exec("INSERT INTO issuer_entity VALUES ('issuer-legacy', CURRENT_TIMESTAMP)");
      await rawClient.exec(
        "INSERT INTO equity_security VALUES ('security-legacy', 'issuer-legacy', 'ordinary', CURRENT_TIMESTAMP)",
      );
      await rawClient.exec(
        `INSERT INTO security_identifier_revision
         (identifier_revision_id, security_id, identifier_type, identifier_value, effective_from, source_document_id,
          mapping_review_status, reviewed_by, reviewed_at, parser_version, extraction_timestamp, extraction_locator)
         VALUES ('legacy-complete', 'security-legacy', 'ISIN', 'INE000A01001', DATE '2020-01-01', 'legacy-identity',
                 'approved', 'operator', TIMESTAMPTZ '2024-01-05 10:00:00+05:30', 'legacy',
                 TIMESTAMPTZ '2024-01-05 10:00:00+05:30', 'row-complete')`,
      );
      await rawClient.exec(
        `INSERT INTO security_identifier_revision
         (identifier_revision_id, security_id, identifier_type, identifier_value, effective_from, source_document_id,
          mapping_review_status, parser_version, extraction_timestamp, extraction_locator)
         VALUES ('legacy-incomplete', 'security-legacy', 'ISIN', 'INE000A01002', DATE '2020-01-01', 'legacy-identity',
                 'approved', 'legacy', TIMESTAMPTZ '2024-01-05 10:00:00+05:30', 'row-incomplete')`,
      );
      await rawClient.exec(
        `INSERT INTO security_identifier_revision
         (identifier_revision_id, security_id, identifier_type, identifier_value, effective_from, source_document_id,
          mapping_review_status, reviewed_by, reviewed_at, parser_version, extraction_timestamp)
         VALUES ('legacy-rejected', 'security-legacy', 'ISIN', 'INE000A01003', DATE '2020-01-01', 'legacy-identity',
                 'rejected', 'operator', TIMESTAMPTZ '2024-01-05 10:00:00+05:30', 'legacy',
                 TIMESTAMPTZ '2024-01-05 10:00:00+05:30')`,
      );
      rawClient.close();

      const repo = await DuckDBRepository.create(dbPath);
      try {
        const rows = await repo.fetchall(
          `SELECT identifier_revision_id, review_status, reviewed_by
           FROM security_identifier_revision_review
           ORDER BY identifier_revision_id`,
        );
        expect(rows).toEqual([
          ['legacy-complete', 'approved', 'operator'],
          ['legacy-incomplete', 'pending', null],
          ['legacy-rejected', 'rejected', 'operator'],
        ]);
      } finally {
        repo.close();
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Phase 1 DuckDBRepository: Complete Append, Reconciliation, PIT & Universe Disposition Contract', () => {
  it('enforces financial observation revisions, unit conversions, lineage, and competing-leaf CONFLICTED PIT queries', async () => {
    const repo = await DuckDBRepository.create(':memory:');
    try {
      await seedSource(repo, 'doc-fin-1', {
        provider: 'NSE',
        published: '2024-01-05T12:00:00+05:30',
        ingested: '2024-01-05T13:00:00+05:30',
      });
      await seedSource(repo, 'doc-fin-2', {
        provider: 'NSE',
        published: '2024-01-05T12:00:00+05:30',
        ingested: '2024-01-05T13:00:00+05:30',
      });
      await repo.exec("INSERT INTO issuer_entity VALUES ('issuer-1', CURRENT_TIMESTAMP)");
      await repo.exec(
        "INSERT INTO financial_metric_definition VALUES ('revenue', 'INR', 'currency', 'Revenue', 'v1')",
      );
      await repo.exec(
        "INSERT INTO exchange_trading_session VALUES ('NSE', DATE '2024-01-05', TRUE, 'regular', 'cal-v1', 'doc-fin-1')",
      );

      const ruleId = await repo.appendUnitConversionRule({
        conversionRuleId: 'rule-cr-to-inr',
        sourceUnit: 'INR_CRORE',
        canonicalUnit: 'INR',
        dimension: 'currency',
        multiplier: '10000000',
        additiveOffset: '0',
        ruleDescription: 'Crore to INR',
        ruleVersion: 'v1',
        reviewStatus: 'approved',
        sourceDocumentId: 'doc-fin-1',
      });
      expect(ruleId).toBe('rule-cr-to-inr');

      const obs1 = new FinancialObservationRevision({
        observationId: 'obs-1',
        subjectId: 'issuer-1',
        metric: 'revenue',
        rawValue: '10',
        rawUnit: 'INR_CRORE',
        canonicalValue: '100000000',
        canonicalUnit: 'INR',
        conversionRuleId: 'rule-cr-to-inr',
        periodStart: '2023-04-01',
        periodEnd: '2023-12-31',
        sourceDocumentDate: '2024-01-05',
        publicationDate: '2024-01-05',
        publicationPrecision: PublicationPrecision.TIMESTAMP,
        publishedAt: '2024-01-05T12:00:00+05:30',
        ingestionTimestamp: '2024-01-05T13:00:00+05:30',
        revisionNumber: 1,
        sourceDocumentId: 'doc-fin-1',
        asReportedStatus: AsReportedStatus.ORIGINAL,
        qualityStatus: QualityStatus.OBSERVED,
        sourceLocator: '$.rev',
        parserVersion: 'p1',
        extractionTimestamp: '2024-01-05T13:05:00+05:30',
      });
      await repo.appendFinancialObservation(obs1);

      // Competing unsuperseded observation on doc-fin-2 with different value
      const obsConflict = obs1.withOverrides({
        observationId: 'obs-conflict',
        sourceDocumentId: 'doc-fin-2',
        rawValue: '12',
        canonicalValue: '120000000',
      });
      await repo.appendFinancialObservation(obsConflict);

      const pitRows = await repo.financialObservationsAsOf({
        exchange: 'NSE',
        sessionDate: '2024-01-05',
        cutoff: '2024-01-05T15:30:00+05:30',
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-v1',
      });
      expect(pitRows).toHaveLength(2);
      expect(pitRows.every((r) => r['quality_status'] === 'conflicted')).toBe(true);
    } finally {
      repo.close();
    }
  });

  it('verifies full identity admission, classification reviews, EOD reconciliation, disposition, checklist, and screen runs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-p1-repo-'));
    const repo = await DuckDBRepository.create(':memory:');
    try {
      // 1. Register local source document via registerLocalSourceDocument
      const srcFile = path.join(tmpDir, 'nse-master.csv');
      fs.writeFileSync(srcFile, 'SYMBOL,ISIN,SERIES\nSBIN,INE062A01020,EQ\n', 'utf-8');
      const archiveRoot = path.join(tmpDir, 'archive');

      const regDoc = await repo.registerLocalSourceDocument(srcFile, {
        archiveRoot,
        exchange: 'NSE',
        dataset: 'security_master',
        sourceIdentifier: 'nse-master-2024-01-05',
        sourceDocumentDate: '2024-01-05',
        publicationDate: '2024-01-05',
        publishedAt: '2024-01-05T10:00:00+05:30',
        parserVersion: 'p1',
        retentionAuthorized: true,
        sourceLocator: 'line:1',
      });
      expect(regDoc.duplicate).toBe(false);
      const docs = await repo.sourceDocumentsForReview('NSE');
      expect(docs).toHaveLength(1);

      // Seed an earlier timestamped evidence doc for deterministic PIT tests
      const evDoc = await seedSource(repo, 'nse-ev', {
        provider: 'NSE',
        published: '2024-01-05T10:00:00+05:30',
        ingested: '2024-01-05T11:00:00+05:30',
      });
      const tejDoc = await seedSource(repo, 'tej-ev', {
        provider: 'TejHQ',
        dataset: 'nse_eod',
        published: '2024-01-05T10:00:00+05:30',
        ingested: '2024-01-05T11:00:00+05:30',
      });

      const cand = await repo.appendSecurityIdentityCandidate({
        issuerEntityId: 'issuer-sbin',
        securityId: 'sec-sbin',
        listingId: 'list-nse-sbin',
        exchange: 'NSE',
        exchangeInstrumentId: '3045',
        isin: 'INE062A01020',
        legalName: 'State Bank of India',
        identityObservedFrom: '1995-01-01',
        sourceDocumentId: evDoc,
        sourceLocator: 'row:1',
        shareClass: 'EQ',
      });

      await repo.appendSecurityIdentifierReview({
        identifierRevisionId: cand.identifier_revision_id,
        reviewStatus: 'approved',
        reviewer: 'analyst',
        reviewerActorType: 'human',
        evidenceSourceDocumentId: evDoc,
        evidenceLocator: 'row:1',
        rationale: 'Verified SBIN ISIN',
      });

      await repo.appendExchangeListingRevision({
        listing_revision_id: 'lrev-sbin-1',
        listing_id: 'list-nse-sbin',
        symbol: 'SBIN',
        series: 'EQ',
        status: 'active',
        effective_from: '1995-01-01',
        source_document_id: evDoc,
        extraction_locator: 'row:1',
        parser_version: 'p1',
      });

      await repo.appendExchangeListingRevisionReview({
        listing_revision_review_id: 'lrev-chk-1',
        listing_revision_id: 'lrev-sbin-1',
        review_status: 'approved',
        reviewed_by: 'analyst',
        evidence_source_document_id: evDoc,
        evidence_locator: 'row:1',
        rationale: 'Active mainboard listing',
      });

      await repo.appendListingClassificationSnapshot({
        listing_classification_snapshot_id: 'snap-sbin-1',
        listing_id: 'list-nse-sbin',
        exchange: 'NSE',
        source_document_id: evDoc,
        source_snapshot_date: '2024-01-05',
        raw_exchange_instrument_id: '3045',
        raw_isin: 'INE062A01020',
        raw_symbol: 'SBIN',
        raw_series: 'EQ',
        raw_listing_status: 'active',
        parser_version: 'p1',
        extraction_locator: 'row:1',
      });

      await repo.appendListingClassificationReviewRevision({
        classification_review_revision_id: 'crev-sbin-1',
        listing_classification_snapshot_id: 'snap-sbin-1',
        listing_id: 'list-nse-sbin',
        rationale: 'Mainboard ordinary equity verified',
        instrument_review_status: 'approved',
        instrument_class: 'ordinary_equity',
        instrument_valid_from: '1995-01-01',
        instrument_evidence_source_document_id: evDoc,
        instrument_evidence_locator: 'row:1',
        instrument_reviewed_by: 'analyst',
        platform_review_status: 'approved',
        platform_class: 'mainboard',
        platform_valid_from: '1995-01-01',
        platform_evidence_source_document_id: evDoc,
        platform_evidence_locator: 'row:1',
        platform_reviewed_by: 'analyst',
      });

      // Use a future trading session date so system-recorded `recorded_at = now` is <= cutoff
      const futureSession = '2027-01-15';
      const futureCutoff = '2027-01-15T15:30:00+05:30';
      await repo.exec(
        "INSERT INTO exchange_trading_session VALUES ('NSE', ?, TRUE, 'regular', 'cal-v1', ?)",
        [futureSession, evDoc],
      );

      const disp = await repo.deriveUniverseDisposition({
        listingId: 'list-nse-sbin',
        observationDate: futureSession,
        cutoff: futureCutoff,
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-v1',
      });
      expect(disp).toBe('eligible_mainboard_ordinary_equity');

      const checklist = await repo.securityAdmissionChecklist({
        listingId: 'list-nse-sbin',
        observationDate: futureSession,
        cutoff: futureCutoff,
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-v1',
      });
      expect(checklist['disposition']).toBe('eligible_mainboard_ordinary_equity');

      // EOD observations + Reconciliation
      const procRows = await repo.fetchall(
        'SELECT processing_revision_id FROM source_document_processing_revision WHERE source_document_id = ?',
        [evDoc],
      );
      const procId = String(procRows[0]![0]);

      await repo.appendEodPriceObservation({
        observation_id: 'eod-off-1',
        security_id: 'sec-sbin',
        listing_id: 'list-nse-sbin',
        exchange: 'NSE',
        trade_date: '2024-01-05',
        open_raw: new HamsaDecimal('620'),
        high_raw: new HamsaDecimal('630'),
        low_raw: new HamsaDecimal('615'),
        close_raw: new HamsaDecimal('625'),
        volume_raw: new HamsaDecimal('100000'),
        turnover_raw: new HamsaDecimal('62500000'),
        source_document_id: evDoc,
        source_identifier: 'source-nse-ev',
        checksum_sha256: sha256Hex('doc-nse-ev'),
        parser_version: 'p1',
        extraction_timestamp: '2024-01-05T12:00:00+05:30',
        extraction_locator: 'row:1',
        quality_status: 'observed',
        extraction_revision_id: procId,
      });

      await repo.exec(
        `INSERT INTO source_document_processing_revision
         (processing_revision_id, source_document_id, parser_version, attempt_number, started_at, completed_at, status, accepted_count, rejected_count, quarantined_count)
         VALUES ('proc-tej-1', ?, 'parser-1', 1, TIMESTAMPTZ '2024-01-05 12:00:00+05:30', TIMESTAMPTZ '2024-01-05 12:00:00+05:30', 'succeeded', 1, 0, 0)`,
        [tejDoc],
      );
      await repo.appendEodPriceObservation({
        observation_id: 'eod-sec-1',
        security_id: 'sec-sbin',
        listing_id: 'list-nse-sbin',
        exchange: 'NSE',
        trade_date: '2024-01-05',
        open_raw: new HamsaDecimal('620'),
        high_raw: new HamsaDecimal('630'),
        low_raw: new HamsaDecimal('615'),
        close_raw: new HamsaDecimal('625'),
        volume_raw: new HamsaDecimal('100000'),
        turnover_raw: new HamsaDecimal('62500000'),
        source_document_id: tejDoc,
        source_identifier: 'source-tej-ev',
        checksum_sha256: sha256Hex('doc-tej-ev'),
        parser_version: 'parser-1',
        extraction_timestamp: '2024-01-05T12:00:00+05:30',
        extraction_locator: 'row:1',
        quality_status: 'observed',
        extraction_revision_id: 'proc-tej-1',
      });

      const streamId = DuckDBRepository.eodReconciliationStreamId(
        'NSE',
        'list-nse-sbin',
        '2024-01-05',
      );
      const [recId, outcome] = await repo.appendEodObservationReconciliation({
        reconciliationId: 'rec-sbin-1',
        comparisonStreamId: streamId,
        comparatorVersion: COMPARATOR,
        matchStatus: 'matched',
        officialObservationId: 'eod-off-1',
        secondaryObservationId: 'eod-sec-1',
      });
      expect(recId).toBe('rec-sbin-1');
      expect(outcome).toBe('exact_match');

      // Screen run persistence
      const runId = await repo.appendScreenRun({
        runId: 'run-sbin-1',
        engine: 'extreme_sell_side_liquidity',
        profileId: 'prof-1',
        profileVersion: 'v1',
        businessClass: 'financial',
        configuration: { volume_min: 2.0 },
        venuePolicyId: 'vp-nse',
        venuePolicyVersion: 'v1',
        primaryExchange: 'NSE',
        asOfSession: futureSession,
        cutoff: futureCutoff,
        availabilityMode: 'public_as_of',
        exchangeCalendarVersion: 'cal-v1',
        codeVersion: '0.1.0',
        createdBy: 'analyst',
        results: [
          {
            result_id: 'res-sbin-1',
            subject_entity_id: 'issuer-sbin',
            calculation_expression: 'volume_multiple >= 2.0',
            inputs: { volume_multiple: 2.5 },
            result: 'triggered',
            explanation: 'Triggered liquidity gate',
            source_document_ids: [evDoc],
            source_observation_ids: ['eod-off-1'],
          },
        ],
      });
      expect(runId).toBe('run-sbin-1');

      // Schema v11-v13 table replacement methods
      const uCnt = await repo.replaceEligibleUniverse([
        [
          'INE455K01017',
          'POLYCAB',
          'Polycab India Ltd',
          'NSE',
          'EQ',
          150000000,
          10.0,
          '2026-01-01',
          '2026-11-09',
          211,
          true,
        ],
      ]);
      expect(uCnt).toBe(1);

      await expect(
        repo.replaceEligibleUniverse([
          ['INF209KC1134', 'BADETF', 'ETF', 'NSE', 'EQ', 1000, 10.0, null, null, 10, false],
        ]),
      ).rejects.toThrow(RepositoryIntegrityError);
    } finally {
      repo.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
