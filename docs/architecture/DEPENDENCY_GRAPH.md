# HAMSA-Suite â€” Source & Target Dependency Graph

**Document Status:** Verified Read-Only AST Audit of `C:\Hamsa-Radar` + Target `C:\Hamsa-Suite` Package Graph
**Date:** 2026-12-21

---

## 1. Source Project (`C:\Hamsa-Radar`) Module Dependency Graph

The AST audit of `C:\Hamsa-Radar` inspected **146 Python files (`35,106` lines)** across 11 subpackages in `src/hamsa/`, 12 CLI scripts in `scripts/`, root `app.py`, and 56 test files in `tests/`.

### 1.1 Internal Package-Level Dependency DAG (`src/hamsa/*`)

```
                          â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                          â”‚   src/hamsa/server/app   â”‚ (1,534 LOC)
                          â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                                       â”‚
          â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
          â–¼                            â–¼                            â–¼
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”        â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”        â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚  src/hamsa/ui/*   â”‚        â”‚src/hamsa/screeningâ”‚        â”‚src/hamsa/security â”‚
â”‚ (Streamlit, 1535L)â”‚        â”‚ (16 modules,9604L)â”‚        â”‚ (licensing, 142L) â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜        â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜        â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
          â”‚                            â”‚                            â”‚
          â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                         â–¼             â–¼
               â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”   â”‚   â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
               â”‚src/hamsa/ingestionâ”‚â—„â”€â”€â”¼â”€â”€â”€â”¤  scripts/*.py (12)    â”‚
               â”‚ (11 modules,4680L)â”‚   â”‚   â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
               â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜   â”‚
                         â”‚             â–¼
                         â”‚   â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                         â”œâ”€â”€â–ºâ”‚ src/hamsa/db/*    â”‚ (connection, unit_of_work)
                         â”‚   â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                         â–¼             â–¼
               â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
               â”‚  src/hamsa/storage/* & dossiers â”‚
               â”‚  â€¢ duckdb_repository.py (2627L) â”‚
               â”‚  â€¢ as_reported.py (87L)         â”‚
               â”‚  â€¢ dossiers/repository.py (469L)â”‚
               â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                                 â”‚
                                 â–¼
               â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
               â”‚  src/hamsa/domain/* & providers â”‚
               â”‚  (17 modules, 1,680 LOC)        â”‚
               â”‚  â€¢ core/{config,logging,errors} â”‚
               â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

### 1.2 Exact Module-to-Module Import Matrix in `C:\Hamsa-Radar`

| Source Module | Lines | Internal `hamsa.*` Dependencies | External Python Imports |
| :--- | ---: | :--- | :--- |
| `src/hamsa/core/exceptions.py` | 31 | *(none â€” leaf)* | *(stdlib only)* |
| `src/hamsa/core/config.py` | 111 | *(none â€” leaf)* | `dataclasses`, `os`, `pathlib` |
| `src/hamsa/core/logging.py` | 50 | *(none â€” leaf)* | `contextvars`, `datetime`, `json`, `logging`, `sys` |
| `src/hamsa/domain/aov_forensics.py` | 119 | *(none â€” leaf)* | `dataclasses`, `typing` |
| `src/hamsa/domain/data_policies.py` | 66 | *(none â€” leaf)* | `dataclasses`, `datetime`, `decimal`, `typing` |
| `src/hamsa/domain/filters.py` | 73 | *(none â€” leaf)* | `dataclasses`, `datetime`, `enum` |
| `src/hamsa/domain/macro_cockpit.py` | 224 | *(none â€” leaf)* | `dataclasses`, `enum`, `typing`, `duckdb` |
| `src/hamsa/domain/official_taxonomy_mapper.py` | 492 | *(none â€” leaf)* | `csv`, `dataclasses`, `json`, `pathlib`, `re`, `duckdb` |
| `src/hamsa/domain/providers.py` | 27 | *(none â€” leaf)* | `dataclasses`, `datetime`, `pathlib`, `typing` |
| `src/hamsa/domain/rrg_engine.py` | 90 | *(none â€” leaf)* | `dataclasses`, `typing` |
| `src/hamsa/domain/security.py` | 76 | *(none â€” leaf)* | `dataclasses`, `datetime`, `enum` |
| `src/hamsa/domain/signals.py` | 19 | *(none â€” leaf)* | `dataclasses`, `datetime`, `decimal` |
| `src/hamsa/domain/structural_unlocks.py` | 54 | *(none â€” leaf)* | `dataclasses`, `datetime`, `enum`, `typing` |
| `src/hamsa/domain/trading_calendar.py` | 47 | *(none â€” leaf)* | `dataclasses`, `datetime`, `enum`, `typing` |
| `src/hamsa/domain/trading_taxonomy.py` | 71 | *(none â€” leaf)* | `dataclasses`, `datetime`, `enum`, `typing` |
| `src/hamsa/domain/financials.py` | 84 | `domain.trading_calendar` | `dataclasses`, `datetime`, `decimal`, `enum` |
| `src/hamsa/domain/full_universe_classifier.py` | 56 | `domain.official_taxonomy_mapper` | `dataclasses` |
| `src/hamsa/domain/lifecycle.py` | 110 | `domain.trading_calendar` | `dataclasses`, `datetime`, `decimal`, `enum` |
| `src/hamsa/domain/identity.py` | 40 | `domain.lifecycle` | `dataclasses`, `datetime`, `typing` |
| `src/hamsa/domain/market_data.py` | 78 | `domain.financials` | `dataclasses`, `datetime`, `decimal` |
| `src/hamsa/domain/source.py` | 56 | `domain.trading_calendar` | `dataclasses`, `datetime` |
| `src/hamsa/security/licensing.py` | 142 | `core.config` | `dataclasses`, `datetime`, `hashlib`, `hmac`, `json`, `platform`, `uuid` |
| `src/hamsa/providers/official_eod.py` | 190 | `domain.security` | `csv`, `datetime`, `decimal`, `io`, `pathlib`, `zipfile` |
| `src/hamsa/ingestion/raw_archive.py` | 82 | *(none â€” leaf)* | `dataclasses`, `hashlib`, `pathlib`, `shutil` |
| `src/hamsa/ingestion/eod_validation.py` | 58 | `domain.market_data` | `decimal`, `typing` |
| `src/hamsa/ingestion/quality.py` | 61 | `domain.financials` | `dataclasses`, `datetime`, `decimal` |
| `src/hamsa/ingestion/security_master.py` | 93 | `domain.security` | `dataclasses`, `datetime`, `hashlib`, `typing` |
| `src/hamsa/ingestion/source_registry.py` | 200 | `ingestion.raw_archive`, `storage.duckdb_repository` | `dataclasses`, `datetime`, `hashlib`, `json`, `pathlib`, `uuid` |
| `src/hamsa/storage/as_reported.py` | 87 | `domain.financials`, `domain.trading_calendar` | `collections`, `datetime`, `typing` |
| `src/hamsa/storage/duckdb_repository.py` | 2627 | `domain.financials`, `domain.security`, `domain.trading_calendar`, `ingestion.source_registry` | `datetime`, `decimal`, `hashlib`, `json`, `pathlib`, `uuid`, `duckdb` |
| `src/hamsa/dossiers/repository.py` | 469 | `domain.filters` | `datetime`, `pathlib`, `sqlite3`, `uuid` |
| `src/hamsa/db/connection.py` | 153 | `core.config`, `core.exceptions`, `core.logging`, `dossiers.repository`, `storage.duckdb_repository` | `contextlib`, `pathlib`, `sqlite3`, `threading`, `duckdb` |
| `src/hamsa/db/unit_of_work.py` | 76 | `core.logging`, `dossiers.repository`, `storage.duckdb_repository` | `types` |
| `src/hamsa/ingestion/exchange_calendar.py` | 215 | `domain.trading_calendar`, `ingestion.source_registry`, `storage.duckdb_repository` | `csv`, `dataclasses`, `datetime`, `hashlib`, `pathlib` |
| `src/hamsa/ingestion/exchange_master.py` | 455 | `domain.security`, `domain.trading_calendar`, `ingestion.source_registry`, `storage.duckdb_repository` | `csv`, `dataclasses`, `datetime`, `gzip`, `hashlib`, `json`, `pathlib`, `uuid` |
| `src/hamsa/ingestion/nse_shp_ingestor.py` | 211 | `core.exceptions`, `core.logging`, `screening.shp_loose_float`, `storage.duckdb_repository` | `csv`, `datetime`, `hashlib`, `pathlib` |
| `src/hamsa/ingestion/nse_xbrl.py` | 958 | `domain.financials`, `domain.security`, `domain.trading_calendar`, `ingestion.source_registry`, `storage.duckdb_repository` | `dataclasses`, `datetime`, `decimal`, `hashlib`, `json`, `pathlib`, `re`, `urllib`, `uuid`, `xml.etree.ElementTree` |
| `src/hamsa/ingestion/tejhq_parquet.py` | 720 | `ingestion.raw_archive`, `storage.duckdb_repository` | `dataclasses`, `datetime`, `decimal`, `hashlib`, `json`, `pathlib`, `shutil`, `uuid`, `duckdb` |
| `src/hamsa/ingestion/pipeline.py` | 1126 | `domain.financials`, `domain.market_data`, `domain.security`, `domain.trading_calendar`, `ingestion.eod_validation`, `ingestion.raw_archive`, `ingestion.security_master`, `providers.official_eod`, `storage.as_reported`, `storage.duckdb_repository` | `csv`, `dataclasses`, `datetime`, `decimal`, `hashlib`, `json`, `pathlib`, `uuid` |
| `src/hamsa/ingestion/daily_nse_bhavdata.py` | 769 | `dossiers.repository`, `ingestion.raw_archive`, `screening.empirical_observation`, `screening.shadow_brief`, `screening.tiered_universe`, `storage.duckdb_repository` | `csv`, `dataclasses`, `datetime`, `decimal`, `hashlib`, `io`, `pathlib`, `urllib`, `uuid`, `zipfile` |
| `src/hamsa/screening/corporate_actions.py` | 67 | `domain.lifecycle`, `domain.trading_calendar` | `datetime`, `decimal`, `typing` |
| `src/hamsa/screening/venue.py` | 81 | `domain.financials`, `domain.market_data` | `dataclasses`, `decimal`, `typing` |
| `src/hamsa/screening/engines.py` | 507 | *(none â€” leaf)* | `dataclasses`, `datetime`, `decimal`, `enum`, `json`, `math`, `typing` |
| `src/hamsa/screening/shp_loose_float.py` | 497 | *(none â€” leaf)* | `dataclasses`, `datetime`, `pathlib`, `typing`, `duckdb` |
| `src/hamsa/screening/data_access.py` | 844 | `domain.trading_calendar`, `screening.engines` | `datetime`, `decimal`, `json`, `typing` |
| `src/hamsa/screening/empirical_observation.py` | 442 | `storage.duckdb_repository` | `datetime`, `decimal`, `json`, `math`, `uuid` |
| `src/hamsa/screening/shadow_brief.py` | 475 | `dossiers.repository`, `storage.duckdb_repository` | `dataclasses`, `datetime`, `decimal`, `json`, `uuid` |
| `src/hamsa/screening/tiered_universe.py` | 464 | `dossiers.repository`, `ingestion.nse_xbrl`, `screening.data_access`, `screening.engines`, `storage.duckdb_repository` | `dataclasses`, `datetime`, `decimal`, `enum`, `json`, `uuid` |
| `src/hamsa/screening/real_rrg_ranking_engine.py` | 704 | `domain.rrg_engine` | `collections`, `datetime`, `math`, `typing`, `duckdb` |
| `src/hamsa/screening/trading_analytics.py` | 1587 | `domain.aov_forensics`, `domain.rrg_engine`, `screening.real_rrg_ranking_engine` | `dataclasses`, `datetime`, `math`, `pathlib`, `typing`, `duckdb` |
| `src/hamsa/screening/canonical_market_series.py` | 1216 | `screening.trading_analytics` | `collections`, `csv`, `datetime`, `gzip`, `pathlib`, `re`, `tempfile`, `duckdb` |
| `src/hamsa/screening/stock_aov_history.py` | 237 | `domain.full_universe_classifier`, `screening.trading_analytics` | `csv`, `pathlib`, `typing`, `duckdb` |
| `src/hamsa/screening/advanced_trading_signals.py` | 628 | `screening.canonical_market_series`, `screening.stock_aov_history` | `datetime`, `pathlib`, `typing`, `duckdb` |
| `src/hamsa/screening/custom_lab_and_calibration.py` | 892 | `domain.full_universe_classifier`, `domain.rrg_engine`, `screening.canonical_market_series`, `screening.trading_analytics` | `dataclasses`, `datetime`, `math`, `pathlib`, `statistics`, `duckdb` |
| `src/hamsa/screening/dual_momentum_leaders.py` | 277 | `screening.canonical_market_series` | `collections`, `pathlib`, `typing`, `duckdb` |
| `src/hamsa/screening/dynamic_group_ranking.py` | 216 | `domain.full_universe_classifier`, `domain.rrg_engine`, `screening.trading_analytics` | `collections`, `datetime`, `math`, `pathlib`, `duckdb` |
| `src/hamsa/screening/master_technical_scanners.py` | 510 | `screening.canonical_market_series` | `collections`, `pathlib`, `typing`, `duckdb` |
| `src/hamsa/screening/monitor_and_catalysts.py` | 331 | `domain.full_universe_classifier`, `screening.shp_loose_float`, `screening.stock_aov_history`, `screening.trading_analytics` | `datetime`, `typing`, `duckdb` |
| `src/hamsa/screening/setup_screeners.py` | 598 | `domain.rrg_engine`, `screening.canonical_market_series`, `screening.trading_analytics` | `dataclasses`, `datetime`, `typing`, `duckdb` |
| `src/hamsa/server/app.py` | 1534 | All `core`, `domain`, `dossiers`, `ingestion.daily_nse_bhavdata`, `screening.*`, `security.licensing`, `storage.duckdb_repository` | `datetime`, `decimal`, `http.server`, `json`, `mimetypes`, `os`, `pathlib`, `sys`, `threading`, `urllib.parse`, `duckdb` |
| `src/hamsa/ui/*.py` (5 files) | 1535 | `domain.*`, `screening.*` | `streamlit` *(Retired in HAMSA-Suite)* |
| `app.py` (root Streamlit entrypoint) | 1049 | `domain.*`, `dossiers.*`, `screening.*`, `storage.*`, `ui.*` | `streamlit` *(Retired in HAMSA-Suite)* |

---

## 2. Structural Couplings Resolved in `HAMSA-Suite`

The source dependency audit revealed three architectural couplings in `C:\Hamsa-Radar` that are explicitly untangled in `HAMSA-Suite`:
1. **Cyclic / Bidirectional Coupling Between `storage` and `ingestion`:**
   - In `C:\Hamsa-Radar`, `duckdb_repository.py` imports `ingestion.source_registry`, while `ingestion.source_registry` imports `storage.duckdb_repository` (`TYPE_CHECKING`), and `ingestion.nse_shp_ingestor` imports `screening.shp_loose_float`.
   - **Resolution in `HAMSA-Suite`:** `@hamsa/database` owns the repository interfaces and schema migrations; `@hamsa/ingestion` and `@hamsa/analytics` depend downward on `@hamsa/database` and `@hamsa/domain` without cycles.
2. **Database Queries Embedded Inside `domain/` Modules:**
   - In `C:\Hamsa-Radar`, `domain/official_taxonomy_mapper.py` and `domain/macro_cockpit.py` import `duckdb` directly.
   - **Resolution in `HAMSA-Suite`:** `@hamsa/domain` contains strictly pure data structures, taxonomy definitions, and mathematical rules; all DuckDB execution lives in `@hamsa/database` and `@hamsa/analytics`.
3. **ISIN Eligibility Helper Placed in `screening/trading_analytics.py`:**
   - `is_eligible_mainboard_ordinary_isin()` lived in `screening/trading_analytics.py`, forcing `canonical_market_series.py` to import `trading_analytics.py`.
   - **Resolution in `HAMSA-Suite`:** `isEligibleMainboardOrdinaryIsin()` and `isValidRollingEventStatus()` are promoted to `@hamsa/domain` where every package can consume them cleanly.

---

## 3. Target `HAMSA-Suite` Package Dependency DAG

```
                 â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                 â”‚      apps/desktop        â”‚
                 â”‚  (Electron Main/Preload) â”‚
                 â””â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”˜
                        â”‚             â”‚
        â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜             â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
        â–¼                                             â–¼
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚    apps/frontend     â”‚                    â”‚     apps/backend     â”‚
â”‚  (React 18 + Vite)   â”‚                    â”‚   (Fastify + Zod)    â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
           â”‚                                           â”‚
           â”‚         â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
           â”‚         â–¼                         â–¼                       â–¼
           â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”      â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”      â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
           â”‚  â”‚@hamsa/analyticsâ”‚      â”‚@hamsa/ingestionâ”‚      â”‚@hamsa/security â”‚
           â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”˜      â””â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”˜      â””â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”˜
           â”‚          â”‚                       â”‚                       â”‚
           â”‚          â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜                       â”‚
           â”‚                      â–¼                                   â”‚
           â”‚             â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”                           â”‚
           â”‚             â”‚@hamsa/database â”‚                           â”‚
           â”‚             â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”˜                           â”‚
           â”‚                      â”‚                                   â”‚
           â”‚                      â–¼                                   â”‚
           â”‚             â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”â—„â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
           â”‚             â”‚ @hamsa/domain  â”‚
           â”‚             â””â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”˜
           â”‚                      â”‚
           â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                                  â–¼                                   â–¼
                         â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                         â”‚                @hamsa/shared                â”‚
                         â”‚     (Zod Contracts, Config, Error Types)    â”‚
                         â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

### Package Allowed Dependency Rules

| Package | Allowed Workspace Dependencies | Allowed External Runtime Dependencies | Forbidden Dependencies |
| :--- | :--- | :--- | :--- |
| `@hamsa/shared` | *(none)* | `zod` | `react`, `electron`, `fastify`, `@duckdb/node-api` |
| `@hamsa/domain` | `@hamsa/shared` | `decimal.js`, `zod` | `react`, `electron`, `fastify`, `@duckdb/node-api`, `node:sqlite`, `node:fs` |
| `@hamsa/security` | `@hamsa/shared`, `@hamsa/domain` | `node:crypto`, `node:os` | `react`, `electron`, `fastify`, `@duckdb/node-api` |
| `@hamsa/database` | `@hamsa/shared`, `@hamsa/domain` | `@duckdb/node-api`, `node:sqlite`, `decimal.js` | `react`, `electron`, `fastify` |
| `@hamsa/analytics` | `@hamsa/shared`, `@hamsa/domain`, `@hamsa/database` | `decimal.js` | `react`, `electron`, `fastify` |
| `@hamsa/ingestion` | `@hamsa/shared`, `@hamsa/domain`, `@hamsa/database` | `csv-parse`, `fast-xml-parser`, `decimal.js` | `react`, `electron`, `fastify` |
| `@hamsa/backend` | All `@hamsa/*` packages | `fastify`, `@fastify/cors`, `zod` | `react`, `electron` |
| `@hamsa/frontend` | `@hamsa/shared` | `react`, `react-dom`, `lightweight-charts`, `lucide-react`, `clsx`, `tailwind-merge` | `@duckdb/node-api`, `node:sqlite`, `node:fs`, `fastify` |
| `@hamsa/desktop` | `@hamsa/shared`, `@hamsa/domain`, `@hamsa/database`, `@hamsa/analytics`, `@hamsa/ingestion`, `@hamsa/security`, `@hamsa/backend` | `electron` | Direct DOM / React rendering in main process |
