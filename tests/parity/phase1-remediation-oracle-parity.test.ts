/**
 * HAMSA-Suite — Phase 1 Remediation Side-by-Side Python-Oracle Parity Tests
 * Proves 100% behavioural equivalence between Python (`C:\Hamsa-Radar`) and TypeScript (`C:\Hamsa-Suite`)
 * across Findings 1, 2, 5, and 8.
 */

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HamsaDecimal, firstEligibleSession, type TradingCalendar } from '@hamsa/domain';
import { DossierReviewRepository, DuckDBRepository } from '@hamsa/database';

const PYTHON_EXE = 'C:\\Hamsa-Radar\\.venv\\Scripts\\python.exe';
const RADAR_ROOT = 'C:\\Hamsa-Radar';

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

describe('Phase 1 Remediation Python-Oracle Parity (Findings 1, 2, 5 & 8)', () => {
  it('matches Python first_eligible_session across all 13 cutoff boundary & timezone cases (Finding 1)', () => {
    const timestamps = [
      '2024-01-05T14:59:59.999+05:30',
      '2024-01-05T15:00:00+05:30',
      '2024-01-05T15:00:01+05:30',
      '2024-01-05T15:15:00+05:30',
      '2024-01-05T15:29:59+05:30',
      '2024-01-05T15:29:59.999+05:30',
      '2024-01-05T15:30:00+05:30',
      '2024-01-05T15:30:00.001+05:30',
      '2024-01-05T15:30:01+05:30',
      '2024-01-05T09:59:59+00:00',
      '2024-01-05T10:00:00+00:00',
      '2024-01-05T05:00:00-05:00',
    ];

    const pyScript = `
import json
from datetime import date, datetime
from hamsa.domain.trading_calendar import PublicAvailability, first_eligible_session

class Cal:
    version = "p-v1"
    sessions = {date(2024,1,5), date(2024,1,7), date(2024,1,8), date(2024,1,9)}
    def is_trading_session(self, d): return d in self.sessions
    def next_trading_session(self, d): return min(x for x in self.sessions if x > d)

cal = Cal()
ts_list = ${JSON.stringify(timestamps)}
res = {}
for t in ts_list:
    dt = datetime.fromisoformat(t)
    res[t] = str(first_eligible_session(PublicAvailability(date(2024,1,5), dt), cal))
res["null_date_only"] = str(first_eligible_session(PublicAvailability(date(2024,1,5), None), cal))
res["non_trading_sat"] = str(first_eligible_session(PublicAvailability(date(2024,1,6), datetime.fromisoformat("2024-01-06T11:00:00+05:30")), cal))
print(json.dumps(res))
`;

    const pyOut = runPythonOracle(pyScript) as Record<string, string>;

    const cal: TradingCalendar = {
      version: 'p-v1',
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

    const tsOut: Record<string, string> = {};
    for (const t of timestamps) {
      tsOut[t] = firstEligibleSession({ publicationDate: '2024-01-05', publishedAtIso: t }, cal);
    }
    tsOut['null_date_only'] = firstEligibleSession(
      { publicationDate: '2024-01-05', publishedAtIso: null },
      cal,
    );
    tsOut['non_trading_sat'] = firstEligibleSession(
      { publicationDate: '2024-01-06', publishedAtIso: '2024-01-06T11:00:00+05:30' },
      cal,
    );

    expect(tsOut).toEqual(pyOut);
  });

  it('matches Python oracle across businessClassAsOf supersession, registerLocalCrosscheckFile, and EOD reconciliation outcomes (Findings 2, 5 & 8)', async () => {
    const pyScript = `
import json, tempfile
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from hashlib import sha256
from pathlib import Path
from hamsa.dossiers.repository import DossierReviewRepository
from hamsa.domain.filters import EvidenceReference
from hamsa.ingestion.source_registry import register_local_crosscheck_file
from hamsa.storage.duckdb_repository import DuckDBRepository

IST = timezone(timedelta(hours=5, minutes=30))
with tempfile.TemporaryDirectory() as tmp:
    p = Path(tmp)
    repo = DuckDBRepository(p / "a.duckdb")
    con = repo._connection
    rev = DossierReviewRepository(p / "r.sqlite3", schema_path=Path(r"${RADAR_ROOT}") / "sql" / "sqlite_schema.sql", analytics_repository=repo)

    # Finding 5: register_local_crosscheck_file
    cc_file = p / "EQUITY_L.csv"
    cc_file.write_bytes(b"SYMBOL,ISIN\\nSBIN,INE062A01020\\n")
    cc1 = register_local_crosscheck_file(repo, cc_file, archive_root=p / "arch", dataset="nse_eq_l", source_identifier="EQUITY_L.csv", retention_authorized=True)
    cc2 = register_local_crosscheck_file(repo, cc_file, archive_root=p / "arch", dataset="nse_eq_l", source_identifier="EQUITY_L.csv", retention_authorized=True)

    # Seed official & secondary sources
    chk_off = sha256(b"off").hexdigest()
    chk_sec = sha256(b"sec").hexdigest()
    ts = datetime(2024,1,1,10,0,tzinfo=IST)
    con.execute("INSERT INTO raw_source_file VALUES ('f-off','NSE','eod','o.csv',?,'a/o',?,DATE '2024-01-01','t','approved',NULL)", [chk_off, ts])
    con.execute("INSERT INTO source_document_revision VALUES ('d-off','NSE','eod','o.csv','f-off',?,1,DATE '2024-01-01',DATE '2024-01-01',?,?, 'p1',?,'$',NULL,NULL)", [chk_off, ts, ts, ts])
    con.execute("INSERT INTO raw_source_file VALUES ('f-sec','TejHQ','eod','s.csv',?,'a/s',?,DATE '2024-01-01','t','approved',NULL)", [chk_sec, ts])
    con.execute("INSERT INTO source_document_revision VALUES ('d-sec','TejHQ','eod','s.csv','f-sec',?,1,DATE '2024-01-01',DATE '2024-01-01',?,?, 'p1',?,'$',NULL,NULL)", [chk_sec, ts, ts, ts])
    for d_str in ("2024-01-02", "2024-01-03", "2024-01-04"):
        con.execute("INSERT INTO exchange_trading_session VALUES ('NSE',?,TRUE,'regular','c1','d-off')", [date.fromisoformat(d_str)])

    cand = repo.append_security_identity_candidate(
        issuer_entity_id="iss-1", security_id="sec-1", listing_id="list-1",
        exchange="NSE", exchange_instrument_id="3045", isin="INE062A01020",
        legal_name="SBI", identity_observed_from=date(2020,1,1),
        source_document_id="d-off", source_locator="r:1",
    )
    repo.append_security_identifier_review(
        identifier_revision_id=cand["identifier_revision_id"], review_status="approved",
        reviewer="op", reviewer_actor_type="human", evidence_source_document_id="d-off", evidence_locator="r:1",
    )
    repo.append_exchange_listing_revision({
        "listing_revision_id": "lrev-1", "listing_id": "list-1", "symbol": "SBIN", "series": "EQ",
        "status": "active", "effective_from": date(2020,1,1), "source_document_id": "d-off",
        "extraction_locator": "r:1", "parser_version": "p1",
    })
    repo.append_listing_classification_snapshot({
        "listing_classification_snapshot_id": "snap-1", "listing_id": "list-1", "exchange": "NSE",
        "source_document_id": "d-off", "source_snapshot_date": date(2024,1,2),
        "raw_isin": "INE062A01020", "raw_symbol": "SBIN", "parser_version": "p1", "extraction_locator": "r:1",
    })

    # Finding 2: Approved -> Rejected -> Approved business class
    rev.append_business_classification_review(
        entity_id="iss-1", business_class="industrial", valid_from="2020-01-01", valid_to=None,
        reviewer="op", rationale="r1", source_document_id="d-off", locator="l1",
        review_status="approved", reviewed_at=datetime(2024,1,2,10,0,tzinfo=IST),
    )
    rev.append_business_classification_review(
        entity_id="iss-1", business_class="industrial", valid_from="2020-01-01", valid_to=None,
        reviewer="op", rationale="r2", source_document_id="d-off", locator="l2",
        review_status="rejected", reviewed_at=datetime(2024,1,3,10,0,tzinfo=IST),
    )
    b_jan2 = rev.business_class_as_of(entity_id="iss-1", session_date=date(2024,1,2), cutoff=datetime(2024,1,2,15,30,tzinfo=IST), exchange="NSE", availability_mode="public_as_of", calendar_version="c1")
    b_jan3 = rev.business_class_as_of(entity_id="iss-1", session_date=date(2024,1,3), cutoff=datetime(2024,1,3,15,30,tzinfo=IST), exchange="NSE", availability_mode="public_as_of", calendar_version="c1")

    # Finding 8: Reconciliation modes
    proc_off = con.execute("SELECT processing_revision_id FROM source_document_processing_revision WHERE source_document_id='d-off'").fetchone()[0]
    con.execute("INSERT INTO source_document_processing_revision VALUES ('proc-sec','d-sec','p1',1,?,?,NULL,'succeeded',1,0,0,NULL,NULL)", [ts, ts])
    repo.append_eod_price_observation({
        "observation_id": "eod-off", "security_id": "sec-1", "listing_id": "list-1", "exchange": "NSE",
        "trade_date": date(2024,1,2), "open_raw": Decimal("100"), "high_raw": Decimal("110"),
        "low_raw": Decimal("95"), "close_raw": Decimal("105"), "volume_raw": Decimal("1000"),
        "turnover_raw": Decimal("105000"), "source_document_id": "d-off", "source_identifier": "o.csv",
        "checksum_sha256": chk_off, "parser_version": "p1", "extraction_timestamp": ts,
        "extraction_locator": "r:1", "quality_status": "observed", "extraction_revision_id": proc_off,
    })
    repo.append_eod_price_observation({
        "observation_id": "eod-sec-diff", "security_id": "sec-1", "listing_id": "list-1", "exchange": "NSE",
        "trade_date": date(2024,1,2), "open_raw": Decimal("100"), "high_raw": Decimal("110"),
        "low_raw": Decimal("95"), "close_raw": Decimal("106.25"), "volume_raw": Decimal("1000"),
        "turnover_raw": Decimal("105000"), "source_document_id": "d-sec", "source_identifier": "s.csv",
        "checksum_sha256": chk_sec, "parser_version": "p1", "extraction_timestamp": ts,
        "extraction_locator": "r:1", "quality_status": "observed", "extraction_revision_id": "proc-sec",
    })
    stream = DuckDBRepository.eod_reconciliation_stream_id("NSE", "list-1", date(2024,1,2))
    _, out1 = repo.append_eod_observation_reconciliation(
        reconciliation_id="rec-1", comparison_stream_id=stream, comparator_version="eod-raw-ohlcv-turnover-v1",
        match_status="unmatched_official", official_observation_id="eod-off", not_compared_reason_code="sec_missing",
    )
    _, out2 = repo.append_eod_observation_reconciliation(
        reconciliation_id="rec-2", comparison_stream_id=stream, comparator_version="eod-raw-ohlcv-turnover-v1",
        match_status="matched", official_observation_id="eod-off", secondary_observation_id="eod-sec-diff",
        supersedes_reconciliation_id="rec-1",
    )
    rec_row = con.execute("SELECT match_status, comparison_outcome, CAST(differences_json AS VARCHAR) FROM eod_observation_reconciliation WHERE reconciliation_id='rec-2'").fetchone()

    rev_id = rev.append_review(
        entity_id="iss-1", filter_key="gap", status="Pass", reviewer="op", rationale="ok",
        evidence=[EvidenceReference("d-off", "o.csv", chk_off, "p:1", "note")],
    )
    ev_rows = [dict(r) for r in rev.evidence_for(rev_id)]

    out = {
        "cc1": {"file_id": cc1.source_file_id, "doc_id": cc1.source_document_id, "dup": cc1.duplicate},
        "cc2": {"file_id": cc2.source_file_id, "doc_id": cc2.source_document_id, "dup": cc2.duplicate},
        "b_jan2": b_jan2,
        "b_jan3": b_jan3,
        "rec_outcomes": [out1, out2],
        "rec_row": list(rec_row),
        "id_revs_cnt": len(repo.security_identity_revisions("sec-1")),
        "list_revs_cnt": len(repo.exchange_listing_revisions("list-1")),
        "snaps_cnt": len(repo.classification_snapshots("list-1")),
        "ev_locator": ev_rows[0]["locator"],
    }
    rev.close()
    repo.close()
    print(json.dumps(out))
`;

    const pyRes = runPythonOracle(pyScript) as Record<string, unknown>;

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-rem-par-'));
    const repo = await DuckDBRepository.create(':memory:');
    const rev = new DossierReviewRepository(':memory:', { analyticsRepository: repo });
    try {
      const ccFile = path.join(tmpDir, 'EQUITY_L.csv');
      fs.writeFileSync(ccFile, 'SYMBOL,ISIN\nSBIN,INE062A01020\n', 'utf-8');
      const cc1 = await repo.registerLocalCrosscheckFile(ccFile, {
        archiveRoot: path.join(tmpDir, 'arch'),
        dataset: 'nse_eq_l',
        sourceIdentifier: 'EQUITY_L.csv',
        retentionAuthorized: true,
      });
      const cc2 = await repo.registerLocalCrosscheckFile(ccFile, {
        archiveRoot: path.join(tmpDir, 'arch'),
        dataset: 'nse_eq_l',
        sourceIdentifier: 'EQUITY_L.csv',
        retentionAuthorized: true,
      });

      const chkOff = crypto.createHash('sha256').update(Buffer.from('off')).digest('hex');
      const chkSec = crypto.createHash('sha256').update(Buffer.from('sec')).digest('hex');
      const ts = '2024-01-01T10:00:00+05:30';
      await repo.exec(
        "INSERT INTO raw_source_file VALUES ('f-off','NSE','eod','o.csv',?,'a/o',?,DATE '2024-01-01','t','approved',NULL)",
        [chkOff, ts],
      );
      await repo.exec(
        "INSERT INTO source_document_revision VALUES ('d-off','NSE','eod','o.csv','f-off',?,1,DATE '2024-01-01',DATE '2024-01-01',?,?, 'p1',?,'$',NULL,NULL)",
        [chkOff, ts, ts, ts],
      );
      await repo.exec(
        "INSERT INTO raw_source_file VALUES ('f-sec','TejHQ','eod','s.csv',?,'a/s',?,DATE '2024-01-01','t','approved',NULL)",
        [chkSec, ts],
      );
      await repo.exec(
        "INSERT INTO source_document_revision VALUES ('d-sec','TejHQ','eod','s.csv','f-sec',?,1,DATE '2024-01-01',DATE '2024-01-01',?,?, 'p1',?,'$',NULL,NULL)",
        [chkSec, ts, ts, ts],
      );
      for (const dStr of ['2024-01-02', '2024-01-03', '2024-01-04']) {
        await repo.exec(
          "INSERT INTO exchange_trading_session VALUES ('NSE', ?, TRUE, 'regular', 'c1', 'd-off')",
          [dStr],
        );
      }

      const cand = await repo.appendSecurityIdentityCandidate({
        issuerEntityId: 'iss-1',
        securityId: 'sec-1',
        listingId: 'list-1',
        exchange: 'NSE',
        exchangeInstrumentId: '3045',
        isin: 'INE062A01020',
        legalName: 'SBI',
        identityObservedFrom: '2020-01-01',
        sourceDocumentId: 'd-off',
        sourceLocator: 'r:1',
      });
      await repo.appendSecurityIdentifierReview({
        identifierRevisionId: cand.identifier_revision_id,
        reviewStatus: 'approved',
        reviewer: 'op',
        reviewerActorType: 'human',
        evidenceSourceDocumentId: 'd-off',
        evidenceLocator: 'r:1',
      });
      await repo.appendExchangeListingRevision({
        listing_revision_id: 'lrev-1',
        listing_id: 'list-1',
        symbol: 'SBIN',
        series: 'EQ',
        status: 'active',
        effective_from: '2020-01-01',
        source_document_id: 'd-off',
        extraction_locator: 'r:1',
        parser_version: 'p1',
      });
      await repo.appendListingClassificationSnapshot({
        listing_classification_snapshot_id: 'snap-1',
        listing_id: 'list-1',
        exchange: 'NSE',
        source_document_id: 'd-off',
        source_snapshot_date: '2024-01-02',
        raw_isin: 'INE062A01020',
        raw_symbol: 'SBIN',
        parser_version: 'p1',
        extraction_locator: 'r:1',
      });

      await rev.appendBusinessClassificationReview({
        entityId: 'iss-1',
        businessClass: 'industrial',
        validFrom: '2020-01-01',
        validTo: null,
        reviewer: 'op',
        rationale: 'r1',
        sourceDocumentId: 'd-off',
        locator: 'l1',
        reviewStatus: 'approved',
        reviewedAt: '2024-01-02T10:00:00+05:30',
      });
      await rev.appendBusinessClassificationReview({
        entityId: 'iss-1',
        businessClass: 'industrial',
        validFrom: '2020-01-01',
        validTo: null,
        reviewer: 'op',
        rationale: 'r2',
        sourceDocumentId: 'd-off',
        locator: 'l2',
        reviewStatus: 'rejected',
        reviewedAt: '2024-01-03T10:00:00+05:30',
      });

      const bJan2 = await rev.businessClassAsOf({
        entityId: 'iss-1',
        sessionDate: '2024-01-02',
        cutoff: '2024-01-02T15:30:00+05:30',
        exchange: 'NSE',
        availabilityMode: 'public_as_of',
        calendarVersion: 'c1',
      });
      const bJan3 = await rev.businessClassAsOf({
        entityId: 'iss-1',
        sessionDate: '2024-01-03',
        cutoff: '2024-01-03T15:30:00+05:30',
        exchange: 'NSE',
        availabilityMode: 'public_as_of',
        calendarVersion: 'c1',
      });

      const procOffRow = await repo.fetchone(
        "SELECT processing_revision_id FROM source_document_processing_revision WHERE source_document_id = 'd-off'",
      );
      const procOff = String(procOffRow![0]);
      await repo.exec(
        "INSERT INTO source_document_processing_revision VALUES ('proc-sec','d-sec','p1',1,?,?,NULL,'succeeded',1,0,0,NULL,NULL)",
        [ts, ts],
      );
      await repo.appendEodPriceObservation({
        observation_id: 'eod-off',
        security_id: 'sec-1',
        listing_id: 'list-1',
        exchange: 'NSE',
        trade_date: '2024-01-02',
        open_raw: new HamsaDecimal('100'),
        high_raw: new HamsaDecimal('110'),
        low_raw: new HamsaDecimal('95'),
        close_raw: new HamsaDecimal('105'),
        volume_raw: new HamsaDecimal('1000'),
        turnover_raw: new HamsaDecimal('105000'),
        source_document_id: 'd-off',
        source_identifier: 'o.csv',
        checksum_sha256: chkOff,
        parser_version: 'p1',
        extraction_timestamp: ts,
        extraction_locator: 'r:1',
        quality_status: 'observed',
        extraction_revision_id: procOff,
      });
      await repo.appendEodPriceObservation({
        observation_id: 'eod-sec-diff',
        security_id: 'sec-1',
        listing_id: 'list-1',
        exchange: 'NSE',
        trade_date: '2024-01-02',
        open_raw: new HamsaDecimal('100'),
        high_raw: new HamsaDecimal('110'),
        low_raw: new HamsaDecimal('95'),
        close_raw: new HamsaDecimal('106.25'),
        volume_raw: new HamsaDecimal('1000'),
        turnover_raw: new HamsaDecimal('105000'),
        source_document_id: 'd-sec',
        source_identifier: 's.csv',
        checksum_sha256: chkSec,
        parser_version: 'p1',
        extraction_timestamp: ts,
        extraction_locator: 'r:1',
        quality_status: 'observed',
        extraction_revision_id: 'proc-sec',
      });

      const stream = DuckDBRepository.eodReconciliationStreamId('NSE', 'list-1', '2024-01-02');
      const [, out1] = await repo.appendEodObservationReconciliation({
        reconciliationId: 'rec-1',
        comparisonStreamId: stream,
        comparatorVersion: 'eod-raw-ohlcv-turnover-v1',
        matchStatus: 'unmatched_official',
        officialObservationId: 'eod-off',
        notComparedReasonCode: 'sec_missing',
      });
      const [, out2] = await repo.appendEodObservationReconciliation({
        reconciliationId: 'rec-2',
        comparisonStreamId: stream,
        comparatorVersion: 'eod-raw-ohlcv-turnover-v1',
        matchStatus: 'matched',
        officialObservationId: 'eod-off',
        secondaryObservationId: 'eod-sec-diff',
        supersedesReconciliationId: 'rec-1',
      });
      const recRow = await repo.fetchone(
        "SELECT match_status, comparison_outcome, CAST(differences_json AS VARCHAR) FROM eod_observation_reconciliation WHERE reconciliation_id = 'rec-2'",
      );

      const revId = await rev.appendReview({
        entityId: 'iss-1',
        filterKey: 'gap',
        status: 'Pass',
        reviewer: 'op',
        rationale: 'ok',
        evidence: [
          {
            sourceDocumentId: 'd-off',
            sourceIdentifier: 'o.csv',
            checksumSha256: chkOff,
            locator: 'p:1',
            note: 'note',
          },
        ],
      });
      const evRows = rev.evidenceFor(revId);

      const tsRes = {
        cc1: { file_id: cc1.sourceFileId, doc_id: cc1.sourceDocumentId, dup: cc1.duplicate },
        cc2: { file_id: cc2.sourceFileId, doc_id: cc2.sourceDocumentId, dup: cc2.duplicate },
        b_jan2: bJan2,
        b_jan3: bJan3,
        rec_outcomes: [out1, out2],
        rec_row: recRow,
        id_revs_cnt: (await repo.securityIdentityRevisions('sec-1')).length,
        list_revs_cnt: (await repo.exchangeListingRevisions('list-1')).length,
        snaps_cnt: (await repo.classificationSnapshots('list-1')).length,
        ev_locator: evRows[0]?.['locator'],
      };

      expect(tsRes).toEqual(pyRes);
    } finally {
      rev.close();
      repo.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
