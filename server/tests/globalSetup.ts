import { execSync } from 'node:child_process';

/**
 * Brings the dedicated test database up to the latest schema before the suite runs.
 * `migrate deploy` only applies pending migrations (it never drops data); each test file then
 * clears the rows it needs via `resetDb()` in tests/helpers.ts.
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error('TEST_DATABASE_URL is not set. Copy .env.example to .env (see README → Testing).');
  }
  const dbName = new URL(url).pathname.replace(/^\//, '');
  if (!/test/i.test(dbName)) {
    // Guard against pointing the suite (which deletes rows) at a real database by mistake.
    throw new Error(`Refusing to run against "${dbName}": the test database name must contain "test".`);
  }
  execSync('npx prisma migrate deploy', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: url },
  });
}
