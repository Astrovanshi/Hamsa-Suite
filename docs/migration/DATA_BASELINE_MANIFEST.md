# HAMSA-Suite â€” Canonical Source Data Baseline Manifest & Reconciliation

**Sampled Timestamp:** `2026-12-21T22:30:00+05:30` (`Asia/Calcutta`)
**Source Workspace:** `C:\Hamsa-Radar` (Inspected Strictly Read-Only)
**Verification Method:** Python 3.11 `duckdb.connect(..., read_only=True)` + `sqlite3.connect('file:...?mode=ro', uri=True)` + `hashlib.sha256`

---

## 1. Reconciliation of Earlier Assessment Counts vs. Current Promoted Production Baseline

During Phase 0 inspection, we reconciled the exact differences between the earlier migration assessment (`docs/FULL_PROJECT_AUDIT_REPORT.md` sampled at `2026-12-21 14:40 IST`) and the current promoted production database (`hamsa_terminal.duckdb` promoted at `2026-12-21 15:25:30 UTC` / `20:55:30 IST`):

| Metric / Table | Earlier Assessment (`14:40 IST`) | Pre-Promotion Backup (`hamsa_terminal.duckdb.prev`) | Current Production DB (`hamsa_terminal.duckdb`) | Root Cause of Difference (Verified from `scripts/rebuild_canonical_terminal_db.py`) |
| :--- | ---: | ---: | ---: | :--- |
| **DuckDB Schema Version** | 13 | 13 | **13** | Identical schema v13 across all three states. |
| **Total DuckDB Tables** | 64 | 64 | **64** | 40 base tables (`sql/duckdb_schema.sql`) + 24 migration tables (`0002`â€“`0013`). |
| **`eligible_universe`** | 2,394 | 2,408 | **2,408** | Earlier state included only `security_universe_registry` active EQ rows (`2,394`). `build_eligible_universe_table()` unioned historical 2026 `EQ` ordinary equities from `nse_2026.parquet`, adding `14` symbols (`2,394 + 14 = 2,408`). |
| **`security_industry_group_mapping`** | 2,394 | 2,408 | **2,408** | `populate_taxonomy_tables_in_duckdb()` mapped all `2,408` `eligible_universe` symbols 1-to-1 into `security_industry_group_mapping`. |
| **`daily_adjusted_series`** | 432,521 | 440,612 | **440,612** | Earlier state covered `211` sessions (`2026-01-01` to `2026-11-09`) for `2,394` symbols (`432,521` rows). The canonical rebuild incorporated the 3 official December 2026 Bhavcopy sessions (`2026-12-07`, `2026-12-08`, `2026-12-09` $\rightarrow$ `214` sessions) plus the `14` additional universe symbols (`+8,091` rows = `440,612`). |
| **`corporate_action_events`** | 124 | 146 | **150** | Documentary corporate-action verification (`SpclExDt` + dated NSDL ISIN transitions + `2026-12-07` gap discontinuity detection) recorded `150` events in the final promoted database (`146` in `.prev`). |
| **`daily_cap_tiers`** | 2,393 | 2,408 | **2,408** | Computed over all `2,408` symbols in `eligible_universe`. |
| **`benchmark_index_series`** | 1,266 | 1,284 | **1,284** | `6` benchmarks $\times$ `211` sessions = `1,266` rows earlier; `6` benchmarks $\times$ `214` sessions (`+3` Dec 2026 sessions) = `1,284` rows in production. |
| **`shareholding_pattern_revision`** | 0 | 24 | **24** | Earlier audit preceded Task P4 (`nse_shp_ingestor.py`), which ingested `24` quarterly SHP rows (`6` curated stocks $\times$ `4` quarters) with `source_document_revision` provenance. |
| **SQLite `filter_review`** | 7 | 7 | **7** | Unchanged (`7` rows in `hamsa_terminal_reviews.sqlite3`). |

---

## 2. Database Files Inventory & Cryptographic Checksums (`C:\Hamsa-Radar`)

All database files in `C:\Hamsa-Radar` were hashed read-only without modifying any file bytes or timestamps:

