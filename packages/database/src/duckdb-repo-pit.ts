/**
 * HAMSA-Suite — Point-in-Time Selectors, Universe Disposition & Admission Checklist
 * Direct TypeScript equivalent of lines 976-1321 and 1825-2322 of `src/hamsa/storage/duckdb_repository.py`.
 */

import { HamsaDecimal, isExactEodCutoffIst } from '@hamsa/domain';
import { RepositoryIntegrityError } from '@hamsa/shared';
import type { SqlParamValue } from './duckdb-client.js';
import {
  ensureAwareTimestamp,
  parseDbTimestampEpochMs,
  type DuckDBQueryExecutor,
} from './duckdb-repo-types.js';

export interface SourceAvailabilityOptions {
  readonly exchange: string;
  readonly screenDate: string; // YYYY-MM-DD
  readonly cutoff: string | Date;
  readonly availabilityMode: string;
  readonly calendarVersion: string;
}

export async function isSourceAvailableAtCutoff(
  executor: DuckDBQueryExecutor,
  sourceDocumentId: string,
  options: SourceAvailabilityOptions,
): Promise<boolean> {
  const cutoffDt = ensureAwareTimestamp(options.cutoff, 'cutoff');
  const cutoffMs = cutoffDt.getTime();

  const source = await executor.fetchone(
    `SELECT CAST(publication_date AS VARCHAR),
            CAST(published_at AS VARCHAR),
            CAST(ingestion_timestamp AS VARCHAR)
     FROM source_document_revision WHERE source_document_id = ?`,
    [sourceDocumentId],
  );
  if (!source) {
    return false;
  }

  const publicationDate = String(source[0]);
  const publishedAt = source[1] !== null && source[1] !== undefined ? String(source[1]) : null;
  const ingestionTimestamp = String(source[2]);

  let isPublic = false;
  if (publishedAt !== null) {
    isPublic = parseDbTimestampEpochMs(publishedAt) <= cutoffMs;
  } else {
    const sessRow = await executor.fetchone(
      `SELECT CAST(min(session_date) AS VARCHAR)
       FROM exchange_trading_session
       WHERE exchange = ? AND calendar_version = ? AND is_trading_session = TRUE
         AND session_date > ?`,
      [options.exchange, options.calendarVersion, publicationDate],
    );
    const minSession =
      sessRow && sessRow[0] !== null && sessRow[0] !== undefined ? String(sessRow[0]) : null;
    isPublic = minSession !== null && minSession <= options.screenDate;
  }

  if (options.availabilityMode === 'public_as_of') {
    return isPublic;
  }
  if (options.availabilityMode === 'hamsa_known_as_of') {
    return isPublic && parseDbTimestampEpochMs(ingestionTimestamp) <= cutoffMs;
  }
  throw new RepositoryIntegrityError(
    'availability_mode must be public_as_of or hamsa_known_as_of',
  );
}

export async function isSourceAvailableForChecklist(
  executor: DuckDBQueryExecutor,
  sourceDocumentId: string,
  options: Omit<SourceAvailabilityOptions, 'calendarVersion'> & {
    readonly calendarVersion: string | null;
  },
): Promise<boolean> {
  if (options.calendarVersion !== null && options.calendarVersion !== undefined) {
    return isSourceAvailableAtCutoff(executor, sourceDocumentId, {
      ...options,
      calendarVersion: options.calendarVersion,
    });
  }
  const cutoffDt = ensureAwareTimestamp(options.cutoff, 'cutoff');
  const cutoffMs = cutoffDt.getTime();
  const source = await executor.fetchone(
    `SELECT CAST(publication_date AS VARCHAR),
            CAST(published_at AS VARCHAR),
            CAST(ingestion_timestamp AS VARCHAR)
     FROM source_document_revision WHERE source_document_id = ?`,
    [sourceDocumentId],
  );
  if (!source) {
    return false;
  }
  const publicationDate = String(source[0]);
  const publishedAt = source[1] !== null && source[1] !== undefined ? String(source[1]) : null;
  const ingestionTimestamp = String(source[2]);

  const isPublic =
    publishedAt !== null
      ? parseDbTimestampEpochMs(publishedAt) <= cutoffMs
      : publicationDate < options.screenDate;

  if (options.availabilityMode === 'public_as_of') {
    return isPublic;
  }
  if (options.availabilityMode === 'hamsa_known_as_of') {
    return isPublic && parseDbTimestampEpochMs(ingestionTimestamp) <= cutoffMs;
  }
  throw new RepositoryIntegrityError(
    'availability_mode must be public_as_of or hamsa_known_as_of',
  );
}

