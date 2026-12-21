/**
 * HAMSA-Suite — Local Source Archival & Source Document Registry
 * Direct TypeScript equivalent of `src/hamsa/ingestion/source_registry.py`:
 * - `registerLocalExchangeSource` (`register_local_exchange_source`)
 * - `registerLocalCrosscheckFile` (`register_local_crosscheck_file`)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RepositoryIntegrityError } from '@hamsa/shared';
import {
  canonicalJsonText,
  ensureAwareTimestamp,
  sameInstant,
  type DuckDBQueryExecutor,
} from './duckdb-repo-types.js';

export interface RegisteredSource {
  readonly sourceFileId: string;
  readonly sourceDocumentId: string;
  readonly checksumSha256: string;
  readonly archivePath: string;
  readonly revisionNumber: number;
  readonly duplicate: boolean;
}

function computeSha256Sync(filePath: string): string {
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    throw new RepositoryIntegrityError(`source file does not exist: ${filePath}`);
  }
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let n = 0;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, n));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function archiveAuthorizedFile(sourcePath: string, archiveRoot: string): {
  sha256Hex: string;
  archivePath: string;
} {
  const checksum = computeSha256Sync(sourcePath);
  const shardDir = path.join(archiveRoot, checksum.slice(0, 2));
  fs.mkdirSync(shardDir, { recursive: true });
  const destination = path.join(shardDir, checksum);

  if (fs.existsSync(destination)) {
    if (computeSha256Sync(destination) !== checksum) {
      throw new Error('content-address collision: existing archive object checksum differs');
    }
    return { sha256Hex: checksum, archivePath: destination };
  }

  try {
    fs.copyFileSync(sourcePath, destination, fs.constants.COPYFILE_EXCL);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'EEXIST') {
      if (computeSha256Sync(destination) !== checksum) {
        throw new Error('content-address collision: existing archive object checksum differs');
      }
    } else {
      throw err;
    }
  }
  return { sha256Hex: checksum, archivePath: destination };
}

export interface RegisterLocalExchangeSourceOptions {
  readonly archiveRoot: string;
  readonly exchange: string;
  readonly dataset: string;
  readonly sourceIdentifier: string;
  readonly sourceDocumentDate: string; // YYYY-MM-DD
  readonly publicationDate: string; // YYYY-MM-DD
  readonly parserVersion: string;
  readonly publishedAt?: string | null;
  readonly sourceAsOfDate?: string | null;
  readonly retentionAuthorized?: boolean;
  readonly sourceMetadata?: Record<string, unknown> | null;
  readonly sourceLocator?: string | null;
}

/**
 * Archive a manually obtained official file and register immutable revisions in DuckDB.
 * Reference: `src/hamsa/ingestion/source_registry.py:26-144`
 */
