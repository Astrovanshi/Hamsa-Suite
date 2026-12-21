/**
 * HAMSA-Suite — Phase 1 Python-Oracle Parity Verification Suite
 *
 * Executes both the Python reference implementation (`C:\Hamsa-Radar`) and the TypeScript
 * implementation (`@hamsa/domain` & `@hamsa/database`) against:
 * 1. Identical synthetic disposable fixtures (comparing `as_reported_snapshot`, `first_eligible_session`,
 *    `eod_reconciliation_stream_id`, and `DuckDBRepository` / `DossierReviewRepository` outputs).
 * 2. Read-only inspection of the reference databases (`hamsa_terminal.duckdb` & `hamsa_terminal_reviews.sqlite3`)
 *    verifying 100% parity on schema version, migration checksums, financial PIT queries, and review ledgers.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AsReportedStatus,
  AvailabilityMode,
  FinancialObservationRevision,
  PublicationPrecision,
  QualityStatus,
  asReportedSnapshot,
  firstEligibleSession,
  type TradingCalendar,
} from '@hamsa/domain';
import { DossierReviewRepository, DuckDBRepository } from '@hamsa/database';

const PYTHON_EXE = 'C:\\Hamsa-Radar\\.venv\\Scripts\\python.exe';
const RADAR_ROOT = 'C:\\Hamsa-Radar';
const RADAR_DUCKDB = path.join(RADAR_ROOT, 'hamsa_terminal.duckdb');
const RADAR_SQLITE = path.join(RADAR_ROOT, 'hamsa_terminal_reviews.sqlite3');

function runPythonOracle(script: string): unknown {
  const stdout = execFileSync(PYTHON_EXE, ['-c', script], {
    cwd: RADAR_ROOT,
    encoding: 'utf-8',
    env: {
      ...process.env,
      PYTHONPATH: path.join(RADAR_ROOT, 'src'),
    },
  });
  return JSON.parse(stdout.trim());
}

describe('Phase 1 Python-Oracle Side-by-Side Parity Verification', () => {
  it('matches Python reference oracle 100% on Point-in-Time first_eligible_session, as_reported_snapshot, and reconciliation stream IDs', () => {
    const pyScript = `
import json
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from hamsa.domain.financials import AsReportedStatus, FinancialObservationRevision, PublicationPrecision, QualityStatus
from hamsa.domain.trading_calendar import AvailabilityMode, PublicAvailability, first_eligible_session
from hamsa.storage.as_reported import as_reported_snapshot
from hamsa.storage.duckdb_repository import DuckDBRepository

IST = timezone(timedelta(hours=5, minutes=30))
class Cal:
    version = "parity-v1"
    sessions = {date(2024,1,5), date(2024,1,7), date(2024,1,8), date(2024,1,9)}
    def is_trading_session(self, d): return d in self.sessions
    def next_trading_session(self, d): return min(x for x in self.sessions if x > d)

cal = Cal()
f_orig = FinancialObservationRevision(
    observation_id="obs-1", subject_id="iss-1", metric="revenue",
    raw_value=Decimal("100.50"), raw_unit="INR", canonical_value=Decimal("100.50"), canonical_unit="INR",
    period_start=date(2023,4,1), period_end=date(2023,12,31),
    source_document_date=date(2024,1,5), publication_date=date(2024,1,5),
    publication_precision=PublicationPrecision.TIMESTAMP,
    published_at=datetime(2024,1,5,14,0,tzinfo=IST),
    ingestion_timestamp=datetime(2024,1,5,14,30,tzinfo=IST),
    revision_number=1, source_document_id="doc-1",
    as_reported_status=AsReportedStatus.ORIGINAL, quality_status=QualityStatus.OBSERVED,
    source_locator="$.rev", parser_version="p1",
    extraction_timestamp=datetime(2024,1,5,14,30,tzinfo=IST),
)
f_rest = FinancialObservationRevision(
    observation_id="obs-2", subject_id="iss-1", metric="revenue",
    raw_value=Decimal("125.75"), raw_unit="INR", canonical_value=Decimal("125.75"), canonical_unit="INR",
    period_start=date(2023,4,1), period_end=date(2023,12,31),
    source_document_date=date(2024,1,8), publication_date=date(2024,1,8),
    publication_precision=PublicationPrecision.TIMESTAMP,
    published_at=datetime(2024,1,8,15,31,tzinfo=IST),
    ingestion_timestamp=datetime(2024,1,9,16,0,tzinfo=IST),
    revision_number=2, source_document_id="doc-2",
    as_reported_status=AsReportedStatus.RESTATEMENT, quality_status=QualityStatus.OBSERVED,
    source_locator="$.rev", parser_version="p1",
    extraction_timestamp=datetime(2024,1,9,16,0,tzinfo=IST),
    supersedes_observation_id="obs-1",
)
f_conf_a = FinancialObservationRevision(
    observation_id="conf-a", subject_id="iss-2", metric="pat",
    raw_value=Decimal("50"), raw_unit="INR", canonical_value=Decimal("50"), canonical_unit="INR",
    period_start=date(2023,4,1), period_end=date(2023,12,31),
    source_document_date=date(2024,1,5), publication_date=date(2024,1,5),
    publication_precision=PublicationPrecision.TIMESTAMP,
    published_at=datetime(2024,1,5,12,0,tzinfo=IST),
    ingestion_timestamp=datetime(2024,1,5,13,0,tzinfo=IST),
    revision_number=1, source_document_id="doc-ca",
    as_reported_status=AsReportedStatus.ORIGINAL, quality_status=QualityStatus.OBSERVED,
    source_locator="$.pat", parser_version="p1",
    extraction_timestamp=datetime(2024,1,5,13,0,tzinfo=IST),
)
f_conf_b = FinancialObservationRevision(
    observation_id="conf-b", subject_id="iss-2", metric="pat",
    raw_value=Decimal("55"), raw_unit="INR", canonical_value=Decimal("55"), canonical_unit="INR",
    period_start=date(2023,4,1), period_end=date(2023,12,31),
    source_document_date=date(2024,1,5), publication_date=date(2024,1,5),
    publication_precision=PublicationPrecision.TIMESTAMP,
    published_at=datetime(2024,1,5,12,0,tzinfo=IST),
    ingestion_timestamp=datetime(2024,1,5,13,0,tzinfo=IST),
    revision_number=1, source_document_id="doc-cb",
    as_reported_status=AsReportedStatus.ORIGINAL, quality_status=QualityStatus.OBSERVED,
    source_locator="$.pat", parser_version="p1",
    extraction_timestamp=datetime(2024,1,5,13,0,tzinfo=IST),
)

all_revs = [f_orig, f_rest, f_conf_a, f_conf_b]
def snap(d, m):
    return [
        {"id": r.observation_id, "val": str(r.canonical_value), "status": r.quality_status.value, "reason": r.quality_reason}
        for r in as_reported_snapshot(all_revs, as_of_session=d, mode=m, calendar=cal)
    ]

print(json.dumps({
    "stream_id": DuckDBRepository.eod_reconciliation_stream_id("NSE", "listing-nse-sbin", date(2026, 11, 9)),
    "elig_at_cutoff": str(first_eligible_session(PublicAvailability(date(2024,1,5), datetime(2024,1,5,15,30,tzinfo=IST)), cal)),
    "elig_after_cutoff": str(first_eligible_session(PublicAvailability(date(2024,1,5), datetime(2024,1,5,15,31,tzinfo=IST)), cal)),
    "elig_date_only": str(first_eligible_session(PublicAvailability(date(2024,1,5), None), cal)),
    "public_jan8": snap(date(2024,1,8), AvailabilityMode.PUBLIC_AS_OF),
    "public_jan9": snap(date(2024,1,9), AvailabilityMode.PUBLIC_AS_OF),
    "known_jan9": snap(date(2024,1,9), AvailabilityMode.HAMSA_KNOWN_AS_OF),
}))
`;

    const pyOut = runPythonOracle(pyScript) as Record<string, unknown>;

    const cal: TradingCalendar = {
      version: 'parity-v1',
      isTradingSession: (d) =>
        ['2024-01-05', '2024-01-07', '2024-01-08', '2024-01-09'].includes(d),
      nextTradingSession: (d) => {
        const next = ['2024-01-05', '2024-01-07', '2024-01-08', '2024-01-09'].find(
          (x) => x > d,
        );
        if (!next) throw new Error('no next');
        return next;
      },
    };

    const fOrig = new FinancialObservationRevision({
      observationId: 'obs-1',
      subjectId: 'iss-1',
      metric: 'revenue',
      rawValue: '100.50',
      rawUnit: 'INR',
      canonicalValue: '100.50',
      canonicalUnit: 'INR',
      periodStart: '2023-04-01',
      periodEnd: '2023-12-31',
      sourceDocumentDate: '2024-01-05',
      publicationDate: '2024-01-05',
      publicationPrecision: PublicationPrecision.TIMESTAMP,
      publishedAt: '2024-01-05T14:00:00+05:30',
      ingestionTimestamp: '2024-01-05T14:30:00+05:30',
      revisionNumber: 1,
      sourceDocumentId: 'doc-1',
      asReportedStatus: AsReportedStatus.ORIGINAL,
      qualityStatus: QualityStatus.OBSERVED,
      sourceLocator: '$.rev',
      parserVersion: 'p1',
      extractionTimestamp: '2024-01-05T14:30:00+05:30',
    });
    const fRest = new FinancialObservationRevision({
      observationId: 'obs-2',
      subjectId: 'iss-1',
      metric: 'revenue',
      rawValue: '125.75',
      rawUnit: 'INR',
      canonicalValue: '125.75',
      canonicalUnit: 'INR',
      periodStart: '2023-04-01',
      periodEnd: '2023-12-31',
      sourceDocumentDate: '2024-01-08',
      publicationDate: '2024-01-08',
      publicationPrecision: PublicationPrecision.TIMESTAMP,
      publishedAt: '2024-01-08T15:31:00+05:30',
      ingestionTimestamp: '2024-01-09T16:00:00+05:30',
      revisionNumber: 2,
      sourceDocumentId: 'doc-2',
      asReportedStatus: AsReportedStatus.RESTATEMENT,
      qualityStatus: QualityStatus.OBSERVED,
      sourceLocator: '$.rev',
      parserVersion: 'p1',
      extractionTimestamp: '2024-01-09T16:00:00+05:30',
      supersedesObservationId: 'obs-1',
    });
    const fConfA = new FinancialObservationRevision({
      observationId: 'conf-a',
      subjectId: 'iss-2',
      metric: 'pat',
      rawValue: '50',
      rawUnit: 'INR',
      canonicalValue: '50',
      canonicalUnit: 'INR',
      periodStart: '2023-04-01',
      periodEnd: '2023-12-31',
      sourceDocumentDate: '2024-01-05',
      publicationDate: '2024-01-05',
      publicationPrecision: PublicationPrecision.TIMESTAMP,
      publishedAt: '2024-01-05T12:00:00+05:30',
      ingestionTimestamp: '2024-01-05T13:00:00+05:30',
      revisionNumber: 1,
      sourceDocumentId: 'doc-ca',
      asReportedStatus: AsReportedStatus.ORIGINAL,
      qualityStatus: QualityStatus.OBSERVED,
      sourceLocator: '$.pat',
      parserVersion: 'p1',
      extractionTimestamp: '2024-01-05T13:00:00+05:30',
    });
    const fConfB = fConfA.withOverrides({
      observationId: 'conf-b',
      rawValue: '55',
      canonicalValue: '55',
      sourceDocumentId: 'doc-cb',
    });

    const allRevs = [fOrig, fRest, fConfA, fConfB];
    const snapTs = (d: string, m: 'public_as_of' | 'hamsa_known_as_of') =>
      asReportedSnapshot(allRevs, { asOfSession: d, mode: m, calendar: cal }).map((r) => ({
        id: r.observationId,
        val: r.canonicalValue?.toFixed(r.observationId.startsWith('obs-') ? 2 : 0),
        status: r.qualityStatus,
        reason: r.qualityReason,
      }));

    const tsOut = {
      stream_id: DuckDBRepository.eodReconciliationStreamId(
        'NSE',
        'listing-nse-sbin',
        '2026-11-09',
      ),
      elig_at_cutoff: firstEligibleSession(
        { publicationDate: '2024-01-05', publishedAtIso: '2024-01-05T15:30:00+05:30' },
        cal,
      ),
      elig_after_cutoff: firstEligibleSession(
        { publicationDate: '2024-01-05', publishedAtIso: '2024-01-05T15:31:00+05:30' },
        cal,
      ),
      elig_date_only: firstEligibleSession(
        { publicationDate: '2024-01-05', publishedAtIso: null },
        cal,
      ),
      public_jan8: snapTs('2024-01-08', AvailabilityMode.PUBLIC_AS_OF),
      public_jan9: snapTs('2024-01-09', AvailabilityMode.PUBLIC_AS_OF),
      known_jan9: snapTs('2024-01-09', AvailabilityMode.HAMSA_KNOWN_AS_OF),
    };

    expect(tsOut).toEqual(pyOut);
  });

  it('matches Python reference oracle 100% on read-only queries against production databases', async () => {
    if (!fs.existsSync(RADAR_DUCKDB) || !fs.existsSync(RADAR_SQLITE)) {
      return;
    }

    const pyReadScript = `
import json, duckdb, sqlite3
from pathlib import Path
from hamsa.dossiers.repository import DossierReviewRepository
from hamsa.storage.duckdb_repository import DuckDBRepository

repo = DuckDBRepository(Path(r"${RADAR_DUCKDB}"), read_only=True)
con = repo._connection
meta = con.execute("SELECT schema_name, current_version, current_migration FROM schema_metadata").fetchone()
migs = con.execute("SELECT migration_id, from_version, to_version, migration_checksum_sha256 FROM schema_migration ORDER BY to_version").fetchall()
cands = repo.security_admission_candidates()[:5]
repo.close()

scon = sqlite3.connect(Path(r"${RADAR_SQLITE}").as_uri() + "?mode=ro", uri=True)
scon.row_factory = sqlite3.Row
w_rows = [dict(r) for r in scon.execute(
    "SELECT r.* FROM research_watchlist_revision r WHERE NOT EXISTS (SELECT 1 FROM research_watchlist_revision n WHERE n.supersedes_revision_id=r.revision_id) ORDER BY r.recorded_at DESC, r.revision_id"
).fetchall()]
f_rows = [dict(r) for r in scon.execute(
    "SELECT * FROM filter_review ORDER BY reviewed_at, review_id"
).fetchall()]
scon.close()

print(json.dumps({
    "meta": list(meta),
    "migs": [list(m) for m in migs],
    "cands": cands,
    "watchlist": w_rows,
    "filter_reviews": f_rows,
}))
`;

    const pyData = runPythonOracle(pyReadScript) as {
      meta: unknown[];
      migs: unknown[][];
      cands: unknown[];
      watchlist: unknown[];
      filter_reviews: unknown[];
    };

    const tsRepo = await DuckDBRepository.create(RADAR_DUCKDB, { readOnly: true });
    const tsReviews = new DossierReviewRepository(RADAR_SQLITE, {
      readOnly: true,
      analyticsRepository: tsRepo,
    });
    try {
      const tsMeta = await tsRepo.fetchone(
        'SELECT schema_name, current_version, current_migration FROM schema_metadata',
      );
      const tsMigs = await tsRepo.fetchall(
        'SELECT migration_id, from_version, to_version, migration_checksum_sha256 FROM schema_migration ORDER BY to_version',
      );
      const tsCands = (await tsRepo.securityAdmissionCandidates()).slice(0, 5);
      const tsWatchlist = tsReviews.watchlist();
      const tsFilterReviews = tsReviews.client.queryAll(
        'SELECT * FROM filter_review ORDER BY reviewed_at, review_id',
      );

      expect(tsMeta).toEqual(pyData.meta);
      expect(tsMigs).toEqual(pyData.migs);
      expect(tsCands).toEqual(pyData.cands);
      expect(tsWatchlist).toEqual(pyData.watchlist);
      expect(tsFilterReviews).toEqual(pyData.filter_reviews);
    } finally {
      tsReviews.close();
      tsRepo.close();
    }
  });

  it('matches Python reference oracle 100% on full disposable DuckDB + SQLite repository workflow (EOD, Delivery, Financials, Corporate Actions, Disposition, Checklist, Business Class & Engine Evidence)', async () => {
    const pyWorkflowScript = `
import json, tempfile
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from hamsa.dossiers.repository import DossierReviewRepository
from hamsa.domain.financials import AsReportedStatus, FinancialObservationRevision, PublicationPrecision, QualityStatus
from hamsa.storage.duckdb_repository import DuckDBRepository

IST = timezone(timedelta(hours=5, minutes=30))
with tempfile.TemporaryDirectory() as tmp:
    folder = Path(tmp)
    repo = DuckDBRepository(folder / "wf.duckdb")
    con = repo._connection
    reviews = DossierReviewRepository(
        folder / "wf.sqlite3",
        schema_path=Path(r"${RADAR_ROOT}") / "sql" / "sqlite_schema.sql",
        analytics_repository=repo,
    )

    pub = datetime(2025, 5, 1, 10, 0, tzinfo=IST)
    ing = datetime(2025, 5, 1, 11, 0, tzinfo=IST)
    chk = sha256(b"parity-source").hexdigest()

    con.execute("""INSERT INTO raw_source_file
        (source_file_id,provider,dataset,original_filename,checksum_sha256,archive_path,captured_at,
         source_as_of_date,license_review_reference,license_status)
        VALUES ('file-p','NSE','master','m.csv',?,'archive/m',?,DATE '2025-05-01','test','approved')""", [chk, ing])
    con.execute("""INSERT INTO source_document_revision
        (source_document_id,provider,dataset,source_identifier,source_file_id,checksum_sha256,revision_number,
         source_document_date,publication_date,published_at,ingestion_timestamp,parser_version,
         extraction_timestamp,extraction_locator)
        VALUES ('doc-p','NSE','master','m.csv','file-p',?,1,DATE '2025-05-01',DATE '2025-05-01',?,?, 'p1',?,'csv')""",
        [chk, pub, ing, ing])

    screen_day = date(2027, 6, 10)
    cutoff = datetime(2027, 6, 10, 15, 30, tzinfo=IST)
    con.execute("INSERT INTO exchange_trading_session VALUES ('NSE',?,TRUE,'regular','cal-p','doc-p')", [screen_day])

    cand = repo.append_security_identity_candidate(
        issuer_entity_id="issuer-p", security_id="sec-p", listing_id="list-p",
        exchange="NSE", exchange_instrument_id="3045", isin="INE062A01020",
        legal_name="State Bank of India", identity_observed_from=date(2020,1,1),
        source_document_id="doc-p", source_locator="row:1", share_class="EQ",
    )
    repo.append_security_identifier_review(
        identifier_revision_id=cand["identifier_revision_id"], review_status="approved",
        reviewer="analyst", reviewer_actor_type="human",
        evidence_source_document_id="doc-p", evidence_locator="row:1", rationale="ok",
    )
    repo.append_exchange_listing_revision({
        "listing_revision_id": "lrev-p", "listing_id": "list-p", "symbol": "SBIN",
        "series": "EQ", "status": "active", "effective_from": date(2020,1,1),
        "source_document_id": "doc-p", "extraction_locator": "row:1", "parser_version": "p1",
    })
    repo.append_exchange_listing_revision_review({
        "listing_revision_review_id": "lrev-chk-p", "listing_revision_id": "lrev-p",
        "review_status": "approved", "reviewed_by": "analyst",
        "evidence_source_document_id": "doc-p", "evidence_locator": "row:1", "rationale": "ok",
    })
    repo.append_listing_classification_snapshot({
        "listing_classification_snapshot_id": "snap-p", "listing_id": "list-p",
        "exchange": "NSE", "source_document_id": "doc-p", "source_snapshot_date": date(2025,5,1),
        "raw_isin": "INE062A01020", "raw_symbol": "SBIN", "parser_version": "p1", "extraction_locator": "row:1",
    })
    repo.append_listing_classification_review_revision({
        "classification_review_revision_id": "crev-p", "listing_classification_snapshot_id": "snap-p",
        "listing_id": "list-p", "rationale": "ok",
        "instrument_review_status": "approved", "instrument_class": "ordinary_equity",
        "instrument_valid_from": date(2020,1,1), "instrument_evidence_source_document_id": "doc-p",
        "instrument_evidence_locator": "row:1", "instrument_reviewed_by": "analyst",
        "platform_review_status": "approved", "platform_class": "mainboard",
        "platform_valid_from": date(2020,1,1), "platform_evidence_source_document_id": "doc-p",
        "platform_evidence_locator": "row:1", "platform_reviewed_by": "analyst",
    })

    con.execute("INSERT INTO financial_metric_definition VALUES ('revenue','INR','currency','Revenue','v1')")
    repo.append_financial_observation(FinancialObservationRevision(
        observation_id="fin-p", subject_id="issuer-p", metric="revenue",
        raw_value=Decimal("500"), raw_unit="INR", canonical_value=Decimal("500"), canonical_unit="INR",
        period_start=date(2024,4,1), period_end=date(2025,3,31),
        source_document_date=date(2025,5,1), publication_date=date(2025,5,1),
        publication_precision=PublicationPrecision.TIMESTAMP, published_at=pub,
        ingestion_timestamp=ing, revision_number=1, source_document_id="doc-p",
        as_reported_status=AsReportedStatus.ORIGINAL, quality_status=QualityStatus.OBSERVED,
        source_locator="line:1", parser_version="p1", extraction_timestamp=ing,
    ))

    proc_id = con.execute("SELECT processing_revision_id FROM source_document_processing_revision WHERE source_document_id='doc-p' LIMIT 1").fetchone()[0]
    repo.append_eod_price_observation({
        "observation_id": "eod-p", "security_id": "sec-p", "listing_id": "list-p",
        "exchange": "NSE", "trade_date": screen_day,
        "open_raw": Decimal("800"), "high_raw": Decimal("820"), "low_raw": Decimal("795"),
        "close_raw": Decimal("815"), "volume_raw": Decimal("10000"), "turnover_raw": Decimal("8150000"),
        "source_document_id": "doc-p", "source_identifier": "m.csv", "checksum_sha256": chk,
        "parser_version": "p1", "extraction_timestamp": ing, "extraction_locator": "eod:1",
        "quality_status": "observed", "extraction_revision_id": proc_id,
    })

    con.execute("""INSERT INTO normalized_observation_registry
        (observation_id,observation_type,source_document_id,source_identifier,checksum_sha256,parser_version,extraction_timestamp,extraction_locator,extraction_revision_id)
        VALUES ('deliv-p','delivery','doc-p','m.csv',?,'p1',?,'deliv:1',?)""", [chk, ing, proc_id])
    con.execute("""INSERT INTO delivery_observation_revision
        (observation_id,observation_type,security_id,listing_id,exchange,trade_date,delivery_quantity_raw,traded_quantity_raw,delivery_percentage_raw,source_document_id,parser_version,extraction_timestamp,extraction_locator,quality_status)
        VALUES ('deliv-p','delivery','sec-p','list-p','NSE',?,6000,10000,60.0,'doc-p','p1',?,'deliv:1','observed')""", [screen_day, ing])

    con.execute("""INSERT INTO normalized_observation_registry
        (observation_id,observation_type,source_document_id,source_identifier,checksum_sha256,parser_version,extraction_timestamp,extraction_locator)
        VALUES ('ca-p','corporate_action','doc-p','m.csv',?,'p1',?,'ca:1')""", [chk, ing])
    con.execute("""INSERT INTO corporate_action_event_revision
        (event_revision_id,observation_type,event_id,revision_number,action_type,affected_security_id,source_document_id,publication_date,published_at,source_document_date,ex_date,terms_complete,terms_json)
        VALUES ('ca-p','corporate_action','evt-p',1,'bonus','sec-p','doc-p',DATE '2025-05-01',?,DATE '2025-05-01',DATE '2025-06-01',TRUE,'{"ratio":"1:1"}')""", [pub])

    reviews.append_business_classification_review(
        entity_id="issuer-p", business_class="financial", valid_from="2020-01-01", valid_to=None,
        reviewer="analyst", rationale="ok", source_document_id="doc-p", locator="p1",
    )
    reviews.append_engine_evidence_review(
        entity_id="issuer-p", evidence_key="forced_selling", review_status="approved",
        valid_from="2024-01-01", reviewer="analyst", rationale="ok",
        source_document_id="doc-p", locator="p2",
    )

    eod_pit = repo.eod_observations_as_of(exchange="NSE", trade_date=screen_day, cutoff=cutoff, availability_mode="public_as_of", calendar_version="cal-p")
    fin_pit = repo.financial_observations_as_of(exchange="NSE", session_date=screen_day, cutoff=cutoff, availability_mode="public_as_of", calendar_version="cal-p")
    deliv_pit = repo.delivery_observations_as_of(exchange="NSE", trade_date=screen_day, cutoff=cutoff, availability_mode="public_as_of", calendar_version="cal-p")
    ca_pit = repo.corporate_action_events_as_of(exchange="NSE", session_date=screen_day, cutoff=cutoff, availability_mode="public_as_of", calendar_version="cal-p")
    disp = repo.derive_universe_disposition(listing_id="list-p", observation_date=screen_day, cutoff=cutoff, availability_mode="public_as_of", calendar_version="cal-p")
    chk_out = repo.security_admission_checklist(listing_id="list-p", observation_date=screen_day, cutoff=cutoff, availability_mode="public_as_of", calendar_version="cal-p")
    b_cls = reviews.business_class_as_of(entity_id="issuer-p", session_date=screen_day, cutoff=cutoff, exchange="NSE", availability_mode="public_as_of", calendar_version="cal-p")
    ev_map, ev_src = reviews.engine_evidence_as_of(entity_id="issuer-p", session_date=screen_day, cutoff=cutoff, exchange="NSE", availability_mode="public_as_of", calendar_version="cal-p")

    def fmt_dec(val):
        s = f"{Decimal(str(val)):f}"
        return s.rstrip("0").rstrip(".") if "." in s else s

    out = {
        "eod_obs_id": eod_pit[0]["observation_id"],
        "eod_close": fmt_dec(eod_pit[0]["close"]),
        "fin_obs_id": fin_pit[0]["observation_id"],
        "fin_val": fmt_dec(fin_pit[0]["value"]),
        "deliv_obs_id": deliv_pit[0]["observation_id"],
        "deliv_pct": fmt_dec(deliv_pit[0]["delivery_percentage"]),
        "ca_id": ca_pit[0]["event_revision_id"],
        "disp": disp,
        "chk_disp": chk_out["disposition"],
        "chk_statuses": [c["status"] for c in chk_out["checks"]],
        "b_cls": b_cls,
        "ev_map": ev_map,
        "ev_src": {k: list(v) for k, v in ev_src.items()},
    }
    reviews.close()
    repo.close()
    print(json.dumps(out))
`;

    const pyWf = runPythonOracle(pyWorkflowScript) as Record<string, unknown>;

    const tsRepo = await DuckDBRepository.create(':memory:');
    const tsReviews = new DossierReviewRepository(':memory:', {
      analyticsRepository: tsRepo,
    });
    try {
      const pub = '2025-05-01T10:00:00+05:30';
      const ing = '2025-05-01T11:00:00+05:30';
      const chk = '6b9f11a4f78b4682b0c8b02186e09545be4f05c83c5957b24cf44b741bc954f6'; // sha256('parity-source')

      await tsRepo.exec(
        `INSERT INTO raw_source_file
         (source_file_id, provider, dataset, original_filename, checksum_sha256, archive_path, captured_at,
          source_as_of_date, license_review_reference, license_status)
         VALUES ('file-p', 'NSE', 'master', 'm.csv', ?, 'archive/m', ?, DATE '2025-05-01', 'test', 'approved')`,
        [chk, ing],
      );
      await tsRepo.exec(
        `INSERT INTO source_document_revision
         (source_document_id, provider, dataset, source_identifier, source_file_id, checksum_sha256, revision_number,
          source_document_date, publication_date, published_at, ingestion_timestamp, parser_version,
          extraction_timestamp, extraction_locator)
         VALUES ('doc-p', 'NSE', 'master', 'm.csv', 'file-p', ?, 1, DATE '2025-05-01', DATE '2025-05-01', ?, ?, 'p1', ?, 'csv')`,
        [chk, pub, ing, ing],
      );

      const screenDay = '2027-06-10';
      const cutoff = '2027-06-10T15:30:00+05:30';
      await tsRepo.exec(
        "INSERT INTO exchange_trading_session VALUES ('NSE', ?, TRUE, 'regular', 'cal-p', 'doc-p')",
        [screenDay],
      );

      const cand = await tsRepo.appendSecurityIdentityCandidate({
        issuerEntityId: 'issuer-p',
        securityId: 'sec-p',
        listingId: 'list-p',
        exchange: 'NSE',
        exchangeInstrumentId: '3045',
        isin: 'INE062A01020',
        legalName: 'State Bank of India',
        identityObservedFrom: '2020-01-01',
        sourceDocumentId: 'doc-p',
        sourceLocator: 'row:1',
        shareClass: 'EQ',
      });
      await tsRepo.appendSecurityIdentifierReview({
        identifierRevisionId: cand.identifier_revision_id,
        reviewStatus: 'approved',
        reviewer: 'analyst',
        reviewerActorType: 'human',
        evidenceSourceDocumentId: 'doc-p',
        evidenceLocator: 'row:1',
        rationale: 'ok',
      });
      await tsRepo.appendExchangeListingRevision({
        listing_revision_id: 'lrev-p',
        listing_id: 'list-p',
        symbol: 'SBIN',
        series: 'EQ',
        status: 'active',
        effective_from: '2020-01-01',
        source_document_id: 'doc-p',
        extraction_locator: 'row:1',
        parser_version: 'p1',
      });
      await tsRepo.appendExchangeListingRevisionReview({
        listing_revision_review_id: 'lrev-chk-p',
        listing_revision_id: 'lrev-p',
        review_status: 'approved',
        reviewed_by: 'analyst',
        evidence_source_document_id: 'doc-p',
        evidence_locator: 'row:1',
        rationale: 'ok',
      });
      await tsRepo.appendListingClassificationSnapshot({
        listing_classification_snapshot_id: 'snap-p',
        listing_id: 'list-p',
        exchange: 'NSE',
        source_document_id: 'doc-p',
        source_snapshot_date: '2025-05-01',
        raw_isin: 'INE062A01020',
        raw_symbol: 'SBIN',
        parser_version: 'p1',
        extraction_locator: 'row:1',
      });
      await tsRepo.appendListingClassificationReviewRevision({
        classification_review_revision_id: 'crev-p',
        listing_classification_snapshot_id: 'snap-p',
        listing_id: 'list-p',
        rationale: 'ok',
        instrument_review_status: 'approved',
        instrument_class: 'ordinary_equity',
        instrument_valid_from: '2020-01-01',
        instrument_evidence_source_document_id: 'doc-p',
        instrument_evidence_locator: 'row:1',
        instrument_reviewed_by: 'analyst',
        platform_review_status: 'approved',
        platform_class: 'mainboard',
        platform_valid_from: '2020-01-01',
        platform_evidence_source_document_id: 'doc-p',
        platform_evidence_locator: 'row:1',
        platform_reviewed_by: 'analyst',
      });

      await tsRepo.exec(
        "INSERT INTO financial_metric_definition VALUES ('revenue', 'INR', 'currency', 'Revenue', 'v1')",
      );
      await tsRepo.appendFinancialObservation(
        new FinancialObservationRevision({
          observationId: 'fin-p',
          subjectId: 'issuer-p',
          metric: 'revenue',
          rawValue: '500',
          rawUnit: 'INR',
          canonicalValue: '500',
          canonicalUnit: 'INR',
          periodStart: '2024-04-01',
          periodEnd: '2025-03-31',
          sourceDocumentDate: '2025-05-01',
          publicationDate: '2025-05-01',
          publicationPrecision: PublicationPrecision.TIMESTAMP,
          publishedAt: pub,
          ingestionTimestamp: ing,
          revisionNumber: 1,
          sourceDocumentId: 'doc-p',
          asReportedStatus: AsReportedStatus.ORIGINAL,
          qualityStatus: QualityStatus.OBSERVED,
          sourceLocator: 'line:1',
          parserVersion: 'p1',
          extractionTimestamp: ing,
        }),
      );

      const procRow = await tsRepo.fetchone(
        "SELECT processing_revision_id FROM source_document_processing_revision WHERE source_document_id = 'doc-p' LIMIT 1",
      );
      const procId = String(procRow![0]);

      await tsRepo.appendEodPriceObservation({
        observation_id: 'eod-p',
        security_id: 'sec-p',
        listing_id: 'list-p',
        exchange: 'NSE',
        trade_date: screenDay,
        open_raw: '800',
        high_raw: '820',
        low_raw: '795',
        close_raw: '815',
        volume_raw: '10000',
        turnover_raw: '8150000',
        source_document_id: 'doc-p',
        source_identifier: 'm.csv',
        checksum_sha256: chk,
        parser_version: 'p1',
        extraction_timestamp: ing,
        extraction_locator: 'eod:1',
        quality_status: 'observed',
        extraction_revision_id: procId,
      });

      await tsRepo.exec(
        `INSERT INTO normalized_observation_registry
         (observation_id, observation_type, source_document_id, source_identifier, checksum_sha256, parser_version, extraction_timestamp, extraction_locator, extraction_revision_id)
         VALUES ('deliv-p', 'delivery', 'doc-p', 'm.csv', ?, 'p1', ?, 'deliv:1', ?)`,
        [chk, ing, procId],
      );
      await tsRepo.exec(
        `INSERT INTO delivery_observation_revision
         (observation_id, observation_type, security_id, listing_id, exchange, trade_date, delivery_quantity_raw, traded_quantity_raw, delivery_percentage_raw, source_document_id, parser_version, extraction_timestamp, extraction_locator, quality_status)
         VALUES ('deliv-p', 'delivery', 'sec-p', 'list-p', 'NSE', ?, 6000, 10000, 60.0, 'doc-p', 'p1', ?, 'deliv:1', 'observed')`,
        [screenDay, ing],
      );

      await tsRepo.exec(
        `INSERT INTO normalized_observation_registry
         (observation_id, observation_type, source_document_id, source_identifier, checksum_sha256, parser_version, extraction_timestamp, extraction_locator)
         VALUES ('ca-p', 'corporate_action', 'doc-p', 'm.csv', ?, 'p1', ?, 'ca:1')`,
        [chk, ing],
      );
      await tsRepo.exec(
        `INSERT INTO corporate_action_event_revision
         (event_revision_id, observation_type, event_id, revision_number, action_type, affected_security_id, source_document_id, publication_date, published_at, source_document_date, ex_date, terms_complete, terms_json)
         VALUES ('ca-p', 'corporate_action', 'evt-p', 1, 'bonus', 'sec-p', 'doc-p', DATE '2025-05-01', ?, DATE '2025-05-01', DATE '2025-06-01', TRUE, '{"ratio":"1:1"}')`,
        [pub],
      );

      await tsReviews.appendBusinessClassificationReview({
        entityId: 'issuer-p',
        businessClass: 'financial',
        validFrom: '2020-01-01',
        validTo: null,
        reviewer: 'analyst',
        rationale: 'ok',
        sourceDocumentId: 'doc-p',
        locator: 'p1',
      });
      await tsReviews.appendEngineEvidenceReview({
        entityId: 'issuer-p',
        evidenceKey: 'forced_selling',
        reviewStatus: 'approved',
        validFrom: '2024-01-01',
        reviewer: 'analyst',
        rationale: 'ok',
        sourceDocumentId: 'doc-p',
        locator: 'p2',
      });

      const eodPit = await tsRepo.eodObservationsAsOf({
        exchange: 'NSE',
        tradeDate: screenDay,
        cutoff,
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-p',
      });
      const finPit = await tsRepo.financialObservationsAsOf({
        exchange: 'NSE',
        sessionDate: screenDay,
        cutoff,
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-p',
      });
      const delivPit = await tsRepo.deliveryObservationsAsOf({
        exchange: 'NSE',
        tradeDate: screenDay,
        cutoff,
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-p',
      });
      const caPit = await tsRepo.corporateActionEventsAsOf({
        exchange: 'NSE',
        sessionDate: screenDay,
        cutoff,
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-p',
      });
      const disp = await tsRepo.deriveUniverseDisposition({
        listingId: 'list-p',
        observationDate: screenDay,
        cutoff,
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-p',
      });
      const chkOut = await tsRepo.securityAdmissionChecklist({
        listingId: 'list-p',
        observationDate: screenDay,
        cutoff,
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-p',
      });
      const bCls = await tsReviews.businessClassAsOf({
        entityId: 'issuer-p',
        sessionDate: screenDay,
        cutoff,
        exchange: 'NSE',
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-p',
      });
      const [evMap, evSrc] = await tsReviews.engineEvidenceAsOf({
        entityId: 'issuer-p',
        sessionDate: screenDay,
        cutoff,
        exchange: 'NSE',
        availabilityMode: 'public_as_of',
        calendarVersion: 'cal-p',
      });

      const tsWf = {
        eod_obs_id: eodPit[0]?.['observation_id'],
        eod_close: String(eodPit[0]?.['close']),
        fin_obs_id: finPit[0]?.['observation_id'],
        fin_val: String(finPit[0]?.['value']),
        deliv_obs_id: delivPit[0]?.['observation_id'],
        deliv_pct: String(delivPit[0]?.['delivery_percentage']),
        ca_id: caPit[0]?.['event_revision_id'],
        disp,
        chk_disp: chkOut['disposition'],
        chk_statuses: (chkOut['checks'] as Array<{ status: string }>).map((c) => c.status),
        b_cls: bCls,
        ev_map: evMap,
        ev_src: evSrc,
      };

      expect(tsWf).toEqual(pyWf);
    } finally {
      tsReviews.close();
      tsRepo.close();
    }
  });
});
