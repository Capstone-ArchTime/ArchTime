import { expect, test } from '@playwright/test';
import { seed, signIn } from './helpers';

// L1 (1): a newcomer opens "Where to start" on a learning path given to them and reads the reading order.
test('a newcomer opens "Where to start" and sees the reading order from the code', async ({ page }) => {
  const { projectId, pathId } = seed();
  await signIn(page, 'newcomer');
  await page.goto(`/learning/${projectId}/${pathId}`);
  await expect(page.getByText('Orders API basics').first()).toBeVisible();

  await page.getByText(/^Where to start in this workspace/).click();

  const order = page.getByRole('region', { name: 'Reading order' });
  await expect(order).toBeVisible();
  await expect(page.getByText('Computed from the code and its Git history, not by an AI', { exact: false })).toBeVisible();
  // src/db is used by src/core, which is used by src/api: read them in that order (folders, as no map is confirmed).
  const items = order.getByRole('listitem');
  await expect(items).toHaveCount(3);
  for (const [i, folder] of ['src/db', 'src/core', 'src/api'].entries()) await expect(items.nth(i)).toContainText(folder);
  // Only the first is a foundation: it is said to use no other component, and what the next ones build on is named.
  await expect(items.filter({ hasText: 'Uses nothing else' })).toHaveCount(1);
  await expect(items.nth(0)).toContainText('Uses nothing else');
  await expect(items.nth(1)).toContainText('Builds on: src/db');
  // The seeded workspace has no clone on the server, so a notice explains why how often the code changes is missing.
  await expect(page.getByRole('alert').filter({ hasText: 'How often the code changes is not shown yet' })).toContainText(/no longer has (its|this workspace's) clone/);
});
