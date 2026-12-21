/**
 * HAMSA-Suite — DuckDBRepository Shared Types, Constants & Helpers
 * Direct TypeScript equivalent of constants and helpers in `src/hamsa/storage/duckdb_repository.py`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Decimal } from 'decimal.js';
import { RepositoryIntegrityError } from '@hamsa/shared';
import { assertTimezoneAwareTimestamp } from '@hamsa/domain';
import type { SqlParamValue } from './duckdb-client.js';

export const SCHEMA_NAME = 'hamsa_analytics';
export const SCHEMA_VERSION = 13;

export const MIGRATION_IDS = {
  BASELINE: '0001_initial_analytics',
  V2: '0002_ingestion_processing',
  V3: '0003_listing_classification_and_eod_reconciliation',
  V4: '0004_identifier_revision_review',
  V5: '0005_identifier_review_actor_type',
  V6: '0006_preserve_traceable_legacy_rejections',
  V7: '0007_tiered_universe_and_lifecycle',
  V8: '0008_shadow_candidates_and_brief',
  V9: '0009_full_universe_registry',
  V10: '0010_empirical_observation_ledger',
  V11: '0011_trading_taxonomy_and_unlocks',
  V12: '0012_shareholding_and_loose_float',
  V13: '0013_canonical_market_series',
} as const;

export const VERSION_TO_MIGRATION: Readonly<Record<number, string>> = {
  1: MIGRATION_IDS.BASELINE,
  2: MIGRATION_IDS.V2,
  3: MIGRATION_IDS.V3,
  4: MIGRATION_IDS.V4,
  5: MIGRATION_IDS.V5,
  6: MIGRATION_IDS.V6,
  7: MIGRATION_IDS.V7,
  8: MIGRATION_IDS.V8,
  9: MIGRATION_IDS.V9,
  10: MIGRATION_IDS.V10,
  11: MIGRATION_IDS.V11,
  12: MIGRATION_IDS.V12,
  13: MIGRATION_IDS.V13,
};

export const BASELINE_SCHEMA_CHECKSUM =
  '2a00ecaa3505f024092b56a1453ac3ac207c113765efcb71f14568c20c67dbee';
export const CURRENT_SCHEMA_FILE_CHECKSUM =
  '4b262b55264f4488b03052b0ffeb3397848300e1726a4fb2cb912d65d63bf69b';

export const RECONCILIATION_COMPARATORS: Readonly<Record<string, readonly string[]>> = {
  'eod-raw-ohlcv-turnover-v1': [
    'open_raw',
    'high_raw',
    'low_raw',
    'close_raw',
    'volume_raw',
    'turnover_raw',
  ],
};

/**
 * Resolve canonical SQL schema paths across TypeScript ESM, CommonJS bundles (`esbuild`),
 * Electron packaged `resources/sql`, and Windows paths containing spaces.
 */
export function resolveDefaultSqlPath(relativeFromSqlDir: string): string {
  const resourcesPath = (process as unknown as { resourcesPath?: string }).resourcesPath;
  if (typeof resourcesPath === 'string' && resourcesPath.length > 0) {
    const packagedCandidate = path.join(resourcesPath, 'sql', relativeFromSqlDir);
    if (fs.existsSync(packagedCandidate)) {
      return packagedCandidate;
    }
  }

  const baseDirs: string[] = [];
  if (typeof __dirname === 'string' && __dirname.length > 0) {
    baseDirs.push(__dirname);
  }
  try {
    const metaUrl = (import.meta as unknown as { url?: string } | undefined)?.url;
    if (typeof metaUrl === 'string' && metaUrl.startsWith('file:')) {
      baseDirs.push(path.dirname(fileURLToPath(metaUrl)));
    }
  } catch {
    // Ignore when running inside a CommonJS bundle where import.meta.url is undefined
  }
  baseDirs.push(process.cwd());

  for (const startDir of baseDirs) {
    let curr = path.resolve(startDir);
    for (let depth = 0; depth < 7; depth++) {
      const candidate = path.join(curr, 'sql', relativeFromSqlDir);
      if (fs.existsSync(candidate)) {
        return candidate;
      }
      const parent = path.dirname(curr);
      if (parent === curr) {
        break;
      }
      curr = parent;
    }
  }

  return path.resolve(process.cwd(), 'sql', relativeFromSqlDir);
}

export function computeEodReconciliationStreamId(
  exchange: string,
  listingId: string,
  tradeDateIso: string,
): string {
  if ((exchange !== 'NSE' && exchange !== 'BSE') || !listingId) {
    throw new RepositoryIntegrityError(
      'reconciliation stream requires an NSE/BSE exchange and listing',
    );
  }
  const key = `${exchange}|${listingId}|${tradeDateIso}|official|secondary`;
  const hex = crypto.createHash('sha256').update(Buffer.from(key, 'utf-8')).digest('hex');
  return `eodcmp-${hex}`;
}

export function admissionId(prefix: string, ...parts: unknown[]): string {
  const payload = parts.map((p) => String(p ?? '')).join('|');
  const hex = crypto
    .createHash('sha256')
    .update(Buffer.from(payload, 'utf-8'))
    .digest('hex')
    .slice(0, 32);
  return `${prefix}-${hex}`;
}

export function ensureAwareTimestamp(value: string | Date | null | undefined, label: string): Date {
  if (value === null || value === undefined) {
    throw new RepositoryIntegrityError(`${label} must be timezone-aware`);
  }
  try {
    return assertTimezoneAwareTimestamp(value, label);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new RepositoryIntegrityError(msg);
  }
}

export function parseDbTimestampEpochMs(dbText: unknown): number {
  if (dbText === null || dbText === undefined) {
    return Number.NaN;
  }
  const raw = String(dbText).trim().replace(' ', 'T');
  const fixedOffset = raw.replace(/([+-]\d{2})$/, '$1:00');
  return new Date(fixedOffset).getTime();
}

export function sameInstant(
  leftIsoOrDate: string | Date | null | undefined,
  rightDbText: unknown,
): boolean {
  if (
    (leftIsoOrDate === null || leftIsoOrDate === undefined) &&
    (rightDbText === null || rightDbText === undefined)
  ) {
    return true;
  }
  if (
    leftIsoOrDate === null ||
    leftIsoOrDate === undefined ||
    rightDbText === null ||
    rightDbText === undefined
  ) {
    return false;
  }
  const leftMs = ensureAwareTimestamp(leftIsoOrDate, 'timestamp').getTime();
  const rightMs = parseDbTimestampEpochMs(rightDbText);
  return Math.abs(leftMs - rightMs) < 1;
}

export function canonicalJsonText(value: unknown): string {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return JSON.stringify(value);
  }
  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const sortedObj: Record<string, unknown> = {};
  for (const k of sortedKeys) {
    const v = record[k];
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && !Decimal.isDecimal(v)) {
      sortedObj[k] = JSON.parse(canonicalJsonText(v));
    } else {
      sortedObj[k] = Decimal.isDecimal(v) ? v.toString() : v;
    }
  }
  return JSON.stringify(sortedObj);
}

export interface DuckDBQueryExecutor {
  fetchall(sql: string, params?: readonly SqlParamValue[]): Promise<unknown[][]>;
  fetchone(sql: string, params?: readonly SqlParamValue[]): Promise<unknown[] | null>;
  exec(sql: string, params?: readonly SqlParamValue[]): Promise<void>;
  executemany(sql: string, rows: readonly (readonly SqlParamValue[])[]): Promise<void>;
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}
