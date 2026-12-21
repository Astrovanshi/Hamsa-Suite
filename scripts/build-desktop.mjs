/**
 * Build script for `apps/desktop`:
 * 1. Bundles `apps/desktop/src/main.ts` -> `apps/desktop/dist/main.cjs` (with early headless guard banner)
 * 2. Bundles `apps/desktop/src/preload.ts` -> `apps/desktop/dist/preload.cjs`
 * 3. Copies `apps/frontend/dist` -> `apps/desktop/frontend-dist`
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const desktopDir = path.join(rootDir, 'apps', 'desktop');
const distDir = path.join(desktopDir, 'dist');
const frontendDistSrc = path.join(rootDir, 'apps', 'frontend', 'dist');
const frontendDistDest = path.join(desktopDir, 'frontend-dist');

fs.mkdirSync(distDir, { recursive: true });

const headlessGuardBanner = `
const __electron = require('electron');
if (process.argv.includes('--verify-poc') || process.env.HAMSA_VERIFY_POC === '1') {
  if (__electron && __electron.dialog) {
    __electron.dialog.showErrorBox = (title, content) => {
      const fsMod = require('node:fs');
      const out = process.env.HAMSA_POC_OUT_FILE;
      if (out) {
        try { fsMod.writeFileSync(out, JSON.stringify({ status: 'ERROR', error: title + ': ' + content }, null, 2)); } catch {}
      }
      process.exit(1);
    };
  }
  process.on('uncaughtException', (err) => {
    const fsMod = require('node:fs');
    const out = process.env.HAMSA_POC_OUT_FILE;
    if (out) {
      try { fsMod.writeFileSync(out, JSON.stringify({ status: 'ERROR', error: String(err && err.stack || err) }, null, 2)); } catch {}
    }
    process.exit(1);
  });
}
`.trim();

await esbuild.build({
  entryPoints: [path.join(desktopDir, 'src', 'main.ts')],
  outfile: path.join(distDir, 'main.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron', '@duckdb/node-api', '@duckdb/*'],
  banner: {
    js: headlessGuardBanner,
  },
  sourcemap: false,
});

await esbuild.build({
  entryPoints: [path.join(desktopDir, 'src', 'preload.ts')],
  outfile: path.join(distDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  sourcemap: false,
});

if (fs.existsSync(frontendDistSrc)) {
  fs.rmSync(frontendDistDest, { recursive: true, force: true });
  fs.cpSync(frontendDistSrc, frontendDistDest, { recursive: true });
}

console.log('Desktop bundles (main.cjs, preload.cjs) and frontend-dist prepared successfully.');
