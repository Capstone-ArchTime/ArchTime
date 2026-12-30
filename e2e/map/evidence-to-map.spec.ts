import { expect, test, type Page } from '@playwright/test';
import { signIn } from '../tests/helpers';

// The workspace of BE/scripts/seed-e2e-map.ts. Two steps of the way are in one part: GetReceiptUseCase.execute calls
// OrderPolicy.findAllowed. Making the PDF is a branch beside the way. The ids come from the route's own place in the code.
const WORKSPACE = 'e2e0000000000000000003a1';
const JOURNEY = `/workspace/${WORKSPACE}?c4=flows&container=api-api&entry=get-8a075a45e2806f1b&journey=%40data#project=${WORKSPACE}`;

const journey = (page: Page) => page.locator('[data-journey-pilot]');
const map = (page: Page) => page.locator('[data-map-pilot]');
const trip = (page: Page) => page.locator('[data-trip]');
const proof = (page: Page) => page.locator('[data-proof]');
/** The line of code given first for the step, or the branch, looked at. */
const line = (page: Page) => page.locator('[data-inspector] [data-point] [data-line]').first();

async function openJourney(page: Page) {
  await signIn(page, 'newcomer');
  await page.goto(JOURNEY);
  await expect(journey(page)).toBeVisible({ timeout: 30_000 });
}
/** Walks to the step whose evidence holds a function, and opens its part on the map from there. */
async function toMapFrom(page: Page, fn: string) {
  const steps = (await journey(page).locator('[data-mark]').count()) - 1;
  for (let i = 0; i < steps; i++) {
    await journey(page).locator(`[data-mark="${i}"]`).click();
    await expect(journey(page)).toHaveAttribute('data-at', String(i));
    await page.locator('[data-proof-open]').first().click();
    const box = proof(page).locator('li').filter({ hasText: fn }).filter({ has: page.locator('[data-evidence-part]') });
    if (await box.locator(`[data-evidence-part$="${fn}"]`).count()) { await box.locator(`[data-evidence-part$="${fn}"]`).click(); await expect(map(page)).toHaveAttribute('data-map-pilot', 'c3'); return i; }
    await page.locator('[data-proof-open]').first().click();
  }
  throw new Error(`No step's evidence holds ${fn}`);
}

test('the evidence of a step opens that step on the map, not the first one of its part, and leads back', async ({ page }) => {
  await openJourney(page);
  const first = await toMapFrom(page, 'GetReceiptUseCase.execute');
  await expect(line(page)).toContainText('GetReceiptUseCase.ts:4');
  const orders = await page.locator('[data-inspector]').getAttribute('data-inspector');
  await page.locator('[data-trip-back]').click();
  await expect(journey(page)).toHaveAttribute('data-at', String(first));

  const second = await toMapFrom(page, 'OrderPolicy.findAllowed');
  await expect(page.locator('[data-inspector]')).toHaveAttribute('data-inspector', orders!); // the same part
  await expect(line(page)).toContainText('OrderPolicy.ts:4');
  await expect(trip(page)).toHaveAttribute('data-trip', String(second));
  await expect(page.locator('[data-says-step]').first()).toHaveText('findAllowed calls findPaid at line 5.');

  await page.reload();
  await expect(trip(page)).toHaveAttribute('data-trip', String(second), { timeout: 30_000 });
  await expect(line(page)).toContainText('OrderPolicy.ts:4');

  // Two levels further on the map: the browser's Back leaves one, "Back to the journey" leaves the map.
  await page.locator('[data-up]').click();
  await expect(map(page)).toHaveAttribute('data-map-pilot', 'c2');
  await page.goBack();
  await expect(map(page)).toHaveAttribute('data-map-pilot', 'c3');
  await page.locator('[data-up]').click();
  await expect(map(page)).toHaveAttribute('data-map-pilot', 'c2');
  await page.locator('[data-trip-back]').click();
  await expect(journey(page)).toHaveAttribute('data-at', String(second));
});

test('the evidence of a branch stays with the branch', async ({ page }) => {
  await openJourney(page);
  const marks = journey(page).locator('[data-mark]');
  const answer = String((await marks.count()) - 1);
  await marks.last().click();
  await page.getByRole('button', { name: /See it in the architecture|See this way in the architecture/ }).click();
  await expect(map(page)).toHaveAttribute('data-map-pilot', 'c2');
  await expect(page.locator('[data-way-of]')).toContainText('ending at MongoDB');
  await page.locator('[data-other-branch]').filter({ hasText: /receipt PDF/i }).click();
  await expect(trip(page)).toHaveAttribute('data-side', '');
  await expect(line(page)).toContainText('receiptPdf.ts:3');
  await expect(page.locator('[data-steps]')).toHaveText('Other branch'); // never a step number
  await page.locator('[data-side-back]').click();
  await expect(trip(page)).not.toHaveAttribute('data-side', '');
  await page.locator('[data-trip-back]').click();
  await expect(journey(page)).toHaveAttribute('data-at', answer);
});

test('parts read from other code are not joined to the journey, and can be asked for again', async ({ page }) => {
  await openJourney(page);
  const parts = /\/containers\/api-api\/components(\?|$)/, other = 'f'.repeat(40);
  await page.route(parts, async route => {
    const response = await route.fetch(), body = await response.json(), view = body.data.data;
    view.provenance.snapshot.hash = other.slice(0, 7);
    if (view.provenance.repository) view.provenance.repository.commit = other;
    await route.fulfill({ response, json: body });
  });
  await journey(page).locator('[data-mark="1"]').click();
  await page.locator('[data-map]').click();
  await expect(map(page).getByText(/came back is not the one asked for/)).toBeVisible();
  await expect(page.locator('[data-steps]')).toHaveCount(0);
  await expect(page.locator('[data-trip-back]')).toBeVisible();
  await page.unroute(parts);
  await page.locator('[data-retry]').click();
  await expect(page.locator('[data-steps]').first()).toBeVisible();
  await expect(trip(page)).toHaveAttribute('data-trip', '1');
});

test('the AI Mentor button lies on no button of the way, at any step, on a desktop and on a phone', async ({ page }) => {
  await openJourney(page);
  await journey(page).locator('[data-mark]').last().click();
  await page.getByRole('button', { name: /See it in the architecture|See this way in the architecture/ }).click();
  await expect(trip(page)).toBeVisible();
  const covered = () => page.evaluate(() => {
    const mentor = document.querySelector('[data-mentor-spot]')!.getBoundingClientRect();
    return [...document.querySelectorAll('[data-trip] button')].filter(b => {
      const r = b.getBoundingClientRect();
      return r.width > 0 && r.left < mentor.right && r.right > mentor.left && r.top < mentor.bottom && r.bottom > mentor.top;
    }).map(b => b.getAttribute('aria-label') ?? b.textContent);
  });
  for (const [width, height] of [[1280, 720], [1366, 768], [390, 780]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('[data-mentor-spot] button')).toBeVisible();
    const marks = trip(page).locator('[data-mark]');
    for (let i = 0; i < await marks.count(); i++) {
      await marks.nth(i).click();
      await expect(trip(page)).toHaveAttribute('data-trip', String(i));
      await expect.poll(covered, { message: `${width}px, step ${i + 1}` }).toEqual([]);
    }
  }
});
