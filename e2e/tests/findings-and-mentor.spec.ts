import { expect, test, type Page, type Route } from '@playwright/test';
import { seed, signIn } from './helpers';

// The findings page and the AI mentor against a server that answers as agreed for PR #161. The findings and the mentor's
// answers are given here: the seeded workspace has no mined history to check, and no AI is configured in these tests.

const cors = (route: Route) => ({
  'Access-Control-Allow-Origin': new URL(route.request().frame().url()).origin, 'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,PUT',
});
const reply = (route: Route, body: unknown, status = 200) => route.fulfill({ status, headers: cors(route), json: body });

const at = (snapshotId: string, snapshotHash: string, commitDate: string) => ({ snapshotId, snapshotHash, commitDate });
const HEAD = at('s-head', 'aaaaaaa', '2026-12-01T10:00:00.000Z'), SIDE = at('s-side', 'bbbbbbb', '2026-12-09T10:00:00.000Z');
const check = (c: typeof HEAD, findings: number) => ({ ...c, checkedAt: c.commitDate, stale: false, unresolvedRules: [], counts: { findings, errors: findings, warnings: 0, unmappedFiles: 0, files: 6 } });
const finding = (id: string, c: typeof HEAD, more: object = {}) => ({
  ...c, id, key: `forbidden:${id}`, type: 'forbidden-dependency', ruleId: 'r', ruleName: null, severity: 'error', source: 'api', target: 'db', sourceName: `Web ${id}`, targetName: 'Storage',
  imports: [], importCount: 0, files: [], decision: null, explanation: null, outdated: false, resolutionStatus: 'open', ...more,
});

async function findingsServer(page: Page, findings: ReturnType<typeof finding>[]) {
  await page.route(/\/api\/projects\/[^/]+\/conformance(\/|\?|$)/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(route) });
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/conformance')) return reply(route, { data: { confirmed: true, baselineCommit: null, componentsWithoutPaths: [], checks: [check(SIDE, 1), check(HEAD, 0)], head: HEAD, job: null } });
    if (url.pathname.endsWith('/notify')) return reply(route, { data: { findings: 1, problems: 1, sent: 1, recipients: 2 } });
    if (!url.pathname.endsWith('/findings')) return reply(route, { data: {} });
    const snapshot = url.searchParams.get('snapshotId'), status = url.searchParams.get('status');
    return reply(route, { data: { findings: findings.filter(f => (!snapshot || f.snapshotId === snapshot) && (!status || (f.resolutionStatus === 'resolved' ? 'resolved' : 'open') === status)) } });
  });
}

test('findings open on the newest commit of the default branch, and an e-mail link opens its own finding', async ({ page }) => {
  const { projectId } = seed();
  await signIn(page, 'mentor');
  await findingsServer(page, [finding('Side', SIDE), finding('Merged', SIDE, { resolutionStatus: 'resolved', resolvedByHash: 'aaaaaaa', resolvedAt: HEAD.commitDate, resolvedAtMerge: true })]);
  await page.goto(`/p/${projectId}/manage/conformance`);
  await expect(page.getByText('No open findings for this commit.')).toBeVisible();
  await expect(page.getByText(/aaaaaaa · newest/)).toBeVisible();

  await page.goto(`/project-maintainer/conformance?project=${projectId}&finding=Side`);
  const linked = page.getByRole('region', { name: 'The finding you opened' });
  await expect(linked.getByRole('heading', { name: /Web Side/ })).toBeVisible();
  await expect(linked.getByText('Not in the newest commit')).toBeVisible();

  await page.getByText('Resolved', { exact: true }).first().click();
  await expect(page.getByText(/Gone at the merge in commit aaaaaaa/)).toBeVisible();

  await page.getByRole('button', { name: 'E-mail new findings' }).click();
  await expect(page.getByText(/1 of 2 people\. 1 person did not get it/)).toBeVisible();
});

test('a busy mentor keeps the question, and Stop closes the request without an answer', async ({ page }) => {
  const { projectId } = seed();
  await signIn(page, 'mentor');
  const asked: { messages: { role: string; content: string }[] }[] = [];
  const held: Route[] = [];
  await page.route(/\/api\/projects\/[^/]+\/chat$/, route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors(route) });
    asked.push(route.request().postDataJSON());
    if (asked.length === 1) return reply(route, { error: { code: 'SERVICE_UNAVAILABLE', message: 'The AI service is busy.', retryAfterSeconds: 2 } }, 503);
    if (asked.length === 3) { held.push(route); return; }
    return reply(route, { data: { answer: `Answer ${asked.length}`, evidence: null, model: { name: 'local', host: 'localhost', external: false }, conversation: null } });
  });
  await page.goto(`/p/${projectId}/insights`);
  const box = page.getByLabel("Ask about this workspace's architecture");
  await box.fill('What saves orders?');
  await box.press('Enter');
  await expect(page.getByText('The AI service is busy.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Ask again in \d+ s/ })).toBeDisabled();
  await page.getByRole('button', { name: 'Ask again', exact: true }).click();
  await expect(page.getByText('Answer 2')).toBeVisible();
  await expect(page.getByText('The AI service is busy.')).toHaveCount(0);
  expect(asked[1].messages).toEqual([{ role: 'user', content: 'What saves orders?' }]);

  await box.fill('And who uses it?');
  await box.press('Enter');
  const closed = page.waitForEvent('requestfailed', r => r.url().endsWith('/chat'));
  await page.getByRole('button', { name: 'Stop' }).click();
  await closed;
  await expect(box).toHaveValue('And who uses it?');
  await expect(box).toBeEnabled();
  await held[0].abort().catch(() => {});
  await expect(page.getByText(/^Answer/)).toHaveCount(1);

  await box.press('Enter');
  await expect(page.getByText('Answer 4')).toBeVisible();
  expect(asked[3].messages.map(m => m.content)).toEqual(['What saves orders?', 'Answer 2', 'And who uses it?']);
});
