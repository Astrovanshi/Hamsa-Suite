/**
 * HAMSA-Suite — Cross-Database Unit of Work (`CrossDatabaseUnitOfWork`)
 * Direct TypeScript equivalent of `src/hamsa/db/unit_of_work.py`.
 *
 * Important Architectural Note:
 * DuckDB and SQLite are distinct embedded database engines and do not share a native
 * two-phase distributed ACID transaction. This coordinator reproduces the reference
 * implementation's exact commit, rollback, and reverse-order compensation semantics.
 */

import type { DossierReviewRepository } from './dossier-repository.js';
import type { DuckDBRepository } from './duckdb-repository.js';

export type CompensationCallback = () => void | Promise<void>;

export class CrossDatabaseUnitOfWork {
  public readonly duckRepo: DuckDBRepository;
  public readonly sqliteReviews: DossierReviewRepository;
  private readonly compensations: CompensationCallback[] = [];
  private active = false;

  constructor(duckRepo: DuckDBRepository, sqliteReviews: DossierReviewRepository) {
    this.duckRepo = duckRepo;
    this.sqliteReviews = sqliteReviews;
  }

  public static async run<T>(
    duckRepo: DuckDBRepository,
    sqliteReviews: DossierReviewRepository,
    work: (uow: CrossDatabaseUnitOfWork) => Promise<T>,
  ): Promise<T> {
    const uow = new CrossDatabaseUnitOfWork(duckRepo, sqliteReviews);
    await uow.begin();
    try {
      const result = await work(uow);
      await uow.commit();
      return result;
    } catch (err) {
      await uow.rollback();
      throw err;
    }
  }

  public async begin(): Promise<this> {
    await this.duckRepo.initialize();
    await this.duckRepo.exec('BEGIN TRANSACTION');
    this.active = true;
    return this;
  }

  public registerCompensation(fn: CompensationCallback): void {
    this.compensations.push(fn);
  }

  public async commit(): Promise<void> {
    if (!this.active) {
      return;
    }
    this.active = false;
    try {
      await this.duckRepo.exec('COMMIT');
      try {
        // If an explicit SQLite transaction is open, commit it; in autocommit mode this is a safe no-op
        this.sqliteReviews.client.connect().exec('COMMIT');
      } catch {
        // SQLite was in autocommit mode
      }
      this.compensations.length = 0;
    } catch (commitErr) {
      await this.executeRollbackAndCompensations();
      throw commitErr;
    }
  }

  public async rollback(): Promise<void> {
    if (!this.active) {
      return;
    }
    this.active = false;
    await this.executeRollbackAndCompensations();
  }

  private async executeRollbackAndCompensations(): Promise<void> {
    try {
      await this.duckRepo.exec('ROLLBACK');
    } catch {
      // Ignore if DuckDB transaction is already closed
    }
    try {
      this.sqliteReviews.client.connect().exec('ROLLBACK');
    } catch {
      // Ignore if SQLite has no active transaction
    }
    const reversed = [...this.compensations].reverse();
    this.compensations.length = 0;
    for (const comp of reversed) {
      try {
        await comp();
      } catch {
        // Continue running remaining compensations
      }
    }
  }
}
