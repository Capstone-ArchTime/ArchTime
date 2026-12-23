import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * The architecture map on trial, with its build flag ON (VITE_HYBRID_START=on): the same servers and accounts as
 * playwright.config.ts, and a second workspace whose source the server analyses itself (BE/scripts/seed-e2e-map.ts).
 * The usual tests keep running with the flag off, as production is built.
 *
 *   cd e2e && npx playwright test -c playwright.map.config.ts
 */
const [be, fe] = Array.isArray(base.webServer) ? base.webServer : [];

export default defineConfig({
  ...base,
  testDir: './map',
  webServer: [
    { ...be, command: be.command.replace('&&', '&& npx tsx scripts/seed-e2e-map.ts &&') },
    { ...fe, env: { ...fe.env, VITE_HYBRID_START: 'on' } },
  ],
});
