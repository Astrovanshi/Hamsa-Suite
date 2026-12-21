/**
 * HAMSA-Suite — DuckDB Analytical Database Client (`@duckdb/node-api`)
 * Supports strict `READ_ONLY` mode (preventing Windows `dwShareMode=0` file locks),
 * fail-closed production database write-guard instrumentation, parameterized SQL binding,
 * and full Schema v1..v13 (64 tables) initialization on disposable databases.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Decimal } from 'decimal.js';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import {
  DatabaseConnectionError,
  RepositoryIntegrityError,
  ValidationError,
} from '@hamsa/shared';
import { assertDatabaseAccessAllowed } from './write-guard.js';

export type SqlParamValue =
  | string
  | number
  | bigint
  | boolean
  | Decimal
  | Date
  | null
  | undefined;

/**
 * Deterministically bind positional `?` parameters into SQL literals while ignoring `?` inside
 * single-quoted strings, double-quoted identifiers, or SQL comments.
 * Avoids `@duckdb/node-api` alpha's untyped-null C++ assertion while preserving full Decimal precision
 * and preventing SQL injection.
 */
export function bindDuckDBSqlParams(
  sql: string,
  params?: readonly SqlParamValue[],
): string {
  if (!params || params.length === 0) {
    return sql;
  }

  const formatParam = (val: SqlParamValue): string => {
    if (val === null || val === undefined) {
      return 'NULL';
    }
    if (typeof val === 'boolean') {
      return val ? 'TRUE' : 'FALSE';
    }
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        throw new RepositoryIntegrityError(`Non-finite numeric SQL parameter: ${val}`);
      }
      return String(val);
    }
    if (typeof val === 'bigint') {
      return val.toString();
    }
    if (Decimal.isDecimal(val)) {
      if (!val.isFinite()) {
        throw new RepositoryIntegrityError(`Non-finite Decimal SQL parameter: ${val.toString()}`);
      }
      return val.toString();
    }
    if (val instanceof Date) {
      if (Number.isNaN(val.getTime())) {
        throw new RepositoryIntegrityError('Invalid Date SQL parameter');
      }
      return `'${val.toISOString()}'`;
    }
    if (typeof val === 'string') {
      if (val.includes('\0')) {
        throw new ValidationError('SQL string parameter cannot contain null bytes');
      }
      const escaped = val.replace(/'/g, "''");
      return `'${escaped}'`;
    }
    const strVal = String(val).replace(/'/g, "''");
    return `'${strVal}'`;
  };

  let out = '';
  let paramIdx = 0;
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i]!;
    // Single-quoted string literal
    if (ch === "'") {
      out += ch;
      i++;
      while (i < len) {
        const c = sql[i]!;
        out += c;
        i++;
        if (c === "'") {
          if (i < len && sql[i] === "'") {
            out += sql[i]!;
            i++;
          } else {
            break;
          }
        }
      }
      continue;
    }
    // Double-quoted identifier
    if (ch === '"') {
      out += ch;
      i++;
      while (i < len) {
        const c = sql[i]!;
        out += c;
        i++;
        if (c === '"') {
          break;
        }
      }
      continue;
    }
    // Single-line comment --
    if (ch === '-' && i + 1 < len && sql[i + 1] === '-') {
      while (i < len && sql[i] !== '\n') {
        out += sql[i]!;
        i++;
      }
      continue;
    }
    // Block comment /* ... */ (supports nested block comments per DuckDB SQL grammar)
    if (ch === '/' && i + 1 < len && sql[i + 1] === '*') {
      let depth = 1;
      out += '/*';
      i += 2;
      while (i < len && depth > 0) {
        if (sql[i] === '/' && i + 1 < len && sql[i + 1] === '*') {
          depth += 1;
          out += '/*';
          i += 2;
        } else if (sql[i] === '*' && i + 1 < len && sql[i + 1] === '/') {
          depth -= 1;
          out += '*/';
          i += 2;
        } else {
          out += sql[i]!;
          i++;
        }
      }
      continue;
    }
    // Positional placeholder ?
    if (ch === '?') {
      if (paramIdx >= params.length) {
        throw new RepositoryIntegrityError(
          `SQL query has more '?' placeholders than supplied parameters (${params.length})`,
        );
      }
      out += formatParam(params[paramIdx]);
      paramIdx++;
      i++;
      continue;
    }

    out += ch;
    i++;
  }

  if (paramIdx !== params.length) {
    throw new RepositoryIntegrityError(
      `SQL query consumed ${paramIdx} parameters, but ${params.length} were supplied`,
    );
  }

  return out;
}

export interface DuckDBClientOptions {
  readonly dbPath: string;
  readonly readOnly?: boolean;
  readonly maxMemory?: string;
  readonly threads?: number;
}

export class HamsaDuckDBClient {
  private instance: DuckDBInstance | null = null;
  private connection: DuckDBConnection | null = null;
  private closed = false;
  public readonly dbPath: string;
  public readonly readOnly: boolean;
  public readonly maxMemory?: string;
  public readonly threads?: number;

  constructor(options: DuckDBClientOptions) {
    this.dbPath = options.dbPath;
    this.readOnly = options.readOnly ?? true;
    this.maxMemory = options.maxMemory;
    this.threads = options.threads;
    assertDatabaseAccessAllowed(this.dbPath, this.readOnly, 'duckdb');
  }

