import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /phase5-perf\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 800 } },
    },
    {
      // The 4x CPU-throttled frame-rate sample runs after the rest of the suite, on its own,
      // so parallel workers on the same machine cannot steal its frames or create long tasks.
      name: 'perf',
      testMatch: /phase5-perf\.spec\.ts/,
      dependencies: ['chromium'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 360, height: 800 } },
    },
  ],
  webServer: {
    // Call Vite directly: npm 10 on Windows does not forward the flags reliably. --bypass-lock
    // lets the test server run on its own port while a developer's dev server is also open.
    command: `npx vite --host 127.0.0.1 --port ${PORT} --strictPort --bypass-lock`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      VITE_API_BASE_URL: 'http://localhost:8000',
      VITE_TTS_PROVIDER: 'dev',
      VITE_USE_MOCKS: 'true',
    },
  },
});
