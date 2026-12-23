import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../tests/helpers';

// The workspace of BE/scripts/seed-e2e-map.ts has three moments, A, B and C. From B to C only the inside of the API
// changes: the receipt's documents arrive. Going between the drawing, the list by file and the map must keep the two
// moments, the level and the change looked at.
const WORKSPACE = 'e2e0000000000000000003a1', API = 'api-api', COMPARE = `/p/${WORKSPACE}/compare`;
type Moment = { id: string; hash: string };

const compare = (page: Page) => page.locator('[data-compare-pilot="ready"]');
const level = (page: Page, id: string) => page.locator(`[data-level="${id}"][aria-pressed="true"]`);
const pair = (page: Page, a: Moment, b: Moment) => page.locator(`[data-frame="${a.hash}..${b.hash}"]`);
const picked = (page: Page, label: string) => page.locator('.ant-select').filter({ has: page.getByLabel(label, { exact: true }) }).first();
const at = (view: string, base: Moment, target: Moment, more = '') => `${COMPARE}?view=${view}&base=${base.id}&target=${target.id}${more}`;

async function moments(page: Page): Promise<Moment[]> {
  await signIn(page, 'newcomer');
  const answer = page.waitForResponse(r => /\/snapshots\?summary=1/.test(r.url()) && r.ok());
  await page.goto(`${COMPARE}?view=c4`);
  const list: { id: string; hash: string; date: string }[] = (await (await answer).json()).data.snapshots;
  expect(list).toHaveLength(3);
  return list.sort((x, y) => x.date.localeCompare(y.date));
}
async function byFile(page: Page, a: Moment, b: Moment) {
  await expect(page.locator('[data-usual-compare]')).toBeVisible();
  await expect(picked(page, 'Base revision')).toContainText(a.hash);
  await expect(picked(page, 'Target revision')).toContainText(b.hash);
}

test('by file and back keep the two moments, the level and the change', async ({ page }) => {
  const [, b, c] = await moments(page), asked: string[] = [];
  page.on('request', r => { const u = new URL(r.url()); if (u.pathname.endsWith('/snapshots/compare')) asked.push(`${u.searchParams.get('baseId')}..${u.searchParams.get('targetId')}`); });
  await page.goto(at('c4', b, c, `&container=${API}`));
  await expect(compare(page)).toBeVisible({ timeout: 30_000 });
  await expect(pair(page, b, c)).toHaveCount(1);
  await page.locator('[data-tell]').click();
  const change = await page.locator('[data-change]').first().getAttribute('data-change');
  expect(change).toBeTruthy();

  await page.locator('[data-files]').click();
  await byFile(page, b, c);
  await expect.poll(() => [...new Set(asked)]).toEqual([`${b.id}..${c.id}`]);
  await page.reload();
  await byFile(page, b, c);

  const same = async () => {
    await expect(pair(page, b, c)).toHaveCount(1, { timeout: 30_000 });
    await expect(level(page, API)).toBeVisible();
    await expect(page.locator('[data-change]').first()).toHaveAttribute('data-change', change!);
  };
  await page.goBack();
  await same();
  await page.goForward();
  await byFile(page, b, c);
  await page.locator('[data-usual-compare] a').click();
  await same();
});

test('one moment twice is said, and never becomes another pair', async ({ page }) => {
  const [, b, c] = await moments(page);
  await page.goto(at('c4', b, c, `&container=${API}`));
  await expect(pair(page, b, c)).toHaveCount(1, { timeout: 30_000 });
  await page.goto(at('c4', c, c, `&container=${API}`));
  await expect(page.locator('[data-same]')).toBeVisible();
  await expect(page.locator('[data-frame], [data-change], [data-level]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-same]')).toBeVisible();
  await page.goBack();
  await expect(pair(page, b, c)).toHaveCount(1, { timeout: 30_000 });
  await page.goForward();
  await expect(page.locator('[data-same]')).toBeVisible();

  // Only the later moment named: the one before it, as links have always meant.
  await page.goto(`${COMPARE}?view=c4&target=${c.id}`);
  await expect(pair(page, b, c)).toHaveCount(1, { timeout: 30_000 });
});

test('from the map, Compare opens at the level that was on the map', async ({ page }) => {
  const [, b, c] = await moments(page);
  const open = async (view: string, shown: string) => {
    await page.goto(`/workspace/${WORKSPACE}?c4=${view}#project=${WORKSPACE}&snapshot=${c.id}`);
    await expect(page.locator('[data-map-pilot]')).toHaveAttribute('data-map-pilot', shown, { timeout: 30_000 });
    const link = page.locator('[data-time] [data-compare]');
    if (!(await link.count())) await page.locator('[data-time-toggle]').first().click();
    await link.click();
    await expect(pair(page, b, c)).toHaveCount(1, { timeout: 30_000 });
  };
  await open('containers', 'c2');
  await expect(level(page, 'whole')).toBeVisible();
  await expect(page.locator('[data-tell]')).toHaveCount(0); // nothing changed between the applications
  await page.locator(`[data-level="${API}"]`).click(); // looking inside is the reader's own step
  await expect(level(page, API)).toBeVisible();
  await expect(page.locator('[data-tell]')).toBeVisible();

  await open(`components&container=${API}`, 'c3');
  await expect(level(page, API)).toBeVisible();
  await expect(page.locator('[data-tell]')).toBeVisible();
});

// Start, the menus and the organization page open a workspace by its path alone, with nothing after a "#". The map then
// kept drawing the newest moment while the strip named the one asked for, and Compare opened on the newest pair.
test('opened by a plain link, the map goes to the moment asked for, and Compare opens on it', async ({ page }) => {
  const [a, b, c] = await moments(page);
  for (const [view, shown, chosen] of [['containers', 'c2', 'whole'], [`components&container=${API}`, 'c3', API]]) {
    await page.goto('about:blank');
    await page.goto(`/workspace/${WORKSPACE}?c4=${view}`);
    const map = page.locator('[data-map-pilot]'), compareLink = page.locator('[data-time] [data-compare]');
    await expect(map).toHaveAttribute('data-map-pilot', shown, { timeout: 30_000 });
    await expect(page.locator('[data-moment]')).toHaveAttribute('data-moment', c.hash.slice(0, 7), { timeout: 30_000 });
    await page.getByRole('button', { name: /^(Commit trước|Mốc trước|Previous commit|Moment before)$/ }).first().click();
    await expect(page.locator('[data-moment]')).toHaveAttribute('data-moment', b.hash.slice(0, 7));
    // At once, before the drawing has followed: the link is about the moment that is named.
    if (await compareLink.count()) expect(new URL((await compareLink.getAttribute('href'))!, page.url()).searchParams.get('target')).toBe(b.id);
    await expect(map).toHaveAttribute('data-snapshot', b.id, { timeout: 30_000 });
    if (!(await compareLink.count())) await page.locator('[data-time-toggle]').first().click();
    await compareLink.click();
    await expect(pair(page, a, b)).toHaveCount(1, { timeout: 30_000 });
    await expect(level(page, chosen)).toBeVisible();
  }
});
