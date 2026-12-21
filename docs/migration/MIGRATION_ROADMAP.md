# HAMSA-Suite â€” Multi-Phase Migration Roadmap & Acceptance Gates

**Document Status:** Phase 0 Governing Engineering Roadmap
**Repository:** `https://github.com/Astrovanshi/Hamsa-Suite.git` (`C:\Hamsa-Suite`)
**Reference Oracle:** `C:\Hamsa-Radar` (Strictly Protected Read-Only)

---

## 1. Migration Philosophy & Execution Sequence

The migration from `HAMSA-Radar` (Python + React) to `HAMSA-Suite` (100% TypeScript + Node.js + DuckDB + SQLite + React + Electron) is structured into **6 bounded phases (Phase 0 through Phase 5)**.

Each phase has:
- Explicit input dependencies and write scopes.
- Identified algorithmic and platform risks.
- A deterministic verification strategy (`Vitest` unit, property-based, integration, and Python-oracle parity tests).
- Strict acceptance gates that must pass before the next phase starts.

---

## 2. Phase-by-Phase Engineering Plan

### Phase 0: Architecture, Repository Foundation & Electron Packaging PoC *(Current Phase â€” Complete)*
- **Scope:**
  1. Complete read-only audit of `C:\Hamsa-Radar` (146 Python files, 34 Frontend files, 14 SQL files, 35 HTTP routes, and 19 core domain invariants).
  2. Reconcile production database baselines (`hamsa_terminal.duckdb` Schema v13 with 64 tables and `hamsa_terminal_reviews.sqlite3` with 8 tables) strictly read-only.
  3. Initialize `C:\Hamsa-Suite` monorepo (`pnpm` workspaces, strict TypeScript configuration, `.gitignore`, `DEPENDENCY_POLICY.md`, SQL schemas/migrations).
  4. Author all 10 Phase 0 architecture, migration, and ADR documents.
  5. Implement initial package skeletons (`@hamsa/shared`, `@hamsa/domain`, `@hamsa/database`, `@hamsa/analytics`, `@hamsa/ingestion`, `@hamsa/security`) and applications (`apps/backend`, `apps/frontend`, `apps/desktop`).
  6. Build, package, and verify the **Electron Packaging Proof of Concept** on Windows (`contextIsolation: true`, `nodeIntegration: false`, `contextBridge` IPC, disposable `@duckdb/node-api` + `node:sqlite` queries, unpacked native `.node` binary, and clean-environment execution without Python).
- **Acceptance Gate:**
  - `pnpm typecheck`, `pnpm test`, `pnpm build`, and packaged `Hamsa-Suite.exe --verify-poc` (executed with Python removed from `PATH`) all pass with exit code `0`.
  - `C:\Hamsa-Radar` git status and database SHA-256 checksums remain 100% unchanged.

---

### Phase 1: Database Layer, Schema v1â€“v13 Migration Runner & Point-in-Time Repository (`@hamsa/database` & `@hamsa/domain`)
- **Dependencies:** Phase 0 complete.
- **Complexity:** **High** (`src/hamsa/storage/duckdb_repository.py` is 2,627 LOC; `src/hamsa/dossiers/repository.py` is 469 LOC).
- **Scope:**
  1. Port `DuckDBRepository` (`@hamsa/database`):
     - Schema initialization (`duckdb_schema.sql`) and additive migrations `0002` through `0013` with 64-character SHA-256 migration checksum enforcement.
     - Append-only repository methods for `raw_source_file`, `source_document_revision`, `issuer_entity`, `equity_security`, `security_identifier_revision`, `security_identifier_revision_review`, `exchange_listing`, `exchange_listing_revision`, `exchange_listing_revision_review`, `listing_classification_snapshot`, `listing_classification_review_revision`, `exchange_trading_session`, `financial_observation_revision`, `eod_price_observation_revision`, `delivery_observation_revision`, and `eod_observation_reconciliation`.
     - Point-in-time `15:30 IST` selectors (`eodObservationsAsOf`, `financialObservationsAsOf`, `deliveryObservationsAsOf`, `corporateActionEventsAsOf`, `deriveUniverseDisposition`) enforcing `public_as_of` vs `hamsa_known_as_of` and competing-leaf `CONFLICTED` promotion (`as_reported.py`).
  2. Port `DossierReviewRepository` (`@hamsa/database`):
     - Append-only SQLite review methods (`filter_review`, `filter_review_evidence`, `research_watchlist_revision`, `company_research_note_revision`, `issuer_business_classification_review_revision`, `engine_evidence_review_revision`) with cross-database `source_document_revision` verification via `CrossDatabaseUnitOfWork`.
