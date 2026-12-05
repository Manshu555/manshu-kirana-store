// Browser checks for the storefront. Uses the dev servers (API :5000 with the
// in-memory seeded DB, Vite :5173); reuses them if already running.
import { defineConfig, devices } from '@playwright/test';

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
    { command: 'npm run dev -w server', url: 'http://localhost:5000/api/v1/health', reuseExistingServer: true, timeout: 120_000 },
    { command: 'npm run dev -w client', url: 'http://localhost:5173', reuseExistingServer: true, timeout: 120_000 },
  ],
});
