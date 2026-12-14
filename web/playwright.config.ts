import { defineConfig, devices } from '@playwright/test';

// runs against the real stack: vite dev (proxy to :8000) or nginx in docker
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  reporter: [['list'], ['junit', { outputFile: '../reports/playwright-junit.xml' }]],
  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:5173',
    trace: 'off',
    viewport: { width: 1440, height: 900 },
  },
  projects: [
    { name: 'chromium', testIgnore: /mobile\.spec\.ts/, use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    // stays on chromium, webkit not installed
    {
      name: 'mobile',
      // site and auth pages: axe and overflow at phone width too
      testMatch: /(mobile|site|auth)\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
    },
  ],
});
