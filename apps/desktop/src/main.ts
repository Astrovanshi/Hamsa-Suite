/**
 * HAMSA-Suite — Electron Main Process Entrypoint
 * Hosts the local Node.js backend services (`@hamsa/database`, `@hamsa/domain`, `@hamsa/security`),
 * enforces strict renderer sandboxing (`contextIsolation: true`, `nodeIntegration: false`),
 * and supports `--verify-poc` for silent automated clean-environment verification.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { IPC_CHANNELS } from '@hamsa/shared';
import { createHamsaBackendServices } from '@hamsa/backend';

// Guard against EPIPE on stdout/stderr when parent shell closes pipe on Windows GUI subsystem
process.stdout?.on?.('error', () => {
  // Ignore broken pipe on stdout
});
process.stderr?.on?.('error', () => {
  // Ignore broken pipe on stderr
});

const isVerifyPocMode =
  process.argv.includes('--verify-poc') || process.env['HAMSA_VERIFY_POC'] === '1';

if (isVerifyPocMode) {
  // Prevent any modal error dialog box from appearing during automated verification
  dialog.showErrorBox = (title: string, content: string): void => {
    const outFile = process.env['HAMSA_POC_OUT_FILE'];
    if (outFile) {
      try {
        fs.writeFileSync(
          outFile,
          JSON.stringify({ status: 'ERROR', error: `${title}: ${content}` }, null, 2),
          'utf-8',
        );
      } catch {
        // Ignore write error
      }
    }
  };

  // Use an isolated writable userData directory and disable GPU cache in headless PoC verification
  const pocUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsa-electron-userdata-'));
  app.setPath('userData', pocUserData);
  app.disableHardwareAcceleration();
}

function resolveSqlRootDir(): string {
  const packagedSql = path.join(process.resourcesPath, 'sql');
  if (fs.existsSync(packagedSql)) {
    return packagedSql;
  }
  const monorepoSql = path.resolve(__dirname, '../../../sql');
  if (fs.existsSync(monorepoSql)) {
    return monorepoSql;
  }
  return path.resolve(process.cwd(), 'sql');
}

function resolveFrontendIndexHtml(): string {
  const bundledFrontend = path.join(__dirname, '../frontend-dist/index.html');
  if (fs.existsSync(bundledFrontend)) {
    return bundledFrontend;
  }
  return path.resolve(__dirname, '../../frontend/dist/index.html');
}

const services = createHamsaBackendServices({
  sqlRootDir: resolveSqlRootDir(),
});

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.SYSTEM_INFO, () => {
    return services.getSystemInfo({
      contextIsolationEnabled: true,
      nodeIntegrationEnabled: false,
    });
  });

  ipcMain.handle(IPC_CHANNELS.DB_VERIFY_POC, async () => {
    return services.verifyDatabasePoc();
  });

  ipcMain.handle(
    IPC_CHANNELS.SECURITY_LICENSE_STATUS,
    (_event, payload?: { key?: string; email?: string }) => {
      return services.getLicenseStatus(payload?.key, payload?.email);
    },
  );
}

async function createMainWindow(): Promise<BrowserWindow> {
  const preloadPath = path.join(__dirname, 'preload.cjs');
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    show: !isVerifyPocMode,
    backgroundColor: '#0b0f17',
    title: 'HAMSA-Suite — Institutional Equity & Supply-Demand Terminal',
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: false,
      webSecurity: true,
    },
  });

  const indexHtmlPath = resolveFrontendIndexHtml();
  await win.loadFile(indexHtmlPath);

  if (isVerifyPocMode) {
    const startMs = Date.now();
    const timeoutMs = 20000;
    while (Date.now() - startMs < timeoutMs) {
      const report = (await win.webContents.executeJavaScript(
        'window.__HAMSA_POC_REPORT__ || null',
      )) as {
        status: 'READY' | 'ERROR';
        rendererHasNodeRequire: boolean;
        rendererHasNodeProcess: boolean;
        systemInfo: unknown;
        dbVerification: unknown;
        licenseStatus: unknown;
        error?: string;
      } | null;

      if (report && (report.status === 'READY' || report.status === 'ERROR')) {
        const outJson = JSON.stringify(report, null, 2);
        const outFile = process.env['HAMSA_POC_OUT_FILE'];
        if (outFile) {
          fs.writeFileSync(outFile, outJson, 'utf-8');
        }
        process.exitCode = report.status === 'READY' ? 0 : 1;
        win.destroy();
        app.quit();
        return win;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }

    const outFile = process.env['HAMSA_POC_OUT_FILE'];
    if (outFile) {
      fs.writeFileSync(
        outFile,
        JSON.stringify({ status: 'ERROR', error: 'Timed out waiting for PoC report' }, null, 2),
        'utf-8',
      );
    }
    process.exitCode = 2;
    win.destroy();
    app.quit();
    return win;
  }

  return win;
}

app.whenReady().then(async () => {
  registerIpcHandlers();
  await createMainWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