export async function queryEodObservationsAsOf(
  executor: DuckDBQueryExecutor,
  options: {
    exchange: string;
    tradeDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
    parserVersion?: string | null;
    listingId?: string | null;
  },
): Promise<Array<Record<string, unknown>>> {
  const cutoffDt = ensureAwareTimestamp(options.cutoff, 'cutoff');
  const cutoffMs = cutoffDt.getTime();
  if (
    (options.exchange !== 'NSE' && options.exchange !== 'BSE') ||
    (options.availabilityMode !== 'public_as_of' &&
      options.availabilityMode !== 'hamsa_known_as_of')
  ) {
    throw new RepositoryIntegrityError('invalid exchange or EOD availability mode');
  }
  if (!options.calendarVersion) {
    throw new RepositoryIntegrityError(
      'calendar_version is required for EOD point-in-time selection',
    );
  }
  const cutoffCheck = isExactEodCutoffIst(cutoffDt);
  if (!cutoffCheck.valid) {
    throw new RepositoryIntegrityError(
      'EOD observation selection requires the 15:30 Asia/Kolkata cutoff',
    );
  }
  const screenDate = cutoffCheck.dateIso;
  if (screenDate < options.tradeDate) {
    return [];
  }

  const sessRow = await executor.fetchone(
    `SELECT s.is_trading_session, s.source_document_id, d.provider
     FROM exchange_trading_session s
     LEFT JOIN source_document_revision d USING (source_document_id)
     WHERE s.exchange = ? AND s.session_date = ? AND s.calendar_version = ?`,
    [options.exchange, screenDate, options.calendarVersion],
  );
  if (!sessRow || !sessRow[0] || !sessRow[1] || !sessRow[2]) {
    return [];
  }
  if (!String(sessRow[2]).toUpperCase().startsWith(options.exchange)) {
    return [];
  }

  const sourceCache = new Map<string, boolean>();
  const checkSource = async (docId: string): Promise<boolean> => {
    const cached = sourceCache.get(docId);
    if (cached !== undefined) return cached;
    const avail = await isSourceAvailableAtCutoff(executor, docId, {
      exchange: options.exchange,
      screenDate,
      cutoff: cutoffDt,
      availabilityMode: options.availabilityMode,
      calendarVersion: options.calendarVersion,
    });
    sourceCache.set(docId, avail);
    return avail;
  };

  if (!(await checkSource(String(sessRow[1])))) {
    return [];
  }

  let query = `
    SELECT o.observation_id, o.listing_id, o.security_id, CAST(o.trade_date AS VARCHAR),
           CAST(o.open_raw AS VARCHAR), CAST(o.high_raw AS VARCHAR),
           CAST(o.low_raw AS VARCHAR), CAST(o.close_raw AS VARCHAR),
           CAST(o.volume_raw AS VARCHAR), CAST(o.turnover_raw AS VARCHAR),
           o.parser_version, o.supersedes_observation_id, o.source_document_id,
           CAST(o.extraction_timestamp AS VARCHAR)
    FROM eod_price_observation_revision o
    JOIN source_document_revision d USING (source_document_id)
    WHERE o.exchange = ? AND o.trade_date = ?`;
  const params: SqlParamValue[] = [options.exchange, options.tradeDate];
  if (options.listingId !== undefined && options.listingId !== null) {
    query += ' AND o.listing_id = ?';
    params.push(options.listingId);
  }
  if (options.parserVersion !== undefined && options.parserVersion !== null) {
    query += ' AND o.parser_version = ?';
    params.push(options.parserVersion);
  }

  const rows = await executor.fetchall(query, params);
  const visible = new Map<string, unknown[]>();
  for (const row of rows) {
    const docId = String(row[12]);
    if (!(await checkSource(docId))) {
      continue;
    }
    if (options.availabilityMode === 'hamsa_known_as_of') {
      if (parseDbTimestampEpochMs(row[13]) > cutoffMs) {
        continue;
      }
    }
    visible.set(String(row[0]), row);
  }

  const supersededIds = new Set<string>();
  for (const row of visible.values()) {
    if (row[11] !== null && row[11] !== undefined) {
      supersededIds.add(String(row[11]));
    }
  }

  const leaves: Array<Record<string, unknown>> = [];
  for (const [obsId, row] of visible.entries()) {
    if (!supersededIds.has(obsId)) {
      leaves.push({
        observation_id: obsId,
        listing_id: String(row[1]),
        security_id: String(row[2]),
        trade_date: String(row[3]),
        open: row[4] !== null ? new HamsaDecimal(String(row[4])) : null,
        high: row[5] !== null ? new HamsaDecimal(String(row[5])) : null,
        low: row[6] !== null ? new HamsaDecimal(String(row[6])) : null,
        close: row[7] !== null ? new HamsaDecimal(String(row[7])) : null,
        volume: row[8] !== null ? new HamsaDecimal(String(row[8])) : null,
        turnover: row[9] !== null ? new HamsaDecimal(String(row[9])) : null,
        parser_version: String(row[10]),
        source_document_id: String(row[12]),
      });
    }
  }

  leaves.sort((a, b) => {
    const lCmp = String(a['listing_id']).localeCompare(String(b['listing_id']));
    if (lCmp !== 0) return lCmp;
    return String(a['observation_id']).localeCompare(String(b['observation_id']));
  });
  return leaves;
}

