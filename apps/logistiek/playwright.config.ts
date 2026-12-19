import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * E2E-scenario's van de uitleendienst: een postlid dat aanvraagt en een lid van
 * Logistiek dat behandelt, door de echte schermen. Zie `e2e/README.md`.
 *
 * Draait tegen een lopende dev-server (`npm run dev -w @vtk/logistiek`, poort
 * 3100) met `LOGISTIEK_TEST_LOGIN=open` en een lokale databank. De specs maken
 * hun eigen inventaris aan en ruimen die op (`e2e/support/data.ts`).
 *
 * Er zijn hier geen Playwright-browsers geïnstalleerd; Chrome wel. Zet
 * `E2E_BROWSER_CHANNEL=` (leeg) om de meegeleverde Chromium te gebruiken.
 */
try {
  process.loadEnvFile(path.resolve(__dirname, '../../.env'));
} catch {
  // Geen .env: dan moet DATABASE_URL al in de omgeving staan.
}

const channel = process.env.E2E_BROWSER_CHANNEL ?? 'chrome';

export default defineConfig({
  testDir: './e2e',
  // De scenario's delen één databank en bouwen op elkaar (aanvraag, dan
  // goedkeuren): één worker, in volgorde.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  globalSetup: './e2e/support/global-setup.ts',
  globalTeardown: './e2e/support/global-teardown.ts',
  reporter: [['list']],
  use: {
    baseURL: process.env.LOGISTIEK_E2E_BASE_URL ?? 'http://localhost:3100',
    trace: 'retain-on-failure',
    locale: 'nl-BE',
    timezoneId: 'Europe/Brussels',
    ...(channel ? { channel } : {}),
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, ...(channel ? { channel } : {}) } },
  ],
});
