import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigurationError, loadSettings, ValidationError } from '@hamsa/shared';
import {
  deriveMemoryHardLicenseSignature,
  getCrossPlatformHardwareId,
  issueOrVerifyHardwareLicense,
  sanitizeBlackboxCompanyPayload,
} from '@hamsa/security';
import { archiveApprovedSource, archiveUserAuthorizedSource } from '@hamsa/ingestion';
import { deduplicateAdjustedSeriesCteSql, validRollingEventStatusSql } from '@hamsa/analytics';

describe('INV-18 & INV-19: Cryptographic Licensing, Raw Archiver & SQL Builders', () => {
  it('enforces 12-factor configuration rules and rejects missing production master secrets', () => {
    const devSettings = loadSettings('C:\\Hamsa-Suite', { HAMSA_ENV: 'development' });
    expect(devSettings.env).toBe('development');
    expect(devSettings.database.readOnly).toBe(true);

    expect(() =>
      loadSettings('C:\\Hamsa-Suite', {
        HAMSA_ENV: 'production',
        HAMSA_LICENSE_MASTER_SECRET: 'too-short',
      }),
    ).toThrow(ConfigurationError);
  });

  it('derives deterministic hardware IDs, memory-hard scrypt + BLAKE2b + SHA3-512 signatures (matching Python bit-for-bit), and redacts formulas', () => {
    const hwId = getCrossPlatformHardwareId('1234567890', 'Windows', 'AMD64');
    expect(hwId).toBe('HW-WIN-950E4089A8ED');

    const sig1 = deriveMemoryHardLicenseSignature(
      'HR-2026-EARLYBIRD-0001',
      'manas@hamsaradar.in',
      hwId,
      '2027-12-15T23:59:59+00:00',
      'test-master-secret-32-bytes-minimum-key',
    );
    const sig2 = deriveMemoryHardLicenseSignature(
      'HR-2026-EARLYBIRD-0001',
      'manas@hamsaradar.in',
      hwId,
      '2027-12-15T23:59:59+00:00',
      'test-master-secret-32-bytes-minimum-key',
    );
    expect(sig1).toBe(sig2);
    expect(sig1).toBe(
      'c60cf4ae798833cc56cb6cfb5c6dd3023fe2853595c72aff1ba83ad966d50fea11b3a894169f487363b83965ca4e9cfb7bbd610dfc4109f9c714ffdde182482b',
    );

    const status = issueOrVerifyHardwareLicense(
      'HR-2026-EARLYBIRD-0001',
      'manas@hamsaradar.in',
      hwId,
      'test-master-secret-32-bytes-minimum-key',
    );
    expect(status.isValid).toBe(true);
    expect(status.annualPriceInr).toBe(2999);
    expect(status.maskedHolder).toBe('ma***@hamsaradar.in');

    const sanitized = sanitizeBlackboxCompanyPayload({
      symbol: 'SBIN',
      engineFindings: [
        {
          engine: 'compounders',
          state: 'triggered',
          calculationExpression: 'sales_cagr_3y > 0.12 AND pat_cagr_3y > 0.12',
        },
      ],
    });
    expect(sanitized.engineFindings[0]?.calculationExpression).toContain('SERVER_BLACKBOX_SEALED');
  });

  it('archives approved source files into content-addressed SHA-256 shards and rejects unapproved retention', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-archive-test-'));
    try {
      const sampleFile = path.join(tmpDir, 'sample_bhav.csv');
      fs.writeFileSync(sampleFile, 'SYMBOL,SERIES,CLOSE\nSBIN,EQ,842.65\n', 'utf-8');
      const archiveRoot = path.join(tmpDir, 'archive');

      expect(() =>
        archiveApprovedSource(sampleFile, {
          archiveRoot,
          licenseStatus: 'rejected',
        }),
      ).toThrow(ValidationError);

      const archived1 = archiveApprovedSource(sampleFile, {
        archiveRoot,
        licenseStatus: 'approved',
      });
      expect(archived1.checksumSha256).toHaveLength(64);
      expect(fs.existsSync(archived1.archivePath)).toBe(true);
      expect(path.basename(path.dirname(archived1.archivePath))).toBe(
        archived1.checksumSha256.slice(0, 2),
      );

      // Idempotent second call
      const archived2 = archiveUserAuthorizedSource(sampleFile, {
        archiveRoot,
        licenseStatus: 'pending',
        retentionAuthorized: true,
      });
      expect(archived2.checksumSha256).toBe(archived1.checksumSha256);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('builds canonical deduplication and continuity allowlist SQL CTEs', () => {
    const allowSql = validRollingEventStatusSql('s.event_status');
    expect(allowSql).toContain("s.event_status = 'NORMAL'");
    expect(allowSql).toContain("s.event_status LIKE 'VERIFIED_MASTER_EX_DATE(%'");

    const cteSql = deduplicateAdjustedSeriesCteSql('daily_adjusted_series');
    expect(cteSql).toContain('CONFLICTING_DUPLICATE_OBSERVATION');
    expect(cteSql).toContain('PARTITION BY symbol, trade_date');
  });
});
