import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env')) process.loadEnvFile('.env');

// Two projects: pure domain/unit tests (no I/O, run anywhere) and integration tests
// against the MySQL test database from DATABASE_URL_TEST, rebuilt from the committed
// migrations before each run (server/test/integration/globalSetup.ts).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: [
            'server/src/**/*.test.ts',
            'shared/src/**/*.test.ts',
            'web/src/lib/**/*.test.ts',
          ],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          include: ['server/test/integration/**/*.test.ts'],
          environment: 'node',
          globalSetup: ['server/test/integration/globalSetup.ts'],
          // One MySQL database: files run one at a time.
          fileParallelism: false,
          env: {
            DATABASE_URL: process.env.DATABASE_URL_TEST ?? '',
            TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
            LOG_LEVEL: 'silent',
          },
        },
      },
    ],
  },
});
