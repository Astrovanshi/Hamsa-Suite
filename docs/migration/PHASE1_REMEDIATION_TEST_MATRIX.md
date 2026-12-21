# HAMSA-Suite — Phase 1 Remediation Test & Regression Matrix

**Document Status:** Phase 1 Remediation Verified Deliverable
**Date:** 2026-12-22
**Total Test Suites:** `10` passed (`10` total)
**Total Tests:** `53` passed (`53` total, `0` failed)

---

## 1. Suite-by-Suite Execution Summary

| # | Test Suite File | Tests | Duration | Scope & Findings Covered | Status |
| ---: | :--- | ---: | ---: | :--- | :---: |
| 1 | `tests/unit/domain-invariants.test.ts` | 11 | 89ms | Phase 0/1 ISIN Luhn, `INE...01`, continuity allowlist, 63-interval vs 64-obs, 252-obs 52W high, 5% hysteresis (`fast-check`), `decimal.js` tolerance, 5-Check AOV, RRG | **PASS (11/11)** |
| 2 | `tests/unit/phase1-pit-and-domain.test.ts` | 12 | 117ms | `firstEligibleSession`, `asReportedSnapshot` (`public_as_of` vs `hamsa_known_as_of`, competing-leaf `CONFLICTED`), `SourceDocumentRevision`, `AdjustmentFactorRevision`, venue selection | **PASS (12/12)** |
| 3 | `tests/unit/security-and-archive.test.ts` | 4 | 814ms | 12-factor config, bit-for-bit Python parity on `HW-WIN-950E4089A8ED` & `scrypt + BLAKE2b + HMAC-SHA3-512`, black-box sanitizer, SHA-256 raw archiver | **PASS (4/4)** |
| 4 | `tests/unit/gitignore-policy.test.ts` | 2 | 6,373ms | `.gitignore` blocking of `.duckdb`, `.sqlite3`, `.parquet`, `.xbrl`, `.env`, `.key`, `.pem`, `release/`, `dist/`, `node_modules/` | **PASS (2/2)** |
| 5 | `tests/integration/database-and-server.test.ts` | 2 | 6,143ms | Disposable 64-table DuckDB v13 + 8-table append-only SQLite PoC & Fastify + Zod routes | **PASS (2/2)** |
| 6 | `tests/integration/phase1-duckdb-repository.test.ts` | 5 | 13,402ms | `v1->v13`, `v2->v13`, `v3->v13` legacy review backfill, tampered migration SHA-256 rejection, injected DDL failure rollback, financial/identity/listing/classification/EOD/screen-run contract | **PASS (5/5)** |
| 7 | `tests/integration/phase1-dossier-uow-safety.test.ts` | 4 | 8,516ms | Append-only Hamsa 11 reviews, citations, watchlist, notes, PIT business-class & engine-evidence gates, `DatabaseManager` lock release, `ProductionDatabaseWriteGuard` | **PASS (4/4)** |
| 8 | `tests/integration/phase1-remediation-regressions.test.ts` | 8 | 12,873ms | **Remediation Regressions for Findings 1–8:** sub-second & timezone cutoff boundaries, `approved->rejected->approved` supersession, CJS bundle + path with spaces, UoW SQLite savepoint rollback + `UowCompensationError` + split-commit journal, `registerLocalCrosscheckFile`, block-comment SQL binding + concurrent `Promise.all` writes, atomic SHP index/data replacement, full reconciliation modes | **PASS (8/8)** |
| 9 | `tests/parity/phase1-python-oracle-parity.test.ts` | 3 | 13,993ms | Side-by-side Python oracle vs TypeScript on synthetic PIT fixtures, read-only production databases (`hamsa_terminal.duckdb` & `hamsa_terminal_reviews.sqlite3`), and full disposable repository workflow | **PASS (3/3)** |
| 10 | `tests/parity/phase1-remediation-oracle-parity.test.ts` | 2 | 10,518ms | **Remediation Python-Oracle Parity:** 13 cutoff boundary timestamps (Finding 1), `businessClassAsOf` rejection supersession (Finding 2), `registerLocalCrosscheckFile` (Finding 5), and `appendEodObservationReconciliation` `DECIMAL(28,10)` discrepancy output + inspection methods (Finding 8) | **PASS (2/2)** |

---

## 2. Finding-to-Test Traceability Matrix

| Finding | Regression Test File & Test Name | Python-Oracle Parity Test File & Test Name |
| :--- | :--- | :--- |
| **Finding 1 (`firstEligibleSession` 15:00–15:29:59 IST)** | `phase1-remediation-regressions.test.ts`: `evaluates all sub-second and timezone-offset boundary instants around 15:30:00.000 IST` & `propagates 15:15:00 and 15:29:59 IST eligibility into downstream public_as_of and hamsa_known_as_of snapshots` | `phase1-remediation-oracle-parity.test.ts`: `matches Python first_eligible_session across all 13 cutoff boundary & timezone cases (Finding 1)` |
| **Finding 2 (`businessClassAsOf` rejected supersession)** | `phase1-remediation-regressions.test.ts`: `handles approved->rejected, approved->rejected->approved, post-cutoff supersession, non-superseding rejected intervals, and competing leaves` | `phase1-remediation-oracle-parity.test.ts`: `matches Python oracle across businessClassAsOf supersession, registerLocalCrosscheckFile, and EOD reconciliation outcomes (Findings 2, 5 & 8)` |
| **Finding 3 (CommonJS bundle & paths with spaces)** | `phase1-remediation-regressions.test.ts`: `bundles @hamsa/database as CommonJS without import.meta.url defines and initializes DuckDB + SQLite from a path with spaces` + `Hamsa-Suite.exe --verify-poc` | Verified against packaged Windows executable `release/win-unpacked/Hamsa-Suite.exe --verify-poc` (exit code `0`) |
| **Finding 4 (`CrossDatabaseUnitOfWork` SQLite savepoints & journal)** | `phase1-remediation-regressions.test.ts`: `rolls back SQLite append* operations when a subsequent DuckDB operation fails inside CrossDatabaseUnitOfWork` & `surfaces compensation failures as UowCompensationError, records split-commit journal on post-DuckDB commit failure, and rejects unowned outer transactions` | Verified across all 12 UoW failure-injection scenarios |
| **Finding 5 (`registerLocalCrosscheckFile`)** | `phase1-remediation-regressions.test.ts`: `verifies registerLocalCrosscheckFile (Finding 5)...` | `phase1-remediation-oracle-parity.test.ts`: `matches Python oracle across businessClassAsOf supersession, registerLocalCrosscheckFile...` |
| **Finding 6 (Block comments & concurrent `Promise.all` writes)** | `phase1-remediation-regressions.test.ts`: `...and block-comment SQL binding + concurrent Promise.all writes (Finding 6)` | Verified deterministic parameter binding & FIFO transaction serialization |
| **Finding 7 (Atomic SHP index/data replacement)** | `phase1-remediation-regressions.test.ts`: `verifies atomic SHP replacement (Finding 7)...` | Verified duplicate batch rejection & index preservation |
| **Finding 8 (All remaining repository methods & reconciliation modes)** | `phase1-remediation-regressions.test.ts`: `...and all remaining repository methods & reconciliation outcomes (Finding 8)` | `phase1-remediation-oracle-parity.test.ts`: `matches Python oracle across businessClassAsOf supersession, registerLocalCrosscheckFile, and EOD reconciliation outcomes (Findings 2, 5 & 8)` |
