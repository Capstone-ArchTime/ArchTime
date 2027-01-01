import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests (H1): a real back end on its own MongoDB database and the Vite front end, driven by Chromium.
 * The back end's start command first runs BE/scripts/seed-e2e.ts, which EMPTIES the database (its name must end in
 * "_e2e") and writes two accounts, a workspace with a snapshot and a component diagram, and one learning path.
 * No AI provider is configured, so nothing paid can be called.
 *
 *   cd e2e && npm ci && npx playwright install chromium && npm test
 *   (or, with Microsoft Edge already installed: PW_CHANNEL=msedge npm test)
 */
const BE_PORT = Number(process.env.E2E_BE_PORT ?? 4100);
const FE_PORT = Number(process.env.E2E_FE_PORT ?? 5174);
const MONGODB_URI = process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/archtime_e2e';
// Two of the configurations can run at once with their own ports, database, build and seed.
const FE_DIST = process.env.E2E_FE_DIST ?? path.join(import.meta.dirname, '.fe-dist');
export const SEED_FILE = process.env.E2E_SEED_FILE ?? path.join(import.meta.dirname, '.seed.json');
/** Where the back end sends its e-mail: a mailbox the tests open on this computer (tests/mailbox.ts), never a real server. */
export const SMTP_PORT = Number(process.env.E2E_SMTP_PORT ?? 2526);
/** GitHub's stand-in for the sign-in tests, on this computer (tests/fake-github.ts); the server never talks to the real one. */
export const GITHUB_PORT = Number(process.env.E2E_GITHUB_PORT ?? 2626);

// Set to empty so BE/.env (read by dotenv, which never overrides a variable already set) cannot switch on an AI provider
// or a payment gateway during the tests.
const NO_AI = Object.fromEntries(
  ['LLM_PROVIDER', 'LLM_MODEL', 'LLM_API_KEY', 'LLM_BASE_URL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'GEMINI_API_KEY', 'GEMINI_BASE_URL',
    'MOMO_PARTNER_CODE', 'MOMO_ACCESS_KEY', 'MOMO_SECRET_KEY', 'VNPAY_TMN_CODE', 'VNPAY_HASH_SECRET',
    'PAYOS_CLIENT_ID', 'PAYOS_API_KEY', 'PAYOS_CHECKSUM_KEY']
    .map(name => [name, '']),
);

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1, // the specs share one seeded database
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${FE_PORT}`,
    locale: 'en-US',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) } }],
  webServer: [
    {
      name: 'BE',
      cwd: path.join(import.meta.dirname, '../BE'),
      command: 'npx tsx scripts/seed-e2e.ts && npx tsx src/server.ts',
      url: `http://localhost:${BE_PORT}/api/health`,
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: 'pipe',
      env: {
        ...NO_AI,
        NODE_ENV: 'test',
        PORT: String(BE_PORT),
        MONGODB_URI,
        CORS_ORIGIN: `http://localhost:${FE_PORT}`,
        JWT_SECRET: 'e2e-only-secret',
        SMTP_HOST: '127.0.0.1', SMTP_PORT: String(SMTP_PORT),
        SMTP_USER: 'e2e', SMTP_PASS: 'e2e', SMTP_FROM: 'e2e@archtime.e2e',
        GITHUB_CLIENT_ID: 'e2e', GITHUB_CLIENT_SECRET: 'e2e', GITHUB_CALLBACK_URL: `http://localhost:${BE_PORT}/api/auth/github/callback`,
        GITHUB_WEB_URL: `http://127.0.0.1:${GITHUB_PORT}`, GITHUB_API_URL: `http://127.0.0.1:${GITHUB_PORT}`,
        ARCHTIME_ALLOW_LOCAL_REPOS: 'true', // conformance-git.spec.ts mines repositories it makes in a temporary folder
        WATCH_INTERVAL_MINUTES: '0',
        BILLING_RECONCILE_MINUTES: '0',
        E2E_SEED_OUT: SEED_FILE,
      },
    },
    {
      name: 'FE',
      cwd: path.join(import.meta.dirname, '../FE'),
      // A production build served by vite preview: the dev server re-optimises its dependencies on a cold start and reloads mid-test.
      command: `npx vite build --outDir "${FE_DIST}" --emptyOutDir && npx vite preview --outDir "${FE_DIST}" --port ${FE_PORT} --strictPort`,
      url: `http://localhost:${FE_PORT}`,
      timeout: 240_000,
      reuseExistingServer: false,
      // NODE_ENV is set: inherited as anything else, Vite bundles React's development build and the page fails to start.
      env: { NODE_ENV: 'production', VITE_API_URL: `http://localhost:${BE_PORT}/api`, BROWSER: 'none' },
    },
  ],
});