| Relative File Path in `C:\Hamsa-Radar` | Role / Classification | Size (Bytes) | Last Modified (UTC) | SHA-256 Digest |
| :--- | :--- | ---: | :--- | :--- |
| `hamsa_terminal.duckdb` | **Primary Production Analytical DB (Schema v13)** | `314,847,232` | `2026-12-21T15:25:30.155795+00:00` | `ae18ace2b6d4dac6b5acc96c248e540901051316680977eb0a84aaf7aaab91a2` |
| `hamsa_terminal_reviews.sqlite3` | **Primary Production SQLite Review DB** | `159,744` | `2026-11-26T17:15:22.164014+00:00` | `2c54a54f4f2e58efa364e32f5b06fef5072bfc2e54d6801e7407ae69ec65135a` |
| `hamsa_terminal.duckdb.prev` | Pre-promotion DuckDB snapshot (`146` CA events) | `314,847,232` | `2026-12-21T13:05:09.148906+00:00` | `bb564f0dc4051c80b7fdd063f942cdfc6a10e5bf5c418cb1c9ec04e68dbb9c78` |
| `data/backups/phase2_pre_mutation_20261221/hamsa_terminal_dryrun.duckdb` | Exact byte copy of promoted `hamsa_terminal.duckdb` | `314,847,232` | `2026-12-21T15:25:30.155795+00:00` | `ae18ace2b6d4dac6b5acc96c248e540901051316680977eb0a84aaf7aaab91a2` |
| `data/backups/phase2_pre_mutation_20261221/hamsa_terminal.duckdb.bak` | Exact byte copy of `hamsa_terminal.duckdb.prev` | `314,847,232` | `2026-12-21T13:05:09.148906+00:00` | `bb564f0dc4051c80b7fdd063f942cdfc6a10e5bf5c418cb1c9ec04e68dbb9c78` |
| `data/backups/phase2_pre_mutation_20261221/hamsa_terminal_reviews.sqlite3.bak` | Exact byte copy of `hamsa_terminal_reviews.sqlite3` | `159,744` | `2026-11-26T17:15:22.164014+00:00` | `2c54a54f4f2e58efa364e32f5b06fef5072bfc2e54d6801e7407ae69ec65135a` |
| `data/processed/hamsa.duckdb` | Retained SBIN 1-security pilot DB (Schema v3) | `221,261,824` | `2026-11-11T08:59:36.682175+00:00` | `d35355c0c66453b7530b16f72f4ffa771b5fad06ac628d82c3eb944eca559a9b` |
| `data/processed/hamsa_reviews.sqlite3` | Retained SBIN pilot SQLite review DB | `102,400` | `2026-11-11T08:58:40.709857+00:00` | `324ff3a77b9875a6d4065473a5ad925085db6c1c64b7b18bb20cd9ed5b75f2af` |
| `data/processed/backups/hamsa.duckdb.pre_pilot_backup` | Pre-pilot DuckDB backup (Schema v3) | `221,261,824` | `2026-11-10T21:03:49.056165+00:00` | `3a22ee27df7dad01c14341b24a4f41a3388084c2393c5be9c3205e39d401faa2` |
| `data/processed/backups/hamsa_reviews.sqlite3.pre_pilot_backup` | Pre-pilot SQLite backup | `102,400` | `2026-11-10T18:33:49.245574+00:00` | `2afef4d86b0d3c3c148a0abb16df1e6700e3c5122248ead8ba5e252b7e1fc999` |
| `data/processed/real-eod-final-validation.duckdb` | Historical validation DuckDB | `16,789,504` | `2026-11-10T04:30:51.762580+00:00` | `d131515a3fe6b52dcac2bdf246a8c4d49ed470ccebd31d069876d802647e5438` |
| `data/processed/real-eod-validation.duckdb` | Historical validation DuckDB | `16,527,360` | `2026-11-09T22:08:53.437037+00:00` | `32b40aee8ffe24b8eed95609273d59d462d3359b2a3bb5ceaad9cb0cd3a3f74e` |
| `data/processed/review-eod-validation.duckdb` | Historical validation DuckDB | `16,527,360` | `2026-11-10T04:41:48.707998+00:00` | `7c7b754147e843000f38db543b4855cceb8a45fe3839d15bac008b45c5118a0d` |

---

## 3. Data Coverage & Applied Schema Migrations (`hamsa_terminal.duckdb`)