export async function registerLocalExchangeSource(
  executor: DuckDBQueryExecutor,
  sourcePath: string,
  options: RegisterLocalExchangeSourceOptions,
): Promise<RegisteredSource> {
  if (options.exchange !== 'NSE' && options.exchange !== 'BSE') {
    throw new RepositoryIntegrityError('exchange must be NSE or BSE');
  }
  if (
    !options.dataset.trim() ||
    !options.sourceIdentifier.trim() ||
    !options.parserVersion.trim()
  ) {
    throw new RepositoryIntegrityError(
      'dataset, source identifier, and parser version are required',
    );
  }
  if (
    options.sourceLocator !== undefined &&
    options.sourceLocator !== null &&
    !options.sourceLocator.trim()
  ) {
    throw new RepositoryIntegrityError('source_locator cannot be blank');
  }
  if (options.publishedAt !== undefined && options.publishedAt !== null) {
    ensureAwareTimestamp(options.publishedAt, 'published_at');
  }
  if (!options.retentionAuthorized) {
    throw new RepositoryIntegrityError(
      'local source retention requires explicit user authorization',
    );
  }

  const archived = archiveAuthorizedFile(sourcePath, options.archiveRoot);
  const nowIso = new Date().toISOString();
  let sourceFileId = `raw-${archived.sha256Hex}`;
  const cleanIdentifier = options.sourceIdentifier.trim();

  return executor.transaction(async () => {
    const fileRow = await executor.fetchone(
      'SELECT source_file_id, archive_path FROM raw_source_file WHERE checksum_sha256 = ?',
      [archived.sha256Hex],
    );

    if (!fileRow) {
      const metadata: Record<string, unknown> = {
        acquisition_method: 'manual_local_file',
        source_identifier: cleanIdentifier,
        ...(options.sourceMetadata ?? {}),
      };
      if (options.sourceLocator) {
        metadata['source_locator'] = options.sourceLocator;
      }
      await executor.exec(
        `INSERT INTO raw_source_file
         (source_file_id, provider, dataset, original_filename, checksum_sha256, archive_path, captured_at,
          source_as_of_date, license_review_reference, license_status, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [
          sourceFileId,
          options.exchange,
          options.dataset,
          path.basename(sourcePath),
          archived.sha256Hex,
          archived.archivePath,
          nowIso,
          options.sourceAsOfDate ?? null,
          'user-authorized-local-retention;terms-unreviewed',
          canonicalJsonText(metadata),
        ],
      );
    } else {
      sourceFileId = String(fileRow[0]);
      const existingArchivePath = String(fileRow[1]);
      if (
        !fs.existsSync(existingArchivePath) ||
        !fs.readFileSync(existingArchivePath).equals(fs.readFileSync(archived.archivePath))
      ) {
        throw new RepositoryIntegrityError(
          'existing raw archive bytes do not match registered source checksum',
        );
      }
    }

    const existing = await executor.fetchone(
      `SELECT source_document_id, revision_number FROM source_document_revision
       WHERE provider = ? AND dataset = ? AND source_identifier = ? AND checksum_sha256 = ?`,
      [options.exchange, options.dataset, cleanIdentifier, archived.sha256Hex],
    );
    const latest = await executor.fetchone(
      `SELECT source_document_id, revision_number FROM source_document_revision
       WHERE provider = ? AND dataset = ? AND source_identifier = ?
       ORDER BY revision_number DESC LIMIT 1`,
      [options.exchange, options.dataset, cleanIdentifier],
    );

    const duplicate = existing !== null;
    let docId: string;
    let revisionNumber: number;

    if (duplicate && existing) {
      docId = String(existing[0]);
      revisionNumber = Number(existing[1]);
      const existingMeta = await executor.fetchone(
        `SELECT CAST(source_document_date AS VARCHAR), CAST(publication_date AS VARCHAR),
                CAST(published_at AS VARCHAR), source_file_id
         FROM source_document_revision WHERE source_document_id = ?`,
        [docId],
      );
      if (
        !existingMeta ||
        String(existingMeta[0]) !== options.sourceDocumentDate ||
        String(existingMeta[1]) !== options.publicationDate ||
        !sameInstant(options.publishedAt ?? null, existingMeta[2]) ||
        String(existingMeta[3]) !== sourceFileId
      ) {
        throw new RepositoryIntegrityError(
          'same source bytes and identifier were supplied with conflicting document dates or timestamp',
        );
      }
      const rawMetaRow = await executor.fetchone(
        'SELECT CAST(metadata_json AS VARCHAR) FROM raw_source_file WHERE source_file_id = ?',
        [sourceFileId],
      );
      const parsedMeta = JSON.parse(String(rawMetaRow?.[0] ?? '{}')) as Record<string, unknown>;
      const storedLocator = parsedMeta['source_locator'];
      if (options.sourceLocator && storedLocator && options.sourceLocator !== storedLocator) {
        throw new RepositoryIntegrityError(
          'same source document was supplied with a conflicting source locator',
        );
      }
    } else {
      revisionNumber = latest ? Number(latest[1]) + 1 : 1;
      const parentId = latest ? String(latest[0]) : null;
      const hashHex = crypto
        .createHash('sha256')
        .update(
          Buffer.from(
            `${options.exchange}|${options.dataset}|${cleanIdentifier}|${archived.sha256Hex}`,
            'utf-8',
          ),
        )
        .digest('hex')
        .slice(0, 32);
      docId = `doc-${hashHex}`;
      await executor.exec(
        `INSERT INTO source_document_revision
         (source_document_id, provider, dataset, source_identifier, source_file_id, checksum_sha256,
          revision_number, source_document_date, publication_date, published_at, ingestion_timestamp,
          parser_version, extraction_timestamp, extraction_locator, supersedes_source_document_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '$', ?)`,
        [
          docId,
          options.exchange,
          options.dataset,
          cleanIdentifier,
          sourceFileId,
          archived.sha256Hex,
          revisionNumber,
          options.sourceDocumentDate,
          options.publicationDate,
          options.publishedAt ?? null,
          nowIso,
          options.parserVersion,
          nowIso,
          parentId,
        ],
      );
    }

    await executor.exec(
      `INSERT INTO source_document_sighting
       (provider, dataset, source_identifier, checksum_sha256, source_file_id, first_seen_at, source_document_id)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [
        options.exchange,
        options.dataset,
        cleanIdentifier,
        archived.sha256Hex,
        sourceFileId,
        nowIso,
        docId,
      ],
    );

    return {
      sourceFileId,
      sourceDocumentId: docId,
      checksumSha256: archived.sha256Hex,
      archivePath: archived.archivePath,
      revisionNumber,
      duplicate,
    };
  });
}

export interface RegisterLocalCrosscheckFileOptions {
  readonly archiveRoot: string;
  readonly dataset: string;
  readonly sourceIdentifier: string;
  readonly retentionAuthorized: boolean;
  readonly sourceOrigin?: string;
}

/**
 * Archive a cross-check file (such as `EQUITY_L.csv`) without inventing publication metadata.
 * Records immutable bytes and capture provenance in `raw_source_file`, and intentionally
 * does NOT create a `source_document_revision` row.
 * Reference: `src/hamsa/ingestion/source_registry.py:147-200`
 */
export async function registerLocalCrosscheckFile(
  executor: DuckDBQueryExecutor,
  sourcePath: string,
  options: RegisterLocalCrosscheckFileOptions,
): Promise<RegisteredSource> {
  if (!options.dataset.trim() || !options.sourceIdentifier.trim()) {
    throw new RepositoryIntegrityError(
      'cross-check dataset and source identifier are required',
    );
  }
  if (!options.retentionAuthorized) {
    throw new RepositoryIntegrityError(
      'local source retention requires explicit user authorization',
    );
  }

  const archived = archiveAuthorizedFile(sourcePath, options.archiveRoot);
  const nowIso = new Date().toISOString();
  let sourceFileId = `raw-${archived.sha256Hex}`;
  const metadata = {
    acquisition_method: 'manual_local_file',
    source_identifier: options.sourceIdentifier.trim(),
    source_origin: options.sourceOrigin ?? 'unverified_user_supplied',
    original_path_at_capture: String(sourcePath),
  };

  return executor.transaction(async () => {
    const existing = await executor.fetchone(
      'SELECT source_file_id, archive_path FROM raw_source_file WHERE checksum_sha256 = ?',
      [archived.sha256Hex],
    );
    let duplicate = false;

    if (!existing) {
      await executor.exec(
        `INSERT INTO raw_source_file
         (source_file_id, provider, dataset, original_filename, checksum_sha256, archive_path, captured_at,
          source_as_of_date, license_review_reference, license_status, metadata_json)
         VALUES (?, 'user-supplied', ?, ?, ?, ?, ?, NULL, ?, 'pending', ?)`,
        [
          sourceFileId,
          options.dataset.trim(),
          path.basename(sourcePath),
          archived.sha256Hex,
          archived.archivePath,
          nowIso,
          'source-origin-and-terms-unverified',
          canonicalJsonText(metadata),
        ],
      );
      duplicate = false;
    } else {
      sourceFileId = String(existing[0]);
      const existingArchivePath = String(existing[1]);
      if (
        !fs.existsSync(existingArchivePath) ||
        !fs.readFileSync(existingArchivePath).equals(fs.readFileSync(archived.archivePath))
      ) {
        throw new RepositoryIntegrityError(
          'existing raw archive bytes do not match registered source checksum',
        );
      }
      duplicate = true;
    }

    return {
      sourceFileId,
      sourceDocumentId: '',
      checksumSha256: archived.sha256Hex,
      archivePath: archived.archivePath,
      revisionNumber: 1,
      duplicate,
    };
  });
}