  public async connect(): Promise<DuckDBConnection> {
    if (this.closed) {
      throw new DatabaseConnectionError('DuckDB client has already been closed.');
    }
    if (this.connection) {
      return this.connection;
    }
    assertDatabaseAccessAllowed(this.dbPath, this.readOnly, 'duckdb');
    try {
      if (this.dbPath !== ':memory:' && !this.readOnly) {
        fs.mkdirSync(path.dirname(path.resolve(this.dbPath)), { recursive: true });
      }
      const config: Record<string, string> = this.readOnly
        ? { access_mode: 'READ_ONLY' }
        : { access_mode: 'READ_WRITE' };
      if (this.maxMemory) {
        config['max_memory'] = this.maxMemory;
      }
      if (this.threads) {
        config['threads'] = String(this.threads);
      }
      this.instance = await DuckDBInstance.create(this.dbPath, config);
      this.connection = await this.instance.connect();
      return this.connection;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new DatabaseConnectionError(
        `Failed to connect to DuckDB (${this.dbPath}, readOnly=${this.readOnly}): ${msg}`,
      );
    }
  }

  public async queryRows<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly SqlParamValue[],
  ): Promise<T[]> {
    const conn = await this.connect();
    const boundSql = bindDuckDBSqlParams(sql, params);
    const reader = await conn.runAndReadAll(boundSql);
    return reader.getRowObjectsJson() as unknown as T[];
  }

  public async fetchall(
    sql: string,
    params?: readonly SqlParamValue[],
  ): Promise<unknown[][]> {
    const conn = await this.connect();
    const boundSql = bindDuckDBSqlParams(sql, params);
    const reader = await conn.runAndReadAll(boundSql);
    return reader.getRowsJson() as unknown as unknown[][];
  }

  public async fetchone(
    sql: string,
    params?: readonly SqlParamValue[],
  ): Promise<unknown[] | null> {
    const rows = await this.fetchall(sql, params);
    return rows.length > 0 ? (rows[0] ?? null) : null;
  }

  public async exec(sql: string, params?: readonly SqlParamValue[]): Promise<void> {
    if (this.readOnly) {
      throw new RepositoryIntegrityError(
        'Cannot execute mutating SQL on a READ_ONLY DuckDB connection.',
      );
    }
    const conn = await this.connect();
    const boundSql = bindDuckDBSqlParams(sql, params);
    await conn.run(boundSql);
  }

  public async executemany(
    sql: string,
    rowParamsList: readonly (readonly SqlParamValue[])[],
  ): Promise<void> {
    if (this.readOnly) {
      throw new RepositoryIntegrityError(
        'Cannot execute mutating SQL on a READ_ONLY DuckDB connection.',
      );
    }
    const conn = await this.connect();
    for (const rowParams of rowParamsList) {
      const boundSql = bindDuckDBSqlParams(sql, rowParams);
      await conn.run(boundSql);
    }
  }

  public close(): void {
    this.closed = true;
    if (this.connection) {
      try {
        this.connection.closeSync();
      } catch {
        // Ignore teardown errors
      }
      this.connection = null;
    }
    if (this.instance) {
      try {
        this.instance.closeSync();
      } catch {
        // Ignore teardown errors
      }
      this.instance = null;
    }
  }
}

/**
 * Initialize a writable DuckDB database with `sql/schemas/duckdb_schema.sql` and all 12 migrations (`0002`..`0013`).
 */
export async function applyCanonicalDuckDBSchema(
  client: HamsaDuckDBClient,
  sqlRootDir: string,
): Promise<{ schemaVersion: number; tableCount: number }> {
  const baseSchemaPath = path.join(sqlRootDir, 'schemas', 'duckdb_schema.sql');
  const migrationsDir = path.join(sqlRootDir, 'migrations');

  if (!fs.existsSync(baseSchemaPath)) {
    throw new RepositoryIntegrityError(`Missing base DuckDB schema at ${baseSchemaPath}`);
  }

  const baseSql = fs.readFileSync(baseSchemaPath, 'utf-8');
  await client.exec(baseSql);

  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  let currentVersion = 1;
  for (const fname of migrationFiles) {
    const fpath = path.join(migrationsDir, fname);
    const sqlBytes = fs.readFileSync(fpath);
    const sqlText = sqlBytes.toString('utf-8');
    const checksum = crypto.createHash('sha256').update(sqlBytes).digest('hex');
    const migId = fname.replace(/\.sql$/, '');
    const nextVersion = currentVersion + 1;

    await client.exec(sqlText);
    await client.exec(
      `INSERT INTO schema_migration (
        migration_id, from_version, to_version, migration_checksum_sha256, applied_at, applied_by
      ) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, 'hamsa-storage')
      ON CONFLICT (migration_id) DO NOTHING;`,
      [migId, currentVersion, nextVersion, checksum],
    );
    await client.exec(
      `UPDATE schema_metadata
      SET current_version = ?,
          current_migration = ?,
          updated_at = CURRENT_TIMESTAMP
      WHERE schema_name = 'hamsa_analytics';`,
      [nextVersion, migId],
    );
    currentVersion = nextVersion;
  }

  const tables = await client.queryRows<{ cnt: number | string }>(
    "SELECT count(*) AS cnt FROM information_schema.tables WHERE table_schema = 'main'",
  );
  const tableCount = Number(tables[0]?.cnt ?? 0);

  return {
    schemaVersion: currentVersion,
    tableCount,
  };
}
