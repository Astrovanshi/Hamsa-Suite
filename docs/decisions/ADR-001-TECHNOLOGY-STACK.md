# ADR-001: Core Technology Stack Selection (TypeScript, Fastify, Zod, Decimal.js, Vitest)

- **Status:** Accepted
- **Date:** 2026-12-21
- **Project:** HAMSA-Suite (`C:\Hamsa-Suite`)
- **Supersedes:** Legacy Python 3.11 + Streamlit + `http.server.ThreadingHTTPServer` stack in `C:\Hamsa-Radar`

---

## 1. Context & Problem Statement

HAMSA-Radar was prototyped using Python 3.11 (`src/hamsa/`, 90 source files, 24,800+ LOC), a dual UI layer (legacy Streamlit views in `src/hamsa/ui/` alongside a React 18 + Vite TypeScript frontend in `frontend/src/`), and a standard-library `ThreadingHTTPServer` (`src/hamsa/server/app.py`, 1,534 LOC).

The source audit of `C:\Hamsa-Radar` identified several structural limitations:
1. **Dual-Runtime Packaging Friction:** Distributing a commercial desktop application (`Windows .exe/.msi`, `macOS .dmg`) that requires a pinned Python 3.11 virtual environment (`.venv`) alongside a Node.js/React frontend introduces brittle environment bootstrap failures, antivirus false positives on unpacked Python interpreters, and `node-gyp` build dependencies.
2. **Duplicated UI & Contract Drift:** Maintaining both Streamlit (`src/hamsa/ui/*.py`, 1,535 LOC) and React (`frontend/src/*.tsx`, 15,232 active LOC) created split engineering effort, while `src/hamsa/server/app.py` manually parsed query parameters (`_parse_int_param`, `_parse_float_param`, `_parse_enum_param`) without shared compile-time or runtime schemas.
3. **Numerical Precision Requirements:** HAMSA's domain logic (`src/hamsa/screening/engines.py`, `src/hamsa/storage/duckdb_repository.py`, `src/hamsa/ingestion/quality.py`) relies on exact base-10 arithmetic (`decimal.Decimal`) with unit-conversion tolerance $|\text{canonical} - (\text{raw} \times \text{multiplier} + \text{offset})| \le 10^{-12}$ and DuckDB `DECIMAL(38,16)` / `DECIMAL(38,12)` / `DECIMAL(28,10)` columns. Standard JavaScript IEEE-754 `number` (`double`) arithmetic cannot represent arbitrary base-10 decimals without precision drift.

---

## 2. Decision

We adopt a **100% TypeScript-native stack** across all layers of `HAMSA-Suite`:

### 2.1 Language & Compiler Configuration
- **TypeScript 5.7+ (`strict: true`)** across all packages (`packages/*`) and applications (`apps/*`).
- Enforced compiler flags in `tsconfig.base.json`:
  - `"strict": true`
  - `"noImplicitAny": true`
  - `"strictNullChecks": true`
  - `"noUncheckedIndexedAccess": true`
  - `"useUnknownInCatchVariables": true`
  - `"noImplicitReturns": true`
  - `"noFallthroughCasesInSwitch": true`
- Plain un-typed JavaScript files are prohibited in `src/` and `tests/`.

### 2.2 Backend & Transport Layer: `Fastify` + `Zod`
- **`Fastify` (v5.x)** replaces Python's `http.server.ThreadingHTTPServer`.
  - Provides asynchronous, non-blocking request routing, structured lifecycle hooks (`onRequest`, `preValidation`, `onError`, `onClose`), and native JSON schema serialization.
  - Decoupled from the service layer: `apps/backend` exposes both a direct TypeScript service facade (invokable in-process by Electron's Main Process via `ipcMain.handle`) and a Fastify HTTP server (for browser development, CLI diagnostics, and future cloud-blackbox deployment).
- **`Zod` (v3.24+)** is the single source of truth for:
  - 12-factor environment configuration (`@hamsa/shared/config`).
  - HTTP query/path/body validation for all 35 HAMSA REST endpoints (`31 GET`, `4 POST`).
  - Electron IPC payload validation across `contextBridge`.

### 2.3 Exact Financial & Decimal Arithmetic: `decimal.js`
- **`decimal.js` (v10.4+)** replaces Python's `decimal.Decimal`.
- Configured in `@hamsa/domain` with `precision: 38` (matching DuckDB's maximum `DECIMAL(38,16)` / `DECIMAL(38,12)` width) and explicit rounding modes (`Decimal.ROUND_HALF_EVEN` for Python `Decimal` parity; `Decimal.ROUND_HALF_UP` where display rounding is specified).
- IEEE-754 `number` arithmetic is restricted to display-only coordinates after exact decimal/SQL aggregation or where explicitly matched against reference float series in parity tests.

### 2.4 Ingestion & Parsing Libraries
- **XML / Ind-AS XBRL Parsing:** `fast-xml-parser` replaces Python's `xml.etree.ElementTree` (`src/hamsa/ingestion/nse_xbrl.py`), written in pure TypeScript/JavaScript with zero native C++ bindings.
- **CSV Parsing:** `csv-parse` (and DuckDB native `read_csv_auto()`) replaces Python's `csv.DictReader`.
- **Cryptography & Licensing:** Node.js built-in `node:crypto` (`scryptSync`, `createHash('blake2b512')`, `createHmac('sha3-512')`, `createHash('sha256')`) replaces Python's `hashlib` and `hmac` with zero external dependencies.

### 2.5 Testing Framework: `Vitest` + `fast-check`
- **`Vitest` (v3.x)** replaces `pytest` / `unittest`, providing native TypeScript execution, workspace project isolation, and deterministic fixture testing.
- **`fast-check`** provides property-based testing for mathematical invariants (ISIN Luhn checksums, 5% rank hysteresis boundaries, backward cumulative corporate-action adjustment factors, and 63-interval vs 64-observation horizon classification).

---

## 3. Consequences

- **Positive:**
  - Single language, type system, and package manager (`pnpm`) across domain, analytics, ingestion, database, backend, frontend, and desktop shell.
  - Zero Python runtime or `.venv` requirement in the built product.
  - Shared `Zod` contracts eliminate frontend-backend serialization drift.
- **Tradeoffs & Mitigations:**
  - JavaScript lacks operator overloading for `Decimal`; arithmetic expressions in `@hamsa/domain` and `@hamsa/analytics` must use explicit `.plus()`, `.minus()`, `.times()`, `.dividedBy()` methods rather than `+`, `-`, `*`, `/`.
  - Every migrated module must pass Python-oracle parity tests (`ADR-004`) before promotion.
