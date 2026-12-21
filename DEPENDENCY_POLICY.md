# HAMSA-Suite Dependency & Supply-Chain Governance Policy

## 1. Core Principles

1. **Zero Python Runtime Dependency:** No package, build script, or runtime module in `HAMSA-Suite` may invoke or depend on Python in production. Native Node.js modules must use ABI-stable Node-API (`N-API`) prebuilds or Node.js built-in modules (`node:sqlite`, `node:crypto`).
2. **Reuse Before Building, Minimal Surface Area:** Every external dependency must justify its inclusion against Node.js 22/24 standard library capabilities.
3. **Strict Architectural Layering:**
   - `@hamsa/shared`: Zero runtime dependencies other than `zod`.
   - `@hamsa/domain`: Pure domain models and exact arithmetic (`decimal.js`, `@hamsa/shared`). **Must never depend on React, Electron, Fastify, or database drivers.**
   - `@hamsa/analytics`: Analytical engines and SQL query builders (`decimal.js`, `@hamsa/domain`, `@hamsa/database`, `@hamsa/shared`). **Must never depend on React, Electron, or HTTP frameworks.**
   - `@hamsa/security`: Hardware UUID fingerprinting, `scrypt` + `BLAKE2b-512` + `HMAC-SHA3-512` licensing using native `node:crypto`.
   - `@hamsa/database`: DuckDB (`@duckdb/node-api`) and SQLite (`node:sqlite` / `better-sqlite3`) repositories and Unit-of-Work manager.
   - `@hamsa/ingestion`: Content-addressed SHA-256 raw archiver, CSV/Parquet/XBRL parsers (`fast-xml-parser`, `csv-parse`).
   - `@hamsa/backend`: `Fastify` + `zod` HTTP server and service facade.
   - `@hamsa/frontend`: `React 18` + `Vite` + `Tailwind CSS` + `lightweight-charts`.
   - `@hamsa/desktop`: `Electron` main/preload process (`contextIsolation: true`, `nodeIntegration: false`) + `electron-builder`.

## 2. Approved Dependency Matrix

| Package | Category | Layer | Justification |
| :--- | :--- | :--- | :--- |
| `@duckdb/node-api` | Analytical DB | `@hamsa/database` | Official DuckDB Node-API driver with prebuilt Windows/macOS N-API binaries (no `node-gyp` / Python required). |
| `node:sqlite` (Built-in) | Review Ledger DB | `@hamsa/database` | Built directly into Node.js >=22.5 and Electron >=33 (Node 22+); zero external C++ compilation or ABI mismatch risk. |
| `decimal.js` | Exact Arithmetic | `@hamsa/domain`, `@hamsa/analytics` | Arbitrary-precision base-10 arithmetic replacing Python `decimal.Decimal` without IEEE-754 floating-point drift. |
| `zod` | Validation / Contracts | `@hamsa/shared`, `@hamsa/backend` | Runtime schema validation and static TypeScript type inference for API contracts and 12-factor config. |
| `fastify` + `@fastify/cors` | HTTP Server | `@hamsa/backend` | High-throughput, low-overhead HTTP server replacing Python `ThreadingHTTPServer`. |
| `fast-xml-parser` | XBRL / XML | `@hamsa/ingestion` | Pure TypeScript/JS XML parser for NSE Ind-AS XBRL financial filings (`src/hamsa/ingestion/nse_xbrl.py` replacement). |
| `csv-parse` | CSV Ingestion | `@hamsa/ingestion` | RFC-4180 compliant streaming CSV parser for NSE/BSE Bhavcopy and Security Master files. |
| `electron` + `electron-builder` | Desktop Shell | `@hamsa/desktop` | Native desktop application runtime and Windows/macOS installer packager. |
| `react`, `react-dom`, `lightweight-charts`, `lucide-react` | UI | `@hamsa/frontend` | Institutional terminal UI and multi-pane AOV/RRG charting. |
| `vitest`, `fast-check` | Testing & Parity | Root / `tests/` | Unit, integration, property-based (`fast-check`), and Python-oracle parity testing. |

## 3. Admission Gate for New Dependencies

Before adding any new dependency to `package.json`:
1. Verify maintenance status, license compatibility (MIT / Apache-2.0 / BSD / ISC), and TypeScript type definitions.
2. Confirm it introduces no `node-gyp` Python build requirement on Windows.
3. Verify it respects the package dependency graph (`docs/architecture/DEPENDENCY_GRAPH.md`).
4. Record the decision in `docs/decisions/`.
