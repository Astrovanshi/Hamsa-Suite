/**
 * HAMSA-Suite — Electron Secure Preload Script
 * Enforces `contextIsolation: true` and `nodeIntegration: false`.
 * Exposes ONLY whitelisted application methods via `contextBridge` — never raw filesystem, shell, or arbitrary SQL.
 */

import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type DatabasePocVerificationResult,
  type HamsaDesktopBridge,
  type HardwareLicenseStatus,
  type SystemRuntimeInfo,
} from '@hamsa/shared';

const desktopBridge: HamsaDesktopBridge = Object.freeze({
  getSystemInfo(): Promise<SystemRuntimeInfo> {
    return ipcRenderer.invoke(IPC_CHANNELS.SYSTEM_INFO) as Promise<SystemRuntimeInfo>;
  },
  verifyDatabasePoc(): Promise<DatabasePocVerificationResult> {
    return ipcRenderer.invoke(
      IPC_CHANNELS.DB_VERIFY_POC,
    ) as Promise<DatabasePocVerificationResult>;
  },
  getLicenseStatus(key?: string, email?: string): Promise<HardwareLicenseStatus> {
    return ipcRenderer.invoke(IPC_CHANNELS.SECURITY_LICENSE_STATUS, {
      key,
      email,
    }) as Promise<HardwareLicenseStatus>;
  },
});

contextBridge.exposeInMainWorld('hamsaDesktop', desktopBridge);
