/**
 * HAMSA-Suite — Windows Standalone Desktop Packager (`release/win-unpacked/Hamsa-Suite.exe`)
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const desktopDir = path.join(rootDir, 'apps', 'desktop');
const releaseDir = path.join(rootDir, 'release', 'win-unpacked');

const electronDistDir = path.join(rootDir, 'node_modules', 'electron', 'dist');
if (!fs.existsSync(path.join(electronDistDir, 'electron.exe'))) {
  throw new Error(`Electron distribution not found at ${electronDistDir}`);
}

console.log('1. Preparing clean output directory:', releaseDir);
fs.rmSync(releaseDir, { recursive: true, force: true });
fs.mkdirSync(releaseDir, { recursive: true });

console.log('2. Copying Electron Windows x64 runtime binaries...');
fs.cpSync(electronDistDir, releaseDir, { recursive: true });

// Remove default_app.asar so Electron boots `resources/app` directly
const defaultAppAsar = path.join(releaseDir, 'resources', 'default_app.asar');
if (fs.existsSync(defaultAppAsar)) {
  fs.rmSync(defaultAppAsar, { force: true });
}

// Rename electron.exe -> Hamsa-Suite.exe
const srcExe = path.join(releaseDir, 'electron.exe');
const destExe = path.join(releaseDir, 'Hamsa-Suite.exe');
fs.renameSync(srcExe, destExe);

// 3. Populate resources/app
const appResourceDir = path.join(releaseDir, 'resources', 'app');
fs.mkdirSync(appResourceDir, { recursive: true });

fs.writeFileSync(
  path.join(appResourceDir, 'package.json'),
  JSON.stringify(
    {
      name: 'hamsa-suite-desktop',
      productName: 'Hamsa-Suite',
      version: '0.1.0',
      private: true,
      main: './dist/main.cjs',
    },
    null,
    2,
  ),
  'utf-8',
);

fs.cpSync(path.join(desktopDir, 'dist'), path.join(appResourceDir, 'dist'), {
  recursive: true,
});
fs.cpSync(path.join(desktopDir, 'frontend-dist'), path.join(appResourceDir, 'frontend-dist'), {
  recursive: true,
});

// 4. Copy canonical SQL schemas and migrations into resources/sql
fs.cpSync(path.join(rootDir, 'sql'), path.join(releaseDir, 'resources', 'sql'), {
  recursive: true,
});

// 5. Dereference and copy active @duckdb/* packages (node-api, node-bindings, node-bindings-win32-x64)
console.log('3. Packaging native @duckdb/node-api and @duckdb/node-bindings-win32-x64 N-API binaries...');
const targetNodeModulesDir = path.join(appResourceDir, 'node_modules');
const targetDuckdbScopeDir = path.join(targetNodeModulesDir, '@duckdb');
fs.mkdirSync(targetDuckdbScopeDir, { recursive: true });

const pnpmVirtualStore = path.join(rootDir, 'node_modules', '.pnpm');
const duckdbStoreEntries = fs
  .readdirSync(pnpmVirtualStore)
  .filter((e) => e.startsWith('@duckdb+'))
  .sort()
  .reverse();

for (const storeEntry of duckdbStoreEntries) {
  const storeNodeModules = path.join(pnpmVirtualStore, storeEntry, 'node_modules');
  const duckdbScopeInStore = path.join(storeNodeModules, '@duckdb');
  if (fs.existsSync(duckdbScopeInStore)) {
    for (const pkgName of fs.readdirSync(duckdbScopeInStore)) {
      const destPkgDir = path.join(targetDuckdbScopeDir, pkgName);
      if (!fs.existsSync(destPkgDir)) {
        const realPkgSrc = fs.realpathSync(path.join(duckdbScopeInStore, pkgName));
        fs.cpSync(realPkgSrc, destPkgDir, { recursive: true, dereference: true });
      }
    }
  }
  const detectLibcSrc = path.join(storeNodeModules, 'detect-libc');
  const detectLibcDest = path.join(targetNodeModulesDir, 'detect-libc');
  if (fs.existsSync(detectLibcSrc) && !fs.existsSync(detectLibcDest)) {
    fs.cpSync(fs.realpathSync(detectLibcSrc), detectLibcDest, {
      recursive: true,
      dereference: true,
    });
  }
}

console.log(
  '   Packaged @duckdb modules:',
  fs.readdirSync(targetDuckdbScopeDir).join(', '),
);
console.log(`4. Packaged Windows executable ready at: ${destExe}`);