- **Key Risks & Mitigations:**
  - *Risk:* DuckDB `TIMESTAMPTZ` timezone conversion and `DECIMAL(38,12)` precision handling in Node.js.
  - *Mitigation:* Normalize all timestamps to ISO-8601 strings in `Asia/Kolkata` (`+05:30`) or UTC and parse `DECIMAL` values directly into `decimal.js` `Decimal` instances.
- **Test Strategy & Acceptance Gate:**
  - Port all tests from `test_schema_contract.py`, `test_schema_v3.py`, `test_duckdb_integration.py`, `test_point_in_time.py`, `test_provenance_quality.py`, `test_dossier_repository.py`, `test_p2_db_and_uow.py`, and `test_p3_repository_boundary.py`.
  - Verify read-only opening of a disposable copy of `hamsa_terminal.duckdb` (v13) and `hamsa.duckdb` (v3 $\rightarrow$ v13 migration).

---

### Phase 2: Ingestion Pipelines & CLI Tools (`@hamsa/ingestion` & `scripts/`)
- **Dependencies:** Phase 1 complete.
- **Complexity:** **High** (`src/hamsa/ingestion/*` is 4,680 LOC across 11 modules).
- **Scope:**
  1. Port official NSE/BSE EOD Bhavcopy adapter (`official_eod.py`, `eod_validation.py`, `daily_nse_bhavdata.py`).
  2. Port Exchange Calendar CSV importer (`exchange_calendar.py`) and NSE CM MII / BSE SCRIP Master parser (`exchange_master.py`, `security_master.py`).
  3. Port TejHQ Parquet historical importer (`tejhq_parquet.py`) using DuckDB native `read_parquet()` + quarantine & official-vs-secondary reconciliation.
  4. Port NSE Ind-AS XBRL financial filing parser (`nse_xbrl.py`) using `fast-xml-parser`, preserving all Ind-AS tag mappings and derived `ebit`, `ebitda`, `operating_margin`, `capex`, `fcf`, `borrowings`, and `roce` lineage records.
  5. Port Quarterly Shareholding Pattern (SHP) ingestor (`nse_shp_ingestor.py`) and synthetic/CSV pipeline (`pipeline.py`).
  6. Implement TypeScript CLI scripts in `scripts/` (`admit-security.ts`, `ingest-daily-bhavdata.ts`, `ingest-calendar.ts`, `ingest-nse-master.ts`, `ingest-nse-xbrl.ts`, `ingest-official-eod.ts`, `ingest-tejhq.ts`).
- **Key Risks & Mitigations:**
  - *Risk:* XBRL namespace prefix variations and context period-duration classification (`>=300d` annual vs `60..120d` quarterly).
  - *Mitigation:* Run Python-vs-TypeScript XBRL extraction parity tests across archived XBRL filings in `data/raw/archive/nse-xbrl/` (read-only).
- **Test Strategy & Acceptance Gate:**
  - 100% parity on `test_synthetic_ingestion.py`, `test_official_eod_adapter_synthetic.py`, `test_real_eod_ingestion.py`, `test_exchange_calendar.py`, `test_nse_master_ingestion.py`, `test_tejhq_parquet.py`, `test_nse_xbrl_and_terminal.py`, and `test_p4_shp_ingestion.py`.

---

