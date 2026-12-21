# HAMSA-Suite — Phase 1 Adversarial Audit Remediation Report

**Document Status:** Phase 1 Remediation Verified Deliverable
**Date:** 2026-12-22
**Repository:** `C:\Hamsa-Suite` (`main`)
**Phase 0 Checkpoint Tag (`phase-0-checkpoint`):** `133eeb67b5a8f3706c7266a34e342e5413079689`
**Original Phase 1 Baseline Commit:** `572c378fd5fb65a83fdefbaa559fd7c5b14a6a72`
**Reference System (`C:\Hamsa-Radar`):** `e7ed0a736dcce7210943c4b3e404dae771df0089` (100% Untouched)

---

## 1. Finding-by-Finding Remediation Summary & Classification

| Finding # | Severity | Summary | Remediation Classification |
| :--- | :--- | :--- | :--- |
| **Finding 1** | **CRITICAL** | `firstEligibleSession` pushed `15:00:00`–`15:29:59.999` IST timestamps to next trading session | **FIXED AND VERIFIED** |
| **Finding 2** | **CRITICAL** | `DossierReviewRepository.businessClassAsOf` ignored superseding `'rejected'` reviews | **FIXED AND VERIFIED** |
| **Finding 3** | **HIGH** | Top-level `fileURLToPath(import.meta.url)` crashed CommonJS desktop bundles (`esbuild` `format: 'cjs'`) | **FIXED AND VERIFIED** |
| **Finding 4** | **HIGH** | `CrossDatabaseUnitOfWork` could not roll back SQLite `append*` calls & swallowed compensation errors | **FIXED AND VERIFIED** |
| **Finding 5** | **MEDIUM** | `registerLocalCrosscheckFile` (`register_local_crosscheck_file`) omitted from `source-registry.ts` | **FIXED AND VERIFIED** |
| **Finding 6** | **MEDIUM** | `bindDuckDBSqlParams` missed `/* ... */` block comments & `DuckDBRepository.transaction` lacked async mutex | **FIXED AND VERIFIED** |
| **Finding 7** | **MEDIUM** | `replaceShareholdingPatternRevisionsImpl` executed `DROP/CREATE INDEX` outside `executor.transaction()` | **FIXED AND VERIFIED** |
| **Finding 8** | **HIGH** | Incomplete direct test & Python-oracle parity coverage for 9 repository methods + DECIMAL scale in reconciliation | **FIXED AND VERIFIED** |

---

## 2. Detailed Root Cause, Implementation & Before/After Verification

### Finding 1 [CRITICAL]: `firstEligibleSession` `15:00:00`–`15:29:59.999` IST Cutoff Bug
- **File Modified:** `packages/domain/src/calendar.ts`
- **Root Cause:** `calendar.ts` evaluated `ist.hour < 15 || (ist.hour === 15 && ist.minute === 30 && ist.second === 0 && ist.millisecond === 0)`, which evaluated to `false` whenever `ist.hour === 15` and `ist.minute < 30`.
- **Implementation Performed:** Computed exact time-of-day milliseconds (`dayMilliseconds = ((hour * 60 + minute) * 60 + second) * 1000 + millisecond`) and sub-millisecond nanoseconds (`subMillisecondNanos`) in `toIstComponents()`, comparing `ist.dayMilliseconds < EOD_CUTOFF_DAY_MS_IST || (ist.dayMilliseconds === EOD_CUTOFF_DAY_MS_IST && ist.subMillisecondNanos === 0)` where `EOD_CUTOFF_DAY_MS_IST = 55,800,000` (`15:30:00.000`).
- **Before vs. After Reproduction (`2024-01-05T15:29:59+05:30`):**
  - *Before (`572c378`):* Returned `'2024-01-07'` (disagreed with Python `'2024-01-05'`).
  - *After Remediation:* Returns `'2024-01-05'` across all 13 boundary and timezone cases (`14:59:59.999`, `15:00:00`, `15:00:01`, `15:15:00`, `15:29:59`, `15:29:59.999`, `15:30:00`, `15:30:00.001`, `15:30:01`, `09:59:59Z`, `10:00:00Z`, `05:00:00-05:00`, `null`), matching Python `first_eligible_session` 100%.