export async function queryFinancialObservationsAsOf(
  executor: DuckDBQueryExecutor,
  options: {
    exchange: string;
    sessionDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
    parserVersion?: string | null;
    subjectEntityId?: string | null;
  },
): Promise<Array<Record<string, unknown>>> {
  const cutoffDt = ensureAwareTimestamp(options.cutoff, 'cutoff');
  const cutoffMs = cutoffDt.getTime();
  if (
    (options.exchange !== 'NSE' && options.exchange !== 'BSE') ||
    (options.availabilityMode !== 'public_as_of' &&
      options.availabilityMode !== 'hamsa_known_as_of')
  ) {
    throw new RepositoryIntegrityError('invalid exchange or financial availability mode');
  }
  if (!options.calendarVersion) {
    throw new RepositoryIntegrityError(
      'calendar_version is required for financial point-in-time selection',
    );
  }
  const cutoffCheck = isExactEodCutoffIst(cutoffDt);
  if (!cutoffCheck.valid || cutoffCheck.dateIso !== options.sessionDate) {
    throw new RepositoryIntegrityError(
      'financial screen requires the 15:30 Asia/Kolkata session cutoff',
    );
  }

  const sessRow = await executor.fetchone(
    `SELECT s.is_trading_session, s.source_document_id, d.provider
     FROM exchange_trading_session s
     LEFT JOIN source_document_revision d USING (source_document_id)
     WHERE s.exchange = ? AND s.session_date = ? AND s.calendar_version = ?`,
    [options.exchange, options.sessionDate, options.calendarVersion],
  );
  if (
    !sessRow ||
    !sessRow[0] ||
    !sessRow[1] ||
    !sessRow[2] ||
    !String(sessRow[2]).toUpperCase().startsWith(options.exchange)
  ) {
    throw new RepositoryIntegrityError(
      'selected exchange calendar lacks a sourced trading session',
    );
  }

  const sourceCache = new Map<string, boolean>();
  const checkSource = async (docId: string): Promise<boolean> => {
    const cached = sourceCache.get(docId);
    if (cached !== undefined) return cached;
    const avail = await isSourceAvailableAtCutoff(executor, docId, {
      exchange: options.exchange,
      screenDate: options.sessionDate,
      cutoff: cutoffDt,
      availabilityMode: options.availabilityMode,
      calendarVersion: options.calendarVersion,
    });
    sourceCache.set(docId, avail);
    return avail;
  };

  if (!(await checkSource(String(sessRow[1])))) {
    throw new RepositoryIntegrityError(
      'selected exchange calendar source was not available at cutoff',
    );
  }

  let query = `
    SELECT f.observation_id, f.subject_entity_id, f.metric,
           CAST(f.canonical_value AS VARCHAR), f.canonical_unit,
           CAST(f.period_start AS VARCHAR), CAST(f.period_end AS VARCHAR),
           f.reporting_scope, f.quality_status, f.source_document_id,
           f.supersedes_observation_id, f.parser_version, f.extraction_locator,
           CAST(f.extraction_timestamp AS VARCHAR)
    FROM financial_observation_revision f`;
  const conditions: string[] = [];
  const params: SqlParamValue[] = [];
  if (options.subjectEntityId !== undefined && options.subjectEntityId !== null) {
    conditions.push('f.subject_entity_id = ?');
    params.push(options.subjectEntityId);
  }
  if (options.parserVersion) {
    conditions.push('f.parser_version = ?');
    params.push(options.parserVersion);
  }
  if (conditions.length > 0) {
    query += ` WHERE ${conditions.join(' AND ')}`;
  }

  const rows = await executor.fetchall(query, params);
  const eligible = new Map<string, unknown[]>();
  for (const row of rows) {
    if (!(await checkSource(String(row[9])))) {
      continue;
    }
    if (options.availabilityMode === 'hamsa_known_as_of') {
      if (parseDbTimestampEpochMs(row[13]) > cutoffMs) {
        continue;
      }
    }
    eligible.set(String(row[0]), row);
  }

  const grouped = new Map<string, { naturalKey: unknown[]; rows: unknown[][] }>();
  for (const row of eligible.values()) {
    const natKey = [
      String(row[1]),
      String(row[2]),
      row[5] !== null ? String(row[5]) : null,
      String(row[6]),
      String(row[7]),
    ];
    const keyStr = JSON.stringify(natKey);
    const existing = grouped.get(keyStr);
    if (existing) {
      existing.rows.push(row);
    } else {
      grouped.set(keyStr, { naturalKey: natKey, rows: [row] });
    }
  }

  const result: Array<Record<string, unknown>> = [];
  for (const { naturalKey, rows: revisions } of grouped.values()) {
    const superseded = new Set<string>();
    for (const r of revisions) {
      if (r[10] !== null && r[10] !== undefined) {
        superseded.add(String(r[10]));
      }
    }
    const leaves = revisions.filter((r) => !superseded.has(String(r[0])));
    const observedValues = new Set<string>();
    for (const r of leaves) {
      if (String(r[8]) === 'observed' && r[3] !== null) {
        observedValues.add(`${new HamsaDecimal(String(r[3])).toString()}|${String(r[4])}`);
      }
    }
    const conflict = observedValues.size > 1;
    for (const r of leaves) {
      result.push({
        observation_id: String(r[0]),
        subject_entity_id: String(r[1]),
        metric: String(r[2]),
        value: r[3] !== null ? new HamsaDecimal(String(r[3])) : null,
        unit: String(r[4]),
        period_start: r[5] !== null ? String(r[5]) : null,
        period_end: String(r[6]),
        reporting_scope: String(r[7]),
        quality_status: conflict && String(r[8]) === 'observed' ? 'conflicted' : String(r[8]),
        source_document_id: String(r[9]),
        parser_version: String(r[11]),
        extraction_locator: String(r[12]),
        natural_key: naturalKey,
      });
    }
  }

  result.sort((a, b) => {
    const sCmp = String(a['subject_entity_id']).localeCompare(String(b['subject_entity_id']));
    if (sCmp !== 0) return sCmp;
    const mCmp = String(a['metric']).localeCompare(String(b['metric']));
    if (mCmp !== 0) return mCmp;
    const pCmp = String(a['period_end']).localeCompare(String(b['period_end']));
    if (pCmp !== 0) return pCmp;
    return String(a['observation_id']).localeCompare(String(b['observation_id']));
  });
  return result;
}