### Phase 3: Fundamental Discovery Engines & Institutional Trading Analytics (`@hamsa/analytics`)
- **Dependencies:** Phase 1 complete (can run in parallel with late Phase 2).
- **Complexity:** **Very High** (`src/hamsa/screening/*` is 9,604 LOC across 16 modules).
- **Scope:**
  1. Port the **5 Fundamental Discovery Engines** (`engines.py`, `data_access.py`, `tiered_universe.py`, `shadow_brief.py`, `empirical_observation.py`).
  2. Port the **Canonical Market Series & Corporate-Action Engine** (`canonical_market_series.py`, `official_taxonomy_mapper.py`, `full_universe_classifier.py`).
  3. Port the **4-Level JdK RRG & Dynamic 197 Group Ranking Engine** (`real_rrg_ranking_engine.py`, `dynamic_group_ranking.py`).
  4. Port the **5-Check AOV Forensics, 211-Session Stock History, SHP Loose Float & 4-Event AVWAP Engine** (`trading_analytics.py`, `stock_aov_history.py`, `shp_loose_float.py`, `advanced_trading_signals.py`).
  5. Port the **Market Breadth Thermometer, 5 Setup Workbenches, 4 Master Technical Scanners, Dual Momentum Leaders, Custom Screener Lab & Monitor/Catalysts** (`setup_screeners.py`, `master_technical_scanners.py`, `dual_momentum_leaders.py`, `custom_lab_and_calibration.py`, `monitor_and_catalysts.py`, `macro_cockpit.py`).
- **Key Risks & Mitigations:**
  - *Risk:* Subtle differences in tie-breaking, Z-score rounding, or discontinuity window truncation across `440,612` rows in `daily_adjusted_series`.
  - *Mitigation:* Execute automated Python-oracle parity comparisons (`tests/parity/`) against a read-only copy of `hamsa_terminal.duckdb` for every analytical function before marking complete.
- **Test Strategy & Acceptance Gate:**
  - 100% parity across all 28 screening/analytics test suites (`test_discovery_engines.py`, `test_m2_1_*`, `test_m2_2_*`, `test_m2_3_*`, `test_m3_*`, `test_m4_*`, `test_m5_*`, `test_post_audit_fixes.py`, etc.).

---

### Phase 4: Fastify Backend Server, Electron IPC Integration & Full React Workspace Wiring (`apps/backend`, `apps/frontend`, `apps/desktop`)
- **Dependencies:** Phase 3 complete.
- **Complexity:** **Medium-High**.
- **Scope:**
  1. Implement all 35 HTTP endpoints (`31 GET`, `4 POST`) in `apps/backend` using modular `Fastify` route controllers (`routes/system.ts`, `routes/research.ts`, `routes/trading.ts`) and `@hamsa/shared` `Zod` validation schemas.
  2. Wire corresponding Electron IPC handlers in `apps/desktop` (`main.ts` / `preload.ts`) for local-first desktop execution.
  3. Migrate all 10 React workspaces from `C:\Hamsa-Radar\frontend\src` into `C:\Hamsa-Suite\apps\frontend\src` and connect `hamsaService.ts` to the unified `HamsaClientAdapter`.
- **Test Strategy & Acceptance Gate:**
  - Every `GET` and `POST` endpoint passes schema contract validation and matches the Python server's JSON responses on identical inputs (`test_m1_3_server_and_routes.py`, `test_server_integration.py`, `test_p5_api_validation_and_logging.py`).

---

### Phase 5: Commercial Desktop Hardening, Installer Packaging & Final Parity Sign-Off
- **Dependencies:** Phase 4 complete.
- **Complexity:** **Medium**.
- **Scope:**
  1. Native Windows Notification Center & macOS Banner alert integration in `apps/desktop`.
  2. OS Credential Manager / Keychain storage for `HardwareBoundLicense` tokens (`@hamsa/security`).
  3. Production `electron-builder` installer generation (`Windows NSIS .exe` / `.msi`), clean-machine verification without Python, and complete regression sign-off.
