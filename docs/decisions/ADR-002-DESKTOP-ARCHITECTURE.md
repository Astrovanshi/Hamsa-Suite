# ADR-002: Desktop Application Architecture (Electron, Context Isolation & Local-First Service Boundary)

- **Status:** Accepted
- **Date:** 2026-12-21
- **Project:** HAMSA-Suite (`C:\Hamsa-Suite`)

---

## 1. Context & Problem Statement

HAMSA-Suite must ship as a standalone, Python-free native desktop application on Windows (`.exe` / NSIS installer and unpacked portable bundle, with macOS `.dmg` support) while running locally on a user's machine without requiring an external cloud backend.

At the same time:
1. The desktop application must host a Node.js runtime capable of loading `@duckdb/node-api` (native N-API binding) and `node:sqlite` (`DatabaseSync`) directly inside the desktop process.
2. Security best practices require strict separation between the UI renderer and the operating system (`contextIsolation: true`, `nodeIntegration: false`).
3. Domain, analytical, and repository layers must remain decoupled from Electron so that a future cloud-hosted backend (as envisioned in `C:\Hamsa-Radar\docs\commercial-desktop-and-product-blueprint.md`) can be deployed using `apps/backend` without rewriting a single line of `@hamsa/domain` or `@hamsa/analytics`.

---

## 2. Evaluated Options

### Option A: Electron (`apps/desktop`) â€” *Selected*
- Embeds Chromium (for the React 18 + Lightweight Charts UI) and Node.js 22+ (for the Main Process backend, `@duckdb/node-api`, `node:sqlite`, and `node:crypto`).
- **Pros:**
  - 100% TypeScript/Node.js toolchain; requires no Rust compiler (`cargo`/`rustc`) or C++ toolchain on developer or CI machines.
  - Native N-API modules (`@duckdb/node-api`) and Node.js built-ins (`node:sqlite`, `node:crypto`) run directly in the Electron Main Process without sidecar process management or local TCP port collisions.
  - Mature packaging via `electron-builder` for Windows (`win-unpacked` / NSIS `.exe`).

### Option B: Tauri v2 + Compiled Node.js Sidecar â€” *Rejected for Phase 0*
- Uses OS WebView2 + Rust shell + separate compiled Node.js Single Executable Application (SEA) sidecar.
- **Cons:**
  - Introduces a second language/toolchain (Rust + Cargo) and requires packaging a separate Node.js binary sidecar alongside native DuckDB `.node` bindings, increasing build complexity and IPC serialization hops (WebView $\rightarrow$ Rust $\rightarrow$ Localhost HTTP/stdio $\rightarrow$ Node.js Sidecar $\rightarrow$ DuckDB).

---

## 3. Decision & Security Architecture

We select **Electron (`Electron 35+`, bundling Node.js 22.14+)** with the following mandatory architectural and security boundaries:

### 3.1 Process & Security Model
1. **Renderer Process (`apps/frontend`):**
   - Runs strictly in an isolated browser context with:
     - `contextIsolation: true`
     - `nodeIntegration: false`
     - `nodeIntegrationInWorker: false`
     - `webSecurity: true`
   - Has **zero direct access** to `node:fs`, `node:child_process`, `node:sqlite`, `@duckdb/node-api`, or arbitrary IPC channels.
2. **Preload Bridge (`apps/desktop/src/preload.ts`):**
   - Exposes a minimal, strongly-typed `window.hamsaDesktop` object via `contextBridge.exposeInMainWorld('hamsaDesktop', ...)`.
   - Every method on `window.hamsaDesktop` maps to a specific, whitelisted application use-case (`getSystemInfo()`, `verifyDatabasePoc()`, `getLicenseStatus()`, and domain query methods) â€” **never** a raw `executeSql(sql)` or `readFile(path)` passthrough.
3. **Main Process (`apps/desktop/src/main.ts`):**
   - Registers `ipcMain.handle(...)` handlers that validate incoming arguments using `@hamsa/shared` `Zod` schemas before invoking `@hamsa/database`, `@hamsa/analytics`, `@hamsa/domain`, or `@hamsa/security` services.
   - Manages database connection lifecycles cleanly on `app.on('before-quit')`.

### 3.2 Transport Abstraction (Local-First Now, Cloud-Ready Later)
- The React frontend communicates through a typed client interface (`HamsaClientAdapter`):
  - Inside Electron, `HamsaClientAdapter` uses `window.hamsaDesktop` (`ipcRenderer.invoke`) or the local Fastify loopback server.
  - In web development mode (`pnpm --filter @hamsa/frontend dev`), it calls the Fastify HTTP server (`apps/backend`).
- Neither `@hamsa/domain`, `@hamsa/analytics`, `@hamsa/database`, `@hamsa/ingestion`, nor `@hamsa/security` imports `electron`.

### 3.3 Native Module Packaging (`asarUnpack`)
- Native shared libraries (`@duckdb/node-api` and `@duckdb/node-bindings-*`) cannot be loaded by the OS dynamic linker (`LoadLibraryExW` on Windows) from inside a virtual `.asar` archive.
- `electron-builder` is configured with `asar: true` and `asarUnpack: ["**/node_modules/@duckdb/**/*"]` so DuckDB's prebuilt N-API `.node` binary is unpacked to `app.asar.unpacked` automatically.
