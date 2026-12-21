# HAMSA-Suite â€” Target System Architecture

**Document Status:** Phase 0 Approved Architectural Specification
**Repository:** `https://github.com/Astrovanshi/Hamsa-Suite.git` (`C:\Hamsa-Suite`)
**Reference System:** `C:\Hamsa-Radar` (Read-Only Oracle)

---

## 1. Executive Summary

HAMSA-Suite is a local-first, TypeScript-native **Institutional Point-in-Time Indian Equity Research & Supply-Demand Forensics Terminal** for the **NSE & BSE Cash Mainboard ordinary equity universe (`INE...` with NSDL security-type `isin[7:9] == '01'`)**.

It eliminates the dual-runtime Python + Node.js split of `HAMSA-Radar` by consolidating the entire platform onto a strictly typed **TypeScript + Node.js + DuckDB + SQLite + React + Electron** stack while preserving 100% of HAMSA's domain invariants, database schemas (`DuckDB Schema v13` with 64 tables + `SQLite` with 8 append-only review tables), and point-in-time mathematical semantics.

---

## 2. High-Level Layered Topology

```
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚                           APPS LAYER (Delivery & Transport)                            â”‚
â”‚                                                                                        â”‚
â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”‚
â”‚  â”‚       apps/desktop (Electron)         â”‚    â”‚      apps/backend (Fastify+Zod)     â”‚  â”‚
â”‚  â”‚  â€¢ Main Process (Node.js 22+)         â”‚    â”‚  â€¢ 35 REST Endpoints (31 GET/4 POST)â”‚  â”‚
â”‚  â”‚  â€¢ Preload Bridge (contextBridge)     â”‚    â”‚  â€¢ Read-Only DuckDB Query Pool      â”‚  â”‚
â”‚  â”‚  â€¢ contextIsolation: true             â”‚    â”‚  â€¢ Request ID & Structured Logging  â”‚  â”‚
â”‚  â”‚  â€¢ nodeIntegration: false             â”‚    â”‚  â€¢ Black-Box Payload Sanitizer      â”‚  â”‚
â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜    â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â”‚
â”‚                 â”‚ Typed IPC / HTTP Client Adapter                â”‚                     â”‚
â”‚                 â–¼                                                â”‚                     â”‚
â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”‚
â”‚  â”‚                     apps/frontend (React 18 + Vite + Tailwind)                   â”‚  â”‚
â”‚  â”‚  â€¢ 10 Institutional Workspaces (RRG, Macro, Unlocks, Screeners, Dossiers, etc.)  â”‚  â”‚
â”‚  â”‚  â€¢ TradingView Lightweight Charts (Multi-Pane 5-Check AOV + 4-Event AVWAP)       â”‚  â”‚
â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                                            â”‚
                                            â–¼
â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
â”‚                        PACKAGES LAYER (Pure Core & Services)                           â”‚
â”‚                                                                                        â”‚
â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”‚
â”‚  â”‚    @hamsa/analytics     â”‚  â”‚    @hamsa/ingestion     â”‚  â”‚    @hamsa/security     â”‚  â”‚
â”‚  â”‚ â€¢ 5 Discovery Engines   â”‚  â”‚ â€¢ SHA-256 Raw Archiver  â”‚  â”‚ â€¢ Hardware UUID Lock   â”‚  â”‚
â”‚  â”‚ â€¢ 4-Level JdK RRG       â”‚  â”‚ â€¢ NSE/BSE Bhavcopy CSV  â”‚  â”‚ â€¢ Scrypt (N=16384,r=8) â”‚  â”‚
â”‚  â”‚ â€¢ 5-Check AOV & AVWAP   â”‚  â”‚ â€¢ Ind-AS XBRL Parser    â”‚  â”‚ â€¢ BLAKE2b-512 Salt     â”‚  â”‚
â”‚  â”‚ â€¢ Master & Setup Scans  â”‚  â”‚ â€¢ TejHQ Parquet Reader  â”‚  â”‚ â€¢ HMAC-SHA3-512 Seal   â”‚  â”‚
â”‚  â”‚ â€¢ Canonical Adj Series  â”‚  â”‚ â€¢ Quarterly SHP Ingest  â”‚  â”‚ â€¢ Formula Redaction    â”‚  â”‚
â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â”‚
â”‚               â”‚                            â”‚                           â”‚               â”‚
â”‚               â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜               â”‚
â”‚                                   â–¼                                                    â”‚
â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”‚
â”‚  â”‚                                @hamsa/database                                   â”‚  â”‚
â”‚  â”‚  â€¢ DuckDB Client (@duckdb/node-api) â€” Schema v1..v13 (64 Tables, Read/Write Seg) â”‚  â”‚
â”‚  â”‚  â€¢ SQLite Client (node:sqlite DatabaseSync) â€” 8 Append-Only Review Tables        â”‚  â”‚
â”‚  â”‚  â€¢ Cross-Database Unit of Work & Migration Checksum Verifier                     â”‚  â”‚
â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â”‚
â”‚                                            â–¼                                           â”‚
â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”‚
â”‚  â”‚                                 @hamsa/domain                                    â”‚  â”‚
â”‚  â”‚  â€¢ Pure Domain Entities, Value Objects & Invariant Predicates                    â”‚  â”‚
â”‚  â”‚  â€¢ Exact Base-10 Arithmetic (decimal.js, precision=38)                           â”‚  â”‚
â”‚  â”‚  â€¢ ISIN Luhn & NSDL '01' Ordinary Equity Gate, 5% Cap-Tier Hysteresis, PIT Rules â”‚  â”‚
â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â”‚
â”‚                                            â–¼                                           â”‚
â”‚  â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”  â”‚
â”‚  â”‚                                 @hamsa/shared                                    â”‚  â”‚
â”‚  â”‚  â€¢ 12-Factor Environment Config (Zod), Domain Error Hierarchy, IPC/API Schemas   â”‚  â”‚
â”‚  â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜  â”‚
â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
```

