/**
 * HAMSA-Suite — Point-in-Time As-Reported Snapshot Selector
 * Direct TypeScript equivalent of `src/hamsa/storage/as_reported.py`.
 */

import {
  AvailabilityMode,
  type AvailabilityModeType,
  type TradingCalendar,
  assertTimezoneAwareTimestamp,
  eodCutoffForSession,
  firstEligibleSession,
} from './calendar.js';
import { FinancialObservationRevision, QualityStatus } from './financials.js';

export interface AsReportedSnapshotOptions {
  readonly asOfSession: string; // YYYY-MM-DD
  readonly mode: AvailabilityModeType;
  readonly calendar: TradingCalendar;
  readonly parserVersion?: string | null;
}

/**
 * Return eligible latest revision-chain leaves without hiding conflicts.
 *
 * - `public_as_of` answers what was public by the 15:30 IST EOD cutoff, including
 *   legitimate retrospective backfills.
 * - `hamsa_known_as_of` additionally requires `ingestionTimestamp <= cutoff`.
 * - Competing unsuperseded leaves for the same `(subjectId, metric, periodStart, periodEnd, reportingScope)`
 *   natural key with disagreeing `(canonicalValue, canonicalUnit)` are BOTH retained and
 *   promoted to `QualityStatus.CONFLICTED`.
 * Reference: `src/hamsa/storage/as_reported.py:24-87`
 */
export function asReportedSnapshot(
  revisions: Iterable<FinancialObservationRevision>,
  options: AsReportedSnapshotOptions,
): FinancialObservationRevision[] {
  const { asOfSession, mode, calendar, parserVersion } = options;
  if (!calendar.isTradingSession(asOfSession)) {
    throw new Error(
      `${asOfSession} is not a trading session in calendar ${calendar.version ?? 'unknown'}`,
    );
  }
  const cutoffDt = assertTimezoneAwareTimestamp(eodCutoffForSession(asOfSession), 'cutoff');
  const cutoffEpochMs = cutoffDt.getTime();

  const eligible: FinancialObservationRevision[] = [];
  for (const row of revisions) {
    if (parserVersion !== undefined && parserVersion !== null && row.parserVersion !== parserVersion) {
      continue;
    }
    const publicSession = firstEligibleSession(
      {
        publicationDate: row.publicationDate,
        publishedAtIso: row.publishedAt,
      },
      calendar,
    );
    if (publicSession > asOfSession) {
      continue;
    }
    if (mode === AvailabilityMode.HAMSA_KNOWN_AS_OF) {
      const ingestedDt = assertTimezoneAwareTimestamp(
        row.ingestionTimestamp,
        'ingestion_timestamp',
      );
      if (ingestedDt.getTime() > cutoffEpochMs) {
        continue;
      }
    }
    eligible.push(row);
  }

  const grouped = new Map<string, FinancialObservationRevision[]>();
  for (const row of eligible) {
    const key = JSON.stringify([
      row.subjectId,
      row.metric,
      row.periodStart ?? null,
      row.periodEnd,
      row.reportingScope,
    ]);
    const list = grouped.get(key);
    if (list) {
      list.push(row);
    } else {
      grouped.set(key, [row]);
    }
  }

  const output: FinancialObservationRevision[] = [];
  for (const rows of grouped.values()) {
    const superseded = new Set<string>();
    for (const r of rows) {
      if (r.supersedesObservationId) {
        superseded.add(r.supersedesObservationId);
      }
    }
    const leaves = rows.filter((r) => !superseded.has(r.observationId));
    const observedValueKeys = new Set<string>();
    for (const r of leaves) {
      if (r.qualityStatus === QualityStatus.OBSERVED && r.canonicalValue !== null) {
        observedValueKeys.add(`${r.canonicalValue.toString()}|${r.canonicalUnit}`);
      }
    }

    if (observedValueKeys.size > 1) {
      for (const r of leaves) {
        if (r.qualityStatus === QualityStatus.OBSERVED) {
          output.push(
            r.withOverrides({
              qualityStatus: QualityStatus.CONFLICTED,
              qualityReason: 'unresolved unsuperseded source observations disagree',
            }),
          );
        } else {
          output.push(r);
        }
      }
    } else {
      output.push(...leaves);
    }
  }

  output.sort((a, b) => {
    if (a.subjectId !== b.subjectId) return a.subjectId.localeCompare(b.subjectId);
    if (a.metric !== b.metric) return a.metric.localeCompare(b.metric);
    if (a.periodEnd !== b.periodEnd) return a.periodEnd.localeCompare(b.periodEnd);
    if (a.reportingScope !== b.reportingScope)
      return a.reportingScope.localeCompare(b.reportingScope);
    if (a.revisionNumber !== b.revisionNumber) return a.revisionNumber - b.revisionNumber;
    if (a.sourceDocumentId !== b.sourceDocumentId)
      return a.sourceDocumentId.localeCompare(b.sourceDocumentId);
    return a.observationId.localeCompare(b.observationId);
  });

  return output;
}
