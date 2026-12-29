import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'e2e',
  timeout: 90000,
  use: { baseURL: 'http://localhost:4173/', locale: 'fr-BE', timezoneId: 'Europe/Brussels' },
  webServer: { command: 'npm run preview', url: 'http://localhost:4173/', reuseExistingServer: true },
  projects: [
    { name: 'ordinateur', use: { ...devices['Desktop Chrome'] } },
    { name: 'iphone', use: { ...devices['iPhone 13'] } }, // moteur WebKit, comme Safari
  ],
});