export async function queryDeliveryObservationsAsOf(
  executor: DuckDBQueryExecutor,
  options: {
    exchange: string;
    tradeDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
    parserVersion?: string | null;
    listingId?: string | null;
  },
): Promise<Array<Record<string, unknown>>> {
  const cutoffDt = ensureAwareTimestamp(options.cutoff, 'cutoff');
  const cutoffMs = cutoffDt.getTime();
  if (
    (options.exchange !== 'NSE' && options.exchange !== 'BSE') ||
    (options.availabilityMode !== 'public_as_of' &&
      options.availabilityMode !== 'hamsa_known_as_of')
  ) {
    throw new RepositoryIntegrityError('invalid exchange or delivery availability mode');
  }
  if (!options.calendarVersion) {
    throw new RepositoryIntegrityError(
      'calendar_version is required for delivery point-in-time selection',
    );
  }
  const cutoffCheck = isExactEodCutoffIst(cutoffDt);
  if (!cutoffCheck.valid) {
    throw new RepositoryIntegrityError(
      'delivery observation selection requires the 15:30 Asia/Kolkata cutoff',
    );
  }
  const screenDate = cutoffCheck.dateIso;
  if (screenDate < options.tradeDate) {
    return [];
  }

  const sessRow = await executor.fetchone(
    `SELECT s.is_trading_session, s.source_document_id, d.provider
     FROM exchange_trading_session s
     LEFT JOIN source_document_revision d USING (source_document_id)
     WHERE s.exchange = ? AND s.session_date = ? AND s.calendar_version = ?`,
    [options.exchange, screenDate, options.calendarVersion],
  );
  if (
    !sessRow ||
    !sessRow[0] ||
    !sessRow[1] ||
    !sessRow[2] ||
    !String(sessRow[2]).toUpperCase().startsWith(options.exchange)
  ) {
    return [];
  }

  const sourceCache = new Map<string, boolean>();
  const checkSource = async (docId: string): Promise<boolean> => {
    const cached = sourceCache.get(docId);
    if (cached !== undefined) return cached;
    const avail = await isSourceAvailableAtCutoff(executor, docId, {
      exchange: options.exchange,
      screenDate,
      cutoff: cutoffDt,
      availabilityMode: options.availabilityMode,
      calendarVersion: options.calendarVersion,
    });
    sourceCache.set(docId, avail);
    return avail;
  };

  if (!(await checkSource(String(sessRow[1])))) {
    return [];
  }

  let query = `
    SELECT o.observation_id, o.listing_id, o.security_id, o.exchange,
           CAST(o.trade_date AS VARCHAR),
           CAST(o.delivery_quantity_raw AS VARCHAR),
           CAST(o.traded_quantity_raw AS VARCHAR),
           CAST(o.delivery_percentage_raw AS VARCHAR),
           o.quality_status, o.parser_version, o.supersedes_observation_id,
           o.source_document_id, o.extraction_locator,
           CAST(o.extraction_timestamp AS VARCHAR)
    FROM delivery_observation_revision o
    JOIN source_document_revision d USING (source_document_id)
    WHERE o.exchange = ? AND o.trade_date = ?`;
  const params: SqlParamValue[] = [options.exchange, options.tradeDate];
  if (options.listingId !== undefined && options.listingId !== null) {
    query += ' AND o.listing_id = ?';
    params.push(options.listingId);
  }
  if (options.parserVersion !== undefined && options.parserVersion !== null) {
    query += ' AND o.parser_version = ?';
    params.push(options.parserVersion);
  }

  const rows = await executor.fetchall(query, params);
  const visible = new Map<string, unknown[]>();
  for (const row of rows) {
    if (!(await checkSource(String(row[11])))) {
      continue;
    }
    if (options.availabilityMode === 'hamsa_known_as_of') {
      if (parseDbTimestampEpochMs(row[13]) > cutoffMs) {
        continue;
      }
    }
    visible.set(String(row[0]), row);
  }

  const supersededIds = new Set<string>();
  for (const row of visible.values()) {
    if (row[10] !== null && row[10] !== undefined) {
      supersededIds.add(String(row[10]));
    }
  }

  const leaves: Array<Record<string, unknown>> = [];
  for (const [obsId, row] of visible.entries()) {
    if (!supersededIds.has(obsId)) {
      leaves.push({
        observation_id: obsId,
        listing_id: String(row[1]),
        security_id: String(row[2]),
        exchange: String(row[3]),
        trade_date: String(row[4]),
        delivery_quantity: row[5] !== null ? new HamsaDecimal(String(row[5])) : null,
        traded_quantity: row[6] !== null ? new HamsaDecimal(String(row[6])) : null,
        delivery_percentage: row[7] !== null ? new HamsaDecimal(String(row[7])) : null,
        quality_status: String(row[8]),
        parser_version: String(row[9]),
        source_document_id: String(row[11]),
        extraction_locator: String(row[12]),
      });
    }
  }

  leaves.sort((a, b) => {
    const lCmp = String(a['listing_id']).localeCompare(String(b['listing_id']));
    if (lCmp !== 0) return lCmp;
    return String(a['observation_id']).localeCompare(String(b['observation_id']));
  });
  return leaves;
}

