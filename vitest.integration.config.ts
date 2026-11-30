import { defineConfig } from 'vitest/config';
import { requireSafeTestDatabaseUrl } from './tests/helpers/test-database.mjs';
const databaseUrl = requireSafeTestDatabaseUrl(process.env.TEST_DATABASE_URL);
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/integration/**/*.test.ts'],
    setupFiles: ['tests/setup.mjs'],
    fileParallelism: false,
    sequence: { concurrent: false },
    clearMocks: true,
    restoreMocks: true,
    testTimeout: 10000,
    hookTimeout: 10000,
    env: { NODE_ENV: 'test', DATABASE_URL: databaseUrl },
  },
});