### Finding 2 [CRITICAL]: `businessClassAsOf` Rejected Review Supersession
- **File Modified:** `packages/database/src/dossier-repository.ts`
- **Root Cause:** `businessClassAsOf` filtered `WHERE r.review_status = 'approved'` in SQL before computing `supersededIds` in JavaScript, excluding superseding `'rejected'` rows from `supersededIds`.
- **Implementation Performed:** `businessClassAsOf` (and `engineEvidenceAsOf`) now fetches all reviews for `entity_id`, filters by `recorded_at <= cutoffMs`, builds `supersededIds` across **all** statuses (`approved`, `rejected`, `unproven`), identifies unsuperseded leaves, and *then* filters leaves to `review_status === 'approved' && reviewed_at <= cutoffMs` and valid date intervals. In addition, `appendBusinessClassificationReview` links exact-interval re-reviews (`approved` $\rightarrow$ `rejected` $\rightarrow$ `approved`) cleanly via `supersedes_review_revision_id`.
- **Before vs. After Reproduction:**
  - *Before (`572c378`):* Returned `'industrial'` after an approved `'industrial'` review was superseded by a `'rejected'` review (disagreed with Python `'unclassified'`).
  - *After Remediation:* Returns `'unclassified'`, matching Python `business_class_as_of` 100%.

### Finding 3 [HIGH]: CommonJS Electron Bundle `import.meta.url` Crash
- **Files Modified:** `packages/database/src/duckdb-repo-types.ts`, `packages/database/src/duckdb-repository.ts`, `packages/database/src/dossier-repository.ts`, `scripts/package-win.mjs`
- **Root Cause:** Top-level `fileURLToPath(import.meta.url)` threw `ERR_INVALID_ARG_TYPE` when bundled by `esbuild` with `format: 'cjs'` (where `import.meta.url` is `undefined`). Additionally, `scripts/package-win.mjs` sorted `.pnpm/@duckdb+*` ascending, copying cached `1.2.2-alpha.19` before `2.0.1-r.2`.
- **Implementation Performed:** Implemented `resolveDefaultSqlPath()` in `duckdb-repo-types.ts` checking `process.resourcesPath/sql` (packaged Electron), `__dirname` (CommonJS), guarded `import.meta?.url` (ESM), and ancestor directory traversal. Updated `scripts/package-win.mjs` to package `@duckdb/node-api@2.0.1-r.2` + `detect-libc`. Also added parent directory creation in `HamsaDuckDBClient.connect()` for paths with spaces.
- **Before vs. After Reproduction:**
  - *Before (`572c378`):* CJS bundle threw `TypeError [ERR_INVALID_ARG_TYPE]` at startup; packaged app bundled `v1.2.2`.
  - *After Remediation:* CJS bundle test (`phase1-remediation-regressions.test.ts`) and packaged `C:\Hamsa-Suite\release\win-unpacked\Hamsa-Suite.exe --verify-poc` exit with code `0` and report `duckdb.version: "v2.0.1"`.

### Finding 4 [HIGH]: `CrossDatabaseUnitOfWork` SQLite Transaction Participation & Crash-Window Journal
- **Files Modified:** `packages/database/src/sqlite-client.ts`, `packages/database/src/unit-of-work.ts`, `packages/database/src/duckdb-repository.ts`
- **Root Cause:** `DossierReviewRepository.append*` called `this.client.transaction()`, which always opened and committed a top-level SQLite transaction immediately, preventing `CrossDatabaseUnitOfWork.rollback()` from reverting SQLite writes when a subsequent DuckDB step failed.
- **Implementation Performed:**
  1. `HamsaSqliteClient` now tracks `transactionDepth` and `savepointSeq`. When `CrossDatabaseUnitOfWork.begin()` calls `sqliteClient.beginTransaction()` (`BEGIN IMMEDIATE`, `transactionDepth = 1`), any nested `sqliteClient.transaction()` call inside `DossierReviewRepository.append*` uses `SAVEPOINT hamsa_sp_<n>` ... `RELEASE SAVEPOINT hamsa_sp_<n>`. If a subsequent DuckDB operation fails, `uow.rollback()` executes `ROLLBACK` on the outer SQLite transaction, reverting all SQLite `append*` writes cleanly without triggering `BEFORE DELETE` abort triggers.
  2. `CrossDatabaseUnitOfWork.begin()` refuses to start if either `duckRepo.inTransaction()` or `sqliteReviews.client.inTransaction()` is already active (`RepositoryIntegrityError`), ensuring UoW never commits an unowned transaction.
  3. Compensation callback failures are collected and thrown as `UowCompensationError` (carrying `.primaryError` and `.compensationErrors`) rather than silently swallowed.
  4. **Explicit Crash-Window Journal & Architectural Honesty:** Because DuckDB and SQLite are two separate embedded database engines, no application wrapper can eliminate the OS process-kill window between `duckdb.COMMIT` and `sqlite.COMMIT`. `CrossDatabaseUnitOfWork` now writes a durable commit journal (`<sqlitePath>.uow-journal.json` on disk and in-memory registry) recording `PREPARING_DUCKDB_COMMIT` $\rightarrow$ `DUCKDB_COMMITTED_PENDING_SQLITE` $\rightarrow$ `INCOMPLETE_SPLIT_COMMIT` (if SQLite commit fails after DuckDB commits) $\rightarrow$ `COMPLETED`, and exposes `CrossDatabaseUnitOfWork.inspectRecoveryJournal(sqlitePath)` so interrupted split commits are deterministically detectable and compensatable.

