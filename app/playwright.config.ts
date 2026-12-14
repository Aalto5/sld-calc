import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end and parity tests. They run against the Vite dev server, which serves the new
 * app at /site/next/ and the legacy site at /site/ on the same origin.
 *
 *   E2E_PORT=3100 npx playwright test [files]     (default port 3100)
 *   E2E_TARGET=prod ...                           build + assemble + Pages emulator instead
 *
 * Each port gets its own Vite cache and output folder, so several runs can go side by side.
 * Tests use the installed Google Chrome (channel "chrome"); no browser download is needed.
 */
const port = Number(process.env.E2E_PORT ?? 3100)
const prod = process.env.E2E_TARGET === 'prod'

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: `test-results/${port}`,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    channel: 'chrome',
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    trace: 'retain-on-failure',
    // Legacy registers sw.js (scope /site/) since V5. Its fetch of navigations would bypass
    // page.route, which tests use to serve stub pages under /site/.
    serviceWorkers: 'block',
  },
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }],
  webServer: {
    command: prod
      ? `node scripts/build.mjs && node scripts/assemble-pages.mjs && node scripts/serve.mjs --port ${port}`
      : `npx vite dev --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/site/`,
    env: { NEXUS_VITE_CACHE_DIR: `node_modules/.vite-e2e-${port}` },
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
})
