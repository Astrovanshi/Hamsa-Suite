import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

function isGitIgnored(relPath: string): boolean {
  try {
    execFileSync('git', ['-C', repoRoot, 'check-ignore', '-q', relPath], {
      stdio: 'ignore',
    });
    return true;
  } catch {
    return false;
  }
}

describe('Repository Hygiene & .gitignore Enforcement', () => {
  it('blocks databases, raw archives, Parquet/XBRL files, secrets, and build artifacts from Git', () => {
    const forbiddenPaths = [
      'hamsa_terminal.duckdb',
      'hamsa_terminal.duckdb.wal',
      'hamsa_terminal_reviews.sqlite3',
      'data/processed/hamsa.duckdb',
      'data/raw/tejhq-sample/nse/year=2026/nse_2026.parquet',
      'data/raw/archive/nse-xbrl/02/filing.xbrl',
      '.env',
      '.env.local',
      'master.key',
      'cert.pem',
      'release/win-unpacked/Hamsa-Suite.exe',
      'apps/desktop/dist/main.cjs',
      'apps/frontend/dist/index.html',
      'node_modules/electron/index.js',
    ];

    for (const p of forbiddenPaths) {
      expect(isGitIgnored(p), `Expected ${p} to be ignored by .gitignore`).toBe(true);
    }
  });

  it('allows source code, SQL schemas/migrations, documentation, .env.example, and synthetic fixtures', () => {
    const allowedPaths = [
      'README.md',
      'DEPENDENCY_POLICY.md',
      '.env.example',
      'package.json',
      'pnpm-workspace.yaml',
      'tsconfig.base.json',
      'sql/schemas/duckdb_schema.sql',
      'sql/schemas/sqlite_schema.sql',
      'sql/migrations/0013_canonical_market_series.sql',
      'packages/domain/src/index.ts',
      'apps/desktop/src/main.ts',
      'docs/architecture/SYSTEM_ARCHITECTURE.md',
      'tests/fixtures/synthetic/eod_nse.csv',
    ];

    for (const p of allowedPaths) {
      expect(isGitIgnored(p), `Expected ${p} NOT to be ignored by .gitignore`).toBe(false);
    }
  });
});
