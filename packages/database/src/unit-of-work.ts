/**
 * HAMSA-Suite — Cross-Database Unit of Work (`CrossDatabaseUnitOfWork`)
 * Direct TypeScript equivalent of `src/hamsa/db/unit_of_work.py` with:
 * 1. Top-level transaction ownership across BOTH DuckDB (`BEGIN TRANSACTION`) and SQLite (`BEGIN IMMEDIATE`).
 * 2. Nested `SAVEPOINT` participation for `DossierReviewRepository.append*` calls inside the UoW,
 *    ensuring SQLite writes roll back cleanly when a subsequent DuckDB step fails.
 * 3. Surfaced compensation failures (`UowCompensationError`) rather than silent swallowing.
 * 4. Durable two-stage commit journal (`<sqlitePath>.uow-journal.json` or in-memory journal)
 *    detecting and recording any process crash or commit failure between the DuckDB commit and SQLite commit.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import { RepositoryIntegrityError } from '@hamsa/shared';
import type { DossierReviewRepository } from './dossier-repository.js';
import type { DuckDBRepository } from './duckdb-repository.js';

export type CompensationCallback = () => void | Promise<void>;

export type UowJournalStage =
  | 'ACTIVE'
  | 'PREPARING_DUCKDB_COMMIT'
  | 'DUCKDB_COMMITTED_PENDING_SQLITE'
  | 'INCOMPLETE_SPLIT_COMMIT'
  | 'ROLLED_BACK'
  | 'COMPLETED';

export interface UowCommitJournalEntry {
  readonly uowId: string;
  readonly duckdbPath: string;
  readonly sqlitePath: string;
  readonly stage: UowJournalStage;
  readonly startedAtIso: string;
  readonly updatedAtIso: string;
  readonly errorSummary?: string;
}

export class UowCompensationError extends RepositoryIntegrityError {
  public readonly primaryError: unknown;
  public readonly compensationErrors: readonly Error[];

  constructor(
    message: string,
    primaryError: unknown,
    compensationErrors: readonly Error[],
  ) {
    super(message);
    this.name = 'UowCompensationError';
    this.primaryError = primaryError;
    this.compensationErrors = compensationErrors;
  }
}

const inMemoryJournalStore = new Map<string, UowCommitJournalEntry>();

export class CrossDatabaseUnitOfWork {
  public readonly uowId: string;
  public readonly duckRepo: DuckDBRepository;
  public readonly sqliteReviews: DossierReviewRepository;
  private readonly compensations: CompensationCallback[] = [];
  private active = false;
  private startedAtIso = '';
  private preSqliteCommitHook?: () => void | Promise<void>;

  constructor(
    duckRepo: DuckDBRepository,
    sqliteReviews: DossierReviewRepository,
    options?: { preSqliteCommitHook?: () => void | Promise<void> },
  ) {
    this.uowId = `uow-${crypto.randomUUID()}`;
    this.duckRepo = duckRepo;
    this.sqliteReviews = sqliteReviews;
    this.preSqliteCommitHook = options?.preSqliteCommitHook;
  }

  public static journalPathForSqlite(sqlitePath: string): string | null {
    const trimmed = sqlitePath.trim();
    if (!trimmed || trimmed === ':memory:') {
      return null;
    }
    return `${trimmed}.uow-journal.json`;
  }

  public static inspectRecoveryJournal(sqlitePath: string): UowCommitJournalEntry | null {
    const filePath = CrossDatabaseUnitOfWork.journalPathForSqlite(sqlitePath);
    if (filePath && fs.existsSync(filePath)) {
      try {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as UowCommitJournalEntry;
      } catch {
        return null;
      }
    }
    return inMemoryJournalStore.get(sqlitePath) ?? null;
  }

  public static clearRecoveryJournal(sqlitePath: string): void {
    inMemoryJournalStore.delete(sqlitePath);
    const filePath = CrossDatabaseUnitOfWork.journalPathForSqlite(sqlitePath);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // Ignore unlink error
      }
    }
  }

  private writeJournalStage(stage: UowJournalStage, errorSummary?: string): void {
    const entry: UowCommitJournalEntry = {
      uowId: this.uowId,
      duckdbPath: this.duckRepo.databasePath,
      sqlitePath: this.sqliteReviews.path,
      stage,
      startedAtIso: this.startedAtIso,
      updatedAtIso: new Date().toISOString(),
      ...(errorSummary ? { errorSummary } : {}),
    };
    const filePath = CrossDatabaseUnitOfWork.journalPathForSqlite(this.sqliteReviews.path);
    if (stage === 'COMPLETED' || stage === 'ROLLED_BACK') {
      inMemoryJournalStore.delete(this.sqliteReviews.path);
      if (filePath && fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // Ignore cleanup error
        }
      }
      return;
    }
    inMemoryJournalStore.set(this.sqliteReviews.path, entry);
    if (filePath) {
      try {
        fs.writeFileSync(filePath, JSON.stringify(entry, null, 2), 'utf-8');
      } catch {
        // Ignore journal write failure on read-only FS
      }
    }
  }

  public static async run<T>(
    duckRepo: DuckDBRepository,
    sqliteReviews: DossierReviewRepository,
    work: (uow: CrossDatabaseUnitOfWork) => Promise<T>,
    options?: { preSqliteCommitHook?: () => void | Promise<void> },
  ): Promise<T> {
    const uow = new CrossDatabaseUnitOfWork(duckRepo, sqliteReviews, options);
    await uow.begin();
    try {
      const result = await work(uow);
      await uow.commit();
      return result;
    } catch (err) {
      if (uow.active) {
        await uow.rollback(err);
      }
      throw err;
    }
  }

  public async begin(): Promise<this> {
    await this.duckRepo.initialize();
    if (this.duckRepo.inTransaction() || this.sqliteReviews.client.inTransaction()) {
      throw new RepositoryIntegrityError(
        'CrossDatabaseUnitOfWork cannot be started inside an already-active repository transaction; UoW must own the top-level transaction boundary.',
      );
    }
    await this.duckRepo.beginUowTransaction();
    try {
      this.sqliteReviews.client.beginTransaction();
    } catch (err) {
      await this.duckRepo.rollbackUowTransaction();
      throw err;
    }
    this.startedAtIso = new Date().toISOString();
    this.active = true;
    this.writeJournalStage('ACTIVE');
    return this;
  }

  public registerCompensation(fn: CompensationCallback): void {
    this.compensations.push(fn);
  }

  public async commit(): Promise<void> {
    if (!this.active) {
      throw new RepositoryIntegrityError('CrossDatabaseUnitOfWork is not active; cannot commit.');
    }
    this.active = false;
    let duckdbCommitted = false;

    try {
      this.writeJournalStage('PREPARING_DUCKDB_COMMIT');
      await this.duckRepo.commitUowTransaction();
      duckdbCommitted = true;

      this.writeJournalStage('DUCKDB_COMMITTED_PENDING_SQLITE');
      if (this.preSqliteCommitHook) {
        await this.preSqliteCommitHook();
      }
      this.sqliteReviews.client.commitTransaction();
      this.compensations.length = 0;
      this.writeJournalStage('COMPLETED');
    } catch (commitErr) {
      const errMsg = commitErr instanceof Error ? commitErr.message : String(commitErr);
      if (duckdbCommitted) {
        this.writeJournalStage('INCOMPLETE_SPLIT_COMMIT', errMsg);
      }
      await this.executeRollbackAndCompensations(commitErr, duckdbCommitted);
      throw commitErr;
    }
  }

  public async rollback(primaryError?: unknown): Promise<void> {
    if (!this.active) {
      return;
    }
    this.active = false;
    await this.executeRollbackAndCompensations(primaryError, false);
  }

  private async executeRollbackAndCompensations(
    primaryError: unknown,
    duckdbAlreadyCommitted: boolean,
  ): Promise<void> {
    if (!duckdbAlreadyCommitted) {
      try {
        await this.duckRepo.rollbackUowTransaction();
      } catch {
        // Ignore if DuckDB transaction already closed
      }
    }
    try {
      this.sqliteReviews.client.rollbackTransaction();
    } catch {
      // Ignore if SQLite transaction already closed
    }

    if (!duckdbAlreadyCommitted) {
      this.writeJournalStage('ROLLED_BACK');
    }

    const reversed = [...this.compensations].reverse();
    this.compensations.length = 0;
    const compErrors: Error[] = [];

    for (const comp of reversed) {
      try {
        await comp();
      } catch (compErr: unknown) {
        const errObj =
          compErr instanceof Error ? compErr : new Error(String(compErr));
        compErrors.push(errObj);
      }
    }

    if (compErrors.length > 0) {
      const summary = compErrors.map((e) => e.message).join('; ');
      const primaryMsg =
        primaryError instanceof Error
          ? primaryError.message
          : primaryError !== undefined
            ? String(primaryError)
            : 'explicit rollback';
      throw new UowCompensationError(
        `CrossDatabaseUnitOfWork rollback encountered ${compErrors.length} compensation failure(s) (${summary}) after primary error: ${primaryMsg}`,
        primaryError,
        compErrors,
      );
    }
  }
}
