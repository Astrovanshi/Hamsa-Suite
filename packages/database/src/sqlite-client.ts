/**
 * HAMSA-Suite — SQLite Human Review Ledger Client (`node:sqlite` Built-in)
 * Zero C++ addon compilation (`node-gyp` / Python-free) across Node 22/24 and Electron 35+.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync as NodeDatabaseSync } from 'node:sqlite';
import { DatabaseConnectionError, RepositoryIntegrityError } from '@hamsa/shared';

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
  public readonly dbPath: string;
  public readonly readOnly: boolean;

  constructor(options: SqliteClientOptions) {
    this.dbPath = options.dbPath;
    this.readOnly = options.readOnly ?? true;
  }

  public connect(): NodeDatabaseSync {
    if (this.db) {
      return this.db;
    }
    try {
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

  public exec(sql: string): void {
    if (this.readOnly) {
      throw new RepositoryIntegrityError(
        'Cannot execute mutating SQL on a READ_ONLY SQLite connection.',
      );
    }
    const conn = this.connect();
    conn.exec(sql);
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

  public close(): void {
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
