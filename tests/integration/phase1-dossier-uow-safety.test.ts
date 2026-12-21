/**
 * HAMSA-Suite — Phase 1 DossierReviewRepository, CrossDatabaseUnitOfWork & Production Write-Guard Tests
 * Direct parity port of:
 * - `tests/test_dossier_repository.py`
 * - `tests/test_p2_db_and_uow.py`
 * - Section 6 Database Safety & Failure-Injection requirements
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DatabaseConnectionError } from '@hamsa/shared';
import {
  CrossDatabaseUnitOfWork,
  DatabaseManager,
  DossierReviewRepository,
  DuckDBRepository,
  HamsaDuckDBClient,
  HamsaSqliteClient,
  ProductionDatabaseWriteViolationError,
  clearDatabaseAccessAuditLog,
  getDatabaseAccessAuditLog,
} from '@hamsa/database';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(Buffer.from(value, 'utf-8')).digest('hex');
}

describe('Phase 1 DossierReviewRepository: Append-Only SQLite Ledger & PIT Reviews (test_dossier_repository.py)', () => {
  it('enforces append-only Hamsa 11 filter reviews, cited evidence validation, watchlist, and research notes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-p1-dossier-'));
    const analytics = await DuckDBRepository.create(path.join(tmpDir, 'analytics.duckdb'));
    const reviews = new DossierReviewRepository(path.join(tmpDir, 'reviews.sqlite3'), {
      analyticsRepository: analytics,
    });
    try {
      await analytics.exec("INSERT INTO issuer_entity VALUES ('issuer-1', CURRENT_TIMESTAMP)");

      const first = await reviews.appendReview({
        entityId: 'issuer-1',
        filterKey: 'gap',
        status: 'Unproven',
        reviewer: 'analyst',
        rationale: 'No sourced market-perception comparison yet.',
      });
      const second = await reviews.appendReview({
        entityId: 'issuer-1',
        filterKey: 'gap',
        status: 'Unproven',
        reviewer: 'analyst',
        rationale: 'Same conclusion after review.',
      });
      expect(first).not.toBe(second);
      expect(reviews.currentReviews('issuer-1')['gap']?.['review_id']).toBe(second);
      expect(reviews.history('issuer-1', 'gap')).toHaveLength(2);

      // Append-only triggers block UPDATE and DELETE
      expect(() =>
        reviews.client.exec(
          `UPDATE filter_review SET rationale = 'rewritten' WHERE review_id = '${first}'`,
        ),
      ).toThrow(/append-only/i);
      expect(() =>
        reviews.client.exec(`DELETE FROM filter_review WHERE review_id = '${first}'`),
      ).toThrow(/append-only/i);

      // Pass or Fail requires cited evidence
      await expect(
        reviews.appendReview({
          entityId: 'issuer-1',
          filterKey: 'gap',
          status: 'Pass',
          reviewer: 'analyst',
          rationale: 'Strong thesis.',
        }),
      ).rejects.toThrow(/source citation/i);

      // Watchlist & Research Notes
      const w1 = await reviews.appendWatchlistEvent({
        entityId: 'issuer-1',
        status: 'watch',
        reviewer: 'analyst',
        rationale: 'Initial review.',
      });
      const w2 = await reviews.appendWatchlistEvent({
        entityId: 'issuer-1',
        status: 'cooling',
        reviewer: 'analyst',
        rationale: 'Checkpoint due.',
      });
      expect(w1).not.toBe(w2);
      expect(reviews.watchlist()[0]?.['status']).toBe('cooling');

      // Seed analytical source document for note & classification citations
      const checksum = sha256Hex('official classification source');
      await analytics.exec(
        `INSERT INTO raw_source_file
         (source_file_id, provider, dataset, original_filename, checksum_sha256, archive_path, captured_at,
          source_as_of_date, license_review_reference, license_status)
         VALUES ('file-class', 'NSE', 'classification', 'classification.csv', ?, 'archive/class',
                 TIMESTAMPTZ '2025-05-01 11:00:00+05:30', DATE '2025-05-01', 'test', 'approved')`,
        [checksum],
      );
      await analytics.exec(
        `INSERT INTO source_document_revision
         (source_document_id, provider, dataset, source_identifier, source_file_id, checksum_sha256, revision_number,
          source_document_date, publication_date, published_at, ingestion_timestamp, parser_version,
          extraction_timestamp, extraction_locator)
         VALUES ('doc-class', 'NSE', 'classification', 'classification.csv', 'file-class', ?, 1,
                 DATE '2025-05-01', DATE '2025-05-01', TIMESTAMPTZ '2025-05-01 10:00:00+05:30',
                 TIMESTAMPTZ '2025-05-01 11:00:00+05:30', 'parser-1',
                 TIMESTAMPTZ '2025-05-01 11:00:00+05:30', 'csv')`,
        [checksum],
      );

      const citation = [
        {
          sourceDocumentId: 'doc-class',
          sourceIdentifier: 'classification.csv',
          checksumSha256: checksum,
          locator: 'page 1',
          note: 'Supports the thesis statement.',
        },
      ];
      const n1 = await reviews.appendCompanyResearchNote({
        entityId: 'issuer-1',
        businessThesis: 'Thesis v1',
        thesisKillers: 'Demand weakens.',
        reviewer: 'analyst',
        nextReviewDate: '2026-12-31',
        evidence: citation,
      });
      const n2 = await reviews.appendCompanyResearchNote({
        entityId: 'issuer-1',
        businessThesis: 'Thesis v2',
        thesisKillers: 'Demand weakens.',
        reviewer: 'analyst',
        evidence: citation,
      });
      expect(n1).not.toBe(n2);
      expect(reviews.latestCompanyNote('issuer-1')?.['note_revision_id']).toBe(n2);
      expect(reviews.researchNoteEvidence(n2)).toHaveLength(1);

      // App settings
      expect(reviews.getAppSetting('theme')).toBeNull();
      reviews.setAppSetting('theme', 'institutional-dark');
      expect(reviews.getAppSetting('theme')).toBe('institutional-dark');
    } finally {
      reviews.close();
      analytics.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('enforces point-in-time business-class and engine-evidence review intervals', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-p1-pit-rev-'));
    const analytics = await DuckDBRepository.create(path.join(tmpDir, 'analytics.duckdb'));
    const reviews = new DossierReviewRepository(path.join(tmpDir, 'reviews.sqlite3'), {
      analyticsRepository: analytics,
    });
    try {
      await analytics.exec("INSERT INTO issuer_entity VALUES ('issuer-1', CURRENT_TIMESTAMP)");
      const checksum = sha256Hex('official classification source');
      await analytics.exec(
        `INSERT INTO raw_source_file
         (source_file_id, provider, dataset, original_filename, checksum_sha256, archive_path, captured_at,
          source_as_of_date, license_review_reference, license_status)
         VALUES ('file-class', 'NSE', 'classification', 'classification.csv', ?, 'archive/class',
                 TIMESTAMPTZ '2025-05-01 11:00:00+05:30', DATE '2025-05-01', 'test', 'approved')`,
        [checksum],
      );
      await analytics.exec(
        `INSERT INTO source_document_revision
         (source_document_id, provider, dataset, source_identifier, source_file_id, checksum_sha256, revision_number,
          source_document_date, publication_date, published_at, ingestion_timestamp, parser_version,
          extraction_timestamp, extraction_locator)
         VALUES ('doc-class', 'NSE', 'classification', 'classification.csv', 'file-class', ?, 1,
                 DATE '2025-05-01', DATE '2025-05-01', TIMESTAMPTZ '2025-05-01 10:00:00+05:30',
                 TIMESTAMPTZ '2025-05-01 11:00:00+05:30', 'parser-1',
                 TIMESTAMPTZ '2025-05-01 11:00:00+05:30', 'csv')`,
        [checksum],
      );

      for (const day of ['2025-05-01', '2025-05-02', '2025-05-05']) {
        await analytics.exec(
          "INSERT INTO exchange_trading_session VALUES ('NSE', ?, TRUE, 'regular', 'nse-test-cal', 'doc-class')",
          [day],
        );
      }

      await reviews.appendBusinessClassificationReview({
        entityId: 'issuer-1',
        businessClass: 'industrial',
        validFrom: '2020-01-01',
        validTo: '2025-05-01',
        reviewer: 'analyst',
        rationale: 'Industrial phase',
        sourceDocumentId: 'doc-class',
        locator: 'page 1',
        reviewedAt: '2025-05-02T10:00:00+05:30',
      });

      // Overlapping interval rejected
      await expect(
        reviews.appendBusinessClassificationReview({
          entityId: 'issuer-1',
          businessClass: 'financial',
          validFrom: '2025-05-01',
          validTo: null,
          reviewer: 'analyst',
          rationale: 'Overlapping interval',
          sourceDocumentId: 'doc-class',
          locator: 'page 2',
          reviewedAt: '2025-05-02T10:00:00+05:30',
        }),
      ).rejects.toThrow(/intervals overlap/i);

      await reviews.appendBusinessClassificationReview({
        entityId: 'issuer-1',
        businessClass: 'financial',
        validFrom: '2025-05-02',
        validTo: null,
        reviewer: 'analyst',
        rationale: 'Financial phase',
        sourceDocumentId: 'doc-class',
        locator: 'page 3',
        reviewedAt: '2025-05-02T10:00:00+05:30',
      });

      // Before review timestamp (2025-05-01 15:30 IST), review recorded on 2025-05-02 is not visible
      const beforeCls = await reviews.businessClassAsOf({
        entityId: 'issuer-1',
        sessionDate: '2025-05-01',
        cutoff: '2025-05-01T15:30:00+05:30',
        exchange: 'NSE',
        availabilityMode: 'public_as_of',
        calendarVersion: 'nse-test-cal',
      });
      expect(beforeCls).toBe('unclassified');

      // On 2025-05-05 15:30 IST, financial review is active and visible
      const afterCls = await reviews.businessClassAsOf({
        entityId: 'issuer-1',
        sessionDate: '2025-05-05',
        cutoff: '2025-05-05T15:30:00+05:30',
        exchange: 'NSE',
        availabilityMode: 'hamsa_known_as_of',
        calendarVersion: 'nse-test-cal',
      });
      expect(afterCls).toBe('financial');

      // Engine evidence reviews
      for (const key of ['commissioning', 'demand', 'customer_evidence'] as const) {
        await reviews.appendEngineEvidenceReview({
          entityId: 'issuer-1',
          evidenceKey: key,
          reviewStatus: 'approved',
          validFrom: '2024-01-01',
          reviewer: 'analyst',
          rationale: `Verified ${key}`,
          sourceDocumentId: 'doc-class',
          locator: `sec-${key}`,
          reviewedAt: '2025-05-02T10:00:00+05:30',
        });
      }
      const [evMap, srcMap] = await reviews.engineEvidenceAsOf({
        entityId: 'issuer-1',
        sessionDate: '2025-05-05',
        cutoff: '2025-05-05T15:30:00+05:30',
        exchange: 'NSE',
        availabilityMode: 'public_as_of',
        calendarVersion: 'nse-test-cal',
      });
      expect(evMap['commissioning']).toBe(true);
      expect(evMap['demand']).toBe(true);
      expect(evMap['customer_evidence']).toBe(true);
      expect(srcMap['commissioning']).toEqual(['doc-class']);
    } finally {
      reviews.close();
      analytics.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Phase 1 DatabaseManager, CrossDatabaseUnitOfWork Failure-Injection & Production Write-Guard', () => {
  it('releases Windows file locks across back-to-back DatabaseManager sessions and rolls back + runs compensations in reverse order on cross-DB failure', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-p1-uow-'));
    try {
      const duckPath = path.join(tmpDir, 'uow.duckdb');
      const sqlitePath = path.join(tmpDir, 'uow.sqlite3');
      const settings = {
        duckdbPath: duckPath,
        sqlitePath,
        readOnly: false,
        maxMemory: '2GB',
        threads: 2,
      };

      const mgr1 = new DatabaseManager(settings);
      await mgr1.withSession({ readOnly: false }, async (repo) => {
        const ver = await repo.fetchone('SELECT current_version FROM schema_metadata');
        expect(ver?.[0]).toBe(13);
      });

      // Immediately open a second writable session on Windows (verifies zero lingering lock)
      const mgr2 = new DatabaseManager(settings);
      const compLog: string[] = [];
      await mgr2.withSession({ readOnly: false }, async (repo, reviews) => {
        await expect(
          CrossDatabaseUnitOfWork.run(repo, reviews, async (uow) => {
            uow.registerCompensation(() => {
              compLog.push('comp-1');
            });
            uow.registerCompensation(() => {
              compLog.push('comp-2');
            });
            await repo.exec(
              "INSERT INTO eligible_universe VALUES ('INE000A01018', 'TEST', 'Test Ltd', 'NSE', 'EQ', 1000, 10.0, NULL, NULL, 100, TRUE)",
            );
            // Trigger failure in SQLite step (invalid status violates CHECK constraint)
            reviews.client.run(
              "INSERT INTO filter_review VALUES ('bad-r', 'issuer-1', 'gap', 'INVALID_STATUS', 'rev', '2026-01-01T00:00:00Z', 'rat', NULL)",
            );
          }),
        ).rejects.toThrow();

        // Verify DuckDB write was rolled back and compensations ran in reverse order
        const cntRow = await repo.fetchone(
          "SELECT count(*) FROM eligible_universe WHERE symbol = 'TEST'",
        );
        expect(Number(cntRow?.[0] ?? 0)).toBe(0);
        expect(compLog).toEqual(['comp-2', 'comp-1']);
      });

      mgr2.close();
      mgr1.close();
      await expect(mgr1.getDuckdb()).rejects.toThrow(DatabaseConnectionError);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('blocks any write-mode connection to C:\\Hamsa-Radar or production DB filenames and logs all access attempts', async () => {
    clearDatabaseAccessAuditLog();

    // 1. Attempting write mode on C:\Hamsa-Radar\hamsa_terminal.duckdb is blocked immediately
    expect(
      () =>
        new HamsaDuckDBClient({
          dbPath: 'C:\\Hamsa-Radar\\hamsa_terminal.duckdb',
          readOnly: false,
        }),
    ).toThrow(ProductionDatabaseWriteViolationError);

    // 2. Attempting write mode on C:\Hamsa-Radar\hamsa_terminal_reviews.sqlite3 is blocked immediately
    expect(
      () =>
        new HamsaSqliteClient({
          dbPath: 'C:\\Hamsa-Radar\\hamsa_terminal_reviews.sqlite3',
          readOnly: false,
        }),
    ).toThrow(ProductionDatabaseWriteViolationError);

    // 3. Attempting write mode on non-temp hamsa_terminal.duckdb path is blocked immediately
    expect(
      () =>
        new HamsaDuckDBClient({
          dbPath: 'C:\\Hamsa-Suite\\data\\hamsa_terminal.duckdb',
          readOnly: false,
        }),
    ).toThrow(ProductionDatabaseWriteViolationError);

    const log = getDatabaseAccessAuditLog();
    expect(log).toHaveLength(3);
    expect(log.every((entry) => entry.allowed === false)).toBe(true);
  });
});
