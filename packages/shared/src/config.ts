/**
 * HAMSA-Suite — 12-Factor Environment Configuration Engine
 * Direct TypeScript + Zod equivalent of `src/hamsa/core/config.py`.
 */

import path from 'node:path';
import { z } from 'zod';
import { ConfigurationError } from './errors.js';

export const DatabaseSettingsSchema = z.object({
  duckdbPath: z.string().min(1),
  sqlitePath: z.string().min(1),
  readOnly: z.boolean().default(true),
  maxMemory: z.string().default('4GB'),
  threads: z.number().int().min(1).max(64).default(4),
});

export const ServerSettingsSchema = z.object({
  host: z.string().default('127.0.0.1'),
  port: z.number().int().min(1).max(65535).default(8080),
  corsAllowedOrigins: z
    .array(z.string())
    .default(['http://localhost:5173', 'http://127.0.0.1:5173']),
  requestTimeoutSeconds: z.number().positive().default(30.0),
});

export const SecuritySettingsSchema = z.object({
  masterSecret: z.string().min(16),
  licenseEnforcementEnabled: z.boolean().default(true),
});

export const StorageSettingsSchema = z.object({
  rootDir: z.string().min(1),
  archiveDir: z.string().min(1),
  rawDir: z.string().min(1),
});

export const HamsaSettingsSchema = z.object({
  env: z.enum(['development', 'test', 'production']).default('development'),
  database: DatabaseSettingsSchema,
  server: ServerSettingsSchema,
  security: SecuritySettingsSchema,
  storage: StorageSettingsSchema,
});

export type DatabaseSettings = z.infer<typeof DatabaseSettingsSchema>;
export type ServerSettings = z.infer<typeof ServerSettingsSchema>;
export type SecuritySettings = z.infer<typeof SecuritySettingsSchema>;
export type StorageSettings = z.infer<typeof StorageSettingsSchema>;
export type HamsaSettings = z.infer<typeof HamsaSettingsSchema>;

const DEV_FALLBACK_SECRET = 'hamsa-institutional-blackbox-ed25519-blake2b-key-2026-v1';

export function loadSettings(
  rootDir: string = process.cwd(),
  envVars: NodeJS.ProcessEnv = process.env,
): HamsaSettings {
  const resolvedRoot = path.resolve(rootDir);
  const rawEnv = (envVars['HAMSA_ENV'] ?? envVars['NODE_ENV'] ?? 'development').toLowerCase();
  const envMode: 'development' | 'test' | 'production' =
    rawEnv === 'production' ? 'production' : rawEnv === 'test' ? 'test' : 'development';

  const secretRaw = envVars['HAMSA_LICENSE_MASTER_SECRET']?.trim();
  if (envMode === 'production' && (!secretRaw || secretRaw.length < 32)) {
    throw new ConfigurationError(
      'HAMSA_LICENSE_MASTER_SECRET must be explicitly set (>= 32 chars) in production mode.',
    );
  }
  const masterSecret = secretRaw && secretRaw.length >= 16 ? secretRaw : DEV_FALLBACK_SECRET;

  const duckdbPath = path.resolve(
    resolvedRoot,
    envVars['HAMSA_DUCKDB_PATH'] ?? 'data/hamsa_terminal.duckdb',
  );
  const sqlitePath = path.resolve(
    resolvedRoot,
    envVars['HAMSA_SQLITE_PATH'] ?? 'data/hamsa_terminal_reviews.sqlite3',
  );
  const rawDir = path.resolve(resolvedRoot, envVars['HAMSA_RAW_DIR'] ?? 'data/raw');
  const archiveDir = path.resolve(resolvedRoot, envVars['HAMSA_ARCHIVE_DIR'] ?? 'data/raw/archive');

  const readOnlyStr = (envVars['HAMSA_DB_READ_ONLY'] ?? 'true').toLowerCase();
  const readOnly = readOnlyStr !== 'false' && readOnlyStr !== '0';

  const licenseEnfStr = (envVars['HAMSA_LICENSE_ENFORCEMENT'] ?? 'true').toLowerCase();
  const licenseEnforcementEnabled = licenseEnfStr !== 'false' && licenseEnfStr !== '0';

  const parsedPort = Number.parseInt(envVars['HAMSA_PORT'] ?? '8080', 10);
  const parsedThreads = Number.parseInt(envVars['HAMSA_DUCKDB_THREADS'] ?? '4', 10);

  const result = HamsaSettingsSchema.safeParse({
    env: envMode,
    database: {
      duckdbPath,
      sqlitePath,
      readOnly,
      maxMemory: envVars['HAMSA_DUCKDB_MAX_MEMORY'] ?? '4GB',
      threads: Number.isNaN(parsedThreads) ? 4 : parsedThreads,
    },
    server: {
      host: envVars['HAMSA_HOST'] ?? '127.0.0.1',
      port: Number.isNaN(parsedPort) ? 8080 : parsedPort,
    },
    security: {
      masterSecret,
      licenseEnforcementEnabled,
    },
    storage: {
      rootDir: resolvedRoot,
      archiveDir,
      rawDir,
    },
  });

  if (!result.success) {
    throw new ConfigurationError(`Invalid HAMSA configuration: ${result.error.message}`);
  }

  return result.data;
}
