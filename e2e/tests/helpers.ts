import fs from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { SEED_FILE } from '../playwright.config';

// Written by BE/scripts/seed-e2e.ts (same password and e-mails).
export const PASSWORD = 'E2e@12345';
export const USERS = { mentor: 'mentor@archtime.e2e', newcomer: 'newcomer@archtime.e2e' } as const;

export type Seed = { projectId: string; pathId: string; mentorId: string; newcomerId: string };
export const seed = (): Seed => JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));

/** Signs in through the login form, in English. */
export async function signIn(page: Page, user: keyof typeof USERS) {
  await page.addInitScript(() => { if (!localStorage.getItem('archtime.language')) localStorage.setItem('archtime.language', 'en'); });
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(USERS[user]);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
}
