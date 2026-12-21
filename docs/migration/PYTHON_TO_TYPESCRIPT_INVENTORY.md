# HAMSA-Suite â€” Complete Python-to-TypeScript Module Inventory & Classification

**Document Status:** Phase 0 Source Audit Deliverable
**Reference Source:** `C:\Hamsa-Radar` (`146` Python files, `35,106` lines; `34` Frontend files, `15,232` active TS/TSX/CSS lines; `14` SQL files)

---

## 1. Classification Taxonomy

Every module in `C:\Hamsa-Radar` has been audited and assigned to one of four migration classifications:
1. **`DIRECT_PORT` (Pure Domain / Math / Crypto):** Pure business logic, dataclasses, and deterministic algorithms that map directly to TypeScript + `decimal.js` + `node:crypto`.
2. **`SQL_AND_POSTPROC` (DuckDB / SQLite Query + Post-Processing):** Modules whose primary logic is SQL window/aggregation queries combined with Python post-processing (ranking, Z-score centering, horizon labeling, or continuity filtering). *Crucial rule: Never assume SQL-heavy modules are trivial; the post-SQL Python rounding, tie-breaking, and null-handling must be ported line-for-line.*
3. **`REDESIGN_REQUIRED` (Platform / Concurrency / Parser / IO):** Modules using Python-specific concurrency (`ThreadingHTTPServer`, `threading.RLock`), XML/XBRL DOM traversal (`xml.etree.ElementTree`), or un-pooled database connections that require architectural redesign in Node.js (`Fastify`, `@duckdb/node-api` read-only pool, `node:sqlite`, `fast-xml-parser`).
4. **`RETIRE_PYTHON_ONLY` (Superseded Legacy UI / Runner):** Streamlit views (`src/hamsa/ui/*.py` and root `app.py`) and Python test runner wrappers superseded by the React + Electron desktop app and `Vitest`.

---

## 2. Production Source Modules (`src/hamsa/*` & Root `app.py`) â€” 78 Files

