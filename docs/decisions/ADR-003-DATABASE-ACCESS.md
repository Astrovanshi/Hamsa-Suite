# ADR-003: Database Drivers, Read-Only Concurrency & Cross-Database Unit of Work

- **Status:** Accepted
- **Date:** 2026-12-21
- **Project:** HAMSA-Suite (`C:\Hamsa-Suite`)

---

## 1. Context & Problem Statement

HAMSA uses a dual-database persistence model:
1. **DuckDB (`hamsa_terminal.duckdb`, Schema v13, 64 tables, 314.85 MB):** Stores immutable raw-source provenance, point-in-time EOD price/delivery/financial observations, corporate-action events, split-adjusted series (`440,612` rows), cap tiers (`2,408` rows), benchmark indices (`1,284` rows), and 197-group taxonomy mappings (`2,408` rows).
2. **SQLite (`hamsa_terminal_reviews.sqlite3`, 8 tables, 159.74 KB):** Stores human analyst append-only reviews (`filter_review`, `filter_review_evidence`, `research_watchlist_revision`, `company_research_note_revision`, `issuer_business_classification_review_revision`, `engine_evidence_review_revision`) protected by SQLite `BEFORE UPDATE` and `BEFORE DELETE` abort triggers.

The audit of `C:\Hamsa-Radar` (`docs/PRODUCTION_AUDIT_AND_REDESIGN_REPORT.md`) highlighted three critical database risks on Windows:
1. **Windows Exclusive File Locking (`ERROR_SHARING_VIOLATION`):** When DuckDB opens a file with `read_only=False` on Windows, it acquires an exclusive OS file lock (`dwShareMode=0`), causing concurrent CLI scripts, tests, or server workers to crash.
2. **Native Addon ABI Mismatch in Electron:** Traditional V8 C++ addons (`duckdb` legacy node package, `better-sqlite3`) compile against a specific `NODE_MODULE_VERSION` ABI and require `node-gyp` + Visual Studio C++ Build Tools + Python to rebuild whenever switching between system Node.js (for `Vitest`) and Electron (for the desktop app).
3. **Split-Brain State Between DuckDB and SQLite:** Writes to SQLite review tables must verify referenced `source_document_revision` records in DuckDB and maintain transactional discipline.

---

## 2. Evaluation of Node.js Database Drivers on Windows + Electron

### 2.1 DuckDB Driver Evaluation

| Criterion | `@duckdb/node-api` (Official DuckDB Neo Driver) | Legacy `duckdb` npm package |
| :--- | :--- | :--- |
| **Maintenance Status** | Official active primary Node.js client from DuckDB Labs | Legacy callback-based binding; superseded by `@duckdb/node-api` |
| **Binary Interface** | **Node-API (`N-API`)** via `@duckdb/node-bindings-win32-x64` | V8 NAN C++ addon (ABI-version locked) |
| **Python / `node-gyp` Needed?** | **No** (prebuilt N-API binary works across Node 22, Node 24, and Electron 35 without rebuild) | Often falls back to `node-gyp` source build (requiring Python!) when Electron ABI differs |
| **TypeScript Support** | First-class native TypeScript types (`DuckDBInstance`, `DuckDBConnection`, `DuckDBResultReader`) | Community `@types` or partial typings |
| **Read-Only Mode** | Supported via `DuckDBInstance.create(path, { access_mode: 'READ_ONLY' })` | Supported via `OPEN_READONLY` flag |
| **`DECIMAL` Support** | Preserves exact `DECIMAL(p,s)` metadata and values via `DuckDBDecimalValue` / string conversion | Coerces decimals to JS `number` unless cast in SQL |

**Decision for DuckDB:** Select **`@duckdb/node-api`**.

### 2.2 SQLite Driver Evaluation

| Criterion | `node:sqlite` (`DatabaseSync` Built-in) | `better-sqlite3` |
| :--- | :--- | :--- |
| **Maintenance Status** | Built directly into Node.js core (`>=22.5.0`, `v24.x`) and Electron `>=33` (Node 22+) | Mature third-party synchronous C++ addon |
| **Binary Interface** | **Zero external binary** (compiled inside `node.exe` and `electron.exe`) | V8 C++ addon requiring exact `NODE_MODULE_VERSION` prebuild or `node-gyp` (Python + MSVC) rebuild |
| **Python-Free Guarantee** | **100% Guaranteed** â€” never invokes `node-gyp` or Python | Fails if prebuild is missing for target Electron ABI and Python/MSVC is absent |
| **Synchronous API** | Synchronous (`db.exec()`, `db.prepare().all()`, `db.prepare().get()`) matching SQLite's local-file design | Synchronous |
| **Read-Only Mode** | Native `{ readOnly: true }` option (`new DatabaseSync(path, { readOnly: true })`) | Native `{ readonly: true }` option |
| **Trigger & FK Support** | Enforces `PRAGMA foreign_keys = ON` and `RAISE(ABORT, ...)` append-only triggers identically | Enforces `PRAGMA foreign_keys = ON` and triggers |

**Decision for SQLite:** Select Node.js built-in **`node:sqlite` (`DatabaseSync`)** as the primary zero-dependency driver across both Node.js (`v22+`/`v24+`) and Electron (`v35+`), wrapped behind a clean `SqliteClient` interface in `@hamsa/database` so `better-sqlite3` remains drop-in compatible if ever needed.

---

## 3. Architectural Rules for Database Access

1. **Strict Read/Write Connection Segregation:**
   - All analytical query endpoints (`GET /api/*`) and interactive desktop reads open DuckDB with `access_mode: 'READ_ONLY'` (or execute through a read-only connection pool).
   - Write operations (offline ingestion CLI commands, canonical series rebuilds, and explicit tier transitions) use a dedicated short-lived `READ_WRITE` unit of work that closes immediately upon completion.
2. **Production Baseline Immutability in Phase 0 & Parity Testing:**
   - The production databases in `C:\Hamsa-Radar` (`hamsa_terminal.duckdb` and `hamsa_terminal_reviews.sqlite3`) are never opened in write mode and never modified.
   - All `HAMSA-Suite` unit and integration tests create disposable in-memory or temporary-directory databases initialized from `sql/schemas/` and `sql/migrations/`.
3. **Decimal-Safe SQL Projection:**
   - When querying `DECIMAL(38,16)`, `DECIMAL(38,12)`, or `DECIMAL(28,10)` columns from DuckDB for financial/domain calculations, `@hamsa/database` converts `DuckDBDecimalValue` (or `CAST(col AS VARCHAR)`) directly into `decimal.js` `Decimal` instances, preventing silent IEEE-754 truncation.
4. **Schema Migration Checksum Verification:**
   - `@hamsa/database` verifies the 64-character SHA-256 checksum of every applied migration in `schema_migration` (`0001` through `0013`) against the canonical SQL files, matching `DuckDBRepository._apply_or_verify_migration` in `C:\Hamsa-Radar\src\hamsa\storage\duckdb_repository.py`.
