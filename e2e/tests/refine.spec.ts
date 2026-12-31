import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, request, test, type APIRequestContext, type Page } from '@playwright/test';
import { ADMIN, addAdministrator, inDatabase } from './admin';
import { PASSWORD, USERS, signIn } from './helpers';

// Refining the components with AI, on the real server: only the model is a stand-in, on this computer. The map in use
// changes only when a person applies a proposal; a refused answer, a failure or a cancel leaves it as it was.

const API = `http://localhost:${process.env.E2E_BE_PORT ?? 4100}/api`;
type Answer = 'names' | 'move' | 'no-description' | 'down' | 'silent';
let answer: Answer = 'names', asked: string[] = [], model: http.Server, admin: APIRequestContext, modelId = '';

const session = async (email: string) => {
  const anyone = await request.newContext(), login = await anyone.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
  expect(login.ok(), await login.text()).toBe(true);
  const { data } = await login.json();
  await anyone.dispose();
  return request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${data.accessToken}` } });
};

/** What a model would answer to this prompt: a name per cluster and, for `move`, the first file sent to the last cluster. */
function reply(prompt: string) {
  const regroup = prompt.includes('newClusters');
  const ids = regroup ? [...prompt.matchAll(/^(\S+) \(\d+ files\)$/gm)].map(m => m[1]) : [...prompt.matchAll(/"id":"([^"]+)","fileCount"/g)].map(m => m[1]);
  const names = ids.map((cluster, i) => ({ cluster, name: `Stand-in Part ${String.fromCharCode(65 + i)}`, role: 'service', ...(answer === 'no-description' ? {} : { description: 'Keeps one part of the product.' }) }));
  if (!regroup) return { components: names };
  const first = /^\S+ \(\d+ files\)\n {2}\S+: (\d+) /m.exec(prompt);
  return { clusters: names, newClusters: [], moves: answer === 'move' && first ? [{ file: Number(first[1]), to: ids.at(-1) }] : [] };
}

test.beforeAll(async () => {
  model = http.createServer((req, res) => {
    let body = '';
    req.on('data', part => { body += part; }).on('end', () => {
      res.setHeader('content-type', 'application/json');
      const messages: { role: string; content: string }[] = body ? JSON.parse(body).messages ?? [] : [];
      const prompt = messages.filter(m => m.role === 'user').map(m => m.content).join('\n');
      asked.push(prompt);
      if (answer === 'silent') return; // until the server gives up
      if (answer === 'down') { res.statusCode = 401; res.end('{"error":{"message":"no such key"}}'); return; }
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply(prompt)) }, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
    });
  });
  await new Promise<void>(done => { model.listen(0, '127.0.0.1', done); });
  await addAdministrator();
  admin = await session(ADMIN);
  const made = await admin.post(`${API}/admin/llm-models`, { data: {
    displayName: 'Stand-in', provider: 'openai-compatible', model: 'stand-in', baseUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`, enabled: true, visibleToUsers: true, isDefault: true,
  } });
  expect(made.ok(), await made.text()).toBe(true);
  const { data } = await made.json();
  modelId = data.model?.id ?? data.id;
});
test.beforeEach(() => { answer = 'names'; asked = []; });
test.afterAll(async () => {
  // The other tests run without any AI.
  await inDatabase(async db => { await db.collection('llmmodels').deleteMany({ model: 'stand-in' }); await db.collection('systemsettings').updateMany({}, { $unset: { defaultModelId: 1 } }); });
  await admin?.dispose();
  model?.closeAllConnections();
  model?.close();
});

/** A mined workspace whose files form `groups` folders of `size` files that import one another, and nothing across. */
async function workspace(groups: number, size: number, extra = 0) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'archtime-e2e-refine-'));
  const write = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  for (let g = 0; g < groups; g++) {
    const count = size + (g === 0 ? extra : 0);
    for (let f = 0; f < count; f++) write(`src/part${g}/file${f}.ts`, `${Array.from({ length: f }, (_, i) => `import { v${i} } from "./file${i}";`).join('\n')}\nexport const v${f} = ${f ? Array.from({ length: f }, (_, i) => `v${i}`).join(' + ') : 1};\n`);
  }
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@x.io', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'feat: start');
  const api = await session(USERS.mentor);
  const made = await api.post(`${API}/projects`, { data: { name: `refine ${groups}x${size}+${extra}`, repoUrl: pathToFileURL(dir).href, visibility: 'public' } });
  expect(made.ok(), await made.text()).toBe(true);
  const projectId: string = (await made.json()).data.project.id, at = `${API}/projects/${projectId}`;
  const remove = async () => { await api.delete(at); await api.dispose(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); };
  const read = async () => (await (await api.get(`${at}/architecture`)).json()).data;
  try {
    expect((await api.post(`${at}/mine`, { data: {} })).ok()).toBe(true);
    await expect.poll(async () => { const { data: o } = await (await api.get(`${at}/mining`)).json(); return o.activeJob ? 'busy' : o.lastJob?.status; }, { timeout: 60_000 }).toBe('completed');
    expect((await api.post(`${at}/architecture`, { data: {} })).ok()).toBe(true);
  } catch (error) { await remove(); throw error; }
  /** The stored map without what is measured anew on each reading. */
  const map = async () => { const d = await read(); return { generator: d.mapping.generator, savedAt: d.mapping.createdAt, confirmed: d.mapping.confirmed, parts: d.view.components.map((c: any) => [c.name, [...c.memberIds].sort()]) }; };
  return { projectId, at, api, read, map, remove };
}
type Workspace = Awaited<ReturnType<typeof workspace>>;

