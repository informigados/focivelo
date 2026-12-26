import { defineConfig, type BrowserName } from '@playwright/test';

export default defineConfig({
  testDir: './tests/web',
  outputDir: './output/playwright-web',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:4174',
    browserName: (process.env.FOCIVELO_BROWSER_NAME ?? 'chromium') as BrowserName,
    channel: process.env.FOCIVELO_BROWSER_CHANNEL,
  },
  webServer: {
    command: 'npm run web:preview',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: false,
  },
});
