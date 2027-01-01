import type http from 'node:http';
import { expect, request, test, type Page } from '@playwright/test';
import { inDatabase } from '../tests/admin';
import { PASSWORD, USERS, seed, signIn } from '../tests/helpers';
import { FILES, pdf, prompts, startModel } from './model';

// A learner reads one of two documents that contradict each other. Everything is real but the model: the upload, the
// learning path, the reader, the question the page sends, and what the server takes out of the files.

const API = `http://localhost:${process.env.E2E_BE_PORT ?? 4100}/api`;
const fileIds: Record<string, string> = {};
let model: http.Server, pathId = '';

test.beforeAll(async () => {
  model = await startModel();
  const { projectId, newcomerId } = seed(), anyone = await request.newContext();
  const login = await anyone.post(`${API}/auth/login`, { data: { email: USERS.mentor, password: PASSWORD } });
  expect(login.ok(), await login.text()).toBe(true);
  const mentor = await request.newContext({ extraHTTPHeaders: { Authorization: `Bearer ${(await login.json()).data.accessToken}` } });
  const steps = [];
  for (const [name, lines] of Object.entries(FILES)) {
    const sent = await mentor.post(`${API}/projects/${projectId}/onboarding-materials`, { headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': name }, data: pdf(lines) });
    expect(sent.ok(), await sent.text()).toBe(true);
    const { material } = (await sent.json()).data;
    fileIds[name] = material.fileId;
    steps.push({ kind: 'material', title: `Read ${name}`, body: 'Read it.', material });
  }
  const made = await mentor.post(`${API}/projects/${projectId}/onboarding-paths`, { data: { title: 'Leave rules', status: 'published', steps } });
  expect(made.ok(), await made.text()).toBe(true);
  pathId = (await made.json()).data.path.id;
  const given = await mentor.post(`${API}/projects/${projectId}/onboarding-paths/${pathId}/assignments`, { data: { userIds: [newcomerId] } });
  expect(given.ok(), await given.text()).toBe(true);
  await Promise.all([anyone.dispose(), mentor.dispose()]);
});
test.afterAll(async () => { model?.closeAllConnections(); await new Promise(done => (model ? model.close(done) : done(null))); });

const QUESTION = 'How many days of leave do employees get each year?';

/** Asks in the panel; returns what the page sent, what the server answered, and what the model was given. */
async function ask(page: Page, question: string) {
  const before = prompts.length, answered = page.waitForResponse(r => r.url().endsWith('/chat') && r.request().method() === 'POST');
  const box = page.getByRole('textbox', { name: /^Ask about/ });
  await box.fill(question);
  await box.press('Enter');
  const response = await answered;
  expect(response.status(), await response.text()).toBe(200);
  return { sent: response.request().postDataJSON(), data: (await response.json()).data, given: prompts.slice(before).join('\n') };
}

test('a question beside an open document is answered from that document, and from the others only when asked', async ({ page }) => {
  const { projectId } = seed();
  await signIn(page, 'newcomer');
  await page.goto(`/learning/${projectId}/${pathId}`);
  await page.getByRole('button', { name: /^Read here/ }).first().click();
  await expect(page.getByRole('heading', { name: 'team-a.pdf' })).toBeVisible();
  const mentor = page.getByRole('button', { name: 'AI Mentor', exact: true });
  if (!await page.getByRole('group', { name: 'Which documents to read' }).isVisible()) await mentor.first().click();
  const scope = page.getByRole('group', { name: 'Which documents to read' });
  await expect(scope.getByRole('button', { name: 'This document' })).toHaveAttribute('aria-pressed', 'true');

  const one = await ask(page, QUESTION);
  expect(one.sent.focus).toMatchObject({ kind: 'learning', pathId, fileId: fileIds['team-a.pdf'] });
  expect(one.sent.focus.scope).toBeUndefined();
  expect(one.data.document).toEqual({ fileId: fileIds['team-a.pdf'], name: 'team-a.pdf', scope: 'open' });
  expect(one.data.answer).toContain('14 days');
  expect(one.data.answer).not.toContain('30 days');
  expect(one.given).toContain('14 days');
  expect(one.given, 'the other document is not even given to the model').not.toContain('30 days');
  await expect(page.locator(`[data-source="${fileIds['team-a.pdf']}"]`).first()).toBeVisible();
  await expect(page.locator(`[data-source="${fileIds['team-b.pdf']}"]`)).toHaveCount(0);

  const next = await ask(page, 'And is that each year?');
  expect(next.sent.conversationId, 'the same conversation goes on').toBe(one.data.conversation.id);
  expect(next.data.document).toMatchObject({ fileId: fileIds['team-a.pdf'], scope: 'open' });
  expect(next.given).not.toContain('30 days');

  await scope.getByRole('button', { name: /^Whole learning path/ }).click();
  const all = await ask(page, QUESTION);
  expect(all.sent.focus).toMatchObject({ fileId: fileIds['team-a.pdf'], scope: 'path' });
  expect(all.data.document.scope).toBe('path');
  expect(all.given).toContain('14 days');
  expect(all.given).toContain('30 days');
  await expect(page.getByText('Searched the whole learning path, not only team-a.pdf.')).toBeVisible();
  await expect(page.locator(`[data-source="${fileIds['team-b.pdf']}"]`).first()).toBeVisible();
});

test('the next document opened is the one the questions are about', async ({ page }) => {
  const { projectId } = seed();
  await signIn(page, 'newcomer');
  await page.goto(`/learning/${projectId}/${pathId}`);
  await page.getByRole('button', { name: /^Read here/ }).first().click();
  await page.getByRole('navigation', { name: 'Documents' }).getByRole('button', { name: /team-b\.pdf/ }).click();
  await expect(page.getByRole('heading', { name: 'team-b.pdf' })).toBeVisible();
  const scope = page.getByRole('group', { name: 'Which documents to read' });
  if (!await scope.isVisible()) await page.getByRole('button', { name: 'AI Mentor', exact: true }).first().click();
  const { sent, data, given } = await ask(page, QUESTION);
  expect(sent.focus.fileId).toBe(fileIds['team-b.pdf']);
  expect(data.answer).toContain('30 days');
  expect(given).not.toContain('14 days');
});

// The server's own check of a token asks a Git host, so that one request is answered here; the rest is the real server.
test('only the owner can replace the Git token, and a refused one is said and leaves the box empty', async ({ page, browser }) => {
  const { projectId } = seed(), token = 'not-a-real-token-123';
  await inDatabase(db => db.collection('projects').updateOne({ name: 'orders-api (e2e)' }, { $set: { repoUrl: 'https://github.com/example/orders-api.git' } }));
  const sent: unknown[] = [];
  await page.route(/\/repository-token$/, route => {
    const headers = { 'Access-Control-Allow-Origin': new URL(page.url()).origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'PUT' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    sent.push(route.request().postDataJSON());
    return sent.length === 1
      ? route.fulfill({ status: 400, headers, json: { success: false, error: { code: 'VALIDATION_ERROR', reason: 'token_refused', message: 'The Git host refused this token, or it may not read this repository. It was not saved, and the saved token was not changed.' } } })
      : sent.length === 2
      ? route.fulfill({ status: 429, headers, json: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again in 42 seconds.', retryAfterSeconds: 42 } } })
      : route.fulfill({ headers, json: { success: true, data: { saved: true, verified: true } } });
  });
  await signIn(page, 'mentor');
  await page.goto(`/p/${projectId}`);
  await expect(page.getByText('No Git token is saved for this private repository')).toBeVisible();
  await page.getByRole('button', { name: 'Enter Git token' }).click();
  const box = page.getByLabel('New access token');
  await box.fill('short');
  await page.getByRole('button', { name: 'Check and save' }).click();
  await expect(page.getByText('8 to 500 characters without spaces').first()).toBeVisible();
  expect(sent).toEqual([]);
  await box.fill(token);
  await page.getByRole('button', { name: 'Check and save' }).click();
  await expect(page.getByText(/The Git host refused this token/)).toBeVisible();
  await expect(box).toHaveValue('');
  await box.fill(token);
  await page.getByRole('button', { name: 'Check and save' }).click();
  await expect(page.getByText('Could not save the token. The saved one was not changed. Too many requests. Try again in 42 seconds.')).toBeVisible();
  await expect(box).toHaveValue('');
  await box.fill(token);
  await page.getByRole('button', { name: 'Check and save' }).click();
  await expect(page.getByText(/The token works and was saved/)).toBeVisible();
  expect(sent).toEqual([{ token }, { token }, { token }]);
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain(token);

  const other = await browser.newPage();
  await signIn(other, 'newcomer');
  const told = other.waitForResponse(r => r.url().endsWith(`/projects/${projectId}`) && r.request().method() === 'GET');
  await other.goto(`/p/${projectId}`);
  expect(await (await told).text()).not.toContain('repositoryToken');
  await expect(other.getByRole('button', { name: /Git token/ })).toHaveCount(0);
  await other.close();
});
