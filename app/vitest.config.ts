import { defineConfig } from 'vitest/config';

// Two projects: pure domain/unit tests (no I/O, run anywhere) and integration tests
// that need the MySQL test database from DATABASE_URL_TEST.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['server/src/**/*.test.ts', 'shared/src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          include: ['server/test/integration/**/*.test.ts'],
          environment: 'node',
          fileParallelism: false,
        },
      },
    ],
  },
});