const manage = (page: Page) => page.getByRole('button', { name: 'Manage', exact: true });
const review = (page: Page) => page.getByRole('dialog').filter({ hasText: 'Review the AI’s proposal' });
async function openMap(page: Page, w: Workspace) { await page.goto(`/workspace/${w.projectId}?tab=map`); await expect(manage(page)).toBeVisible(); }
async function refine(page: Page, namesOnly = false) {
  await manage(page).click();
  await page.getByRole('button', { name: 'Refine with AI' }).click();
  if (namesOnly) await page.getByRole('dialog').filter({ hasText: 'Only name the components?' }).getByRole('button', { name: 'Name them' }).click();
}
const outcome = (w: Workspace) => expect.poll(async () => (await w.read()).refinement?.status ?? null, { timeout: 40_000 });

test('6 and 15 files are named only, and 16 in 8 groups may be regrouped: said before it runs, and true when it does', async ({ page }) => {
  test.setTimeout(240_000);
  await signIn(page, 'mentor');
  for (const { groups, size, extra, files, regroup } of [{ groups: 3, size: 2, extra: 0, files: 6, regroup: false }, { groups: 7, size: 2, extra: 1, files: 15, regroup: false }, { groups: 8, size: 2, extra: 0, files: 16, regroup: true }]) {
    const w = await workspace(groups, size, extra);
    try {
      asked = [];
      const before = await w.map();
      await openMap(page, w);
      await manage(page).click();
      if (regroup) await expect(page.getByText('The AI may name the components and move some files').first()).toBeVisible();
      else await expect(page.getByText(`this snapshot has ${files} files, and regrouping needs at least 16`).first()).toBeVisible();
      await page.keyboard.press('Escape');
      await openMap(page, w);
      await refine(page, !regroup);
      await outcome(w).toBe('pending');
      expect(asked).toHaveLength(1);
      expect(asked[0].includes('newClusters')).toBe(regroup);
      expect(await w.map(), 'the map waits for the person').toEqual(before);
      await expect(review(page)).toContainText('No file changes component');
      await review(page).getByRole('button', { name: 'Apply' }).click();
      await expect(review(page)).toBeHidden();
      await expect.poll(async () => (await w.map()).generator).toBe('cluster+llm');
      const after = await w.map();
      expect(after.parts.every(([name]: [string]) => name.startsWith('Stand-in Part'))).toBe(true);
      expect(after.parts.map((p: any) => p[1].join()).sort(), 'only the names changed').toEqual(before.parts.map((p: any) => p[1].join()).sort());
    } finally { await w.remove(); }
  }
});

test('a move no import supports is shown first and needs a yes; discarding keeps the map', async ({ page }) => {
  test.setTimeout(150_000);
  const w = await workspace(8, 3);
  try {
    answer = 'move';
    const before = await w.map();
    await signIn(page, 'mentor');
    await openMap(page, w);
    await refine(page);
    await outcome(w).toBe('pending');
    await expect(review(page)).toContainText('1 file has no import that joins it to its new component');
    await expect(review(page)).toContainText('They do not tell whether the grouping or the names are right');
    await expect(review(page).getByRole('button', { name: 'Apply' })).toBeDisabled();
    // Left for later, it is still there after a reload.
    await review(page).getByRole('button', { name: 'Decide later' }).click();
    await page.reload();
    await expect(page.getByText('An AI proposal waits for your decision.')).toBeVisible();
    await page.getByRole('button', { name: 'Review', exact: true }).click();
    await review(page).getByRole('button', { name: 'Discard' }).click();
    await expect(page.getByText('An AI proposal waits for your decision.')).toBeHidden();
    expect((await w.read()).refinement.status).toBe('discarded');
    expect(await w.map()).toEqual(before);

    await refine(page);
    await outcome(w).toBe('pending');
    await review(page).getByRole('checkbox', { name: /no import joins/ }).check();
    await review(page).getByRole('button', { name: 'Apply' }).click();
    await expect.poll(async () => (await w.map()).generator).toBe('cluster+llm');
  } finally { await w.remove(); }
});

