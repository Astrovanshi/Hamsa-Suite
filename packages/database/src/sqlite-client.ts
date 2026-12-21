/**
 * HAMSA-Suite — SQLite Human Review Ledger Client (`node:sqlite` Built-in)
 * Zero C++ addon compilation (`node-gyp` / Python-free) across Node 22/24 and Electron 35+.
 * Enforces fail-closed production database write-guard instrumentation and supports
 * nested SAVEPOINT transactions so `DossierReviewRepository` participates in `CrossDatabaseUnitOfWork`.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync as NodeDatabaseSync } from 'node:sqlite';
import { DatabaseConnectionError, RepositoryIntegrityError } from '@hamsa/shared';
import { assertDatabaseAccessAllowed } from './write-guard.js';

interface NodeSqliteModule {
  DatabaseSync: typeof NodeDatabaseSync;
}

function loadNativeSqlite(): NodeSqliteModule {
  const getBuiltin = (
    process as unknown as { getBuiltinModule?: (id: string) => NodeSqliteModule | undefined }
  ).getBuiltinModule;
  const mod = getBuiltin?.('node:sqlite');
  if (!mod || !mod.DatabaseSync) {
    throw new DatabaseConnectionError(
      'Built-in node:sqlite module is unavailable in this Node.js runtime (requires Node >= 22.5).',
    );
  }
  return mod;
}

export interface SqliteClientOptions {
  readonly dbPath: string;
  readonly readOnly?: boolean;
}

export class HamsaSqliteClient {
  private db: NodeDatabaseSync | null = null;
  private closed = false;
  private transactionDepth = 0;
  private savepointSeq = 0;
  public readonly dbPath: string;
  public readonly readOnly: boolean;

  constructor(options: SqliteClientOptions) {
    this.dbPath = options.dbPath;
    this.readOnly = options.readOnly ?? true;
    assertDatabaseAccessAllowed(this.dbPath, this.readOnly, 'sqlite');
  }

  public connect(): NodeDatabaseSync {
    if (this.closed) {
      throw new DatabaseConnectionError('SQLite client has already been closed.');
    }
    if (this.db) {
      return this.db;
    }
    assertDatabaseAccessAllowed(this.dbPath, this.readOnly, 'sqlite');
    try {
      if (this.dbPath !== ':memory:' && !this.readOnly) {
        fs.mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
      }
      const { DatabaseSync } = loadNativeSqlite();
      this.db = new DatabaseSync(this.dbPath, {
        readOnly: this.readOnly,
      });
      if (!this.readOnly) {
        this.db.exec('PRAGMA foreign_keys = ON;');
      }
      return this.db;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DatabaseConnectionError(
        `Failed to connect to SQLite (${this.dbPath}, readOnly=${this.readOnly}): ${msg}`,
      );
    }
  }

  public inTransaction(): boolean {
    return this.transactionDepth > 0;
  }

  public beginTransaction(): void {
    if (this.readOnly) {
      throw new RepositoryIntegrityError(
        'Cannot start transaction on a READ_ONLY SQLite connection.',
      );
    }
    if (this.transactionDepth > 0) {
      throw new RepositoryIntegrityError(
        'An outer SQLite transaction is already active; use transaction() for nested savepoints.',
      );
    }
    const conn = this.connect();
    conn.exec('BEGIN IMMEDIATE');
    this.transactionDepth = 1;
  }

  public commitTransaction(): void {
    if (this.transactionDepth === 0) {
      throw new RepositoryIntegrityError('No active SQLite transaction to commit.');
    }
    const conn = this.connect();
    try {
      conn.exec('COMMIT');
    } finally {
      this.transactionDepth = 0;
    }
  }

  public rollbackTransaction(): void {
    if (this.transactionDepth === 0) {
      return;
    }
    const conn = this.connect();
    try {
      conn.exec('ROLLBACK');
    } catch {
      // Ignore if SQLite already rolled back
    } finally {
      this.transactionDepth = 0;
    }
  }

  public exec(sql: string): void {
    if (this.readOnly) {
      throw new RepositoryIntegrityError(
        'Cannot execute mutating SQL on a READ_ONLY SQLite connection.',
      );
    }
    const conn = this.connect();
    conn.exec(sql);
  }

  public run(
    sql: string,
    ...params: Array<string | number | bigint | null>
  ): void {
    if (this.readOnly) {
      throw new RepositoryIntegrityError(
        'Cannot execute mutating SQL on a READ_ONLY SQLite connection.',
      );
    }
    const conn = this.connect();
    const stmt = conn.prepare(sql);
    stmt.run(...params);
  }

  public queryAll<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    ...params: Array<string | number | bigint | null>
  ): T[] {
    const conn = this.connect();
    const stmt = conn.prepare(sql);
    const rows = stmt.all(...params) as Array<Record<string, unknown>>;
    return rows.map((r) => ({ ...r }) as T);
  }

  public queryGet<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    ...params: Array<string | number | bigint | null>
  ): T | null {
    const conn = this.connect();
    const stmt = conn.prepare(sql);
    const row = stmt.get(...params) as Record<string, unknown> | undefined;
    return row ? ({ ...row } as T) : null;
  }

  /**
   * Execute synchronous work inside a transaction or nested SAVEPOINT:
   * - When `transactionDepth === 0`, opens a top-level `BEGIN IMMEDIATE` .. `COMMIT` / `ROLLBACK`.
   * - When `transactionDepth > 0` (e.g. inside `CrossDatabaseUnitOfWork`), opens a nested
   *   `SAVEPOINT` so the outer UoW retains full rollback authority until `uow.commit()`.
   */
  public transaction<T>(fn: () => T): T {
    if (this.readOnly) {
      throw new RepositoryIntegrityError(
        'Cannot start transaction on a READ_ONLY SQLite connection.',
      );
    }
    const conn = this.connect();
    if (this.transactionDepth === 0) {
      conn.exec('BEGIN IMMEDIATE');
      this.transactionDepth = 1;
      try {
        const result = fn();
        conn.exec('COMMIT');
        this.transactionDepth = 0;
        return result;
      } catch (err) {
        this.transactionDepth = 0;
        try {
          conn.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure
        }
        throw err;
      }
    } else {
      this.savepointSeq += 1;
      const spName = `hamsa_sp_${this.savepointSeq}`;
      conn.exec(`SAVEPOINT ${spName}`);
      this.transactionDepth += 1;
      try {
        const result = fn();
        this.transactionDepth -= 1;
        conn.exec(`RELEASE SAVEPOINT ${spName}`);
        return result;
      } catch (err) {
        this.transactionDepth -= 1;
        try {
          conn.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
          conn.exec(`RELEASE SAVEPOINT ${spName}`);
        } catch {
          // Ignore savepoint rollback failure
        }
        throw err;
      }
    }
  }

  public close(): void {
    this.closed = true;
    this.transactionDepth = 0;
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore teardown errors
      }
      this.db = null;
    }
  }
}

/**
 * Initialize a writable SQLite database with `sql/schemas/sqlite_schema.sql` (8 append-only review tables).
 */
export function applyCanonicalSqliteSchema(
  client: HamsaSqliteClient,
  sqlRootDir: string,
): { tableCount: number } {
  const schemaPath = path.join(sqlRootDir, 'schemas', 'sqlite_schema.sql');
  if (!fs.existsSync(schemaPath)) {
    throw new RepositoryIntegrityError(`Missing SQLite schema at ${schemaPath}`);
  }
  const sqlText = fs.readFileSync(schemaPath, 'utf-8');
  client.exec(sqlText);

  const tables = client.queryAll<{ cnt: number }>(
    "SELECT count(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  return {
    tableCount: Number(tables[0]?.cnt ?? 0),
  };
}