### 3.1 Coverage Periods
- **`eod_price_observation_revision`:** `2026-01-01` to `2026-12-09` (`126,831` rows across `2,395` distinct `security_id` and `2,426` distinct `listing_id`).
- **`daily_adjusted_series`:** `2026-01-01` to `2026-12-09` (`440,612` rows across `2,408` distinct ISINs / symbols; `211` continuous sessions from `2026-01-01` to `2026-11-09` + `3` post-gap sessions on `2026-12-07`, `2026-12-08`, `2026-12-09`).
- **`benchmark_index_series`:** `2026-01-01` to `2026-12-09` (`1,284` rows across `6` benchmark codes: `EQUAL_WEIGHT_UNIVERSE`, `NIFTY_500_PROXY`, `LARGECAP_100`, `MIDCAP_150`, `SMALLCAP_250`, `MICROCAP_250`).
- **`financial_observation_revision`:** `2022-03-31` to `2026-09-30` (`14,418` rows across `41` distinct `subject_entity_id`).

### 3.2 Applied `schema_migration` Ledger (`hamsa_terminal.duckdb`)

| `to_version` | `migration_id` | `migration_checksum_sha256` | `applied_at` (IST) |
| ---: | :--- | :--- | :--- |
| 1 | `0001_initial_analytics` | `2a00ecaa3505f024092b56a1453ac3ac207c113765efcb71f14568c20c67dbee` | `2026-11-24 20:39:06.533402+05:30` |
| 2 | `0002_ingestion_processing` | `d2a0702fd4ba8ae16875425fe8fcaa2efe9edc6615a1ce9b77981b436fafbb84` | `2026-11-24 20:39:06.541961+05:30` |
| 3 | `0003_listing_classification_and_eod_reconciliation` | `dce84d49c6e8b838c16a858f87602b416b2c291bfe80a4299f2f7b925ae65f9c` | `2026-11-24 20:39:06.593718+05:30` |
| 4 | `0004_identifier_revision_review` | `8dc0d1f4d6898f20e1932b9939201e5be97dc765567a9af097050386f26d9d56` | `2026-11-24 20:39:06.634988+05:30` |
| 5 | `0005_identifier_review_actor_type` | `2d706dd652b2b322c086a88c004aceb1187ce19b8a3043b4ad43437b3c18b7dd` | `2026-11-24 20:39:06.657743+05:30` |
| 6 | `0006_preserve_traceable_legacy_rejections` | `ae743057b17d03822e080dd7b6b9768c2a45b3a0dfbde86c282c4aac502de30e` | `2026-11-24 20:39:06.672219+05:30` |
| 7 | `0007_tiered_universe_and_lifecycle` | `f8687c6db4daa921e0240d2d0b75515acdbd6ef867060ce2460ba2649f260463` | `2026-11-25 16:42:48.277411+05:30` |
| 8 | `0008_shadow_candidates_and_brief` | `b609434cef07cd5a2fb490aa919732a7e12ed97f96b93a8cce6dc7837dbf2be1` | `2026-11-25 21:55:59.862737+05:30` |
| 9 | `0009_full_universe_registry` | `8905c8cf16dde8e6a16fdaa46dcd54b2f8ef5424cc2fe60cfe1a6d189e3fb65e` | `2026-11-26 22:21:39.955460+05:30` |
| 10 | `0010_empirical_observation_ledger` | `c3bc6cf325aeb155e64180b9db801b91f85f8b48e53830caa105b6c08a2ce8b1` | `2026-11-27 00:42:47.349638+05:30` |
| 11 | `0011_trading_taxonomy_and_unlocks` | `2d6f07ec9bc9ca94786402b4aced992ed0440db777d138fda9606a4e8b659659` | `2026-12-11 20:27:09.805959+05:30` |
| 12 | `0012_shareholding_and_loose_float` | `49e88d7e6952856080a171d8e5197e9b321f263b805d0b0214e1dc31e03abfcf` | `2026-12-14 23:58:43.498714+05:30` |
| 13 | `0013_canonical_market_series` | `8d201c2bf93bd949ae37c04487eab3e99fe86c6b9264747d90f308d1ff1fb46d` | `2026-12-21 03:59:23.328273+05:30` |

---

## 4. Complete 64-Table Row Count Manifest (`hamsa_terminal.duckdb` vs `hamsa.duckdb`)

