/**
 * HAMSA-Suite — Database Connection & Scoped Session Manager (`DatabaseManager`)
 * Direct TypeScript equivalent of `src/hamsa/db/connection.py`.
 * Releases Windows exclusive file locks (`dwShareMode=0`) cleanly at session exit.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseConnectionError, type DatabaseSettings } from '@hamsa/shared';
import { DossierReviewRepository } from './dossier-repository.js';
import { HamsaDuckDBClient } from './duckdb-client.js';
import { DuckDBRepository } from './duckdb-repository.js';
import { HamsaSqliteClient } from './sqlite-client.js';

export class DatabaseManager {
  private readonly settings: DatabaseSettings;
  private sharedDuckClient: HamsaDuckDBClient | null = null;
  private sharedSqliteClient: HamsaSqliteClient | null = null;
  private isClosed = false;

  constructor(settings: DatabaseSettings) {
    this.settings = settings;
    this.verifyPaths();
  }

  private verifyPaths(): void {
    if (!this.settings.readOnly) {
      if (this.settings.duckdbPath !== ':memory:') {
        fs.mkdirSync(path.dirname(path.resolve(this.settings.duckdbPath)), {
          recursive: true,
        });
      }
      if (this.settings.sqlitePath !== ':memory:') {
        fs.mkdirSync(path.dirname(path.resolve(this.settings.sqlitePath)), {
          recursive: true,
        });
      }
    }
  }

  public async getDuckdb(): Promise<HamsaDuckDBClient> {
    if (this.isClosed) {
      throw new DatabaseConnectionError('DatabaseManager has already been closed.');
    }
    if (!this.sharedDuckClient) {
      this.sharedDuckClient = new HamsaDuckDBClient({
        dbPath: this.settings.duckdbPath,
        readOnly: this.settings.readOnly,
        maxMemory: this.settings.maxMemory,
        threads: this.settings.threads,
      });
      await this.sharedDuckClient.connect();
    }
    return this.sharedDuckClient;
  }

  public getSqlite(): HamsaSqliteClient {
    if (this.isClosed) {
      throw new DatabaseConnectionError('DatabaseManager has already been closed.');
    }
    if (!this.sharedSqliteClient) {
      this.sharedSqliteClient = new HamsaSqliteClient({
        dbPath: this.settings.sqlitePath,
        readOnly: this.settings.readOnly,
      });
      this.sharedSqliteClient.connect();
    }
    return this.sharedSqliteClient;
  }

  public releaseSharedDuckdb(): void {
    if (this.sharedDuckClient) {
      try {
        this.sharedDuckClient.close();
      } catch {
        // Ignore teardown error
      } finally {
        this.sharedDuckClient = null;
      }
    }
  }

  /**
   * Execute work inside a scoped `(DuckDBRepository, DossierReviewRepository)` session
   * and close both handles immediately in `finally` so Windows never holds a persistent file lock.
   */
  public async withSession<T>(
    options: { readOnly?: boolean },
    fn: (repo: DuckDBRepository, reviews: DossierReviewRepository) => Promise<T>,
  ): Promise<T> {
    if (this.isClosed) {
      throw new DatabaseConnectionError('DatabaseManager has already been closed.');
    }
    const readOnly = options.readOnly ?? true;
    this.releaseSharedDuckdb();

    const repo = await DuckDBRepository.create(this.settings.duckdbPath, {
      readOnly,
      maxMemory: this.settings.maxMemory,
      threads: this.settings.threads,
    });
    const reviews = new DossierReviewRepository(this.settings.sqlitePath, {
      readOnly,
      analyticsRepository: repo,
    });

    try {
      return await fn(repo, reviews);
    } finally {
      try {
        reviews.close();
      } catch {
        // Ignore teardown error
      }
      try {
        repo.close();
      } catch {
        // Ignore teardown error
      }
    }
  }

  public close(): void {
    if (this.isClosed) {
      return;
    }
    this.isClosed = true;
    this.releaseSharedDuckdb();
    if (this.sharedSqliteClient) {
      try {
        this.sharedSqliteClient.close();
      } catch {
        // Ignore teardown error
      } finally {
        this.sharedSqliteClient = null;
      }
    }
  }
}
