import { defineConfig } from 'vitest/config';

/**
 * API tests run against a dedicated MySQL database (TEST_DATABASE_URL) that is reset by the
 * global setup. Files run sequentially because they share that database.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/globalSetup.ts'],
    fileParallelism: false,
    hookTimeout: 120_000,
    testTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
      CLIENT_ORIGIN: 'http://localhost:5173',
      AUTH_RATE_LIMIT_MAX: '10000',
      LOG_LEVEL: 'silent',
    },
  },
});
