import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    setupFiles: ['tests/unit/setup.ts'],
    fileParallelism: false,
    clearMocks: true,
    restoreMocks: true,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:1/unit_tests_not_connected',
      JWT_ACCESS_SECRET: 'unit-access-secret-at-least-32-characters',
      JWT_REFRESH_SECRET: 'unit-refresh-secret-at-least-32-characters',
    },
  },
});