export async function queryCorporateActionEventsAsOf(
  executor: DuckDBQueryExecutor,
  options: {
    exchange: string;
    sessionDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
    issuerEntityId?: string | null;
    securityId?: string | null;
  },
): Promise<Array<Record<string, unknown>>> {
  const cutoffDt = ensureAwareTimestamp(options.cutoff, 'cutoff');
  const cutoffMs = cutoffDt.getTime();
  if (
    (options.exchange !== 'NSE' && options.exchange !== 'BSE') ||
    (options.availabilityMode !== 'public_as_of' &&
      options.availabilityMode !== 'hamsa_known_as_of')
  ) {
    throw new RepositoryIntegrityError('invalid exchange or corporate-action availability mode');
  }
  if (!options.calendarVersion) {
    throw new RepositoryIntegrityError(
      'calendar_version is required for corporate-action point-in-time selection',
    );
  }
  const cutoffCheck = isExactEodCutoffIst(cutoffDt);
  if (!cutoffCheck.valid || cutoffCheck.dateIso !== options.sessionDate) {
    throw new RepositoryIntegrityError(
      'corporate-action selection requires the 15:30 Asia/Kolkata session cutoff',
    );
  }

  const sessRow = await executor.fetchone(
    `SELECT s.is_trading_session, s.source_document_id, d.provider
     FROM exchange_trading_session s
     LEFT JOIN source_document_revision d USING (source_document_id)
     WHERE s.exchange = ? AND s.session_date = ? AND s.calendar_version = ?`,
    [options.exchange, options.sessionDate, options.calendarVersion],
  );
  if (
    !sessRow ||
    !sessRow[0] ||
    !sessRow[1] ||
    !sessRow[2] ||
    !String(sessRow[2]).toUpperCase().startsWith(options.exchange)
  ) {
    return [];
  }
  if (
    !(await isSourceAvailableAtCutoff(executor, String(sessRow[1]), {
      exchange: options.exchange,
      screenDate: options.sessionDate,
      cutoff: cutoffDt,
      availabilityMode: options.availabilityMode,
      calendarVersion: options.calendarVersion,
    }))
  ) {
    return [];
  }

  let query = `
    SELECT a.event_revision_id, a.event_id, a.revision_number, a.action_type,
           a.affected_security_id, a.resulting_security_id,
           CAST(a.publication_date AS VARCHAR), CAST(a.published_at AS VARCHAR),
           CAST(a.source_document_date AS VARCHAR), CAST(a.ex_date AS VARCHAR),
           CAST(a.record_date AS VARCHAR), CAST(a.effective_date AS VARCHAR),
           a.terms_complete, CAST(a.terms_json AS VARCHAR),
           a.source_document_id, d.source_identifier, d.checksum_sha256,
           a.supersedes_event_revision_id, CAST(r.extraction_timestamp AS VARCHAR)
    FROM corporate_action_event_revision a
    JOIN source_document_revision d USING (source_document_id)
    LEFT JOIN normalized_observation_registry r ON r.observation_id = a.event_revision_id`;
  const conditions: string[] = [];
  const params: SqlParamValue[] = [];
  if (options.issuerEntityId !== undefined && options.issuerEntityId !== null) {
    conditions.push(
      'a.affected_security_id IN (SELECT security_id FROM equity_security WHERE issuer_entity_id = ?)',
    );
    params.push(options.issuerEntityId);
  }
  if (options.securityId !== undefined && options.securityId !== null) {
    conditions.push('a.affected_security_id = ?');
    params.push(options.securityId);
  }
  if (conditions.length > 0) {
    query += ` WHERE ${conditions.join(' AND ')}`;
  }
  query += ' ORDER BY coalesce(a.effective_date, a.publication_date), a.event_id, a.revision_number';

  const rows = await executor.fetchall(query, params);
  const visible = new Map<string, unknown[]>();
  for (const row of rows) {
    if (
      !(await isSourceAvailableAtCutoff(executor, String(row[14]), {
        exchange: options.exchange,
        screenDate: options.sessionDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      }))
    ) {
      continue;
    }
    if (options.availabilityMode === 'hamsa_known_as_of' && row[18] !== null) {
      if (parseDbTimestampEpochMs(row[18]) > cutoffMs) {
        continue;
      }
    }
    visible.set(String(row[0]), row);
  }

  const supersededIds = new Set<string>();
  for (const row of visible.values()) {
    if (row[17] !== null && row[17] !== undefined) {
      supersededIds.add(String(row[17]));
    }
  }

  const leaves: Array<Record<string, unknown>> = [];
  for (const [revId, row] of visible.entries()) {
    if (!supersededIds.has(revId)) {
      leaves.push({
        event_revision_id: revId,
        event_id: String(row[1]),
        revision_number: Number(row[2]),
        action_type: String(row[3]),
        affected_security_id: String(row[4]),
        resulting_security_id: row[5] !== null ? String(row[5]) : null,
        publication_date: String(row[6]),
        published_at: row[7] !== null ? String(row[7]) : null,
        source_document_date: String(row[8]),
        ex_date: row[9] !== null ? String(row[9]) : null,
        record_date: row[10] !== null ? String(row[10]) : null,
        effective_date: row[11] !== null ? String(row[11]) : null,
        terms_complete: Boolean(row[12]),
        terms_json: row[13] !== null ? String(row[13]) : '{}',
        source_document_id: String(row[14]),
        source_identifier: String(row[15]),
        checksum_sha256: String(row[16]),
        supersedes_event_revision_id: row[17] !== null ? String(row[17]) : null,
      });
    }
  }
  return leaves;
}

/**
 * Derive mainboard eligibility from identity, independent classes, and effective listing status.
 * Reference: `src/hamsa/storage/duckdb_repository.py:1862-2026`
 */
