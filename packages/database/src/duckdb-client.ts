/**
 * HAMSA-Suite — DuckDB Analytical Database Client (`@duckdb/node-api`)
 * Supports strict `READ_ONLY` mode (preventing Windows `dwShareMode=0` file locks)
 * and full Schema v1..v13 (64 tables) initialization on disposable databases.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api';
import { DatabaseConnectionError, RepositoryIntegrityError } from '@hamsa/shared';

export interface DuckDBClientOptions {
  readonly dbPath: string;
  readonly readOnly?: boolean;
}

export class HamsaDuckDBClient {
  private instance: DuckDBInstance | null = null;
  private connection: DuckDBConnection | null = null;
  public readonly dbPath: string;
  public readonly readOnly: boolean;

  constructor(options: DuckDBClientOptions) {
    this.dbPath = options.dbPath;
    this.readOnly = options.readOnly ?? true;
  }

  public async connect(): Promise<DuckDBConnection> {
    if (this.connection) {
      return this.connection;
    }
    try {
      const config: Record<string, string> = this.readOnly
        ? { access_mode: 'READ_ONLY' }
        : { access_mode: 'READ_WRITE' };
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
  ): Promise<T[]> {
    const conn = await this.connect();
    const reader = await conn.runAndReadAll(sql);
    return reader.getRowObjectsJson() as unknown as T[];
  }

  public async exec(sql: string): Promise<void> {
    if (this.readOnly) {
      throw new RepositoryIntegrityError('Cannot execute mutating SQL on a READ_ONLY DuckDB connection.');
    }
    const conn = await this.connect();
    await conn.run(sql);
  }

  public close(): void {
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
    const sqlText = fs.readFileSync(fpath, 'utf-8');
    const checksum = crypto.createHash('sha256').update(Buffer.from(sqlText, 'utf-8')).digest('hex');
    const migId = fname.replace(/\.sql$/, '');
    const nextVersion = currentVersion + 1;

    await client.exec(sqlText);
    await client.exec(`
      INSERT INTO schema_migration (
        migration_id, from_version, to_version, migration_checksum_sha256, applied_at, applied_by
      ) VALUES (
        '${migId}', ${currentVersion}, ${nextVersion}, '${checksum}', CURRENT_TIMESTAMP, 'hamsa-suite-ts'
      ) ON CONFLICT (migration_id) DO NOTHING;
    `);
    await client.exec(`
      UPDATE schema_metadata
      SET current_version = ${nextVersion},
          current_migration = '${migId}',
          updated_at = CURRENT_TIMESTAMP
      WHERE schema_name = 'hamsa_analytics';
    `);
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
