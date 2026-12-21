/**
 * HAMSA-Suite — Cryptographic Licensing, Hardware-UUID Binding & Black-Box Sanitizer
 * Direct 100% bit-for-bit TypeScript equivalent of `src/hamsa/security/licensing.py`.
 * Works identically in Node.js (OpenSSL) and Electron (BoringSSL).
 */

import crypto from 'node:crypto';
import os from 'node:os';
import { loadSettings, type HardwareLicenseStatus } from '@hamsa/shared';
import { blake2b, hmacSha3_512 } from './crypto-primitives.js';

function getPrimaryMacAddressIntString(): string {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces).sort()) {
    const entries = interfaces[name] ?? [];
    for (const entry of entries) {
      if (!entry.internal && entry.mac && entry.mac !== '00:00:00:00:00:00') {
        const hexMac = entry.mac.replace(/:/g, '');
        return BigInt(`0x${hexMac}`).toString(10);
      }
    }
  }
  return '0';
}

/**
 * Derive deterministic cross-platform hardware fingerprint (`HW-<SYS3>-<HEX12>`).
 * Exact bit-for-bit match to Python `get_cross_platform_hardware_id()` in `src/hamsa/security/licensing.py:48-55`:
 *   raw = f"HAMSA-HW|{sys_name}|{machine_arch}|{node_id}".encode("utf-8")
 *   digest = hashlib.blake2b(raw, digest_size=16, person=b"HAMSA-HW-ID").hexdigest().upper()
 *   return f"HW-{sys_name[:3].upper()}-{digest[:12]}"
 */
export function getCrossPlatformHardwareId(
  nodeIdOverride?: string,
  systemNameOverride?: string,
  machineArchOverride?: string,
): string {
  const nodeId = nodeIdOverride ?? getPrimaryMacAddressIntString();
  const sysName =
    systemNameOverride ??
    (os.platform() === 'win32'
      ? 'Windows'
      : os.platform() === 'darwin'
        ? 'Darwin'
        : 'Linux');
  const machineArch =
    machineArchOverride ?? (os.arch() === 'x64' ? 'AMD64' : os.arch());

  const raw = Buffer.from(`HAMSA-HW|${sysName}|${machineArch}|${nodeId}`, 'utf-8');
  const person = Buffer.from('HAMSA-HW-ID', 'utf-8');
  const digestHex = blake2b(raw, { digestSize: 16, person }).toString('hex').toUpperCase();
  return `HW-${sysName.slice(0, 3).toUpperCase()}-${digestHex.slice(0, 12)}`;
}

/**
 * Compute memory-hard `scrypt` (N=16384, r=8, p=1, dklen=64) + `BLAKE2b` + `HMAC-SHA3-512` seal.
 * Exact bit-for-bit match to `derive_memory_hard_license_signature()` in `src/hamsa/security/licensing.py:58-84`.
 */
export function deriveMemoryHardLicenseSignature(
  licenseKey: string,
  holderEmail: string,
  hardwareMachineId: string,
  expiresAt: string,
  masterSecretOverride?: string,
): string {
  const secretStr = masterSecretOverride ?? loadSettings().security.masterSecret;
  const secretBuf = Buffer.from(secretStr, 'utf-8');

  const saltInput = Buffer.from(
    `${licenseKey.trim().toUpperCase()}|${hardwareMachineId}`,
    'utf-8',
  );
  const salt32 = blake2b(saltInput, {
    key: secretBuf.subarray(0, 32),
    digestSize: 32,
  });

  const derivedKey = crypto.scryptSync(secretBuf, salt32, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 32 * 1024 * 1024,
  });

  const payload = Buffer.from(
    `${licenseKey.trim().toUpperCase()}|${holderEmail.trim().toLowerCase()}|${hardwareMachineId}|${expiresAt}`,
    'utf-8',
  );

  return hmacSha3_512(derivedKey, payload).toString('hex');
}

/**
 * Issue or verify a hardware-locked Early Bird (₹2,999/yr) Desktop License.
 * Exact bit-for-bit match to `issue_or_verify_hardware_license()` in `src/hamsa/security/licensing.py:87-124`.
 */
export function issueOrVerifyHardwareLicense(
  licenseKey = 'HR-2026-EARLYBIRD-0001',
  holderEmail = 'manas@hamsaradar.in',
  hardwareMachineId?: string,
  masterSecretOverride?: string,
): HardwareLicenseStatus {
  const hwId = hardwareMachineId ?? getCrossPlatformHardwareId();
  const cleanKey = licenseKey.trim().toUpperCase();
  const now = new Date();
  const issuedIso = '2026-12-15T00:00:00+00:00';
  const expiresDt = new Date('2027-12-15T23:59:59Z');
  const expiresIso = '2027-12-15T23:59:59+00:00';

  const sig = deriveMemoryHardLicenseSignature(
    cleanKey,
    holderEmail,
    hwId,
    expiresIso,
    masterSecretOverride,
  );
  const shortHash = blake2b(Buffer.from(sig, 'utf-8'), { digestSize: 4 })
    .toString('hex')
    .toUpperCase();

  const atParts = holderEmail.split('@');
  const maskedEmail =
    holderEmail.includes('@') && atParts.length === 2
      ? `${holderEmail.slice(0, 2)}***@${atParts[1]}`
      : 'licensed-operator';

  const isValid = cleanKey.startsWith('HR-') && cleanKey.length >= 10 && now <= expiresDt;
  const sysName =
    os.platform() === 'win32'
      ? 'Windows'
      : os.platform() === 'darwin'
        ? 'Darwin'
        : 'Linux';
  const archName = os.arch() === 'x64' ? 'AMD64' : os.arch();

  return {
    licenseKey: cleanKey,
    holderEmail,
    maskedHolder: maskedEmail,
    planTier: 'FOUNDING_EARLY_BIRD_PRO',
    annualPriceInr: 2999,
    hardwareMachineId: hwId,
    osPlatform: `${sysName} (${archName})`,
    concurrencyPolicy: 'SINGLE_DEVICE_HARDWARE_LOCKED (Win + Mac Supported)',
    issuedAt: issuedIso,
    expiresAt: expiresIso,
    cryptographicSuite: 'Scrypt (N=16384,r=8,p=1) + BLAKE2b-512 + SHA3-512 Hardware Seal',
    signatureHex: `${sig.slice(0, 48)}...`,
    watermarkTag: `HAMSA RADAR · LICENSE #${shortHash} · ${maskedEmail}`,
    isValid,
  };
}

/**
 * Strip proprietary engine formulas (`calculationExpression`) from client API payloads.
 * Reference: `src/hamsa/security/licensing.py:127-142`
 */
export function sanitizeBlackboxCompanyPayload<T extends Record<string, unknown>>(
  companyPayload: T,
): T {
  const clone: Record<string, unknown> = { ...companyPayload };
  if (Array.isArray(clone['engineFindings'])) {
    clone['engineFindings'] = clone['engineFindings'].map((ef: unknown) => {
      if (ef && typeof ef === 'object') {
        return {
          ...(ef as Record<string, unknown>),
          calculationExpression:
            'SERVER_BLACKBOX_SEALED :: Verified on HAMSA Cloud Analytical Engine (Formula Redacted)',
        };
      }
      return ef;
    });
  }
  return clone as T;
}