### Finding 5 [MEDIUM]: `registerLocalCrosscheckFile` Implemented
- **Files Modified:** `packages/database/src/source-registry.ts`, `packages/database/src/duckdb-repository.ts`
- **Implementation Performed:** Implemented `registerLocalCrosscheckFile` (`register_local_crosscheck_file` equivalent) archiving user-authorized cross-check files (such as `EQUITY_L.csv`) into content-addressed `archiveRoot/<sha[:2]>/<sha>` and inserting into `raw_source_file` (`provider = 'user-supplied'`, `license_status = 'pending'`) without creating a `source_document_revision` row. Verified 100% parity against Python `register_local_crosscheck_file`.

### Finding 6 [MEDIUM]: `bindDuckDBSqlParams` Block Comments & Async Transaction Serialization
- **Files Modified:** `packages/database/src/duckdb-client.ts`, `packages/database/src/duckdb-repository.ts`
- **Implementation Performed:**
  1. Added nested `/* ... */` block-comment parsing to `bindDuckDBSqlParams` so `?` characters inside SQL block comments are ignored.
  2. Implemented an `AsyncLocalStorage`-aware FIFO mutex (`txMutexChain`) in `DuckDBRepository.rawTransaction` so concurrent top-level `Promise.all` writes serialize safely while nested `this.transaction()` calls within the same async context execute without deadlocking.

### Finding 7 [MEDIUM]: Atomic Index & Data Replacement in `replaceShareholdingPatternRevisionsImpl`
- **File Modified:** `packages/database/src/duckdb-repo-writes-reviews.ts`
- **Implementation Performed:** Added upfront batch duplicate `(isin, quarter_end)` validation and moved `DROP INDEX IF EXISTS uq_shp_isin_quarter`, `DROP INDEX IF EXISTS idx_shp_symbol_quarter`, `DELETE`, `INSERT`, and `CREATE UNIQUE INDEX uq_shp_isin_quarter` / `CREATE INDEX idx_shp_symbol_quarter` inside `await executor.transaction(async () => { ... })` so any failed replacement rolls back atomically, leaving existing rows and unique indexes intact.

### Finding 8 [HIGH]: Complete Repository Method Test Coverage, Reconciliation Scale Fix & Python-Oracle Parity
- **Files Modified:** `packages/database/src/duckdb-repo-writes-reviews.ts`, `tests/integration/phase1-remediation-regressions.test.ts`, `tests/parity/phase1-remediation-oracle-parity.test.ts`
- **Implementation Performed:**
  1. Fixed `DECIMAL(28,10)` / `DECIMAL(38,8)` trailing-zero scale preservation in `appendEodObservationReconciliationImpl` (`offScale` / `secScale` extracted from DuckDB's `DECIMAL` string representation before `decimal.js` strips trailing zeros), matching Python's `"105.0000000000"` / `"1.2500000000"` `differences_json` output byte-for-byte.
  2. Added direct integration and Python-oracle parity assertions for all previously untested methods (`securityIdentityRevisions`, `exchangeListingRevisions`, `classificationSnapshots`, `replaceTaxonomyDefinitionsAndMappings`, `replaceStructuralUnlockLedger`, `replaceShareholdingPatternRevisions`, `appendEodObservationReconciliation` across `exact_match`/`discrepancy`/`not_compared`/`unmatched_official`/`unmatched_secondary`/stream-reuse, `evidenceFor`, `currentEngineEvidenceReviews`, and `registerLocalCrosscheckFile`).
