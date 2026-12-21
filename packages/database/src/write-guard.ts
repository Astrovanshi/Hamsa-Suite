/**
 * HAMSA-Suite — Production Database Write-Guard & Access Instrumentation
 *
 * Fail-closed safety barrier ensuring:
 * 1. No database inside `C:\Hamsa-Radar` can ever be opened with `readOnly: false`.
 * 2. Production database filenames (`hamsa_terminal.duckdb`, `hamsa_terminal_reviews.sqlite3`,
 *    `hamsa.duckdb`, `hamsa_reviews.sqlite3`, etc.) outside `os.tmpdir()` cannot be opened in write mode.
 * 3. Every DuckDB and SQLite connection attempt is recorded in an inspectable audit log.
 */

import os from 'node:os';
import path from 'node:path';
import { RepositoryIntegrityError } from '@hamsa/shared';

export class ProductionDatabaseWriteViolationError extends RepositoryIntegrityError {
  constructor(message: string) {
    super(message);
    this.name = 'ProductionDatabaseWriteViolationError';
  }
}

export interface DatabaseAccessAuditEntry {
  readonly timestampIso: string;
  readonly engine: 'duckdb' | 'sqlite';
  readonly requestedPath: string;
  readonly resolvedPath: string;
  readonly readOnly: boolean;
  readonly allowed: boolean;
  readonly reason: string;
}

const PROTECTED_PRODUCTION_ROOTS = new Set<string>(['c:\\hamsa-radar']);

const PROTECTED_PRODUCTION_FILENAMES = new Set<string>([
  'hamsa_terminal.duckdb',
  'hamsa_terminal.duckdb.prev',
  'hamsa_terminal.duckdb.bak',
  'hamsa_terminal_dryrun.duckdb',
  'hamsa_terminal_reviews.sqlite3',
  'hamsa_terminal_reviews.sqlite3.bak',
  'hamsa.duckdb',
  'hamsa.duckdb.pre_pilot_backup',
  'hamsa_reviews.sqlite3',
  'hamsa_reviews.sqlite3.pre_pilot_backup',
  'real-eod-final-validation.duckdb',
  'real-eod-validation.duckdb',
  'review-eod-validation.duckdb',
]);

const accessAuditLog: DatabaseAccessAuditEntry[] = [];
let strictTestDbGuardEnabled = false;

export function setStrictTestDbGuard(enabled: boolean): void {
  strictTestDbGuardEnabled = enabled;
}

export function getStrictTestDbGuard(): boolean {
  return strictTestDbGuardEnabled;
}

export function registerProtectedDatabaseRoot(rootPath: string): void {
  PROTECTED_PRODUCTION_ROOTS.add(path.resolve(rootPath).toLowerCase());
}

export function getDatabaseAccessAuditLog(): readonly DatabaseAccessAuditEntry[] {
  return [...accessAuditLog];
}

export function clearDatabaseAccessAuditLog(): void {
  accessAuditLog.length = 0;
}

function isInsideDirectory(childResolvedLower: string, parentResolvedLower: string): boolean {
  const normParent = parentResolvedLower.endsWith(path.sep)
    ? parentResolvedLower
    : `${parentResolvedLower}${path.sep}`;
  return childResolvedLower === parentResolvedLower || childResolvedLower.startsWith(normParent);
}

/**
 * Validate and log a database connection request before any native driver opens the file.
 * Fails closed (`ProductionDatabaseWriteViolationError`) if a write connection targets a protected path.
 */
export function assertDatabaseAccessAllowed(
  dbPath: string,
  readOnly: boolean,
  engine: 'duckdb' | 'sqlite',
): void {
  const trimmed = dbPath.trim();
  const isMemory = trimmed === ':memory:' || trimmed === '';
  const resolvedPath = isMemory ? ':memory:' : path.resolve(trimmed);
  const resolvedLower = isMemory ? ':memory:' : resolvedPath.toLowerCase();
  const tmpDirLower = path.resolve(os.tmpdir()).toLowerCase();

  if (isMemory) {
    accessAuditLog.push({
      timestampIso: new Date().toISOString(),
      engine,
      requestedPath: dbPath,
      resolvedPath: ':memory:',
      readOnly,
      allowed: true,
      reason: 'in_memory_disposable',
    });
    return;
  }

  for (const protectedRoot of PROTECTED_PRODUCTION_ROOTS) {
    if (isInsideDirectory(resolvedLower, protectedRoot)) {
      if (!readOnly) {
        const reason = `Write access denied to protected reference directory (${protectedRoot}): ${resolvedPath}`;
        accessAuditLog.push({
          timestampIso: new Date().toISOString(),
          engine,
          requestedPath: dbPath,
          resolvedPath,
          readOnly,
          allowed: false,
          reason,
        });
        throw new ProductionDatabaseWriteViolationError(reason);
      }
    }
  }

  const fileNameLower = path.basename(resolvedLower);
  const inTempDir = isInsideDirectory(resolvedLower, tmpDirLower);

  if (!readOnly && PROTECTED_PRODUCTION_FILENAMES.has(fileNameLower) && !inTempDir) {
    const reason = `Write access denied to production database filename (${fileNameLower}) outside os.tmpdir(): ${resolvedPath}`;
    accessAuditLog.push({
      timestampIso: new Date().toISOString(),
      engine,
      requestedPath: dbPath,
      resolvedPath,
      readOnly,
      allowed: false,
      reason,
    });
    throw new ProductionDatabaseWriteViolationError(reason);
  }

  if (
    !readOnly &&
    (strictTestDbGuardEnabled || process.env['HAMSA_STRICT_TEST_DB_GUARD'] === '1') &&
    !inTempDir
  ) {
    const reason = `Strict test DB guard denied write access outside os.tmpdir(): ${resolvedPath}`;
    accessAuditLog.push({
      timestampIso: new Date().toISOString(),
      engine,
      requestedPath: dbPath,
      resolvedPath,
      readOnly,
      allowed: false,
      reason,
    });
    throw new ProductionDatabaseWriteViolationError(reason);
  }

  accessAuditLog.push({
    timestampIso: new Date().toISOString(),
    engine,
    requestedPath: dbPath,
    resolvedPath,
    readOnly,
    allowed: true,
    reason: readOnly ? 'read_only_access' : inTempDir ? 'disposable_temp_write' : 'authorized_write',
  });
}
