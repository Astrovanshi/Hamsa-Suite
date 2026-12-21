import React, { useEffect, useState } from 'react';
import type {
  DatabasePocVerificationResult,
  HamsaDesktopBridge,
  HardwareLicenseStatus,
  SystemRuntimeInfo,
} from '@hamsa/shared';

declare global {
  interface Window {
    hamsaDesktop?: HamsaDesktopBridge;
    __HAMSA_POC_REPORT__?: {
      status: 'READY' | 'ERROR';
      rendererHasNodeRequire: boolean;
      rendererHasNodeProcess: boolean;
      systemInfo: SystemRuntimeInfo | null;
      dbVerification: DatabasePocVerificationResult | null;
      licenseStatus: HardwareLicenseStatus | null;
      error?: string;
    };
  }
}

export function App(): React.ReactElement {
  const [status, setStatus] = useState<'LOADING' | 'VERIFIED' | 'ERROR'>('LOADING');
  const [systemInfo, setSystemInfo] = useState<SystemRuntimeInfo | null>(null);
  const [dbResult, setDbResult] = useState<DatabasePocVerificationResult | null>(null);
  const [licenseStatus, setLicenseStatus] = useState<HardwareLicenseStatus | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function runVerification(): Promise<void> {
      try {
        const bridge = window.hamsaDesktop;
        if (!bridge) {
          throw new Error('window.hamsaDesktop contextBridge API is not available');
        }
        const [sys, db, lic] = await Promise.all([
          bridge.getSystemInfo(),
          bridge.verifyDatabasePoc(),
          bridge.getLicenseStatus(),
        ]);
        if (!active) return;
        setSystemInfo(sys);
        setDbResult(db);
        setLicenseStatus(lic);
        setStatus('VERIFIED');

        const winAny = window as unknown as Record<string, unknown>;
        window.__HAMSA_POC_REPORT__ = {
          status: 'READY',
          rendererHasNodeRequire: typeof winAny['require'] !== 'undefined',
          rendererHasNodeProcess: typeof winAny['process'] !== 'undefined',
          systemInfo: sys,
          dbVerification: db,
          licenseStatus: lic,
        };
      } catch (err: unknown) {
        if (!active) return;
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMessage(msg);
        setStatus('ERROR');
        const winAny = window as unknown as Record<string, unknown>;
        window.__HAMSA_POC_REPORT__ = {
          status: 'ERROR',
          rendererHasNodeRequire: typeof winAny['require'] !== 'undefined',
          rendererHasNodeProcess: typeof winAny['process'] !== 'undefined',
          systemInfo: null,
          dbVerification: null,
          licenseStatus: null,
          error: msg,
        };
      }
    }
    void runVerification();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main style={{ padding: '24px', maxWidth: '1080px', margin: '0 auto' }}>
      <header
        style={{
          borderBottom: '1px solid #1e293b',
          paddingBottom: '16px',
          marginBottom: '24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: '20px', color: '#f8fafc', letterSpacing: '0.04em' }}>
            HAMSA-SUITE · PHASE 0 DESKTOP &amp; DATABASE PROOF OF CONCEPT
          </h1>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#94a3b8' }}>
            100% TypeScript-Native Runtime · Electron Context Isolation · DuckDB (@duckdb/node-api)
            · SQLite (node:sqlite)
          </p>
        </div>
        <span
          data-testid="poc-status"
          style={{
            padding: '6px 12px',
            borderRadius: '4px',
            fontSize: '12px',
            fontWeight: 700,
            backgroundColor:
              status === 'VERIFIED' ? '#064e3b' : status === 'ERROR' ? '#7f1d1d' : '#1e293b',
            color:
              status === 'VERIFIED' ? '#34d399' : status === 'ERROR' ? '#fca5a5' : '#cbd5e1',
          }}
        >
          {status}
        </span>
      </header>

      {errorMessage && (
        <div
          style={{
            padding: '16px',
            backgroundColor: '#450a0a',
            border: '1px solid #dc2626',
            borderRadius: '6px',
            color: '#fecaca',
            marginBottom: '16px',
          }}
        >
          Error: {errorMessage}
        </div>
      )}

      {systemInfo && dbResult && licenseStatus && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
          <section
            style={{
              backgroundColor: '#111827',
              border: '1px solid #1f2937',
              borderRadius: '6px',
              padding: '16px',
            }}
          >
            <h2 style={{ marginTop: 0, fontSize: '14px', color: '#38bdf8' }}>
              1. Electron &amp; Node.js Runtime Security
            </h2>
            <ul style={{ fontSize: '13px', lineHeight: 1.7, paddingLeft: '18px', margin: 0 }}>
              <li>Node.js Runtime: {systemInfo.nodeVersion}</li>
              <li>Electron Runtime: {systemInfo.electronVersion ?? 'N/A'}</li>
              <li>Context Isolation Enabled: {String(systemInfo.contextIsolationEnabled)}</li>
              <li>Node Integration Disabled: {String(!systemInfo.nodeIntegrationEnabled)}</li>
              <li>Python-Free Execution: {String(systemInfo.pythonFreeRuntime)}</li>
            </ul>
          </section>

          <section
            style={{
              backgroundColor: '#111827',
              border: '1px solid #1f2937',
              borderRadius: '6px',
              padding: '16px',
            }}
          >
            <h2 style={{ marginTop: 0, fontSize: '14px', color: '#34d399' }}>
              2. Disposable DuckDB (@duckdb/node-api) Verification
            </h2>
            <ul style={{ fontSize: '13px', lineHeight: 1.7, paddingLeft: '18px', margin: 0 }}>
              <li>Engine Version: {dbResult.duckdb.version}</li>
              <li>
                Schema Version: v{dbResult.duckdb.schemaVersion} ({dbResult.duckdb.totalTablesCreated}{' '}
                Tables)
              </li>
              <li>
                Sample Mainboard Security: {dbResult.duckdb.sampleSymbol} (
                {dbResult.duckdb.sampleIsin})
              </li>
              <li>DECIMAL(28,4) Close: ₹{dbResult.duckdb.sampleCloseDecimal}</li>
              <li>Real Delivery Value: ₹{dbResult.duckdb.sampleDeliveryValueCr} Cr</li>
              <li>Disposable DB Cleaned Up: {String(dbResult.duckdb.disposableFileCleanedUp)}</li>
            </ul>
          </section>

          <section
            style={{
              backgroundColor: '#111827',
              border: '1px solid #1f2937',
              borderRadius: '6px',
              padding: '16px',
            }}
          >
            <h2 style={{ marginTop: 0, fontSize: '14px', color: '#a78bfa' }}>
              3. Disposable SQLite (node:sqlite) Verification
            </h2>
            <ul style={{ fontSize: '13px', lineHeight: 1.7, paddingLeft: '18px', margin: 0 }}>
              <li>Driver: {dbResult.sqlite.driver}</li>
              <li>Review Tables Created: {dbResult.sqlite.totalTablesCreated}</li>
              <li>
                Append-Only Trigger Verified: {String(dbResult.sqlite.appendOnlyTriggerVerified)}
              </li>
              <li>
                Filter Review Status: {dbResult.sqlite.sampleReviewStatus} (
                {dbResult.sqlite.filterReviewsCount} row)
              </li>
              <li>Disposable DB Cleaned Up: {String(dbResult.sqlite.disposableFileCleanedUp)}</li>
            </ul>
          </section>

          <section
            style={{
              backgroundColor: '#111827',
              border: '1px solid #1f2937',
              borderRadius: '6px',
              padding: '16px',
            }}
          >
            <h2 style={{ marginTop: 0, fontSize: '14px', color: '#fbbf24' }}>
              4. Cryptographic Hardware Seal (node:crypto)
            </h2>
            <ul style={{ fontSize: '13px', lineHeight: 1.7, paddingLeft: '18px', margin: 0 }}>
              <li>Hardware Machine ID: {licenseStatus.hardwareMachineId}</li>
              <li>Suite: {licenseStatus.cryptographicSuite}</li>
              <li>Watermark: {licenseStatus.watermarkTag}</li>
              <li>License Valid: {String(licenseStatus.isValid)}</li>
            </ul>
          </section>
        </div>
      )}
    </main>
  );
}
