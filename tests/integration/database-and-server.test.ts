import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { verifyDisposableDatabasesPoc } from '@hamsa/database';
import { buildFastifyServer } from '@hamsa/backend';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sqlRootDir = path.resolve(__dirname, '../../sql');

describe('Integration: Disposable DuckDB (v13, 64 Tables), SQLite (8 Tables) & Fastify Server', () => {
  it('initializes full 64-table DuckDB schema v13 and 8-table append-only SQLite schema on disposable DBs', async () => {
    const result = await verifyDisposableDatabasesPoc(sqlRootDir);

    expect(result.status).toBe('verified');
    expect(result.duckdb.driver).toBe('@duckdb/node-api');
    expect(result.duckdb.schemaVersion).toBe(13);
    expect(result.duckdb.totalTablesCreated).toBe(64);
    expect(result.duckdb.sampleIsin).toBe('INE062A01020');
    expect(result.duckdb.sampleSymbol).toBe('SBIN');
    expect(result.duckdb.sampleCloseDecimal).toBe('842.6500');
    expect(result.duckdb.sampleDeliveryValueCr).toBe(659.56);
    expect(result.duckdb.disposableFileCleanedUp).toBe(true);

    expect(result.sqlite.driver).toBe('node:sqlite');
    expect(result.sqlite.totalTablesCreated).toBe(8);
    expect(result.sqlite.appendOnlyTriggerVerified).toBe(true);
    expect(result.sqlite.filterReviewsCount).toBe(1);
    expect(result.sqlite.sampleReviewStatus).toBe('Pass');
    expect(result.sqlite.disposableFileCleanedUp).toBe(true);
  });

  it('serves /health, /api/poc/verify, and /api/license/status over Fastify with Zod validation', async () => {
    const server = await buildFastifyServer({ sqlRootDir });
    try {
      const healthRes = await server.inject({ method: 'GET', url: '/health' });
      expect(healthRes.statusCode).toBe(200);
      const healthBody = healthRes.json() as { status: string; pythonFreeRuntime: boolean };
      expect(healthBody.status).toBe('healthy');
      expect(healthBody.pythonFreeRuntime).toBe(true);

      const pocRes = await server.inject({ method: 'GET', url: '/api/poc/verify' });
      expect(pocRes.statusCode).toBe(200);
      const pocBody = pocRes.json() as { duckdb: { totalTablesCreated: number } };
      expect(pocBody.duckdb.totalTablesCreated).toBe(64);

      const badLicRes = await server.inject({
        method: 'GET',
        url: '/api/license/status?email=not-an-email',
      });
      expect(badLicRes.statusCode).toBe(400);
    } finally {
      await server.close();
    }
  });
});