| # | Table Name | `hamsa_terminal.duckdb` (v13) | `hamsa_terminal.duckdb.prev` (v13) | `data/processed/hamsa.duckdb` (v3) |
| ---: | :--- | ---: | ---: | ---: |
| 1 | `adjusted_price_factor_input` | 0 | 0 | 0 |
| 2 | `adjusted_price_point` | 0 | 0 | 0 |
| 3 | `adjusted_price_series_revision` | 0 | 0 | 0 |
| 4 | `adjustment_factor_input_price` | 0 | 0 | 0 |
| 5 | `adjustment_factor_revision` | 0 | 0 | 0 |
| 6 | `benchmark_index_series` | **1,284** | 1,284 | *(n/a)* |
| 7 | `candidate_admission_rule_revision` | **1** | 1 | *(n/a)* |
| 8 | `canonical_unit` | **6** | 6 | 6 |
| 9 | `company_intelligence_lifecycle_event` | **41** | 41 | *(n/a)* |
| 10 | `corporate_action_event_revision` | 0 | 0 | 0 |
| 11 | `corporate_action_events` | **150** | 146 | *(n/a)* |
| 12 | `daily_adjusted_series` | **440,612** | 440,612 | *(n/a)* |
| 13 | `daily_cap_tiers` | **2,408** | 2,408 | *(n/a)* |
| 14 | `daily_market_intelligence_brief` | **4** | 4 | *(n/a)* |
| 15 | `delivery_observation_revision` | **120,347** | 120,347 | 0 |
| 16 | `eligible_universe` | **2,408** | 2,408 | *(n/a)* |
| 17 | `entity_relationship_revision` | 0 | 0 | 0 |
| 18 | `eod_observation_reconciliation` | 0 | 0 | 1 |
| 19 | `eod_price_observation_revision` | **126,831** | 126,831 | 1 |
| 20 | `equity_security` | **2,397** | 2,397 | 1 |
| 21 | `exchange_listing` | **2,426** | 2,426 | 1 |
| 22 | `exchange_listing_revision` | **2,457** | 2,457 | 1 |
| 23 | `exchange_listing_revision_review` | **74** | 74 | 1 |
| 24 | `exchange_trading_session` | **707** | 707 | 15 |
| 25 | `filter_review` | 0 | 0 | 0 |
| 26 | `filter_review_evidence` | 0 | 0 | 0 |
| 27 | `financial_metric_definition` | **25** | 25 | 0 |
| 28 | `financial_observation_revision` | **14,418** | 14,418 | 0 |
| 29 | `industry_group_definition` | **49** | 49 | *(n/a)* |
| 30 | `issuer_classification_revision` | 0 | 0 | 0 |
| 31 | `issuer_entity` | **2,395** | 2,395 | 1 |
| 32 | `issuer_name_revision` | **2,426** | 2,426 | 1 |
| 33 | `listing_classification_review_revision` | **73** | 73 | 1 |
| 34 | `listing_classification_snapshot` | **2,457** | 2,457 | 1 |
| 35 | `market_event_observation_ledger` | **29** | 29 | *(n/a)* |
| 36 | `market_event_outcome_tracking` | **174** | 174 | *(n/a)* |
| 37 | `market_event_research_journal` | **4** | 4 | *(n/a)* |
| 38 | `metric_staleness_policy_revision` | 0 | 0 | 0 |
| 39 | `normalized_observation_registry` | **264,053** | 264,053 | 2 |
| 40 | `observation_lineage_input` | **8,587** | 8,587 | 0 |
| 41 | `observation_quarantine` | **61** | 61 | 172,954 |
| 42 | `raw_source_file` | **659** | 659 | 7 |
| 43 | `schema_metadata` | **1** | 1 | 1 |
| 44 | `schema_migration` | **13** | 13 | 3 |
| 45 | `screen_profile_revision` | 0 | 0 | 0 |
| 46 | `screen_result` | 0 | 0 | 0 |
| 47 | `screen_result_source_document` | 0 | 0 | 0 |
| 48 | `screen_result_source_observation` | 0 | 0 | 0 |
| 49 | `screen_run` | 0 | 0 | 0 |
| 50 | `security_historical_coverage` | **2,395** | 2,395 | *(n/a)* |
| 51 | `security_identifier_revision` | **2,396** | 2,396 | 1 |
| 52 | `security_identifier_revision_review` | **43** | 43 | *(n/a)* |
| 53 | `security_industry_group_mapping` | **2,408** | 2,408 | *(n/a)* |
| 54 | `security_radar_signal_daily` | **9,580** | 9,580 | *(n/a)* |
| 55 | `security_relationship_revision` | 0 | 0 | 0 |
| 56 | `security_universe_registry` | **2,656** | 2,656 | *(n/a)* |
| 57 | `shadow_candidate_evaluation` | **16,806** | 16,806 | *(n/a)* |
| 58 | `shareholding_pattern_revision` | **24** | 24 | *(n/a)* |
| 59 | `source_document_processing_revision` | **701** | 701 | 12 |
| 60 | `source_document_revision` | **669** | 669 | 7 |
| 61 | `source_document_sighting` | **664** | 664 | 7 |
| 62 | `structural_unlock_ledger` | **13** | 13 | *(n/a)* |
| 63 | `unit_conversion_rule_revision` | 0 | 0 | 0 |
| 64 | `venue_policy_revision` | 0 | 0 | 0 |

