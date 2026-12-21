import { builtinModules } from 'node:module';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const allNodeBuiltins = [
  ...builtinModules,
  ...builtinModules.map((m) => (m.startsWith('node:') ? m : `node:${m}`)),
  'node:sqlite',
  'sqlite',
];

export default defineConfig({
  resolve: {
    alias: {
      '@hamsa/shared': path.resolve(__dirname, 'packages/shared/src/index.ts'),
      '@hamsa/domain': path.resolve(__dirname, 'packages/domain/src/index.ts'),
      '@hamsa/database': path.resolve(__dirname, 'packages/database/src/index.ts'),
      '@hamsa/analytics': path.resolve(__dirname, 'packages/analytics/src/index.ts'),
      '@hamsa/ingestion': path.resolve(__dirname, 'packages/ingestion/src/index.ts'),
      '@hamsa/security': path.resolve(__dirname, 'packages/security/src/index.ts'),
      '@hamsa/backend': path.resolve(__dirname, 'apps/backend/src/index.ts'),
    },
  },
  ssr: {
    external: [...allNodeBuiltins, '@duckdb/node-api'],
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    globals: false,
    testTimeout: 30000,
    server: {
      deps: {
        external: [/^node:/, '@duckdb/node-api'],
      },
    },
  },
});