export async function computeUniverseDisposition(
  executor: DuckDBQueryExecutor,
  options: {
    listingId: string;
    observationDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string;
  },
): Promise<string> {
  const cutoffDt = ensureAwareTimestamp(options.cutoff, 'cutoff');
  const cutoffIso = cutoffDt.toISOString();
  const cutoffMs = cutoffDt.getTime();
  if (
    options.availabilityMode !== 'public_as_of' &&
    options.availabilityMode !== 'hamsa_known_as_of'
  ) {
    throw new RepositoryIntegrityError(
      'availability_mode must be public_as_of or hamsa_known_as_of',
    );
  }
  if (!options.calendarVersion) {
    throw new RepositoryIntegrityError(
      'calendar_version is required for point-in-time eligibility',
    );
  }
  const cutoffCheck = isExactEodCutoffIst(cutoffDt);
  if (cutoffCheck.dateIso !== options.observationDate) {
    throw new RepositoryIntegrityError(
      'screen cutoff date must equal the EOD observation date',
    );
  }
  if (!cutoffCheck.valid) {
    throw new RepositoryIntegrityError(
      'listing eligibility requires the 15:30 Asia/Kolkata EOD cutoff',
    );
  }

  const sessRow = await executor.fetchone(
    `SELECT s.is_trading_session, s.source_document_id, d.provider
     FROM exchange_trading_session s
     LEFT JOIN source_document_revision d USING (source_document_id)
     WHERE s.exchange = (SELECT exchange FROM exchange_listing WHERE listing_id = ?)
       AND s.session_date = ? AND s.calendar_version = ?`,
    [options.listingId, options.observationDate, options.calendarVersion],
  );
  if (!sessRow || !sessRow[0]) {
    return 'unresolved_classification';
  }
  const listingRow = await executor.fetchone(
    'SELECT security_id, exchange FROM exchange_listing WHERE listing_id = ?',
    [options.listingId],
  );
  if (!listingRow) {
    return 'unresolved_classification';
  }
  const securityId = String(listingRow[0]);
  const exchange = String(listingRow[1]);
  if (
    !sessRow[1] ||
    !sessRow[2] ||
    !String(sessRow[2]).toUpperCase().startsWith(exchange)
  ) {
    return 'unresolved_classification';
  }
  if (
    !(await isSourceAvailableAtCutoff(executor, String(sessRow[1]), {
      exchange,
      screenDate: options.observationDate,
      cutoff: cutoffDt,
      availabilityMode: options.availabilityMode,
      calendarVersion: options.calendarVersion,
    }))
  ) {
    return 'unresolved_classification';
  }

  const knownMode = options.availabilityMode === 'hamsa_known_as_of';
  const identRows = await executor.fetchall(
    `SELECT i.identifier_value, COALESCE(r.evidence_source_document_id, i.source_document_id)
     FROM security_identifier_revision i
     LEFT JOIN security_identifier_revision_review r
       ON r.identifier_revision_id = i.identifier_revision_id
      AND (? OR r.recorded_at <= CAST(? AS TIMESTAMPTZ))
      AND NOT EXISTS (
        SELECT 1 FROM security_identifier_revision_review s
        WHERE s.supersedes_review_id = r.review_id AND (? OR s.recorded_at <= CAST(? AS TIMESTAMPTZ))
      )
     WHERE i.security_id = ? AND i.identifier_type = 'ISIN'
       AND r.review_status = 'approved'
       AND i.effective_from <= ? AND (i.effective_to IS NULL OR i.effective_to >= ?)`,
    [
      !knownMode,
      cutoffIso,
      !knownMode,
      cutoffIso,
      securityId,
      options.observationDate,
      options.observationDate,
    ],
  );
  if (identRows.length !== 1) {
    return 'unresolved_classification';
  }
  const isin = String(identRows[0]![0]);
  const identitySourceId = String(identRows[0]![1]);

  const competingSec = await executor.fetchall(
    `SELECT DISTINCT i.security_id FROM security_identifier_revision i
     LEFT JOIN security_identifier_revision_review r
       ON r.identifier_revision_id = i.identifier_revision_id
      AND (? OR r.recorded_at <= CAST(? AS TIMESTAMPTZ))
      AND NOT EXISTS (
        SELECT 1 FROM security_identifier_revision_review s
        WHERE s.supersedes_review_id = r.review_id AND (? OR s.recorded_at <= CAST(? AS TIMESTAMPTZ))
      )
     WHERE i.identifier_type = 'ISIN' AND i.identifier_value = ?
       AND r.review_status = 'approved'
       AND i.effective_from <= ? AND (i.effective_to IS NULL OR i.effective_to >= ?)`,
    [
      !knownMode,
      cutoffIso,
      !knownMode,
      cutoffIso,
      isin,
      options.observationDate,
      options.observationDate,
    ],
  );
  if (competingSec.length !== 1 || String(competingSec[0]![0]) !== securityId) {
    return 'unresolved_classification';
  }
  if (
    !(await isSourceAvailableAtCutoff(executor, identitySourceId, {
      exchange,
      screenDate: options.observationDate,
      cutoff: cutoffDt,
      availabilityMode: options.availabilityMode,
      calendarVersion: options.calendarVersion,
    }))
  ) {
    return 'unresolved_classification';
  }

  const listingRevs = await executor.fetchall(
    `SELECT listing_revision_id, status, source_document_id FROM exchange_listing_revision
     WHERE listing_id = ? AND effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)`,
    [options.listingId, options.observationDate, options.observationDate],
  );
  const approvedListingStatuses: string[] = [];
  for (const rev of listingRevs) {
    const revId = String(rev[0]);
    const status = String(rev[1]);
    const sourceId = String(rev[2]);
    const reviews = await executor.fetchall(
      `SELECT r.review_status, r.evidence_source_document_id
       FROM exchange_listing_revision_review r
       WHERE r.listing_revision_id = ? AND (? OR r.recorded_at <= CAST(? AS TIMESTAMPTZ))
         AND r.reviewed_at IS NOT NULL AND (? OR r.reviewed_at <= CAST(? AS TIMESTAMPTZ))
         AND NOT EXISTS (
           SELECT 1 FROM exchange_listing_revision_review n
           WHERE n.supersedes_review_id = r.listing_revision_review_id
             AND (? OR n.recorded_at <= CAST(? AS TIMESTAMPTZ))
         )`,
      [!knownMode, cutoffIso, !knownMode, cutoffIso, !knownMode, cutoffIso, revId].slice(0, 0).concat([
        revId,
        !knownMode,
        cutoffIso,
        !knownMode,
        cutoffIso,
        !knownMode,
        cutoffIso,
      ]),
    );
    const approved = reviews.filter((r) => String(r[0]) === 'approved');
    if (approved.length === 1) {
      const srcOk = await isSourceAvailableAtCutoff(executor, sourceId, {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      });
      const evOk = await isSourceAvailableAtCutoff(executor, String(approved[0]![1]), {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      });
      if (srcOk && evOk) {
        approvedListingStatuses.push(status);
      }
    }
  }
  if (approvedListingStatuses.length !== 1) {
    return 'unresolved_classification';
  }
  const listingStatus = approvedListingStatuses[0]!;
  if (listingStatus === 'suspended' || listingStatus === 'delisted') {
    return 'excluded_inactive_non_trading';
  }

  const dimensionValues: Record<string, string> = {};
  for (const dimension of ['instrument', 'platform'] as const) {
    const statusCol = `${dimension}_review_status`;
    const classCol = `${dimension}_class`;
    const fromCol = `${dimension}_valid_from`;
    const toCol = `${dimension}_valid_to`;
    const evidenceCol = `${dimension}_evidence_source_document_id`;
    const reviewedCol = `${dimension}_reviewed_at`;

    const candidates = await executor.fetchall(
      `SELECT r.${classCol}, r.${evidenceCol}, s.source_document_id,
              CAST(s.extraction_timestamp AS VARCHAR)
       FROM listing_classification_review_revision r
       JOIN listing_classification_snapshot s
         ON s.listing_classification_snapshot_id = r.listing_classification_snapshot_id
       WHERE r.listing_id = ? AND r.${statusCol} = 'approved'
         AND r.${fromCol} <= ? AND (r.${toCol} IS NULL OR r.${toCol} >= ?)
         AND (? OR r.recorded_at <= CAST(? AS TIMESTAMPTZ))
         AND r.${reviewedCol} IS NOT NULL AND (? OR r.${reviewedCol} <= CAST(? AS TIMESTAMPTZ))
         AND NOT EXISTS (
           SELECT 1 FROM listing_classification_review_revision n
           WHERE n.supersedes_review_revision_id = r.classification_review_revision_id
             AND (? OR n.recorded_at <= CAST(? AS TIMESTAMPTZ))
         )`,
      [
        options.listingId,
        options.observationDate,
        options.observationDate,
        !knownMode,
        cutoffIso,
        !knownMode,
        cutoffIso,
        !knownMode,
        cutoffIso,
      ],
    );

    const valid: string[] = [];
    for (const cand of candidates) {
      const val = String(cand[0]);
      const evId = String(cand[1]);
      const snapSrcId = String(cand[2]);
      const extTs = String(cand[3]);

      const snapOk = await isSourceAvailableAtCutoff(executor, snapSrcId, {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      });
      const evOk = await isSourceAvailableAtCutoff(executor, evId, {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      });
      if (snapOk && evOk) {
        if (knownMode && parseDbTimestampEpochMs(extTs) > cutoffMs) {
          continue;
        }
        valid.push(val);
      }
    }
    if (valid.length !== 1) {
      return 'unresolved_classification';
    }
    dimensionValues[dimension] = valid[0]!;
  }

  const instrumentClass = dimensionValues['instrument'];
  const platformClass = dimensionValues['platform'];
  if (instrumentClass === 'unknown' || platformClass === 'unknown') {
    return 'unresolved_classification';
  }
  if (instrumentClass !== 'ordinary_equity') {
    return 'excluded_non_equity';
  }
  if (platformClass === 'sme') {
    return 'excluded_sme';
  }
  if (platformClass === 'other_platform') {
    return 'excluded_other_platform';
  }
  if (platformClass !== 'mainboard') {
    return 'unresolved_classification';
  }
  return 'eligible_mainboard_ordinary_equity';
}