| # | Source File (`C:\Hamsa-Radar`) | LOC | Classification | Target Package in `C:\Hamsa-Suite` | Key Risks & Migration Notes |
| ---: | :--- | ---: | :--- | :--- | :--- |
| 1 | `src/hamsa/core/config.py` | 111 | `DIRECT_PORT` | `@hamsa/shared` (`src/config.ts`) | Replace dataclasses with `Zod` 12-factor env schema (`parseSettings`). |
| 2 | `src/hamsa/core/exceptions.py` | 31 | `DIRECT_PORT` | `@hamsa/shared` (`src/errors.ts`) | Preserve `HamsaError`, `ValidationError`, `RepositoryIntegrityError`, etc. |
| 3 | `src/hamsa/core/logging.py` | 50 | `REDESIGN_REQUIRED` | `@hamsa/shared` (`src/logger.ts`) | Replace Python `contextvars` + `logging` with structured JSON logger. |
| 4 | `src/hamsa/db/connection.py` | 153 | `REDESIGN_REQUIRED` | `@hamsa/database` (`src/connection.ts`) | Replace `threading.local` with `@duckdb/node-api` (`READ_ONLY` vs `READ_WRITE`) + `node:sqlite`. |
| 5 | `src/hamsa/db/unit_of_work.py` | 76 | `REDESIGN_REQUIRED` | `@hamsa/database` (`src/uow.ts`) | Async Unit-of-Work coordinating DuckDB and SQLite transactions cleanly. |
| 6 | `src/hamsa/domain/aov_forensics.py` | 119 | `DIRECT_PORT` | `@hamsa/domain` (`src/aov.ts`) | Preserve `StockAovMetrics`, `GroupAovSummary`, `aggregate_group_aov`, `999.0` zero-deliv fallback. |
| 7 | `src/hamsa/domain/data_policies.py` | 66 | `DIRECT_PORT` | `@hamsa/domain` (`src/policies.ts`) | Use `decimal.js` for `UnitConversionRule.convert` ($\text{raw} \times m + b$). |
| 8 | `src/hamsa/domain/filters.py` | 73 | `DIRECT_PORT` | `@hamsa/domain` (`src/filters.ts`) | Hamsa 11 `FilterKey`, `ReviewStatus` (`Pass`/`Unproven`/`Fail`), `EvidenceReference`. |
| 9 | `src/hamsa/domain/financials.py` | 84 | `DIRECT_PORT` | `@hamsa/domain` (`src/financials.ts`) | `PublicationPrecision`, `AsReportedStatus`, `QualityStatus`, `FinancialObservationRevision`. |
| 10 | `src/hamsa/domain/full_universe_classifier.py` | 56 | `DIRECT_PORT` | `@hamsa/domain` (`src/classifier.ts`) | `classifyCompany(symbol, companyName)` delegating to official taxonomy mapper. |
| 11 | `src/hamsa/domain/identity.py` | 40 | `DIRECT_PORT` | `@hamsa/domain` (`src/identity.ts`) | `resolveIsin(mappings, isin, onDate)` throwing `AmbiguousIdentityMapping` on $>1$ match. |
| 12 | `src/hamsa/domain/lifecycle.py` | 110 | `DIRECT_PORT` | `@hamsa/domain` (`src/lifecycle.ts`) | `CorporateActionType`, `CorporateActionEventRevision`, `AdjustmentFactorRevision`. |
| 13 | `src/hamsa/domain/macro_cockpit.py` | 224 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/macro-cockpit.ts`) | Separate pure `MacroObservation` types (`@hamsa/domain`) from DuckDB query (`@hamsa/analytics`). |
| 14 | `src/hamsa/domain/market_data.py` | 78 | `DIRECT_PORT` | `@hamsa/domain` (`src/market-data.ts`) | `EodPriceObservation`, `DeliveryObservation`, `EodBar`, `EodValidationResult`. |
| 15 | `src/hamsa/domain/official_taxonomy_mapper.py` | 492 | `SQL_AND_POSTPROC` | `@hamsa/domain` + `@hamsa/analytics` | Pure 17-sector + 32-group definitions in `@hamsa/domain`; DuckDB table populator in `@hamsa/analytics`. |
| 16 | `src/hamsa/domain/providers.py` | 27 | `DIRECT_PORT` | `@hamsa/domain` (`src/providers.ts`) | `EodSourceFile`, `EodProvider` interface. |
| 17 | `src/hamsa/domain/rrg_engine.py` | 90 | `DIRECT_PORT` | `@hamsa/domain` (`src/rrg.ts`) | `determineQuadrant`, `calculateOneilRsScore`, `computeRrgMetrics`. |
| 18 | `src/hamsa/domain/security.py` | 76 | `DIRECT_PORT` | `@hamsa/domain` (`src/security.ts`) | `isValidIsin(value)` (ISO 6166 Luhn check), `Exchange`, `ListingCandidate`. |
| 19 | `src/hamsa/domain/signals.py` | 19 | `DIRECT_PORT` | `@hamsa/domain` (`src/signals.ts`) | `ScreenSignal` value object. |
| 20 | `src/hamsa/domain/source.py` | 56 | `DIRECT_PORT` | `@hamsa/domain` (`src/source.ts`) | `SourceDocumentRevision` value object. |
| 21 | `src/hamsa/domain/structural_unlocks.py` | 54 | `DIRECT_PORT` | `@hamsa/domain` (`src/unlocks.ts`) | `UnlockCategory`, `UnlockStatus`, `StructuralUnlockRecord`. |
| 22 | `src/hamsa/domain/trading_calendar.py` | 47 | `DIRECT_PORT` | `@hamsa/domain` (`src/calendar.ts`) | `MARKET_TIMEZONE` (`Asia/Kolkata` UTC+05:30), `EOD_CUTOFF` (`15:30`), `firstEligibleSession`. |
| 23 | `src/hamsa/domain/trading_taxonomy.py` | 71 | `DIRECT_PORT` | `@hamsa/domain` (`src/taxonomy.ts`) | `TaxonomyType`, `IndustryGroupDefinition`, `SecurityGroupMapping`. |
| 24 | `src/hamsa/dossiers/repository.py` | 469 | `SQL_AND_POSTPROC` | `@hamsa/database` (`src/dossier-repo.ts`) | Append-only SQLite review repository using `node:sqlite` + cross-check against DuckDB `source_document_revision`. |
| 25 | `src/hamsa/storage/as_reported.py` | 87 | `DIRECT_PORT` | `@hamsa/database` (`src/as-reported.ts`) | Point-in-time leaf selection & competing-revision `CONFLICTED` promotion. |
| 26 | `src/hamsa/storage/duckdb_repository.py` | 2627 | `SQL_AND_POSTPROC` | `@hamsa/database` (`src/duckdb-repo.ts`) | Core schema v1..v13 migration runner, SHA-256 migration verifier, PIT selectors, and universe disposition engine. |
| 27 | `src/hamsa/providers/official_eod.py` | 190 | `DIRECT_PORT` | `@hamsa/ingestion` (`src/official-eod.ts`) | Official NSE/BSE Bhavcopy CSV/ZIP adapter. |
| 28 | `src/hamsa/ingestion/raw_archive.py` | 82 | `DIRECT_PORT` | `@hamsa/ingestion` (`src/raw-archive.ts`) | Content-addressed `archive/<sha[:2]>/<sha>` with exclusive write (`wx`) and collision verification. |
| 29 | `src/hamsa/ingestion/eod_validation.py` | 58 | `DIRECT_PORT` | `@hamsa/ingestion` (`src/eod-validation.ts`) | High >= Low, Open/Close within [Low, High], non-negative volume/turnover validation. |
| 30 | `src/hamsa/ingestion/quality.py` | 61 | `DIRECT_PORT` | `@hamsa/ingestion` (`src/quality.ts`) | `QuarantinedObservation`, `StalenessWindow`, `convertUnit` with `decimal.js`. |
| 31 | `src/hamsa/ingestion/security_master.py` | 93 | `DIRECT_PORT` | `@hamsa/ingestion` (`src/security-master.ts`) | Deterministic `listing_id` SHA-256 and conflicting duplicate quarantine. |
| 32 | `src/hamsa/ingestion/source_registry.py` | 200 | `SQL_AND_POSTPROC` | `@hamsa/ingestion` (`src/source-registry.ts`) | Registers raw source files and `source_document_revision` lineage in DuckDB. |
| 33 | `src/hamsa/ingestion/exchange_calendar.py` | 215 | `SQL_AND_POSTPROC` | `@hamsa/ingestion` (`src/exchange-calendar.ts`) | Versioned NSE/BSE calendar CSV importer with conflict rejection. |
| 34 | `src/hamsa/ingestion/exchange_master.py` | 455 | `SQL_AND_POSTPROC` | `@hamsa/ingestion` (`src/exchange-master.ts`) | NSE CM MII (`1980` epoch decoding) and BSE SCRIP master parser v1/v2. |
| 35 | `src/hamsa/ingestion/nse_shp_ingestor.py` | 211 | `SQL_AND_POSTPROC` | `@hamsa/ingestion` (`src/nse-shp.ts`) | Quarterly Shareholding Pattern CSV & curated profile ingestor. |
| 36 | `src/hamsa/ingestion/nse_xbrl.py` | 958 | `REDESIGN_REQUIRED` | `@hamsa/ingestion` (`src/nse-xbrl.ts`) | Replace `xml.etree.ElementTree` with `fast-xml-parser`; preserve all Ind-AS tags and derived EBIT/EBITDA/OPM/FCF/ROCE formulas. |
| 37 | `src/hamsa/ingestion/tejhq_parquet.py` | 720 | `SQL_AND_POSTPROC` | `@hamsa/ingestion` (`src/tejhq-parquet.ts`) | Uses DuckDB `read_parquet()` via `@duckdb/node-api` + quarantine & official EOD reconciliation. |
| 38 | `src/hamsa/ingestion/pipeline.py` | 1126 | `SQL_AND_POSTPROC` | `@hamsa/ingestion` (`src/pipeline.ts`) | End-to-end synthetic & local CSV ingestion pipeline. |
| 39 | `src/hamsa/ingestion/daily_nse_bhavdata.py` | 769 | `SQL_AND_POSTPROC` | `@hamsa/ingestion` (`src/daily-bhavdata.ts`) | Daily NSE Bhavdata downloader, validator, and post-ingestion signal updater. |
| 40 | `src/hamsa/screening/corporate_actions.py` | 67 | `DIRECT_PORT` | `@hamsa/analytics` (`src/corporate-actions.ts`) | PIT vs retrospective corporate-action factor selectors. |
| 41 | `src/hamsa/screening/venue.py` | 81 | `DIRECT_PORT` | `@hamsa/analytics` (`src/venue.ts`) | Primary venue price selector & multi-venue volume/turnover combiner. |
| 42 | `src/hamsa/screening/engines.py` | 507 | `DIRECT_PORT` | `@hamsa/analytics` (`src/engines.ts`) | 5 Fundamental Discovery Engines using `decimal.js` (`compounders`, `earnings_inflection`, `capex_conversion`, `cash_quality`, `extreme_sell_side_liquidity`). |
| 43 | `src/hamsa/screening/data_access.py` | 844 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/data-access.ts`) | PIT `15:30 IST` data selectors (`universe_for_session`, `company_input_as_of`, `liquidity_input_as_of`, `market_radar_snapshot`). |
| 44 | `src/hamsa/screening/empirical_observation.py` | 442 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/empirical-observation.ts`) | Event detector & forward 1D/3D/5D/10D/20D/60D MFE/MAE outcome tracker. |
| 45 | `src/hamsa/screening/shadow_brief.py` | 475 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/shadow-brief.ts`) | Shadow candidate evaluator & daily market intelligence brief builder. |
| 46 | `src/hamsa/screening/tiered_universe.py` | 464 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/tiered-universe.ts`) | Tier 1 (`RADAR`) $\rightarrow$ Tier 2 (`CANDIDATE`) $\rightarrow$ Tier 3 (`INVESTIGATION`) lifecycle manager. |
| 47 | `src/hamsa/screening/canonical_market_series.py` | 1216 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/canonical-series.ts`) | `eligible_universe`, documentary CA adjustment, `daily_adjusted_series`, 5% hysteresis `daily_cap_tiers`, and `benchmark_index_series`. |
| 48 | `src/hamsa/screening/real_rrg_ranking_engine.py` | 704 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/rrg-ranking.ts`) | Daily/Weekly/Monthly JdK RRG, cross-sectional Z-score centering, and 4-level ranking hierarchy. |
| 49 | `src/hamsa/screening/trading_analytics.py` | 1587 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/trading-analytics.ts`) | 5-Check AOV from DuckDB, Structural Unlocks ledger, and Sector 9-EMA Consolidation Matrix. |
| 50 | `src/hamsa/screening/stock_aov_history.py` | 237 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/stock-aov-history.ts`) | 211-session OHLCV + 20 EMA / 50 SMA / 200 SMA + real vs fake volume history. |
| 51 | `src/hamsa/screening/advanced_trading_signals.py` | 628 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/advanced-signals.ts`) | 4-Event AVWAP, 4-Dot Multi-Benchmark RS Matrix (`64 obs = 63 intervals`), RS New High Clusters, and EGD Scanner. |
| 52 | `src/hamsa/screening/custom_lab_and_calibration.py` | 892 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/custom-lab.ts`) | Custom AOV Screener (`252 obs` 52W high gate, `20 obs` delivery gate, `21 obs` return gate), empirical loose-float study, and universe search. |
| 53 | `src/hamsa/screening/dual_momentum_leaders.py` | 277 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/dual-momentum.ts`) | Absolute + Relative Dual Momentum strategy baskets and stock leaders. |
| 54 | `src/hamsa/screening/dynamic_group_ranking.py` | 216 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/dynamic-groups.ts`) | Dynamic 2026 O'Neil 1-to-197 group rankings across 1W/1M/3M/6M horizons. |
| 55 | `src/hamsa/screening/master_technical_scanners.py` | 510 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/master-scanners.ts`) | 4 Master Scanners (`QULLAMAGGIE_FLAG`, `MINERVINI_VCP_V4`, `CANSLIM_CUP_HANDLE`, `DARVAS_BOX`) with pre-filter playground application. |
| 56 | `src/hamsa/screening/monitor_and_catalysts.py` | 331 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/monitor-catalysts.ts`) | Macro/policy news catalyst stream, monitored stocks health check, and OS alert generator. |
| 57 | `src/hamsa/screening/setup_screeners.py` | 598 | `SQL_AND_POSTPROC` | `@hamsa/analytics` (`src/setup-screeners.ts`) | Market Breadth Thermometer (with strict 20/50/200-DMA continuity + `unverifiedCrossGap*` separation) & 5 Setup Workbenches. |
| 58 | `src/hamsa/security/licensing.py` | 142 | `DIRECT_PORT` | `@hamsa/security` (`src/licensing.ts`) | `node:crypto` `scrypt` + `BLAKE2b-512` + `HMAC-SHA3-512` hardware seal & black-box formula sanitizer. |
| 59 | `src/hamsa/server/app.py` | 1534 | `REDESIGN_REQUIRED` | `apps/backend` (`src/server.ts`) | Replace single-file `ThreadingHTTPServer` with modular `Fastify` route controllers + `Zod` schemas. |
| 60â€“65 | `src/hamsa/ui/*.py` (5 files) + root `app.py` | 2584 | `RETIRE_PYTHON_ONLY` | *(Superseded by `apps/frontend` + `apps/desktop`)* | Legacy Streamlit UI; all 10 workspaces already exist in React (`frontend/src/pages/`). |
| 66â€“78 | `__init__.py` package markers (13 files) | 59 | `DIRECT_PORT` | Package `src/index.ts` barrel exports | Standard TypeScript barrel exports. |

---

## 3. CLI Scripts Inventory (`scripts/*.py`) â€” 12 Files

| # | Script (`C:\Hamsa-Radar\scripts`) | LOC | Classification | Target Replacement in `C:\Hamsa-Suite\scripts` |
| ---: | :--- | ---: | :--- | :--- |
| 1 | `scripts/admit_security.py` | 502 | `SQL_AND_POSTPROC` | `scripts/admit-security.ts` (`pnpm run cli:admit-security`) |
| 2 | `scripts/ingest_daily_bhavdata.py` | 101 | `SQL_AND_POSTPROC` | `scripts/ingest-daily-bhavdata.ts` (`pnpm run cli:ingest-bhavdata`) |
| 3 | `scripts/ingest_exchange_calendar.py` | 57 | `SQL_AND_POSTPROC` | `scripts/ingest-calendar.ts` (`pnpm run cli:ingest-calendar`) |
| 4 | `scripts/ingest_financial_results.py` | 107 | `SQL_AND_POSTPROC` | `scripts/ingest-financials.ts` (`pnpm run cli:ingest-financials`) |
| 5 | `scripts/ingest_nse_security_master.py` | 177 | `SQL_AND_POSTPROC` | `scripts/ingest-nse-master.ts` (`pnpm run cli:ingest-master`) |
| 6 | `scripts/ingest_nse_xbrl.py` | 97 | `REDESIGN_REQUIRED` | `scripts/ingest-nse-xbrl.ts` (`pnpm run cli:ingest-xbrl`) |
| 7 | `scripts/ingest_official_eod.py` | 75 | `SQL_AND_POSTPROC` | `scripts/ingest-official-eod.ts` (`pnpm run cli:ingest-eod`) |
| 8 | `scripts/ingest_tejhq_pilot.py` | 72 | `SQL_AND_POSTPROC` | `scripts/ingest-tejhq.ts` (`pnpm run cli:ingest-tejhq`) |
| 9 | `scripts/rebuild_canonical_terminal_db.py` | 72 | `SQL_AND_POSTPROC` | `scripts/rebuild-canonical-db.ts` (`pnpm run cli:rebuild-canonical`) |
| 10 | `scripts/run_daily_trading_update.py` | 112 | `SQL_AND_POSTPROC` | `scripts/run-daily-update.ts` (`pnpm run cli:daily-update`) |
| 11 | `scripts/run_server.py` | 42 | `REDESIGN_REQUIRED` | `apps/backend/src/main.ts` (`pnpm --filter @hamsa/backend start`) |
| 12 | `scripts/run_tests.py` | 18 | `RETIRE_PYTHON_ONLY` | `vitest` (`pnpm test`) |

---

## 4. Test Suite Inventory (`tests/*.py`) â€” 56 Files (`244` Test Functions)

All 56 Python test files (`8,885` LOC, `244` test functions) and 11 synthetic CSV fixtures (`tests/fixtures/synthetic/*.csv`) map to `tests/unit/`, `tests/integration/`, and `tests/parity/` in `HAMSA-Suite`:
- **Foundation, Config, DB & Repository Boundary (`8` files, `38` tests):** `test_p1_core_foundation.py`, `test_p2_db_and_uow.py`, `test_p3_repository_boundary.py`, `test_schema_contract.py`, `test_schema_v3.py`, `test_duckdb_integration.py`, `test_gitignore.py`, `test_licensing_and_blackbox.py`.
- **Identity, Security Master, Calendar & Point-in-Time (`7` files, `44` tests):** `test_identity_lifecycle.py`, `test_security_master.py`, `test_admit_security.py`, `test_nse_master_ingestion.py`, `test_exchange_calendar.py`, `test_point_in_time.py`, `test_provenance_quality.py`.
- **Ingestion Pipelines â€” Official EOD, TejHQ Parquet, XBRL, SHP (`8` files, `52` tests):** `test_synthetic_ingestion.py`, `test_official_eod_adapter_synthetic.py`, `test_real_eod_ingestion.py`, `test_daily_bhavdata.py`, `test_tejhq_parquet.py`, `test_tejhq_real_samples.py`, `test_nse_xbrl_and_terminal.py`, `test_p4_shp_ingestion.py`.
- **Fundamental Discovery Engines, Dossiers & Tiered Lifecycle (`4` files, `26` tests):** `test_discovery_engines.py`, `test_dossier_repository.py`, `test_tiered_universe.py`, `test_empirical_observation.py`.
- **Canonical Market Series, Corporate Actions & Cap Tiers (`5` files, `17` tests):** `test_corporate_actions_venue.py`, `test_m1_1_storage_and_ingestion.py`, `test_m2_1_eligible_universe.py`, `test_m2_2_corporate_actions_and_adj_series.py`, `test_m2_3_cap_tiers_and_benchmarks.py`.
- **Institutional Trading Analytics, RRG, AOV, Scanners & Server (`24` files, `67` tests):** `test_trading_taxonomy.py`, `test_full_universe_classifier.py`, `test_m3_taxonomy_tables.py`, `test_rrg_engine.py`, `test_dynamic_group_ranking.py`, `test_m4_real_rrg_and_4level_ranking.py`, `test_aov_forensics.py`, `test_stock_aov_history.py`, `test_shp_loose_float.py`, `test_macro_cockpit.py`, `test_structural_unlocks.py`, `test_setup_screeners.py`, `test_m5_real_breadth_and_scanners.py`, `test_master_technical_scanners.py`, `test_dual_momentum_leaders.py`, `test_custom_lab_and_calibration.py`, `test_advanced_trading_signals.py`, `test_monitor_and_catalysts.py`, `test_trading_analytics.py`, `test_m1_2_no_fake_multipliers.py`, `test_m1_3_server_and_routes.py`, `test_server_integration.py`, `test_p5_api_validation_and_logging.py`, `test_post_audit_fixes.py`.

---

## 5. Frontend React/TypeScript Inventory (`frontend/src/*`) â€” 26 Active Files

All 26 active files in `frontend/src/` (`15,232` LOC excluding static snapshot JSON and `_backup_v1/`) are already TypeScript/React 18 and migrate directly into `apps/frontend/src/`, with `hamsaService.ts` upgraded to use shared `@hamsa/shared` `Zod` contracts and the Electron `contextBridge` / HTTP transport adapter.
