import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

/**
 * LP-74: the store screenshots, not a test. Same servers and phone as the screen tests, run by
 * hand when the screens change: build first, then
 *   E2E_MONGODB_URI=… npx playwright test -c e2e/store/playwright.config.ts --trace off
 * then `node e2e/store/compose.mjs` turns the raw phone screens into the store images.
 */
export default defineConfig({
  ...base,
  testDir: '.',
  outputDir: '../results-store',
  timeout: 180_000,
  retries: 0,
  globalSetup: '../global-setup.ts',
  use: { ...base.use, deviceScaleFactor: 3 },
  webServer: (base.webServer as object[]).map((server) => ({ ...(server as object), cwd: (server as { cwd: string }).cwd.replace(/^\.\./, '../..') })),
});
