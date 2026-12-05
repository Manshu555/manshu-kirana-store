// Browser checks for the storefront. Uses the dev servers (API :5000 with the
// in-memory seeded DB, Vite :5173); reuses them if already running.
import { defineConfig, devices } from '@playwright/test';

/** Test-only admin for the in-memory dev database (e2e/phase6.admin.spec.js). Not a real account. */
export const E2E_ADMIN = { email: 'e2e-admin@example.test', password: 'E2e-admin-test-2026' };

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.results',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {
      command: 'npm run dev -w server',
      url: 'http://localhost:5000/api/v1/health',
      reuseExistingServer: true,
      timeout: 120_000,
      // Phase 6: a local test admin in the throwaway in-memory database (server ignores these with a real
      // MONGODB_URI and refuses them in production). A server you started yourself needs the same values.
      env: { DEV_ADMIN_EMAIL: E2E_ADMIN.email, DEV_ADMIN_PASSWORD: E2E_ADMIN.password },
    },
    { command: 'npm run dev -w client', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 120_000 },
  ],
});
