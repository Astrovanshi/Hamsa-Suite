/**
 * HAMSA-Suite — Shared Runtime Contracts & IPC / API Schemas
 */

import { z } from 'zod';

export const ExchangeSchema = z.enum(['NSE', 'BSE']);
export type Exchange = z.infer<typeof ExchangeSchema>;

export const AvailabilityModeSchema = z.enum(['public_as_of', 'hamsa_known_as_of']);
export type AvailabilityMode = z.infer<typeof AvailabilityModeSchema>;

export const EvaluationStateSchema = z.enum([
  'triggered',
  'not_triggered',
  'unproven',
  'blocked',
]);
export type EvaluationState = z.infer<typeof EvaluationStateSchema>;

export const CapTierSchema = z.enum([
  'LARGECAP_100',
  'MIDCAP_150',
  'SMALLCAP_250',
  'MICROCAP_250',
  'NANO_TAIL',
]);
export type CapTier = z.infer<typeof CapTierSchema>;

export const RrgQuadrantSchema = z.enum([
  'Accelerating',
  'Decelerating',
  'Recovering',
  'Underperforming',
]);
export type RrgQuadrant = z.infer<typeof RrgQuadrantSchema>;

export const SystemRuntimeInfoSchema = z.object({
  appName: z.string(),
  appVersion: z.string(),
  nodeVersion: z.string(),
  electronVersion: z.string().nullable(),
  chromeVersion: z.string().nullable(),
  platform: z.string(),
  arch: z.string(),
  contextIsolationEnabled: z.boolean(),
  nodeIntegrationEnabled: z.boolean(),
  pythonFreeRuntime: z.literal(true),
  timestampIso: z.string(),
});
export type SystemRuntimeInfo = z.infer<typeof SystemRuntimeInfoSchema>;

export const DatabasePocVerificationResultSchema = z.object({
  status: z.literal('verified'),
  duckdb: z.object({
    driver: z.literal('@duckdb/node-api'),
    version: z.string(),
    disposableDbPath: z.string(),
    schemaVersion: z.number().int(),
    totalTablesCreated: z.number().int(),
    sampleIsin: z.string(),
    sampleSymbol: z.string(),
    sampleCloseDecimal: z.string(),
    sampleDeliveryValueCr: z.number(),
    disposableFileCleanedUp: z.boolean(),
  }),
  sqlite: z.object({
    driver: z.literal('node:sqlite'),
    disposableDbPath: z.string(),
    totalTablesCreated: z.number().int(),
    appendOnlyTriggerVerified: z.boolean(),
    filterReviewsCount: z.number().int(),
    sampleReviewStatus: z.string(),
    disposableFileCleanedUp: z.boolean(),
  }),
  executedAtIso: z.string(),
});
export type DatabasePocVerificationResult = z.infer<typeof DatabasePocVerificationResultSchema>;

export const HardwareLicenseStatusSchema = z.object({
  licenseKey: z.string(),
  holderEmail: z.string(),
  maskedHolder: z.string(),
  planTier: z.string(),
  annualPriceInr: z.number().int(),
  hardwareMachineId: z.string(),
  osPlatform: z.string(),
  concurrencyPolicy: z.string(),
  issuedAt: z.string(),
  expiresAt: z.string(),
  cryptographicSuite: z.string(),
  signatureHex: z.string(),
  watermarkTag: z.string(),
  isValid: z.boolean(),
});
export type HardwareLicenseStatus = z.infer<typeof HardwareLicenseStatusSchema>;

export const IPC_CHANNELS = {
  SYSTEM_INFO: 'hamsa:system:info',
  DB_VERIFY_POC: 'hamsa:db:verify-poc',
  SECURITY_LICENSE_STATUS: 'hamsa:security:license-status',
} as const;

export interface HamsaDesktopBridge {
  getSystemInfo(): Promise<SystemRuntimeInfo>;
  verifyDatabasePoc(): Promise<DatabasePocVerificationResult>;
  getLicenseStatus(key?: string, email?: string): Promise<HardwareLicenseStatus>;
}