export async function computeSecurityAdmissionChecklist(
  executor: DuckDBQueryExecutor,
  options: {
    listingId: string;
    observationDate: string;
    cutoff: string | Date;
    availabilityMode: string;
    calendarVersion: string | null;
  },
): Promise<Record<string, unknown>> {
  const cutoffDt = ensureAwareTimestamp(options.cutoff, 'cutoff');
  const cutoffIso = cutoffDt.toISOString();
  const cutoffMs = cutoffDt.getTime();

  const listing = await executor.fetchone(
    `SELECT l.security_id, l.exchange, l.exchange_instrument_id, i.entity_id
     FROM exchange_listing l
     JOIN equity_security e USING (security_id)
     JOIN issuer_entity i ON i.entity_id = e.issuer_entity_id
     WHERE l.listing_id = ?`,
    [options.listingId],
  );
  if (!listing) {
    throw new RepositoryIntegrityError('unknown exchange listing');
  }
  const securityId = String(listing[0]);
  const exchange = String(listing[1]);
  const instrumentId = String(listing[2]);
  const entityId = String(listing[3]);
  const checks: Array<Record<string, unknown>> = [];
  const knownMode = options.availabilityMode === 'hamsa_known_as_of';

  const identityRows = await executor.fetchall(
    `SELECT i.identifier_revision_id, i.identifier_value,
            COALESCE(r.evidence_source_document_id, i.source_document_id),
            COALESCE(r.evidence_locator, i.extraction_locator)
     FROM security_identifier_revision i
     LEFT JOIN security_identifier_revision_review r
       ON r.identifier_revision_id = i.identifier_revision_id
      AND (? OR r.recorded_at <= CAST(? AS TIMESTAMPTZ))
      AND NOT EXISTS (
        SELECT 1 FROM security_identifier_revision_review s
        WHERE s.supersedes_review_id = r.review_id AND (? OR s.recorded_at <= CAST(? AS TIMESTAMPTZ))
      )
     WHERE i.security_id = ? AND i.identifier_type = 'ISIN'
       AND r.review_status = 'approved'
       AND i.effective_from <= ?
       AND (i.effective_to IS NULL OR i.effective_to >= ?)`,
    [
      !knownMode,
      cutoffIso,
      !knownMode,
      cutoffIso,
      securityId,
      options.observationDate,
      options.observationDate,
    ],
  );
  const identityVisible: unknown[][] = [];
  for (const row of identityRows) {
    if (
      await isSourceAvailableForChecklist(executor, String(row[2]), {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      })
    ) {
      identityVisible.push(row);
    }
  }
  checks.push({
    prerequisite: 'ISIN identity mapping',
    status:
      identityVisible.length === 1
        ? 'Approved'
        : identityVisible.length > 1
          ? 'Conflict'
          : 'Unproven',
    detail:
      identityVisible.length === 1
        ? String(identityVisible[0]![1])
        : 'One reviewed, effective ISIN mapping is required.',
    source_documents: identityVisible.map((r) => String(r[2])),
    locators: identityVisible.map((r) => String(r[3])),
  });

  const listingRows = await executor.fetchall(
    `SELECT r.listing_revision_id, r.status, r.source_document_id, r.extraction_locator
     FROM exchange_listing_revision r
     WHERE r.listing_id = ? AND r.effective_from <= ?
       AND (r.effective_to IS NULL OR r.effective_to >= ?)`,
    [options.listingId, options.observationDate, options.observationDate],
  );
  const listingApproved: Array<[string, string, string, string, string]> = [];
  for (const row of listingRows) {
    const revId = String(row[0]);
    const status = String(row[1]);
    const srcId = String(row[2]);
    const loc = String(row[3] ?? '');
    const reviews = await executor.fetchall(
      `SELECT r.review_status, r.evidence_source_document_id, r.evidence_locator
       FROM exchange_listing_revision_review r
       WHERE r.listing_revision_id = ? AND (? OR r.recorded_at <= CAST(? AS TIMESTAMPTZ))
         AND r.reviewed_at IS NOT NULL AND (? OR r.reviewed_at <= CAST(? AS TIMESTAMPTZ))
         AND NOT EXISTS (
           SELECT 1 FROM exchange_listing_revision_review n
           WHERE n.supersedes_review_id = r.listing_revision_review_id
             AND (? OR n.recorded_at <= CAST(? AS TIMESTAMPTZ))
         )`,
      [revId, !knownMode, cutoffIso, !knownMode, cutoffIso, !knownMode, cutoffIso],
    );
    const approved = reviews.filter((r) => String(r[0]) === 'approved');
    if (approved.length === 1) {
      const ok0 = await isSourceAvailableForChecklist(executor, srcId, {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      });
      const ok1 = await isSourceAvailableForChecklist(executor, String(approved[0]![1]), {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      });
      if (ok0 && ok1) {
        listingApproved.push([
          status,
          srcId,
          loc,
          String(approved[0]![1]),
          String(approved[0]![2]),
        ]);
      }
    }
  }
  checks.push({
    prerequisite: 'Effective listing status',
    status:
      listingApproved.length === 1
        ? 'Approved'
        : listingRows.length > 1 || listingApproved.length > 1
          ? 'Conflict'
          : 'Unproven',
    detail:
      listingApproved.length === 1
        ? listingApproved[0]![0]
        : 'One effective listing interval and its approved evidence-backed review are required.',
    source_documents: listingApproved.flatMap((r) => [r[1], r[3]]),
    locators: listingApproved.flatMap((r) => [r[2], r[4]]),
  });

  for (const dimension of ['instrument', 'platform'] as const) {
    const statusCol = `${dimension}_review_status`;
    const classCol = `${dimension}_class`;
    const fromCol = `${dimension}_valid_from`;
    const toCol = `${dimension}_valid_to`;
    const evidenceCol = `${dimension}_evidence_source_document_id`;
    const locatorCol = `${dimension}_evidence_locator`;
    const reviewedCol = `${dimension}_reviewed_at`;

    const rows = await executor.fetchall(
      `SELECT r.classification_review_revision_id, r.${classCol}, r.${evidenceCol}, r.${locatorCol},
              s.source_document_id, s.extraction_locator, CAST(s.extraction_timestamp AS VARCHAR)
       FROM listing_classification_review_revision r
       JOIN listing_classification_snapshot s
         ON s.listing_classification_snapshot_id = r.listing_classification_snapshot_id
       WHERE r.listing_id = ? AND r.${statusCol} = 'approved' AND r.${fromCol} <= ?
         AND (r.${toCol} IS NULL OR r.${toCol} >= ?) AND (? OR r.recorded_at <= CAST(? AS TIMESTAMPTZ))
         AND r.${reviewedCol} IS NOT NULL AND (? OR r.${reviewedCol} <= CAST(? AS TIMESTAMPTZ))
         AND NOT EXISTS (
           SELECT 1 FROM listing_classification_review_revision n
           WHERE n.supersedes_review_revision_id = r.classification_review_revision_id
             AND (? OR n.recorded_at <= CAST(? AS TIMESTAMPTZ))
         )`,
      [
        options.listingId,
        options.observationDate,
        options.observationDate,
        !knownMode,
        cutoffIso,
        !knownMode,
        cutoffIso,
        !knownMode,
        cutoffIso,
      ],
    );
    const visible: unknown[][] = [];
    for (const row of rows) {
      const okEv = await isSourceAvailableForChecklist(executor, String(row[2]), {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      });
      const okSnap = await isSourceAvailableForChecklist(executor, String(row[4]), {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      });
      if (okEv && okSnap) {
        if (knownMode && parseDbTimestampEpochMs(row[6]) > cutoffMs) {
          continue;
        }
        visible.push(row);
      }
    }
    const title = dimension === 'instrument' ? 'Instrument' : 'Platform';
    checks.push({
      prerequisite: `${title} classification`,
      status:
        visible.length === 1 ? 'Approved' : visible.length > 1 ? 'Conflict' : 'Unproven',
      detail:
        visible.length === 1
          ? String(visible[0]![1])
          : `Exactly one approved, evidence-backed ${dimension} classification interval is required.`,
      source_documents: visible.flatMap((r) => [String(r[2]), String(r[4])]),
      locators: visible.flatMap((r) => [String(r[3]), String(r[5])]),
    });
  }

  let calendarStatus = 'Unproven';
  let calendarDetail = 'Select a loaded, explicitly versioned exchange calendar.';
  let calendarSources: string[] = [];
  if (options.calendarVersion) {
    const sess = await executor.fetchone(
      `SELECT s.is_trading_session, s.source_document_id FROM exchange_trading_session s
       WHERE s.exchange = ? AND s.session_date = ? AND s.calendar_version = ?`,
      [exchange, options.observationDate, options.calendarVersion],
    );
    if (
      sess &&
      sess[0] &&
      sess[1] &&
      (await isSourceAvailableAtCutoff(executor, String(sess[1]), {
        exchange,
        screenDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      }))
    ) {
      calendarStatus = 'Approved';
      calendarDetail = options.calendarVersion;
      calendarSources = [String(sess[1])];
    } else if (sess) {
      calendarDetail = 'Selected version has no eligible trading session for this date.';
    }
  }
  checks.push({
    prerequisite: 'Exchange trading session',
    status: calendarStatus,
    detail: calendarDetail,
    source_documents: calendarSources,
    locators: [],
  });

  const disposition = options.calendarVersion
    ? await computeUniverseDisposition(executor, {
        listingId: options.listingId,
        observationDate: options.observationDate,
        cutoff: cutoffDt,
        availabilityMode: options.availabilityMode,
        calendarVersion: options.calendarVersion,
      })
    : 'unresolved_classification';

  return {
    issuer_entity_id: entityId,
    security_id: securityId,
    listing_id: options.listingId,
    exchange,
    exchange_instrument_id: instrumentId,
    checks,
    disposition,
  };
}
