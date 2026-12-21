# HAMSA-Suite

**Institutional Point-in-Time Indian Equity Research & Supply-Demand Forensics Terminal (`NSE + BSE Cash Mainboard Only`)**

HAMSA-Suite is the independent, 100% TypeScript-native desktop and analytical successor to `HAMSA-Radar`, built on **Electron + React 18 + Node.js + TypeScript + Fastify + Zod + DuckDB (`@duckdb/node-api`) + SQLite (`node:sqlite`) + `decimal.js`** with **zero Python runtime dependency**.

---

## 1. Non-Negotiable Domain Invariants

1. **Strict Mainboard Ordinary Equity Universe (`NSE + BSE Cash Mainboard Only`):**
   - Admits only officially classified NSE (`EQ`/`BE`) and BSE (`A`/`B`/`T`) mainboard ordinary equity shares (`INE...` with ISO-6166 Luhn checksum and NSDL security-type code `isin[7:9] == '01'`).
   - Fail-closed exclusion of SME/Emerge (`SM`/`ST`/`M`/`MT`), ETFs/Mutual Funds (`INF...`), REITs/InvITs, DVR (`*DVR`), and Rights Entitlements (`*-RE`).
2. **Point-in-Time Integrity (`15:30 IST` EOD Cutoff):**
   - Preserves independent `public_as_of` and `hamsa_known_as_of` semantics, content-addressed SHA-256 raw archives, append-only observation revisions, and competing-leaf `CONFLICTED` detection. Missing is never zero.
3. **Verified Continuity & Exact Horizon Semantics:**
   - Enforces documentary corporate-action verification (`SpclExDt`, `AddtlInf`, dated NSDL ISIN transitions), rolling-window discontinuity allowlists (`validRollingEventStatusSql`), 200-DMA 200-observation continuity, 52W-high 252-observation gates, 20-session delivery lookbacks, and $N$-interval vs $(N+1)$-observation rules (`64 observations = 63 intervals`).
4. **Zero Unsolicited Advice (SEBI Safe-Harbor):**
   - Never outputs `Buy`, `Sell`, `Hold`, `Target Price`, or `Stop-Loss` recommendations.

---

## 2. Monorepo Structure (`C:\Hamsa-Suite`)

```
C:\Hamsa-Suite\
├── apps/
│   ├── desktop/        # @hamsa/desktop   — Electron Main + Preload (contextIsolation: true, nodeIntegration: false)
│   ├── frontend/       # @hamsa/frontend  — React 18 + TypeScript + Vite UI
│   └── backend/        # @hamsa/backend   — Fastify + Zod analytical REST server & service facade
├── packages/
│   ├── shared/         # @hamsa/shared    — 12-Factor Zod config, domain errors, shared IPC/API contracts
│   ├── domain/         # @hamsa/domain    — Pure domain invariants, ISIN/continuity gates, exact Decimal.js math
│   ├── database/       # @hamsa/database  — DuckDB (@duckdb/node-api) & SQLite (node:sqlite) clients + UoW
│   ├── analytics/      # @hamsa/analytics — Analytical SQL builders, 5 Discovery Engines & Trading Forensics
│   ├── ingestion/      # @hamsa/ingestion — Content-addressed SHA-256 raw archiver & EOD/Parquet/XBRL/SHP parsers
│   └── security/       # @hamsa/security  — Hardware UUID binding, Scrypt + BLAKE2b-512 + HMAC-SHA3-512 licensing
├── sql/
│   ├── schemas/        # Canonical duckdb_schema.sql (v1) and sqlite_schema.sql (8 append-only review tables)
│   └── migrations/     # Additive DuckDB migrations 0002 through 0013 (64 total tables)
├── tests/
│   ├── fixtures/       # Deterministic synthetic CSV/JSON test fixtures
│   ├── unit/           # Vitest unit & property-based tests for domain, math, security & archiving
│   ├── integration/    # Vitest integration tests for DuckDB, SQLite, Fastify & Electron PoC
│   └── parity/         # Python-oracle parity test harness
├── docs/
│   ├── architecture/   # SYSTEM_ARCHITECTURE.md, DEPENDENCY_GRAPH.md
│   ├── migration/      # PYTHON_TO_TYPESCRIPT_INVENTORY.md, MIGRATION_ROADMAP.md, DATA_BASELINE_MANIFEST.md, BUSINESS_RULE_TRACEABILITY.md
│   └── decisions/      # ADR-001 through ADR-004
└── scripts/            # TypeScript operational & verification scripts
```

---

## 3. Phase 0 Documentation Index

- **Architecture:**
  - [System Architecture](<C:/Hamsa-Suite/docs/architecture/SYSTEM_ARCHITECTURE.md>)
  - [Source & Target Dependency Graph](<C:/Hamsa-Suite/docs/architecture/DEPENDENCY_GRAPH.md>)
- **Migration & Traceability:**
  - [Python-to-TypeScript Module Inventory](<C:/Hamsa-Suite/docs/migration/PYTHON_TO_TYPESCRIPT_INVENTORY.md>)
  - [Migration Roadmap & Acceptance Gates](<C:/Hamsa-Suite/docs/migration/MIGRATION_ROADMAP.md>)
  - [Canonical Source Data Baseline Manifest](<C:/Hamsa-Suite/docs/migration/DATA_BASELINE_MANIFEST.md>)
  - [Business Rule & Invariant Traceability Matrix](<C:/Hamsa-Suite/docs/migration/BUSINESS_RULE_TRACEABILITY.md>)
- **Architecture Decision Records (ADRs):**
  - [ADR-001: Core Technology Stack Selection](<C:/Hamsa-Suite/docs/decisions/ADR-001-TECHNOLOGY-STACK.md>)
  - [ADR-002: Desktop Application Architecture (Electron & Context Isolation)](<C:/Hamsa-Suite/docs/decisions/ADR-002-DESKTOP-ARCHITECTURE.md>)
  - [ADR-003: Database Drivers, Read-Only Concurrency & Cross-Database UoW](<C:/Hamsa-Suite/docs/decisions/ADR-003-DATABASE-ACCESS.md>)
  - [ADR-004: Python Reference Oracle & Parity Verification Methodology](<C:/Hamsa-Suite/docs/decisions/ADR-004-MIGRATION-AND-PARITY.md>)
- **Governance:**
  - [Dependency & Supply-Chain Policy](<C:/Hamsa-Suite/DEPENDENCY_POLICY.md>)

---

## 4. Development & Verification Commands

```bash
# Typecheck all packages and applications
pnpm typecheck

# Run Vitest unit and integration test suites
pnpm test

# Build all packages, frontend, backend, and desktop main/preload bundles
pnpm build

# Package Windows Electron application (release/win-unpacked/Hamsa-Suite.exe)
pnpm package:win
```
