/**
 * HAMSA-Suite — Phase 1 Remediation Regression & Failure-Injection Suite
 * Covers all 8 Adversarial Audit Findings + Section 4A Read/Write Safety Defaults.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { describe, expect, it } from 'vitest';
import {
  AsReportedStatus,
  AvailabilityMode,
  FinancialObservationRevision,
  HamsaDecimal,
  PublicationPrecision,
  QualityStatus,
  asReportedSnapshot,
  firstEligibleSession,
  type TradingCalendar,
} from '@hamsa/domain';
import { RepositoryIntegrityError } from '@hamsa/shared';
import {
  CrossDatabaseUnitOfWork,
  DossierReviewRepository,
  DuckDBRepository,
  UowCompensationError,
  bindDuckDBSqlParams,
} from '@hamsa/database';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(Buffer.from(value, 'utf-8')).digest('hex');
}

const CAL: TradingCalendar = {
  version: 'rem-v1',
  isTradingSession: (d) =>
    ['2024-01-05', '2024-01-07', '2024-01-08', '2024-01-09'].includes(d),
  nextTradingSession: (d) => {
    const next = ['2024-01-05', '2024-01-07', '2024-01-08', '2024-01-09'].find((x) => x > d);
    if (!next) throw new Error('no next session');
    return next;
  },
};

describe('Finding 1 Remediation: firstEligibleSession & Downstream PIT Cutoff Boundary Precision', () => {
  it('evaluates all sub-second and timezone-offset boundary instants around 15:30:00.000 IST', () => {
    const sameDayCases = [
      '2024-01-05T14:59:59.999+05:30',
      '2024-01-05T15:00:00+05:30',
      '2024-01-05T15:00:01+05:30',
      '2024-01-05T15:15:00+05:30',
      '2024-01-05T15:29:59+05:30',
      '2024-01-05T15:29:59.999+05:30',
      '2024-01-05T15:30:00+05:30',
      '2024-01-05T15:30:00.000+05:30',
      // Equivalent instants in UTC and UTC-05:00 (EST)
      '2024-01-05T09:59:59Z', // 15:29:59 IST
      '2024-01-05T10:00:00Z', // 15:30:00 IST
      '2024-01-05T05:00:00-05:00', // 15:30:00 IST
    ];
    for (const ts of sameDayCases) {
      expect(
        firstEligibleSession({ publicationDate: '2024-01-05', publishedAtIso: ts }, CAL),
        `Expected ${ts} to be eligible on 2024-01-05`,
      ).toBe('2024-01-05');
    }

    const nextSessionCases = [
      '2024-01-05T15:30:00.001+05:30',
      '2024-01-05T15:30:00.000001+05:30',
      '2024-01-05T15:30:01+05:30',
      '2024-01-05T10:00:01Z', // 15:30:01 IST
      '2024-01-05T05:00:01-05:00', // 15:30:01 IST
      null, // Missing timestamp (date-only precision)
    ];
    for (const ts of nextSessionCases) {
      expect(
        firstEligibleSession({ publicationDate: '2024-01-05', publishedAtIso: ts }, CAL),
        `Expected ${String(ts)} to roll to 2024-01-07`,
      ).toBe('2024-01-07');
    }

    // Non-trading publication date (Saturday 2024-01-06 at 11:00 IST) rolls to next trading session (2024-01-07)
    expect(
      firstEligibleSession(
        { publicationDate: '2024-01-06', publishedAtIso: '2024-01-06T11:00:00+05:30' },
        CAL,
      ),
    ).toBe('2024-01-07');
  });

  it('propagates 15:15:00 and 15:29:59 IST eligibility into downstream public_as_of and hamsa_known_as_of snapshots', () => {
    const makeObs = (id: string, pubTs: string, ingTs: string) =>
      new FinancialObservationRevision({
        observationId: id,
        subjectId: 'issuer-1',
        metric: 'revenue',
        rawValue: '100',
        rawUnit: 'INR',
        canonicalValue: '100',
        canonicalUnit: 'INR',
        periodEnd: '2023-12-31',
        sourceDocumentDate: '2024-01-05',
        publicationDate: '2024-01-05',
        publicationPrecision: PublicationPrecision.TIMESTAMP,
        publishedAt: pubTs,
        ingestionTimestamp: ingTs,
        revisionNumber: 1,
        sourceDocumentId: `doc-${id}`,
        asReportedStatus: AsReportedStatus.ORIGINAL,
        qualityStatus: QualityStatus.OBSERVED,
        sourceLocator: '$.rev',
        parserVersion: 'p1',
        extractionTimestamp: ingTs,
      });

    const obs1515 = makeObs(
      'obs-1515',
      '2024-01-05T15:15:00+05:30',
      '2024-01-05T15:20:00+05:30',
    );
    const obs1529LateIngest = makeObs(
      'obs-1529-late',
      '2024-01-05T15:29:59+05:30',
      '2024-01-05T15:30:01+05:30',
    );

    const pubSnap = asReportedSnapshot([obs1515], {
      asOfSession: '2024-01-05',
      mode: AvailabilityMode.PUBLIC_AS_OF,
      calendar: CAL,
    });
    expect(pubSnap.map((r) => r.observationId)).toEqual(['obs-1515']);

    // obs1529LateIngest is public by 15:30:00, but ingested at 15:30:01 (after cutoff)
    const pubLate = asReportedSnapshot([obs1529LateIngest], {
      asOfSession: '2024-01-05',
      mode: AvailabilityMode.PUBLIC_AS_OF,
      calendar: CAL,
    });
    const knownLate = asReportedSnapshot([obs1529LateIngest], {
      asOfSession: '2024-01-05',
      mode: AvailabilityMode.HAMSA_KNOWN_AS_OF,
      calendar: CAL,
    });
    expect(pubLate.map((r) => r.observationId)).toEqual(['obs-1529-late']);
    expect(knownLate).toEqual([]);
  });
});

describe('Finding 2 Remediation: DossierReviewRepository Business-Class & Engine-Evidence Supersession', () => {
  it('handles approved->rejected, approved->rejected->approved, post-cutoff supersession, non-superseding rejected intervals, and competing leaves', async () => {
    const repo = await DuckDBRepository.create(':memory:');
    const reviews = new DossierReviewRepository(':memory:', { analyticsRepository: repo });
    try {
      const chk = sha256Hex('doc-bclass');
      const ts = '2024-01-01T10:00:00+05:30';
      await repo.exec("INSERT INTO issuer_entity VALUES ('iss-1', CURRENT_TIMESTAMP)");
      await repo.exec("INSERT INTO issuer_entity VALUES ('iss-empty', CURRENT_TIMESTAMP)");
      await repo.exec(
        "INSERT INTO raw_source_file VALUES ('f1','NSE','d','f.csv',?,'a/f',?,DATE '2024-01-01','t','approved',NULL)",
        [chk, ts],
      );
      await repo.exec(
        "INSERT INTO source_document_revision VALUES ('d1','NSE','d','f.csv','f1',?,1,DATE '2024-01-01',DATE '2024-01-01',?,?, 'p1',?,'$',NULL,NULL)",
        [chk, ts, ts, ts],
      );
      for (const day of ['2024-01-02', '2024-01-03', '2024-01-04', '2024-01-05', '2024-06-01']) {
        await repo.exec(
          "INSERT INTO exchange_trading_session VALUES ('NSE', ?, TRUE, 'regular', 'c1', 'd1')",
          [day],
        );
      }

      // 1. No matching reviews -> unclassified
      expect(
        await reviews.businessClassAsOf({
          entityId: 'iss-empty',
          sessionDate: '2024-01-02',
          cutoff: '2024-01-02T15:30:00+05:30',
          exchange: 'NSE',
          availabilityMode: 'public_as_of',
          calendarVersion: 'c1',
        }),
      ).toBe('unclassified');

      // 2. Level 1: Approved industrial on 2024-01-02
      await reviews.appendBusinessClassificationReview({
        entityId: 'iss-1',
        businessClass: 'industrial',
        validFrom: '2020-01-01',
        validTo: '2024-05-01',
        reviewer: 'op',
        rationale: 'r1 approved',
        sourceDocumentId: 'd1',
        locator: 'l1',
        reviewStatus: 'approved',
        reviewedAt: '2024-01-02T10:00:00+05:30',
      });

      // 3. Level 2: Superseded by rejected on 2024-01-03
      await reviews.appendBusinessClassificationReview({
        entityId: 'iss-1',
        businessClass: 'industrial',
        validFrom: '2020-01-01',
        validTo: '2024-05-01',
        reviewer: 'op',
        rationale: 'r2 rejected',
        sourceDocumentId: 'd1',
        locator: 'l2',
        reviewStatus: 'rejected',
        reviewedAt: '2024-01-03T10:00:00+05:30',
      });

      // Historical screen at 2024-01-02 cutoff (before r2 was recorded) still sees 'industrial'
      expect(
        await reviews.businessClassAsOf({
          entityId: 'iss-1',
          sessionDate: '2024-01-02',
          cutoff: '2024-01-02T15:30:00+05:30',
          exchange: 'NSE',
          availabilityMode: 'public_as_of',
          calendarVersion: 'c1',
        }),
      ).toBe('industrial');

      // Screen at 2024-01-03 cutoff (after r2 rejection) sees 'unclassified'
      expect(
        await reviews.businessClassAsOf({
          entityId: 'iss-1',
          sessionDate: '2024-01-03',
          cutoff: '2024-01-03T15:30:00+05:30',
          exchange: 'NSE',
          availabilityMode: 'public_as_of',
          calendarVersion: 'c1',
        }),
      ).toBe('unclassified');

      // 4. Level 3: Re-approved as financial on 2024-01-04 for the same interval
      await reviews.appendBusinessClassificationReview({
        entityId: 'iss-1',
        businessClass: 'financial',
        validFrom: '2020-01-01',
        validTo: '2024-05-01',
        reviewer: 'op',
        rationale: 'r3 financial',
        sourceDocumentId: 'd1',
        locator: 'l3',
        reviewStatus: 'approved',
        reviewedAt: '2024-01-04T10:00:00+05:30',
      });
      expect(
        await reviews.businessClassAsOf({
          entityId: 'iss-1',
          sessionDate: '2024-01-04',
          cutoff: '2024-01-04T15:30:00+05:30',
          exchange: 'NSE',
          availabilityMode: 'public_as_of',
          calendarVersion: 'c1',
        }),
      ).toBe('financial');

      // 5. Rejected review on a DIFFERENT interval (2024-05-02..null) does not affect 2024-01-04
      await reviews.appendBusinessClassificationReview({
        entityId: 'iss-1',
        businessClass: 'industrial',
        validFrom: '2024-05-02',
        validTo: null,
        reviewer: 'op',
        rationale: 'r4 rejected future interval',
        sourceDocumentId: 'd1',
        locator: 'l4',
        reviewStatus: 'rejected',
        reviewedAt: '2024-01-04T11:00:00+05:30',
      });
      expect(
        await reviews.businessClassAsOf({
          entityId: 'iss-1',
          sessionDate: '2024-01-04',
          cutoff: '2024-01-04T15:30:00+05:30',
          exchange: 'NSE',
          availabilityMode: 'public_as_of',
          calendarVersion: 'c1',
        }),
      ).toBe('financial');

      // 6. Competing approved leaves covering 2024-01-05 (inserted directly to simulate branching) -> unclassified
      reviews.client.run(
        `INSERT INTO issuer_business_classification_review_revision
         VALUES ('comp-leaf', 'iss-1', 'industrial', '2020-01-01', '2024-05-01', 'approved', 'op',
                 '2024-01-05T10:00:00+05:30', '2024-01-05T10:00:00+05:30', 'competing', 'd1', 'f.csv', ?, 'l5', NULL)`,
        chk,
      );
      expect(
        await reviews.businessClassAsOf({
          entityId: 'iss-1',
          sessionDate: '2024-01-05',
          cutoff: '2024-01-05T15:30:00+05:30',
          exchange: 'NSE',
          availabilityMode: 'public_as_of',
          calendarVersion: 'c1',
        }),
      ).toBe('unclassified');
    } finally {
      reviews.close();
      repo.close();
    }
  });
});

describe('Finding 3 Remediation: CommonJS Bundle Compatibility & Path with Spaces Resolution', () => {
  it('bundles @hamsa/database as CommonJS without import.meta.url defines and initializes DuckDB + SQLite from a path with spaces', async () => {
    const tmpWithSpaces = fs.mkdtempSync(
      path.join(os.tmpdir(), 'hamsa suite path with spaces '),
    );
    try {
      const bundleRes = await esbuild.build({
        entryPoints: [path.resolve('packages/database/src/index.ts')],
        bundle: true,
        platform: 'node',
        target: 'node22',
        format: 'cjs',
        external: ['@duckdb/node-api', '@duckdb/*'],
        write: false,
      });

      const cjsCode = new TextDecoder().decode(bundleRes.outputFiles[0]!.contents);
      const bundleFile = path.join(tmpWithSpaces, 'database-bundle.cjs');
      fs.writeFileSync(bundleFile, cjsCode, 'utf-8');

      const req = createRequire(path.resolve('package.json'));
      const modExports: Record<string, unknown> = {};
      const modObj = { exports: modExports };
      const wrapperFn = new Function(
        'exports',
        'require',
        'module',
        '__filename',
        '__dirname',
        cjsCode,
      );
      wrapperFn(modExports, req, modObj, bundleFile, tmpWithSpaces);

      const BundledDuckRepo = (modObj.exports as { DuckDBRepository: typeof DuckDBRepository })
        .DuckDBRepository;
      const BundledDossierRepo = (
        modObj.exports as { DossierReviewRepository: typeof DossierReviewRepository }
      ).DossierReviewRepository;

      const duckDbFile = path.join(tmpWithSpaces, 'sub folder', 'test analytics.duckdb');
      const sqliteDbFile = path.join(tmpWithSpaces, 'sub folder', 'test reviews.sqlite3');

      const repo = await BundledDuckRepo.create(duckDbFile);
      const reviews = new BundledDossierRepo(sqliteDbFile, { analyticsRepository: repo });
      try {
        const ver = await repo.fetchone('SELECT current_version FROM schema_metadata');
        expect(ver?.[0]).toBe(13);
        reviews.setAppSetting('bundle_mode', 'cjs_verified');
        expect(reviews.getAppSetting('bundle_mode')).toBe('cjs_verified');
      } finally {
        reviews.close();
        repo.close();
      }
    } finally {
      fs.rmSync(tmpWithSpaces, { recursive: true, force: true });
    }
  });
});

describe('Finding 4 Remediation: CrossDatabaseUnitOfWork Savepoint Participation, Compensation Errors & Journal', () => {
  it('rolls back SQLite append* operations when a subsequent DuckDB operation fails inside CrossDatabaseUnitOfWork', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-rem-uow-'));
    const repo = await DuckDBRepository.create(path.join(tmpDir, 'uow.duckdb'));
    const reviews = new DossierReviewRepository(path.join(tmpDir, 'uow.sqlite3'), {
      analyticsRepository: repo,
    });
    try {
      await repo.exec("INSERT INTO issuer_entity VALUES ('iss-uow', CURRENT_TIMESTAMP)");

      // Scenario 3: SQLite appendWatchlistEvent & appendReview succeed, then DuckDB fails -> BOTH roll back!
      await expect(
        CrossDatabaseUnitOfWork.run(repo, reviews, async () => {
          await reviews.appendWatchlistEvent({
            entityId: 'iss-uow',
            status: 'watch',
            reviewer: 'op',
            rationale: 'Should roll back on DuckDB failure',
          });
          await reviews.appendReview({
            entityId: 'iss-uow',
            filterKey: 'gap',
            status: 'Unproven',
            reviewer: 'op',
            rationale: 'Should also roll back on DuckDB failure',
          });
          // Now trigger DuckDB failure (invalid ISIN in replaceEligibleUniverse)
          await repo.replaceEligibleUniverse([
            ['INVALID_ISIN', 'BAD', 'Bad Co', 'NSE', 'EQ', 100, 10.0, null, null, 10, false],
          ]);
        }),
      ).rejects.toThrow(RepositoryIntegrityError);

      // Verify SQLite rows were genuinely rolled back!
      expect(reviews.watchlist()).toHaveLength(0);
      expect(reviews.history('iss-uow')).toHaveLength(0);

      // Scenario 8 & 10: Retry after partial failure with multiple valid operations succeeds cleanly
      await CrossDatabaseUnitOfWork.run(repo, reviews, async () => {
        await reviews.appendWatchlistEvent({
          entityId: 'iss-uow',
          status: 'research_priority',
          reviewer: 'op',
          rationale: 'Clean retry',
        });
        await reviews.appendReview({
          entityId: 'iss-uow',
          filterKey: 'gap',
          status: 'Unproven',
          reviewer: 'op',
          rationale: 'Clean retry review',
        });
        await repo.replaceEligibleUniverse([
          [
            'INE062A01020',
            'SBIN',
            'State Bank of India',
            'NSE',
            'EQ',
            8924611934,
            1.0,
            '2026-01-01',
            '2026-11-09',
            211,
            true,
          ],
        ]);
      });

      expect(reviews.watchlist()).toHaveLength(1);
      expect(reviews.history('iss-uow')).toHaveLength(1);
      expect(CrossDatabaseUnitOfWork.inspectRecoveryJournal(reviews.path)).toBeNull();
    } finally {
      reviews.close();
      repo.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('surfaces compensation failures as UowCompensationError, records split-commit journal on post-DuckDB commit failure, and rejects unowned outer transactions', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-rem-uow2-'));
    const sqlitePath = path.join(tmpDir, 'uow2.sqlite3');
    const repo = await DuckDBRepository.create(path.join(tmpDir, 'uow2.duckdb'));
    const reviews = new DossierReviewRepository(sqlitePath, {
      analyticsRepository: repo,
    });
    try {
      await repo.exec("INSERT INTO issuer_entity VALUES ('iss-uow2', CURRENT_TIMESTAMP)");

      // Scenario 6: Compensation callback failure is surfaced as UowCompensationError
      await expect(
        CrossDatabaseUnitOfWork.run(repo, reviews, async (uow) => {
          uow.registerCompensation(() => {
            throw new Error('compensation-failure-1');
          });
          throw new Error('primary-work-failure');
        }),
      ).rejects.toThrow(UowCompensationError);

      // Scenario 5 & 7: Interruption after DuckDB commit but before SQLite commit writes INCOMPLETE_SPLIT_COMMIT journal and runs compensations
      const compRan: string[] = [];
      await expect(
        CrossDatabaseUnitOfWork.run(
          repo,
          reviews,
          async (uow) => {
            uow.registerCompensation(async () => {
              compRan.push('reverted-duckdb-commit');
              await repo.exec("DELETE FROM issuer_entity WHERE entity_id = 'iss-split'");
            });
            await repo.exec("INSERT INTO issuer_entity VALUES ('iss-split', CURRENT_TIMESTAMP)");
            await reviews.appendWatchlistEvent({
              entityId: 'iss-uow2',
              status: 'watch',
              reviewer: 'op',
              rationale: 'Pending SQLite commit',
            });
          },
          {
            preSqliteCommitHook: () => {
              throw new Error('simulated-crash-between-duckdb-and-sqlite-commits');
            },
          },
        ),
      ).rejects.toThrow(/simulated-crash-between-duckdb-and-sqlite-commits/);

      expect(compRan).toEqual(['reverted-duckdb-commit']);
      const journal = CrossDatabaseUnitOfWork.inspectRecoveryJournal(sqlitePath);
      expect(journal?.stage).toBe('INCOMPLETE_SPLIT_COMMIT');
      expect(reviews.watchlist()).toHaveLength(0);
      const splitRow = await repo.fetchone(
        "SELECT count(*) FROM issuer_entity WHERE entity_id = 'iss-split'",
      );
      expect(Number(splitRow?.[0] ?? 0)).toBe(0);
      CrossDatabaseUnitOfWork.clearRecoveryJournal(sqlitePath);

      // Scenario 11: UoW refuses to start inside an already-open unowned SQLite transaction
      reviews.client.beginTransaction();
      try {
        await expect(
          CrossDatabaseUnitOfWork.run(repo, reviews, async () => {
            // Should not reach here
          }),
        ).rejects.toThrow(/already-active repository transaction/);
      } finally {
        reviews.client.rollbackTransaction();
      }
    } finally {
      reviews.close();
      repo.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Findings 5, 6, 7 & 8 Remediation: Crosscheck Registry, Block Comments, Concurrent Tx, Atomic SHP & Full Method Coverage', () => {
  it('verifies registerLocalCrosscheckFile (Finding 5) and block-comment SQL binding + concurrent Promise.all writes (Finding 6)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-rem-f56-'));
    const repo = await DuckDBRepository.create(':memory:');
    try {
      // Finding 5: registerLocalCrosscheckFile
      const equityFile = path.join(tmpDir, 'EQUITY_L.csv');
      fs.writeFileSync(equityFile, 'SYMBOL,NAME OF COMPANY,SERIES,ISIN NUMBER\nSBIN,SBI,EQ,INE062A01020\n', 'utf-8');
      const archiveRoot = path.join(tmpDir, 'archive');

      const reg1 = await repo.registerLocalCrosscheckFile(equityFile, {
        archiveRoot,
        dataset: 'nse_equity_l',
        sourceIdentifier: 'EQUITY_L.csv',
        retentionAuthorized: true,
      });
      expect(reg1.duplicate).toBe(false);
      expect(reg1.sourceDocumentId).toBe('');

      // Same content with different filename is detected as duplicate
      const copyFile = path.join(tmpDir, 'EQUITY_L_copy.csv');
      fs.copyFileSync(equityFile, copyFile);
      const reg2 = await repo.registerLocalCrosscheckFile(copyFile, {
        archiveRoot,
        dataset: 'nse_equity_l',
        sourceIdentifier: 'EQUITY_L.csv',
        retentionAuthorized: true,
      });
      expect(reg2.duplicate).toBe(true);
      expect(reg2.sourceFileId).toBe(reg1.sourceFileId);

      // Confirm zero source_document_revision rows were created
      const docCnt = await repo.fetchone('SELECT count(*) FROM source_document_revision');
      expect(Number(docCnt?.[0] ?? 0)).toBe(0);

      // Missing file / unauthorized retention rejected
      await expect(
        repo.registerLocalCrosscheckFile(path.join(tmpDir, 'missing.csv'), {
          archiveRoot,
          dataset: 'nse_equity_l',
          sourceIdentifier: 'missing',
          retentionAuthorized: true,
        }),
      ).rejects.toThrow(RepositoryIntegrityError);

      await expect(
        repo.registerLocalCrosscheckFile(equityFile, {
          archiveRoot,
          dataset: 'nse_equity_l',
          sourceIdentifier: 'EQUITY_L.csv',
          retentionAuthorized: false,
        }),
      ).rejects.toThrow(/explicit user authorization/);

      // Finding 6A: Block comments /* ... ? ... */ and nested block comments in bindDuckDBSqlParams
      const boundSql = bindDuckDBSqlParams(
        "SELECT /* comment with ? and /* nested ? */ still comment */ ?, 'literal ? '' ? ' AS lit, -- line ? comment\n ? AS second_param",
        ['val-1', 42],
      );
      expect(boundSql).toContain("'val-1'");
      expect(boundSql).toContain('42 AS second_param');
      const commentQuery = await repo.fetchone(
        'SELECT /* ignore ? in block comment */ ? AS col1, /* another ? */ ? AS col2',
        ['alpha', 'beta'],
      );
      expect(commentQuery).toEqual(['alpha', 'beta']);

      // Finding 6B: Concurrent Promise.all transactions where one fails while others wait
      const results = await Promise.allSettled([
        repo.appendUnitConversionRule({
          conversionRuleId: 'rule-concurrent-1',
          sourceUnit: 'INR_LAKH',
          canonicalUnit: 'INR',
          dimension: 'currency',
          multiplier: '100000',
          ruleDescription: 'Lakh to INR',
          ruleVersion: 'v1',
          reviewStatus: 'pending',
        }),
        // Failing concurrent write (negative multiplier)
        repo.appendUnitConversionRule({
          conversionRuleId: 'rule-concurrent-bad',
          sourceUnit: 'INR_BAD',
          canonicalUnit: 'INR',
          dimension: 'currency',
          multiplier: '-5',
          ruleDescription: 'Bad rule',
          ruleVersion: 'v1',
          reviewStatus: 'pending',
        }),
        repo.appendUnitConversionRule({
          conversionRuleId: 'rule-concurrent-2',
          sourceUnit: 'INR_CRORE',
          canonicalUnit: 'INR',
          dimension: 'currency',
          multiplier: '10000000',
          ruleDescription: 'Crore to INR',
          ruleVersion: 'v1',
          reviewStatus: 'pending',
        }),
      ]);
      expect(results[0]?.status).toBe('fulfilled');
      expect(results[1]?.status).toBe('rejected');
      expect(results[2]?.status).toBe('fulfilled');

      const rulesInDb = await repo.fetchall(
        'SELECT conversion_rule_id FROM unit_conversion_rule_revision ORDER BY conversion_rule_id',
      );
      expect(rulesInDb).toEqual([['rule-concurrent-1'], ['rule-concurrent-2']]);
    } finally {
      repo.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('verifies atomic SHP replacement (Finding 7) and all remaining repository methods & reconciliation outcomes (Finding 8)', async () => {
    const repo = await DuckDBRepository.create(':memory:');
    const reviews = new DossierReviewRepository(':memory:', { analyticsRepository: repo });
    try {
      await repo.exec(
        `INSERT INTO security_universe_registry (
          isin, symbol, company_name, exchange, series, operational_state, registered_at, updated_at
        ) VALUES ('INE455K01017', 'POLYCAB', 'Polycab India Ltd', 'NSE', 'EQ', 'ELIGIBLE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      );

      // Taxonomy & Structural Unlock replacements
      const [gCnt, mCnt] = await repo.replaceTaxonomyDefinitionsAndMappings(
        [
          [
            'grp-cables',
            'CABLES',
            'Cables & Wires',
            'idx-infra',
            'INDUSTRY_197',
            3,
            'Cables description',
          ],
        ],
        [
          [
            'map-1',
            'INE455K01017',
            'POLYCAB',
            'grp-cables',
            true,
            '["CABLES"]',
            '2026-01-01',
            null,
            'op',
          ],
        ],
      );
      expect([gCnt, mCnt]).toEqual([1, 1]);

      const unlockCnt = await repo.replaceStructuralUnlockLedger([
        [
          'un-1',
          'INE455K01017',
          'POLYCAB',
          'BAND_EXPANSION',
          '5%',
          '20%',
          '2026-10-01',
          '2026-10-05',
          'LIVE_UNLOCKED',
          'Band expanded',
          'grp-cables',
        ],
      ]);
      expect(unlockCnt).toBe(1);

      // Finding 7: Atomic SHP replacement preserves existing data and unique index on duplicate/invalid batch
      const nowIso = '2026-11-09T10:00:00+05:30';
      const shpCnt = await repo.replaceShareholdingPatternRevisions([
        [
          'shp-1',
          'INE455K01017',
          'POLYCAB',
          '2026-09-30',
          150000000,
          94000000,
          0,
          20000000,
          22000000,
          5000000,
          9000000,
          130000,
          nowIso,
          null,
          nowIso,
        ],
      ]);
      expect(shpCnt).toBe(1);

      // Attempt batch with duplicate (isin, quarter_end) -> rejected atomically, existing row & index preserved!
      await expect(
        repo.replaceShareholdingPatternRevisions([
          [
            'shp-dup-1',
            'INE455K01017',
            'POLYCAB',
            '2026-09-30',
            150000000,
            94000000,
            0,
            20000000,
            22000000,
            5000000,
            9000000,
            130000,
            nowIso,
            null,
            nowIso,
          ],
          [
            'shp-dup-2',
            'INE455K01017',
            'POLYCAB',
            '2026-09-30',
            150000000,
            94000000,
            0,
            20000000,
            22000000,
            5000000,
            9000000,
            130000,
            nowIso,
            null,
            nowIso,
          ],
        ]),
      ).rejects.toThrow(RepositoryIntegrityError);

      const shpStill = await repo.fetchall(
        'SELECT shp_revision_id FROM shareholding_pattern_revision',
      );
      expect(shpStill).toEqual([['shp-1']]);

      // Verify unique index uq_shp_isin_quarter is still active
      await expect(
        repo.exec(
          `INSERT INTO shareholding_pattern_revision VALUES
           ('shp-violate', 'INE455K01017', 'POLYCAB', DATE '2026-09-30', 150000000, 94000000, 0, 20000000, 22000000, 5000000, 9000000, 130000, CURRENT_TIMESTAMP, NULL, CURRENT_TIMESTAMP)`,
        ),
      ).rejects.toThrow();

      // Finding 8: Reconciliation modes (unmatched_secondary, discrepancy, not_compared, unmatched_official) + inspection methods
      const chk = sha256Hex('doc-rec');
      const ts = '2024-01-05T10:00:00+05:30';
      await repo.exec(
        "INSERT INTO raw_source_file VALUES ('f-nse','NSE','eod','n.csv',?,'a/n',?,DATE '2024-01-05','t','approved',NULL)",
        [chk, ts],
      );
      await repo.exec(
        "INSERT INTO source_document_revision VALUES ('d-nse','NSE','eod','n.csv','f-nse',?,1,DATE '2024-01-05',DATE '2024-01-05',?,?, 'p1',?,'$',NULL,NULL)",
        [chk, ts, ts, ts],
      );
      const chk2 = sha256Hex('doc-tej');
      await repo.exec(
        "INSERT INTO raw_source_file VALUES ('f-tej','TejHQ','eod','t.csv',?,'a/t',?,DATE '2024-01-05','t','approved',NULL)",
        [chk2, ts],
      );
      await repo.exec(
        "INSERT INTO source_document_revision VALUES ('d-tej','TejHQ','eod','t.csv','f-tej',?,1,DATE '2024-01-05',DATE '2024-01-05',?,?, 'p1',?,'$',NULL,NULL)",
        [chk2, ts, ts, ts],
      );

      const cand = await repo.appendSecurityIdentityCandidate({
        issuerEntityId: 'iss-poly',
        securityId: 'sec-poly',
        listingId: 'list-poly',
        exchange: 'NSE',
        exchangeInstrumentId: 'POLYCAB',
        isin: 'INE455K01017',
        legalName: 'Polycab India Ltd',
        identityObservedFrom: '2019-04-16',
        sourceDocumentId: 'd-nse',
        sourceLocator: 'r:1',
      });
      await repo.appendSecurityIdentifierReview({
        identifierRevisionId: cand.identifier_revision_id,
        reviewStatus: 'approved',
        reviewer: 'op',
        reviewerActorType: 'human',
        evidenceSourceDocumentId: 'd-nse',
        evidenceLocator: 'r:1',
      });
      await repo.appendExchangeListingRevision({
        listing_revision_id: 'lrev-poly',
        listing_id: 'list-poly',
        symbol: 'POLYCAB',
        series: 'EQ',
        status: 'active',
        effective_from: '2019-04-16',
        source_document_id: 'd-nse',
        extraction_locator: 'r:1',
        parser_version: 'p1',
      });
      await repo.appendListingClassificationSnapshot({
        listing_classification_snapshot_id: 'snap-poly',
        listing_id: 'list-poly',
        exchange: 'NSE',
        source_document_id: 'd-nse',
        source_snapshot_date: '2024-01-05',
        raw_isin: 'INE455K01017',
        raw_symbol: 'POLYCAB',
        parser_version: 'p1',
        extraction_locator: 'r:1',
      });

      expect(await repo.securityIdentityRevisions('sec-poly')).toHaveLength(1);
      expect(await repo.exchangeListingRevisions('list-poly')).toHaveLength(1);
      expect(await repo.classificationSnapshots('list-poly')).toHaveLength(1);

      const procNseRow = await repo.fetchone(
        "SELECT processing_revision_id FROM source_document_processing_revision WHERE source_document_id = 'd-nse'",
      );
      const procNse = String(procNseRow![0]);
      await repo.exec(
        "INSERT INTO source_document_processing_revision VALUES ('proc-tej','d-tej','p1',1,?, ?, NULL,'succeeded',1,0,0,NULL,NULL)",
        [ts, ts],
      );

      await repo.appendEodPriceObservation({
        observation_id: 'eod-poly-off',
        security_id: 'sec-poly',
        listing_id: 'list-poly',
        exchange: 'NSE',
        trade_date: '2024-01-05',
        open_raw: new HamsaDecimal('5000'),
        high_raw: new HamsaDecimal('5100'),
        low_raw: new HamsaDecimal('4950'),
        close_raw: new HamsaDecimal('5050'),
        volume_raw: new HamsaDecimal('10000'),
        turnover_raw: new HamsaDecimal('50500000'),
        source_document_id: 'd-nse',
        source_identifier: 'n.csv',
        checksum_sha256: chk,
        parser_version: 'p1',
        extraction_timestamp: ts,
        extraction_locator: 'r:1',
        quality_status: 'observed',
        extraction_revision_id: procNse,
      });
      await repo.appendEodPriceObservation({
        observation_id: 'eod-poly-sec-diff',
        security_id: 'sec-poly',
        listing_id: 'list-poly',
        exchange: 'NSE',
        trade_date: '2024-01-05',
        open_raw: new HamsaDecimal('5000'),
        high_raw: new HamsaDecimal('5100'),
        low_raw: new HamsaDecimal('4950'),
        close_raw: new HamsaDecimal('5052.50'), // Discrepancy of +2.50
        volume_raw: new HamsaDecimal('10000'),
        turnover_raw: new HamsaDecimal('50500000'),
        source_document_id: 'd-tej',
        source_identifier: 't.csv',
        checksum_sha256: chk2,
        parser_version: 'p1',
        extraction_timestamp: ts,
        extraction_locator: 'r:1',
        quality_status: 'observed',
        extraction_revision_id: 'proc-tej',
      });

      const streamPoly = DuckDBRepository.eodReconciliationStreamId(
        'NSE',
        'list-poly',
        '2024-01-05',
      );
      // 1. unmatched_secondary first
      const [, outUnmatched] = await repo.appendEodObservationReconciliation({
        reconciliationId: 'rec-poly-1',
        comparisonStreamId: streamPoly,
        comparatorVersion: 'eod-raw-ohlcv-turnover-v1',
        matchStatus: 'unmatched_secondary',
        secondaryObservationId: 'eod-poly-sec-diff',
        notComparedReasonCode: 'official_pending',
      });
      expect(outUnmatched).toBe('not_compared');

      // 2. Reusing stream without supersedesReconciliationId is rejected
      await expect(
        repo.appendEodObservationReconciliation({
          reconciliationId: 'rec-poly-no-sup',
          comparisonStreamId: streamPoly,
          comparatorVersion: 'eod-raw-ohlcv-turnover-v1',
          matchStatus: 'matched',
          officialObservationId: 'eod-poly-off',
          secondaryObservationId: 'eod-poly-sec-diff',
        }),
      ).rejects.toThrow(/must supersede the active result/);

      // 3. Supersede with matched discrepancy
      const [, outDisc] = await repo.appendEodObservationReconciliation({
        reconciliationId: 'rec-poly-2',
        comparisonStreamId: streamPoly,
        comparatorVersion: 'eod-raw-ohlcv-turnover-v1',
        matchStatus: 'matched',
        officialObservationId: 'eod-poly-off',
        secondaryObservationId: 'eod-poly-sec-diff',
        supersedesReconciliationId: 'rec-poly-1',
      });
      expect(outDisc).toBe('discrepancy');

      // DossierReviewRepository: evidenceFor & currentEngineEvidenceReviews
      const revId = await reviews.appendReview({
        entityId: 'iss-poly',
        filterKey: 'real_buyers',
        status: 'Pass',
        reviewer: 'op',
        rationale: 'Verified buyers',
        evidence: [
          {
            sourceDocumentId: 'd-nse',
            sourceIdentifier: 'n.csv',
            checksumSha256: chk,
            locator: 'p:1',
            note: 'Order book citation',
          },
        ],
      });
      expect(reviews.evidenceFor(revId)).toHaveLength(1);

      await reviews.appendEngineEvidenceReview({
        entityId: 'iss-poly',
        evidenceKey: 'commissioning',
        reviewStatus: 'approved',
        validFrom: '2024-01-01',
        reviewer: 'op',
        rationale: 'Plant commissioned',
        sourceDocumentId: 'd-nse',
        locator: 'p:2',
      });
      expect(reviews.currentEngineEvidenceReviews('iss-poly')).toHaveLength(1);
    } finally {
      reviews.close();
      repo.close();
    }
  });
});
