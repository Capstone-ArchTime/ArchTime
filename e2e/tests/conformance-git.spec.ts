import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { openMailbox } from './mailbox';
import { PASSWORD, USERS, signIn } from './helpers';

// The findings page over real Git repositories: the back end clones, mines and checks them, decides who is told and sends
// the e-mail to a mailbox on this computer. Nothing is answered by the test.

const BE = `http://localhost:${process.env.E2E_BE_PORT ?? 4100}/api`;
const BAD = 'import { client } from "../db/client";\nexport const order = client;\n', GOOD = 'export const order = 1;\n';
const CHANGE = 'Task: T1\nArch-Change: Orders, Database', NONE = 'Task: T1\nArch-Change: none';

let api: APIRequestContext, box: Awaited<ReturnType<typeof openMailbox>>, tmp: string;
const made: string[] = [];
test.describe.configure({ timeout: 150_000 });
test.beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'archtime-e2e-'));
  box = await openMailbox();
  const anyone = await request.newContext();
  const { data } = await (await anyone.post(`${BE}/auth/login`, { data: { email: USERS.mentor, password: PASSWORD } })).json();
  await anyone.dispose();
  api = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${data.accessToken}` } });
});
test.afterEach(async () => {
  box.refuse(() => false);
  box.mails.length = 0;
  await api.post(`${BE}/notifications/read-all`);
  for (const id of made.splice(0)) await api.delete(`${BE}/projects/${id}`); // the Free plan holds three workspaces
});
test.afterAll(async () => {
  await api?.dispose();
  await box?.close();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
});

async function call<T = Record<string, never>>(method: string, url: string, data?: unknown): Promise<T> {
  const res = await api.fetch(`${BE}${url}`, { method, ...(data === undefined ? {} : { data }) });
  expect(res.ok(), `${method} ${url}: ${res.status()} ${(await res.text()).slice(0, 300)}`).toBe(true);
  return (await res.json()).data;
}

/** A repository whose first commit is clean, mined, with a confirmed diagram in which Orders must not reach the Database. */
async function workspace(name: string) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  let minute = 0;
  const git = (...args: string[]) => {
    const date = new Date(Date.UTC(2026, 10, 2, 8, minute++)).toISOString();
    const who = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x.io', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x.io', GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
    return execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env: { ...process.env, ...who }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  };
  const write = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  const commit = (title: string, trailers = NONE) => { git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', title, '-m', trailers); return git('rev-parse', '--short=7', 'HEAD'); };
  git('init', '-q', '-b', 'main');
  write('src/orders/order.ts', GOOD);
  write('src/db/client.ts', 'export const client = 1;\n');
  commit('feat(orders): start');

  const { project } = await call<{ project: { id: string } }>('POST', '/projects', { name, repoUrl: pathToFileURL(dir).href, visibility: 'public' });
  const id = project.id, P = `/projects/${id}`;
  made.push(id);
  /** Reads the new commits, and waits for the check that follows. */
  const mine = async (checked = true) => {
    await call('POST', `${P}/mine`, {});
    const head = git('rev-parse', '--short=7', 'main');
    await expect.poll(async () => {
      const { jobs } = await call<{ jobs: { projectId: { _id?: string; id?: string } | string; status: string }[] }>('GET', '/projects/jobs?limit=50');
      const own = jobs.filter(j => (typeof j.projectId === 'string' ? j.projectId : j.projectId?._id ?? j.projectId?.id) === id);
      if (own.some(j => ['queued', 'running'].includes(j.status))) return 'busy';
      if (own[0]?.status !== 'completed') return own[0]?.status ?? 'none';
      if (!checked) return 'done';
      const o = await call<{ head: { snapshotHash: string } | null }>('GET', `${P}/conformance`);
      return o.head?.snapshotHash === head ? 'done' : 'not checked';
    }, { timeout: 60_000 }).toBe('done');
  };
  const rule = async (enabled: boolean) => {
    const { workspace: w } = await call<{ workspace: { revision: number; diagram?: { confirmedAt?: string } } }>('GET', `${P}/workspace`);
    await call('PUT', `${P}/workspace`, {
      expectedRevision: w.revision, decisions: [],
      rules: [{ id: 'r1', name: 'Orders never reach the database', source: 'orders', target: 'db', constraint: 'forbidden', severity: 'error', rationale: '', enabled }],
      diagram: {
        ...(w.diagram ?? {}), revision: w.revision, dependencies: [], confirmedAt: w.diagram?.confirmedAt ?? null,
        components: [['orders', 'Orders'], ['db', 'Database']].map(([cid, label]) => ({ id: cid, name: label, kind: 'Service', description: label, pathPrefixes: [`src/${cid}/`] })),
      },
    });
  };
  await mine(false);
  await rule(true);
  await call('POST', `${P}/diagram/confirm`);
  const wrong = async () => (await call<{ findings: { id: string; type: string; snapshotHash: string; resolutionStatus: string }[] }>('GET', `${P}/conformance/findings`)).findings.filter(f => f.type === 'forbidden-dependency');
  return { id, git, write, commit, mine, rule, wrong, page: `/project-maintainer/conformance?project=${id}`, mails: () => box.mails.filter(m => m.text.includes(id)).length };
}
const unread = (page: Page) => page.getByRole('button', { name: /^Notifications/ });
const newest = (page: Page, hash: string) => expect(page.getByText(new RegExp(`${hash} · newest`))).toBeVisible();

test('a clean merge tells nobody; a problem in the default branch is e-mailed once, and reading it clears the bell and the badge', async ({ page }) => {
  const w = await workspace('orders-clean-merge');
  w.git('checkout', '-q', '-b', 'feature/side');
  w.write('src/orders/order.ts', BAD);
  w.commit('feat(orders): read the database', CHANGE);
  w.commit('docs(orders): note');
  w.git('checkout', '-q', 'main');
  w.git('merge', '-q', '--no-ff', '--no-commit', 'feature/side');
  w.write('src/orders/order.ts', GOOD);
  const clean = w.commit('chore(orders): merge side');
  await w.mine();
  expect(await w.wrong()).toHaveLength(2); // kept in the history

  await signIn(page, 'mentor');
  await page.goto(w.page);
  await newest(page, clean);
  await expect(page.getByText('No open findings for this commit.')).toBeVisible();
  await page.getByRole('button', { name: 'E-mail new findings' }).click();
  await expect(page.getByText(/^Nothing new to e-mail/)).toBeVisible();
  expect(w.mails()).toBe(0);
  await expect(unread(page)).toHaveAccessibleName('Notifications');

  await page.goto('/my-work');
  w.write('src/orders/order.ts', BAD);
  const bad = w.commit('feat(orders): again', CHANGE);
  await w.mine();
  await expect.poll(w.mails).toBe(1);
  await expect(unread(page)).toHaveAccessibleName('Notifications, 1 unread');
  await page.goto(w.page);
  await newest(page, bad);
  await expect(page.getByRole('heading', { name: /Orders → Database is forbidden/ })).toHaveCount(1);
  await expect(unread(page)).toHaveAccessibleName('Notifications');
  expect((await call<{ total: number }>('GET', '/conformance/unread')).total).toBe(0);
  await page.getByRole('button', { name: 'E-mail new findings' }).click();
  await expect(page.getByText(/^Nothing new to e-mail/)).toBeVisible();
  expect(w.mails()).toBe(1);
});

for (const how of ['a merge commit', 'a fast-forward'] as const) {
  test(`dismissed on a side branch, a problem stays dismissed when ${how} brings it into the default branch`, async ({ page }) => {
    const w = await workspace(`orders-dismiss-${how === 'a merge commit' ? 'merge' : 'ff'}`);
    w.git('checkout', '-q', '-b', 'feature/d');
    w.write('src/orders/order.ts', BAD);
    const side = w.commit('feat(orders): read the database', CHANGE);
    w.git('checkout', '-q', 'main');
    await w.mine(false);
    await expect.poll(async () => (await w.wrong()).length).toBe(1);

    await signIn(page, 'mentor');
    await page.goto(`${w.page}&finding=${(await w.wrong())[0].id}`);
    const card = page.getByRole('region', { name: 'The finding you opened' });
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await page.getByLabel(/^Why\?/).fill('Known and wanted.');
    await page.getByRole('dialog').getByRole('button', { name: 'Dismiss' }).click();
    await expect(card.getByText(/Known and wanted\./)).toBeVisible();

    if (how === 'a merge commit') w.git('merge', '-q', '--no-ff', '-m', 'chore(orders): merge d', '-m', CHANGE, 'feature/d');
    else w.git('merge', '-q', '--ff-only', 'feature/d');
    await w.mine();
    const head = w.git('rev-parse', '--short=7', 'main');
    expect(w.mails()).toBe(0);
    await page.goto(w.page);
    await newest(page, head);
    await expect(page.getByText('No open findings for this commit.')).toBeVisible();
    await expect(unread(page)).toHaveAccessibleName('Notifications');
    await page.getByText('Decided', { exact: true }).click();
    await expect(page.getByText(/Known and wanted\./)).toBeVisible();
    if (how === 'a merge commit') await expect(page.getByText(new RegExp(`carried over from commit ${side}`))).toBeVisible();
  });
}

test('a fix asked for on a branch keeps its link and its assignee after a squash merge', async ({ page }) => {
  const w = await workspace('orders-squash');
  w.git('checkout', '-q', '-b', 'feature/s');
  w.write('src/orders/order.ts', BAD);
  w.commit('feat(orders): read the database', CHANGE);
  w.git('checkout', '-q', 'main');
  await w.mine(false);
  await expect.poll(async () => (await w.wrong()).length).toBe(1);
  const link = `${w.page}&finding=${(await w.wrong())[0].id}`;

  await signIn(page, 'mentor');
  await page.goto(link);
  const card = page.getByRole('region', { name: 'The finding you opened' });
  await card.getByRole('button', { name: 'Request fix' }).click();
  await page.getByRole('combobox', { name: /Who fixes it/ }).click();
  await page.getByTitle('E2E Mentor (you)').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Request fix' }).click();
  await expect(card.getByText('Assigned to you.')).toBeVisible();

  w.git('merge', '-q', '--squash', 'feature/s');
  const squashed = w.commit('feat(orders): squash s', CHANGE);
  w.git('branch', '-q', '-D', 'feature/s');
  await w.mine();
  await page.goto(link);
  await expect(card.getByRole('heading', { name: /Orders → Database is forbidden/ })).toBeVisible();
  await expect(card.getByText('Assigned to you.')).toBeVisible();
  await newest(page, squashed);

  w.write('src/orders/order.ts', GOOD);
  w.commit('fix(orders): leave the database', CHANGE);
  await w.mine();
  await page.goto(`${w.page}&view=mine`);
  await expect(page.getByText('No fix is assigned to you in this workspace.')).toBeVisible();
  await page.goto(link); // the commit of the link left the repository with its branch
  await expect(card.getByText(/is no longer in the repository/)).toBeVisible();
});

test('with the rule switched off, the finding of the old rules is history: neither e-mailed nor counted', async ({ page }) => {
  const w = await workspace('orders-rule-off');
  box.refuse(() => true);
  w.write('src/orders/order.ts', BAD);
  w.commit('feat(orders): read the database', CHANGE);
  await w.mine();
  box.refuse(() => false);
  await w.rule(false);
  await signIn(page, 'mentor');
  const mail = page.getByRole('button', { name: 'E-mail new findings' });

  const label = page.getByText('Earlier rules', { exact: true }), ask = page.getByText(/^The diagram or the rules changed since some commits/), history = page.getByText(/^These findings were recorded under an earlier diagram/);
  await page.goto(w.page);
  await expect(ask).toBeVisible();
  await expect(mail).toBeDisabled();
  await expect(page.getByText(/needs re-check/)).toBeVisible();
  await expect(label).toHaveCount(0);

  // Confirmed at the newest commit, which becomes the baseline: it is not checked again, and its finding is history.
  await call('POST', `/projects/${w.id}/diagram/confirm`);
  await page.goto(w.page);
  await expect(history).toBeVisible();
  await expect(page.getByText(/ · earlier rules/)).toBeVisible();
  await expect(label).toHaveCount(1);
  await expect(ask).toHaveCount(0);
  await mail.click();
  await expect(page.getByText(/^Nothing new to e-mail/)).toBeVisible();
  expect(w.mails()).toBe(0);
  expect((await call<{ total: number }>('GET', '/conformance/unread')).total).toBe(0);

  w.write('src/orders/order.ts', GOOD);
  const next = w.commit('fix(orders): leave the database', CHANGE);
  await w.mine();
  await page.goto(w.page);
  await newest(page, next);
  await expect(page.getByText('No open findings for this commit.')).toBeVisible();
  await expect(history).toHaveCount(0);
  await expect(label).toHaveCount(0);
});
