import { expect, test } from '@playwright/test';
import { seed, signIn } from './helpers';

// L1 (2): a mentor drafts a learning path from the code (no AI), edits a step and saves the path; it survives a reload.
test('a mentor drafts a path from the code, edits it and saves it', async ({ page }) => {
  const { projectId } = seed();
  await signIn(page, 'mentor');
  await page.goto(`/learning/manage/${projectId}/new`);

  await page.locator('#path-title').fill('Orders API from the code');
  await page.getByRole('button', { name: 'Draft from the code' }).click();
  await expect(page.getByText(/\d+ steps drafted from snapshot v1\.0\.0/).first()).toBeVisible();

  const firstTitle = page.getByLabel('Title of step 1');
  await expect(firstTitle).not.toHaveValue('');
  const notes = page.getByLabel('Notes for step 1');
  const edited = 'E2E: read src/db/orderRepo.ts first, then ask the mentor about billing.';
  await notes.fill(edited);
  await firstTitle.fill('Start with how orders are saved');
  const steps = await page.getByRole('region', { name: /^Step \d+$/ }).count();
  expect(steps).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Create path' }).click();
  await expect(page.getByText('Learning path created.').first()).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/learning/manage/${projectId}/[0-9a-f]{24}$`));

  await page.reload();
  await expect(page.locator('#path-title')).toHaveValue('Orders API from the code');
  await expect(page.getByLabel('Title of step 1')).toHaveValue('Start with how orders are saved');
  await expect(page.getByLabel('Notes for step 1')).toHaveValue(edited);
  await expect(page.getByRole('region', { name: /^Step \d+$/ })).toHaveCount(steps);
});