---

## 5. Complete 8-Table Row Count Manifest (`hamsa_terminal_reviews.sqlite3` vs `hamsa_reviews.sqlite3`)

| # | SQLite Table Name | `hamsa_terminal_reviews.sqlite3` | `data/processed/hamsa_reviews.sqlite3` | Primary Key & Schema Definition |
| ---: | :--- | ---: | ---: | :--- |
| 1 | `app_setting` | 0 | 0 | `key TEXT PK, value TEXT NOT NULL, updated_at TEXT NOT NULL` |
| 2 | `company_research_note_evidence` | **25** | 0 | `PRIMARY KEY (note_revision_id, source_document_id, locator)` |
| 3 | `company_research_note_revision` | **25** | 0 | `note_revision_id TEXT PK, entity_id, business_thesis, thesis_killers, reviewer, recorded_at` |
| 4 | `engine_evidence_review_revision` | **10** | *(n/a)* | `review_revision_id TEXT PK, entity_id, evidence_key, review_status, valid_from, valid_to` |
| 5 | `filter_review` | **7** | 0 | `review_id TEXT PK, entity_id, filter_key, status, reviewer, reviewed_at, rationale` |
| 6 | `filter_review_evidence` | **7** | 0 | `PRIMARY KEY (review_id, source_document_id, locator)` |
| 7 | `issuer_business_classification_review_revision` | **41** | 1 | `review_revision_id TEXT PK, entity_id, business_class, valid_from, review_status` |
| 8 | `research_watchlist_revision` | **24** | 0 | `revision_id TEXT PK, entity_id, status, reviewer, recorded_at, rationale` |

---

## 6. Pinned Raw Source File SHA-256 Manifest

From `src/hamsa/screening/canonical_market_series.py:33â€“42`:

| Dataset / Filename | Relative Path in `C:\Hamsa-Radar\data` | SHA-256 Digest |
| :--- | :--- | :--- |
| `nse_2026.parquet` | `raw/tejhq-sample/nse/year=2026/nse_2026.parquet` | `3a51ca886a9b54febf8ecd07042a6728e4adadbc3f55335091a0258ad6335934` |
| `delivery_nse_2026.parquet` | `raw/tejhq-sample/delivery/nse/year=2026/nse_2026.parquet` | `48d560c789594dbe7ba01e31afa721414cdfea8c12a59cddc443e23c744777f1` |
| `NSE_CM_security_14112025.csv.gz` | `raw/real/eod/nse/NSE_CM_security_14112025.csv.gz` | `dc32528ac532a69e34e15798e6a78de54457c8a15cf1376534f6ca02a1fc65b5` |
| `NSE_CM_security_09112026.csv.gz` | `raw/real/eod/nse/NSE_CM_security_09112026.csv.gz` | `99cd4f092d1f14a749ba3cb7a98c1bedb5d9d4c74b9bd71bc3b3a0c1baf75c28` |
| `sec_bhavdata_full_09112026.csv` | `raw/real/eod/nse/sec_bhavdata_full_09112026.csv` | `ed3c764b5a58368d95543146fec96d8534cc29cba6862cebf357a4f7d86c0093` |
| `sec_bhavdata_full_07122026.csv` | `raw/real/eod/nse/sec_bhavdata_full_07122026.csv` | `df7e0578f5400f946942d9ac6278642b894ec3f17345c2be7123ec9e5c2efa23` |
| `sec_bhavdata_full_08122026.csv` | `raw/real/eod/nse/sec_bhavdata_full_08122026.csv` | `8243ac531b1b1bd001ddd92b57da23ef8f57964537f5e5af8c1c0144dd844daa` |
| `sec_bhavdata_full_09122026.csv` | `raw/real/eod/nse/sec_bhavdata_full_09122026.csv` | `7339d2d133e167f1d22bad0e8a69477055d31767ab25540325c90438f0011a4a` |
