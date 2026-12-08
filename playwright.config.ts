import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  reporter: 'list',
  use: { baseURL: 'http://localhost:4173', locale: 'ja-JP', timezoneId: 'Asia/Tokyo' },
  webServer: { command: 'npm run build && npm run preview', port: 4173, reuseExistingServer: !process.env.CI },
  projects: [
    { name: 'phone', use: { viewport: { width: 375, height: 800 } } },
    { name: 'desktop', use: { viewport: { width: 1200, height: 900 } } },
  ],
})
