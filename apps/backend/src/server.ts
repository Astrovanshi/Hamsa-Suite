/**
 * HAMSA-Suite — Backend Service Facade & Fastify + Zod Server
 */

import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import { z } from 'zod';
import {
  DataNotFoundError,
  ValidationError,
  type DatabasePocVerificationResult,
  type HardwareLicenseStatus,
  type SystemRuntimeInfo,
} from '@hamsa/shared';
import { verifyDisposableDatabasesPoc } from '@hamsa/database';
import { issueOrVerifyHardwareLicense } from '@hamsa/security';

export interface HamsaBackendServiceOptions {
  readonly sqlRootDir?: string;
}

export interface HamsaBackendServices {
  getSystemInfo(overrides?: Partial<SystemRuntimeInfo>): SystemRuntimeInfo;
  verifyDatabasePoc(): Promise<DatabasePocVerificationResult>;
  getLicenseStatus(key?: string, email?: string): HardwareLicenseStatus;
}

export function createHamsaBackendServices(
  options: HamsaBackendServiceOptions = {},
): HamsaBackendServices {
  return {
    getSystemInfo(overrides?: Partial<SystemRuntimeInfo>): SystemRuntimeInfo {
      return {
        appName: 'HAMSA-Suite',
        appVersion: '0.1.0',
        nodeVersion: process.versions.node,
        electronVersion: process.versions['electron'] ?? null,
        chromeVersion: process.versions['chrome'] ?? null,
        platform: process.platform,
        arch: process.arch,
        contextIsolationEnabled: true,
        nodeIntegrationEnabled: false,
        pythonFreeRuntime: true,
        timestampIso: new Date().toISOString(),
        ...overrides,
      };
    },
    async verifyDatabasePoc(): Promise<DatabasePocVerificationResult> {
      return verifyDisposableDatabasesPoc(options.sqlRootDir);
    },
    getLicenseStatus(key?: string, email?: string): HardwareLicenseStatus {
      return issueOrVerifyHardwareLicense(key, email);
    },
  };
}

const LicenseQuerySchema = z.object({
  key: z.string().min(3).optional(),
  email: z.string().email().optional(),
});

export async function buildFastifyServer(
  options: HamsaBackendServiceOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const services = createHamsaBackendServices(options);

  await app.register(cors, {
    origin: true,
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ValidationError) {
      return reply.status(400).send({ error: error.message, code: error.code });
    }
    if (error instanceof DataNotFoundError) {
      return reply.status(404).send({ error: error.message, code: error.code });
    }
    const msg = error instanceof Error ? error.message : String(error);
    return reply.status(500).send({ error: msg, code: 'INTERNAL_SERVER_ERROR' });
  });

  app.get('/health', async () => {
    const info = services.getSystemInfo();
    return {
      status: 'healthy',
      server: 'HAMSA-Suite Analytical Fastify Server',
      runtime: `Node.js ${info.nodeVersion}`,
      pythonFreeRuntime: info.pythonFreeRuntime,
      pitCutoffHour: '15:30 Asia/Kolkata',
      timestampIso: info.timestampIso,
    };
  });

  app.get('/api/poc/verify', async () => {
    return services.verifyDatabasePoc();
  });

  app.get('/api/license/status', async (request) => {
    const parsed = LicenseQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      throw new ValidationError(`Invalid license query parameters: ${parsed.error.message}`);
    }
    return services.getLicenseStatus(parsed.data.key, parsed.data.email);
  });

  return app;
}
