import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, request, test, type Page } from '@playwright/test';
import { ADMIN, addAdministrator } from './admin';
import { PASSWORD, USERS, seed, signIn } from './helpers';

// What the pages say before and during something heavy: a large mining job, an AI refinement, a server in trouble. The
// administrator's page reads the real server; where a state cannot be made here (a full disk, used-up credit, a large
// history), the test changes that one answer of the server and nothing else.

const change = (page: Page, url: string, edit: (data: any) => void) => page.route(url, async route => {
  const response = await route.fetch(), body = await response.json();
  edit(body.data);
  await route.fulfill({ response, json: body });
});
const API = `http://localhost:${process.env.E2E_BE_PORT ?? 4100}/api`;
const openMining = async (page: Page) => { await page.goto('/projects'); await page.getByRole('button', { name: /mining/i }).first().click(); };
const history = (more: object) => (d: any) => { Object.assign(d, { history: { totalCommits: 1300, firstCommitDate: '2025-01-01T00:00:00Z', lastCommitDate: '2026-11-01T00:00:00Z', monthly: [{ month: '2026-11', commits: 1300 }] }, remaining: 1299, activeJob: null }, more); };

// The pages ask again every few seconds: an answer still being changed when a test ends is no failure of it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

/** A small mined workspace of its own: grouping its files must not change the seeded one, which other tests read. */
async function ownWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archtime-e2e-ops-'));
  for (const [file, text] of [['src/db/client.ts', 'export const client = 1;\n'], ['src/api/order.ts', 'import { client } from "../db/client";\nexport const order = client;\n']]) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@x.io', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'feat: start');
  const anyone = await request.newContext();
  const { data } = await (await anyone.post(`${API}/auth/login`, { data: { email: USERS.mentor, password: PASSWORD } })).json();
  await anyone.dispose();
  const api = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${data.accessToken}` } });
  const made = await api.post(`${API}/projects`, { data: { name: 'operations', repoUrl: pathToFileURL(dir).href, visibility: 'public' } });
  expect(made.ok(), await made.text()).toBe(true);
  const at = `${API}/projects/${(await made.json()).data.project.id}`;
  const remove = async () => { await api.delete(at); await api.dispose(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); };
  try {
    expect((await api.post(`${at}/mine`, { data: {} })).ok()).toBe(true);
    await expect.poll(async () => { const { data: o } = await (await api.get(`${at}/mining`)).json(); return o.activeJob ? 'busy' : o.lastJob?.status; }, { timeout: 60_000 }).toBe('completed');
  } catch (error) { await remove(); throw error; }
  return { projectId: at.split('/').pop()!, group: async () => expect((await api.post(`${at}/architecture`, { data: {} })).ok()).toBe(true), remove };
}

test('a large mining job says how many commits, about how long and what is short, before anything starts', async ({ page }) => {
  const { projectId } = seed();
  await change(page, `**/api/projects/${projectId}/mining`, history({ pace: { secondsPerCommit: 1, commits: 200 }, resources: { freeMemoryMb: 600, freeDiskMb: 50_000, otherJobs: 0 } }));
  let asked = 0;
  await page.route(`**/api/projects/${projectId}/mine`, route => { asked++; return route.abort(); });
  await signIn(page, 'mentor');
  await openMining(page);
  await page.getByRole('button', { name: /^(Mine entire history|Continue: mine all remaining)/ }).first().click();
  const dialog = page.getByRole('dialog').filter({ hasText: 'Mine 1,299 commits?' });
  await expect(dialog).toContainText('(estimate)');
  await expect(dialog).toContainText('only 600 MB of memory free');
  await expect(dialog).toContainText('Every finished batch is saved');
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toBeHidden();
  expect(asked).toBe(0);

  // The request is lost on the way: the page finds out whether the job started, and does not start it twice.
  await page.getByRole('button', { name: /^(Mine entire history|Continue: mine all remaining)/ }).first().click();
  await dialog.getByRole('button', { name: 'Start mining' }).click();
  await expect(page.getByText('The job was not started. You can try again.')).toBeVisible();
  expect(asked).toBe(1);
});

test('mining the releases only asks for the releases only, and starts nothing when there is none', async ({ page }) => {
  const { projectId } = seed();
  await change(page, `**/api/projects/${projectId}/mining`, history({}));
  let releases = 0;
  const estimates: string[] = [], sent: unknown[] = [];
  await page.route(`**/api/projects/${projectId}/mining/estimate?*`, route => { estimates.push(new URL(route.request().url()).search); return route.fulfill({ json: { success: true, data: { inRange: releases, alreadyMined: 0, toMine: releases, batchSize: 50, batchCount: 1 } } }); });
  await page.route(`**/api/projects/${projectId}/mine`, route => { sent.push(route.request().postDataJSON()); return route.abort(); });
  await signIn(page, 'mentor');
  await openMining(page);
  await page.getByRole('button', { name: 'Releases only' }).click();
  await expect(page.getByText('No release is left to mine')).toBeVisible();
  expect(sent).toEqual([]);
  releases = 3;
  await page.getByRole('button', { name: 'Releases only' }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ mode: 'milestones', milestonesOnly: true });
  expect(estimates.at(-1)).toContain('milestonesOnly=true');
});

test('when the server stops answering, the mining page says so and comes back by itself', async ({ page }) => {
  const { projectId } = seed();
  await signIn(page, 'mentor');
  await openMining(page);
  const running = { id: 'j1', kind: 'mine', status: 'running', stage: 'Working', progress: 10, total: 100, processed: 10 };
  let down = false;
  await page.route(`**/api/projects/${projectId}/mining`, async route => {
    if (down) return route.abort();
    const response = await route.fetch(), body = await response.json();
    history({ activeJob: running })(body.data);
    return route.fulfill({ response, json: body });
  });
  await openMining(page);
  await expect(page.getByText('10 of 100').or(page.getByText('10/100')).first()).toBeVisible();
  down = true;
  await expect(page.getByText('The connection to the server is interrupted')).toBeVisible();
  down = false;
  await expect(page.getByText('The connection to the server is interrupted')).toBeHidden();
});

test('the map says what the AI may do and why, and that it still works without credit', async ({ page }) => {
  test.setTimeout(120_000);
  const { projectId, group, remove } = await ownWorkspace();
  try {
    let credit: object = { enforced: true, exhausted: false, owner: 'personal' };
    await change(page, '**/api/projects/*/architecture*', d => { d.llm = { enabled: true, provider: 'x', model: 'stand-in', host: '127.0.0.1', external: false }; });
    await change(page, '**/api/llm/models*', d => { Object.assign(d, { mode: 'name-only', modeReason: { kind: 'files', files: 900, maxFiles: 400 }, credit }); });
    await signIn(page, 'mentor');
    await page.goto(`/workspace/${projectId}`);
    // Nothing is grouped yet: the button in the bar asks first when the AI may do less than it promises.
    const ask = page.getByRole('dialog').filter({ hasText: 'Only name the components?' });
    await page.getByRole('button', { name: 'Group with AI' }).click();
    await expect(ask).toContainText('this snapshot has 900 files');
    await ask.getByRole('button', { name: 'Cancel' }).click();
    // Grouped by dependencies, which needs no AI; then the project manager's menu has the AI step.
    await group();
    await page.reload();
    const manage = page.getByRole('button', { name: 'Manage', exact: true });
    await manage.click();
    await expect(page.getByText('The AI only names the components.').first()).toBeVisible();
    await expect(page.getByText('this snapshot has 900 files, more than the 400').first()).toBeVisible();
    credit = { enforced: true, exhausted: true, owner: 'personal', remainingPercent: 0 };
    await page.reload();
    await manage.click();
    await expect(page.getByText('Your AI credit is used up.').first()).toBeVisible();
    await expect(page.getByText('needs no AI and stays available').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Plans & billing' }).first()).toHaveAttribute('href', '/billing');
    // Someone else's workspace: its owner's credit, and no way to the viewer's own plan.
    credit = { enforced: true, exhausted: true, owner: 'personal' };
    await page.reload();
    await manage.click();
    await expect(page.getByText('The AI credit of this workspace’s owner is used up.').first()).toBeVisible();
    await expect(page.getByRole('link', { name: 'Plans & billing' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Refine with AI' })).toBeDisabled();
  } finally { await remove(); }
});

test('the administrator sees the services, resources and jobs of this server, and nothing private', async ({ page }) => {
  await addAdministrator();
  await page.addInitScript(() => { localStorage.setItem('archtime.language', 'en'); });
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(ADMIN);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.goto('/system-administrator');
  await expect(page.getByText(/^Database: healthy/)).toBeVisible();
  await expect(page.getByText(/of .* GB used/).first()).toBeVisible();
  await expect(page.getByText(/\d+ running · \d+ queued/)).toBeVisible();
  await expect(page.getByText('Database size (MB)')).toBeVisible();
  await expect(page.getByText('Not measured')).toHaveCount(0);
  const text = await page.locator('body').innerText();
  for (const secret of ['archtime_e2e', '27017', 'mongodb', 'e2e-only-secret', '127.0.0.1']) expect(text).not.toContain(secret);

  await change(page, '**/api/admin/metrics', d => { d.disk = { totalBytes: 100 * 1024 ** 3, freeBytes: 2 * 1024 ** 3 }; d.jobIssues = [{ kind: 'stalled', count: 1 }]; });
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('Little disk space is left.', { exact: false })).toBeVisible();
  await expect(page.getByText('A job has stopped making progress.', { exact: false })).toBeVisible();
});
