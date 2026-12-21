/**
 * HAMSA-Suite — Content-Addressed SHA-256 Raw Source Archiver
 * Direct TypeScript equivalent of `src/hamsa/ingestion/raw_archive.py`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ValidationError } from '@hamsa/shared';

export interface ArchivedSource {
  readonly checksumSha256: string;
  readonly archivePath: string;
  readonly originalFilename: string;
}

/**
 * Compute lowercase 64-character SHA-256 hex digest of a file on disk.
 */
export function computeFileSha256Sync(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.allocUnsafe(1024 * 1024); // 1 MiB chunk matching Python raw_archive.py
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Archive an approved raw source file into `<archiveRoot>/<sha256[0..2]>/<sha256>`
 * with exclusive creation (`wx`) and anti-collision byte verification.
 * Reference: `src/hamsa/ingestion/raw_archive.py:16-53`
 */
export function archiveApprovedSource(
  sourcePath: string,
  options: {
    archiveRoot: string;
    licenseStatus: string;
  },
): ArchivedSource {
  if (options.licenseStatus !== 'approved') {
    throw new ValidationError('raw source retention is not approved');
  }

  const checksum = computeFileSha256Sync(sourcePath);
  const shardDir = path.join(options.archiveRoot, checksum.slice(0, 2));
  fs.mkdirSync(shardDir, { recursive: true });
  const destination = path.join(shardDir, checksum);

  if (fs.existsSync(destination)) {
    const existingChecksum = computeFileSha256Sync(destination);
    if (existingChecksum !== checksum) {
      throw new Error('content-address collision: existing archive object checksum differs');
    }
    return {
      checksumSha256: checksum,
      archivePath: destination,
      originalFilename: path.basename(sourcePath),
    };
  }

  try {
    fs.copyFileSync(sourcePath, destination, fs.constants.COPYFILE_EXCL);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'EEXIST') {
      const existingChecksum = computeFileSha256Sync(destination);
      if (existingChecksum !== checksum) {
        throw new Error('content-address collision: existing archive object checksum differs');
      }
    } else {
      throw err;
    }
  }

  return {
    checksumSha256: checksum,
    archivePath: destination,
    originalFilename: path.basename(sourcePath),
  };
}

/**
 * Archive a user-authorized local exchange source file (`pending` or `approved`).
 * Reference: `src/hamsa/ingestion/raw_archive.py:56-74`
 */
export function archiveUserAuthorizedSource(
  sourcePath: string,
  options: {
    archiveRoot: string;
    licenseStatus: string;
    retentionAuthorized: boolean;
  },
): ArchivedSource {
  if (!options.retentionAuthorized) {
    throw new ValidationError('local source retention requires explicit user authorization');
  }
  if (options.licenseStatus !== 'pending' && options.licenseStatus !== 'approved') {
    throw new ValidationError('source license status does not permit local archive retention');
  }
  return archiveApprovedSource(sourcePath, {
    archiveRoot: options.archiveRoot,
    licenseStatus: 'approved',
  });
}