test('names a person set and a manager confirmed are replaced only after both are agreed to', async ({ page }) => {
  test.setTimeout(150_000);
  const w = await workspace(8, 2);
  try {
    await inDatabase(db => db.collection('architecturemappings').updateOne({ projectId: w.projectId }, { $set: { generator: 'manual', 'components.0.name': 'Named By Hand' } }));
    const { snapshot } = await w.read();
    const confirmed = await w.api.put(`${w.at}/architecture/versions/${snapshot.id}`, { data: { milestone: true, confirmed: true } });
    expect(confirmed.ok(), await confirmed.text()).toBe(true);
    const before = await w.map();
    expect([before.generator, before.confirmed]).toEqual(['manual', true]);
    await signIn(page, 'mentor');
    await openMap(page, w);
    await refine(page);
    await outcome(w).toBe('pending');
    expect(await w.map()).toEqual(before);
    const { refinement } = await w.read();
    const direct = await w.api.post(`${w.at}/architecture/refinements/${refinement.id}/apply`, { data: { snapshotId: snapshot.id, acknowledge: ['replaces-manual'] } });
    expect([direct.status(), (await direct.json()).error.reason]).toEqual([409, 'CONFIRMATION_REQUIRED']);
    const apply = review(page).getByRole('button', { name: 'Apply' });
    await expect(review(page)).toContainText('Named By Hand');
    await review(page).getByRole('checkbox', { name: /a person set/ }).check();
    await expect(apply).toBeDisabled();
    await review(page).getByRole('checkbox', { name: /manager confirmed/ }).check();
    await apply.click();
    await expect.poll(async () => { const m = await w.map(); return [m.generator, m.confirmed]; }).toEqual(['cluster+llm', false]);

    // Someone regroups while the next proposal waits: it says so, and cannot be applied over their work.
    await page.reload();
    await refine(page);
    await outcome(w).toBe('pending');
    expect((await w.api.post(`${w.at}/architecture`, { data: {} })).ok()).toBe(true);
    await page.reload();
    await page.getByRole('button', { name: 'Review', exact: true }).click();
    await expect(review(page)).toContainText('The map changed after this proposal was made');
    await expect(review(page).getByRole('button', { name: 'Apply' })).toBeDisabled();
  } finally { await w.remove(); }
});

test('a refused answer, a failing service and a cancel leave the applied map as it was, and say what happened', async ({ page }) => {
  test.setTimeout(200_000);
  const w = await workspace(8, 2);
  try {
    await signIn(page, 'mentor');
    await openMap(page, w);
    await refine(page);
    await outcome(w).toBe('pending');
    await review(page).getByRole('button', { name: 'Apply' }).click();
    await expect.poll(async () => (await w.map()).generator).toBe('cluster+llm');
    const before = await w.map();

    answer = 'no-description';
    await page.reload();
    await refine(page);
    await outcome(w).toBe('rejected');
    expect(await w.map()).toEqual(before);
    const { refinement } = await w.read(), detail = (await (await w.api.get(`${w.at}/architecture/refinements/${refinement.id}`)).json()).data;
    expect(refinement.fallback).toMatchObject({ code: 'verification', retryable: false });
    expect(detail.receipt.attempts[0].issues[0]).toMatchObject({ code: 'M001', message: expect.stringContaining('description') });
    await page.reload();
    await page.getByText('Source and quality').click();
    // The AI Mentor button floats over the corner: the end of the panel has to scroll clear of it.
    const last = page.getByText('Last AI refinement (not used)');
    await page.getByRole('complementary', { name: 'Properties' }).evaluate(panel => { panel.scrollTop = panel.scrollHeight; });
    await last.click({ timeout: 10_000 });
    await expect(page.getByText(/M001: .*description/).first()).toBeVisible();

    answer = 'down';
    await refine(page);
    await outcome(w).toBe('failed');
    expect(await w.map()).toEqual(before);

    answer = 'silent';
    asked = [];
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.reload();
    await refine(page);
    await expect.poll(() => asked.length).toBe(1);
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await outcome(w).toBe('cancelled');
    expect(await w.map()).toEqual(before);
  } finally { await w.remove(); }
});

test('someone who only reads sees the map, not the proposal, and cannot decide on it', async ({ page }) => {
  test.setTimeout(120_000);
  const w = await workspace(8, 2), reader = await session(USERS.newcomer);
  try {
    expect((await w.api.post(`${w.at}/architecture/refine`, { data: {} })).ok()).toBe(true);
    await outcome(w).toBe('pending');
    const { refinement, snapshot } = await w.read(), one = `${w.at}/architecture/refinements/${refinement.id}`;
    const denied = [await reader.get(one), await reader.post(`${one}/apply`, { data: { snapshotId: snapshot.id, acknowledge: [] } }), await reader.post(`${one}/discard`)];
    expect(denied.map(r => r.status())).toEqual([403, 403, 403]);
    expect((await w.read()).refinement.status).toBe('pending');
    await signIn(page, 'newcomer');
    await page.goto(`/workspace/${w.projectId}?tab=map`);
    await expect(page.getByText('Read only').first()).toBeVisible();
    await expect(page.getByText('An AI proposal waits for your decision.')).toHaveCount(0);
  } finally { await reader.dispose(); await w.remove(); }
});
