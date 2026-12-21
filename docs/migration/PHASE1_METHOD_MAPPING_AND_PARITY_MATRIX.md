# HAMSA-Suite — Phase 1 Python-to-TypeScript Method Mapping & Parity Matrix

**Document Status:** Phase 1 Verified Deliverable
**Date:** 2026-12-22
**Reference Oracle:** `C:\Hamsa-Radar`
**Target Implementation:** `C:\Hamsa-Suite` (`@hamsa/domain`, `@hamsa/database`, `@hamsa/shared`)

---

## 1. Complete Method-by-Method Coverage & Parity Matrix

Every method in the Phase 1 scope (`DuckDBRepository`, `as_reported_snapshot`, `DossierReviewRepository`, `DatabaseManager`, `CrossDatabaseUnitOfWork`, and the Point-in-Time / Lifecycle / Financial / Filter domain modules) has been ported and verified against the Python reference implementation.

### 1.1 `DuckDBRepository` (`src/hamsa/storage/duckdb_repository.py` $\rightarrow$ `@hamsa/database`)

| Python Reference (`src/hamsa/storage/duckdb_repository.py`) | TypeScript Implementation (`packages/database/src/`) | Verification Test(s) | Parity Status |
| :--- | :--- | :--- | :--- |
| `DuckDBRepository.__init__` & `_initialize` (`:61-248`) | `DuckDBRepository.create` & `initialize` (`duckdb-repository.ts:99-247`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository._apply_or_verify_migration` (`:250-297`) | `DuckDBRepository.applyOrVerifyMigration` (`duckdb-repository.ts:249-310`) | `phase1-duckdb-repository.test.ts` (`v1->v13`, `v2->v13`, `v3->v13`, checksum mismatch, rollback) | **PASS** |
| `DuckDBRepository._transaction` (`:299-322`) | `DuckDBRepository.transaction` & `rawTransaction` (`duckdb-repository.ts:312-352`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.eod_reconciliation_stream_id` (`:53-60`) | `DuckDBRepository.eodReconciliationStreamId` (`duckdb-repository.ts:90-96`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_financial_observation` (`:333-490`) | `DuckDBRepository.appendFinancialObservation` (`duckdb-repo-writes-core.ts:92-331`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.register_local_source_document` (`:492-496`) & `register_local_exchange_source` (`source_registry.py:26-144`) | `DuckDBRepository.registerLocalSourceDocument` & `registerLocalExchangeSource` (`source-registry.ts:75-248`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.append_security_identity_candidate` (`:517-625`) | `DuckDBRepository.appendSecurityIdentityCandidate` (`duckdb-repo-writes-core.ts:333-489`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_security_identifier_review` (`:627-772`) | `DuckDBRepository.appendSecurityIdentifierReview` (`duckdb-repo-writes-core.ts:491-658`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_exchange_listing_revision` (`:774-826`) | `DuckDBRepository.appendExchangeListingRevision` (`duckdb-repo-writes-core.ts:660-780`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_eod_price_observation` (`:856-974`) | `DuckDBRepository.appendEodPriceObservation` (`duckdb-repo-writes-core.ts:782-980`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.eod_observations_as_of` (`:976-1062`) | `DuckDBRepository.eodObservationsAsOf` (`duckdb-repo-pit.ts:118-246`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.financial_observations_as_of` (`:1064-1152`) | `DuckDBRepository.financialObservationsAsOf` (`duckdb-repo-pit.ts:248-396`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.delivery_observations_as_of` (`:1154-1234`) | `DuckDBRepository.deliveryObservationsAsOf` (`duckdb-repo-pit.ts:398-524`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.corporate_action_events_as_of` (`:1236-1320`) | `DuckDBRepository.corporateActionEventsAsOf` (`duckdb-repo-pit.ts:526-647`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_listing_classification_snapshot` (`:1362-1479`) | `DuckDBRepository.appendListingClassificationSnapshot` (`duckdb-repo-writes-reviews.ts:44-239`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_listing_classification_review_revision` (`:1498-1575`) | `DuckDBRepository.appendListingClassificationReviewRevision` (`duckdb-repo-writes-reviews.ts:241-395`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_exchange_listing_revision_review` (`:1591-1657`) | `DuckDBRepository.appendExchangeListingRevisionReview` (`duckdb-repo-writes-reviews.ts:397-504`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_eod_observation_reconciliation` (`:1659-1804`) | `DuckDBRepository.appendEodObservationReconciliation` (`duckdb-repo-writes-reviews.ts:563-764`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository._source_available` (`:1825-1860`) | `DuckDBRepository.sourceAvailable` (`duckdb-repo-pit.ts:25-77`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.derive_universe_disposition` (`:1862-2026`) | `DuckDBRepository.deriveUniverseDisposition` (`duckdb-repo-pit.ts:653-899`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.source_documents_for_review` (`:2028-2057`) | `DuckDBRepository.sourceDocumentsForReview` (`duckdb-repository.ts:538-578`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.security_admission_candidates` (`:2059-2072`) | `DuckDBRepository.securityAdmissionCandidates` (`duckdb-repository.ts:580-605`) | `phase1-python-oracle-parity.test.ts` (verified against production `hamsa_terminal.duckdb`) | **PASS** |
| `DuckDBRepository.security_identity_revisions` (`:2074-2096`) | `DuckDBRepository.securityIdentityRevisions` (`duckdb-repository.ts:607-650`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.exchange_listing_revisions` (`:2098-2116`) | `DuckDBRepository.exchangeListingRevisions` (`duckdb-repository.ts:652-695`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.classification_snapshots` (`:2118-2144`) | `DuckDBRepository.classificationSnapshots` (`duckdb-repository.ts:697-756`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository._source_available_for_checklist` (`:2146-2179`) | `DuckDBRepository.sourceAvailableForChecklist` (`duckdb-repo-pit.ts:79-116`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.security_admission_checklist` (`:2181-2321`) | `DuckDBRepository.securityAdmissionChecklist` (`duckdb-repo-pit.ts:901-1126`) | `phase1-duckdb-repository.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DuckDBRepository.append_unit_conversion_rule` (`:2323-2369`) | `DuckDBRepository.appendUnitConversionRule` (`duckdb-repo-writes-reviews.ts:766-845`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.append_screen_run` (`:2371-2500`) | `DuckDBRepository.appendScreenRun` (`duckdb-repo-writes-reviews.ts:847-1052`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.replace_eligible_universe` (`:2506-2526`) | `DuckDBRepository.replaceEligibleUniverse` (`duckdb-repo-writes-reviews.ts:1054-1082`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.replace_taxonomy_definitions_and_mappings` (`:2528-2569`) | `DuckDBRepository.replaceTaxonomyDefinitionsAndMappings` (`duckdb-repo-writes-reviews.ts:1084-1129`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.replace_structural_unlock_ledger` (`:2571-2589`) | `DuckDBRepository.replaceStructuralUnlockLedger` (`duckdb-repo-writes-reviews.ts:1131-1153`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.replace_shareholding_pattern_revisions` (`:2591-2618`) | `DuckDBRepository.replaceShareholdingPatternRevisions` (`duckdb-repo-writes-reviews.ts:1155-1189`) | `phase1-duckdb-repository.test.ts` | **PASS** |
| `DuckDBRepository.close` (`:2620-2621`) | `DuckDBRepository.close` (`duckdb-repository.ts:819-821`) | `phase1-duckdb-repository.test.ts` | **PASS** |

---

### 1.2 `DossierReviewRepository` (`src/hamsa/dossiers/repository.py` $\rightarrow$ `@hamsa/database`)

| Python Reference (`src/hamsa/dossiers/repository.py`) | TypeScript Implementation (`packages/database/src/dossier-repository.ts`) | Verification Test(s) | Parity Status |
| :--- | :--- | :--- | :--- |
| `DossierReviewRepository.__init__` (`:17-25`) | `new DossierReviewRepository` (`:65-82`) | `phase1-dossier-uow-safety.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DossierReviewRepository.current_reviews` (`:33-44`) | `DossierReviewRepository.currentReviews` (`:96-123`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.history` (`:46-52`) | `DossierReviewRepository.history` (`:125-136`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.append_review` (`:54-102`) | `DossierReviewRepository.appendReview` (`:138-235`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.evidence_for` (`:104-108`) | `DossierReviewRepository.evidenceFor` (`:237-242`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.append_watchlist_event` (`:124-144`) | `DossierReviewRepository.appendWatchlistEvent` (`:263-301`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.append_company_research_note` (`:146-189`) | `DossierReviewRepository.appendCompanyResearchNote` (`:303-392`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.watchlist` (`:191-196`) | `DossierReviewRepository.watchlist` (`:394-401`) | `phase1-dossier-uow-safety.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DossierReviewRepository.latest_company_note` & `latest_company_research_note` (`:198-203`) | `DossierReviewRepository.latestCompanyNote` & `latestCompanyResearchNote` (`:403-414`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.research_note_evidence` & `company_research_note_evidence` (`:205-212`) | `DossierReviewRepository.researchNoteEvidence` & `companyResearchNoteEvidence` (`:416-425`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.append_business_classification_review` (`:214-268`) | `DossierReviewRepository.appendBusinessClassificationReview` (`:427-524`) | `phase1-dossier-uow-safety.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DossierReviewRepository.business_class_as_of` (`:270-288`) | `DossierReviewRepository.businessClassAsOf` (`:526-581`) | `phase1-dossier-uow-safety.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DossierReviewRepository.append_engine_evidence_review` (`:299-394`) | `DossierReviewRepository.appendEngineEvidenceReview` (`:583-699`) | `phase1-dossier-uow-safety.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `DossierReviewRepository.current_engine_evidence_reviews` (`:396-406`) | `DossierReviewRepository.currentEngineEvidenceReviews` (`:701-711`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.engine_evidence_as_of` (`:408-460`) | `DossierReviewRepository.engineEvidenceAsOf` (`:713-795`) | `phase1-dossier-uow-safety.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `app_setting` table access (`sql/sqlite_schema.sql:4-8`) | `DossierReviewRepository.getAppSetting` & `setAppSetting` (`:797-814`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `DossierReviewRepository.close` (`:462-463`) | `DossierReviewRepository.close` (`:816-818`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |

---

### 1.3 `DatabaseManager`, `CrossDatabaseUnitOfWork` & Point-in-Time Domain Layer

| Python Reference | TypeScript Implementation | Verification Test(s) | Parity Status |
| :--- | :--- | :--- | :--- |
| `DatabaseManager` (`src/hamsa/db/connection.py:31-153`) | `DatabaseManager` (`packages/database/src/connection-manager.ts:15-120`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `CrossDatabaseUnitOfWork` (`src/hamsa/db/unit_of_work.py:21-76`) | `CrossDatabaseUnitOfWork` (`packages/database/src/unit-of-work.ts:17-95`) | `phase1-dossier-uow-safety.test.ts` (cross-DB failure injection & reverse compensation) | **PASS** |
| `eod_cutoff_for_session` (`src/hamsa/storage/as_reported.py:16-22`) | `eodCutoffForSession` (`packages/domain/src/calendar.ts:86-91`) | `phase1-pit-and-domain.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `as_reported_snapshot` (`src/hamsa/storage/as_reported.py:24-87`) | `asReportedSnapshot` (`packages/domain/src/as-reported.ts:32-125`) | `phase1-pit-and-domain.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `first_eligible_session` (`src/hamsa/domain/trading_calendar.py:34-47`) | `firstEligibleSession` (`packages/domain/src/calendar.ts:116-135`) | `phase1-pit-and-domain.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `FinancialObservationRevision` (`src/hamsa/domain/financials.py:31-84`) | `FinancialObservationRevision` (`packages/domain/src/financials.ts:57-205`) | `phase1-pit-and-domain.test.ts`, `phase1-python-oracle-parity.test.ts` | **PASS** |
| `quality_for_value`, `apply_staleness`, `convert_unit` (`src/hamsa/ingestion/quality.py:24-61`) | `qualityForValue`, `applyStaleness`, `convertUnit` (`packages/domain/src/financials.ts:217-273`) | `phase1-pit-and-domain.test.ts` | **PASS** |
| `FILTERS`, `FilterKey`, `ReviewStatus`, `EvidenceReference` (`src/hamsa/domain/filters.py:12-73`) | `FILTERS`, `FilterKey`, `ReviewStatus`, `EvidenceReference` (`packages/domain/src/filters.ts:6-109`) | `phase1-dossier-uow-safety.test.ts` | **PASS** |
| `AdjustmentFactorRevision` (`src/hamsa/domain/lifecycle.py:70-110`) | `AdjustmentFactorRevision` (`packages/domain/src/lifecycle.ts:95-159`) | `phase1-pit-and-domain.test.ts` | **PASS** |
| `factors_for_historical_screen`, `factors_for_retrospective_return`, `adjusted_price` (`src/hamsa/screening/corporate_actions.py:11-67`) | `factorsForHistoricalScreen`, `factorsForRetrospectiveReturn`, `adjustedPrice` (`packages/domain/src/lifecycle.ts:165-248`) | `phase1-pit-and-domain.test.ts` | **PASS** |
| `select_price`, `combine_traded_activity` (`src/hamsa/screening/venue.py:35-81`) | `selectPrice`, `combineTradedActivity` (`packages/domain/src/lifecycle.ts:368-438`) | `phase1-pit-and-domain.test.ts` | **PASS** |
| `SourceDocumentRevision`, `is_exact_duplicate` (`src/hamsa/domain/source.py:8-56`) | `SourceDocumentRevision`, `isExactDuplicate` (`packages/domain/src/lifecycle.ts:272-337`) | `phase1-pit-and-domain.test.ts` | **PASS** |