---

## 3. Core Architectural Invariants

### 3.1 Clean Dependency Direction
- `@hamsa/shared` and `@hamsa/domain` are **pure foundational packages**: they never import React, Electron, Fastify, `@duckdb/node-api`, or `node:sqlite`.
- `@hamsa/analytics` depends only on `@hamsa/shared`, `@hamsa/domain`, `@hamsa/database`, and `decimal.js`.
- Transport mechanisms (Electron IPC in `apps/desktop` and Fastify HTTP routes in `apps/backend`) are thin adapters over `@hamsa/analytics`, `@hamsa/database`, `@hamsa/ingestion`, and `@hamsa/security`.
- Because domain and analytics logic are transport-independent, `HAMSA-Suite` operates 100% locally inside Electron today and can run its `apps/backend` server on a remote cloud host in the future without altering any analytical engine.

### 3.2 Read-Write Database Segregation (Eliminating Windows File-Lock Collisions)
- On Windows, DuckDB acquires an exclusive file handle (`dwShareMode=0`) when opened in `READ_WRITE` mode.
- In `HAMSA-Suite`:
  - All query services (`GET` endpoints and desktop read IPC handlers) open DuckDB strictly with `access_mode: 'READ_ONLY'` and SQLite with `{ readOnly: true }`.
  - Write operations (EOD Bhavcopy ingestion, XBRL ingestion, canonical series rebuilds, and human review appends) execute through scoped `READ_WRITE` Unit-of-Work transactions (`CrossDatabaseUnitOfWork`) that release write handles immediately upon commit.

### 3.3 Electron Desktop Security Boundary
- `nodeIntegration: false` and `contextIsolation: true` are enforced on all `BrowserWindow` instances.
- The renderer (`apps/frontend`) can only invoke explicitly whitelisted, `Zod`-validated IPC methods exposed on `window.hamsaDesktop` by `apps/desktop/src/preload.ts`.
- Unrestricted filesystem access, shell command execution, or raw arbitrary SQL execution from the renderer is prohibited.

### 3.4 Exact Financial Arithmetic & Null Semantics
- All financial observations, unit conversions ($\text{canonical} = \text{raw} \times \text{multiplier} + \text{offset}$ within $10^{-12}$), corporate-action adjustment factors, and discovery-engine thresholds use `decimal.js` (`Decimal` with 38 significant digits).
- **Missing is never zero:** Unobserved metrics, uningested shareholding patterns (`shareholding_pattern_revision`), windows crossing unverified dataset gaps (`UNVERIFIED_NOV10_DEC04_GAP`), 200-DMA windows with `< 200` continuous verified observations, and 52-week high windows with `< 252` continuous verified observations evaluate to `null` (or `EvaluationState.UNPROVEN`), never `0`.
