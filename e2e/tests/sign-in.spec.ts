import { expect, test, type Page } from '@playwright/test';
import { openFakeGitHub, type GitHubPerson } from './fake-github';
import { PASSWORD, USERS, signIn } from './helpers';
import { openMailbox } from './mailbox';

// Signing in, and the way on when one way does not work. GitHub is a stand-in on this computer; the server's own OAuth
// code runs against it (state, PKCE, one-time codes). Nothing leaves this computer and no real account is used.

let github: Awaited<ReturnType<typeof openFakeGitHub>>;
test.beforeAll(async () => { github = await openFakeGitHub(); });
test.afterAll(async () => { await github.close(); });
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { if (!localStorage.getItem('archtime.language')) localStorage.setItem('archtime.language', 'en'); }); });

const person = (id: number, email: string, verified = true): GitHubPerson => ({ id, login: `gh-${id}`, name: `GitHub Person ${id}`, emails: [{ email, verified, primary: true }] });
const withGitHub = (page: Page) => page.getByRole('button', { name: /GitHub/ }).click();

test('a new person signs in with GitHub and the last step needs no cookie', async ({ page }) => {
  // The last step crosses from the page to the API: browsers that block third-party cookies send none there.
  let cookies: string | undefined;
  page.on('request', async request => { if (request.url().endsWith('/auth/github/exchange')) cookies = (await request.allHeaders()).cookie ?? ''; });
  github.signInAs(person(101, 'new-person@archtime.e2e'));
  await page.goto('/login');
  await withGitHub(page);
  await expect(page).not.toHaveURL(/\/(login|auth\/github)/);
  await expect.poll(() => cookies).toBe('');
  expect(await page.evaluate(() => sessionStorage.getItem('github-login'))).toBeNull();
  expect(github.problems).toEqual([]);
});

test('an e-mail that already has an account: password sign-in, link in Profile, then GitHub opens the same account', async ({ page }) => {
  github.signInAs(person(102, USERS.newcomer));
  await page.goto('/login');
  await withGitHub(page);
  await expect(page.getByRole('alert')).toContainText('An account already uses your GitHub email');
  await expect(page.getByRole('alert')).toContainText('Link GitHub');
  await expect(page.getByRole('button', { name: 'Try GitHub again' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Sign in with email and password' }).click();
  await expect(page).toHaveURL(/\/login/);

  await signIn(page, 'newcomer');
  await page.goto('/profile');
  await page.getByRole('button', { name: 'Link GitHub' }).click();
  await expect(page.getByText('GitHub is linked: you can now also sign in with GitHub.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Unlink' })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');

  await page.evaluate(() => { localStorage.removeItem('accessToken'); localStorage.removeItem('refreshToken'); sessionStorage.clear(); });
  await page.goto('/login');
  await withGitHub(page);
  await expect(page).not.toHaveURL(/\/(login|auth\/github)/);
  await page.goto('/profile');
  await expect(page.getByText(USERS.newcomer).first()).toBeVisible();
});

for (const [name, mood, verified, text, again] of [
  ['refusing on GitHub', 'cancel', true, 'GitHub sign-in was cancelled.', true],
  ['GitHub out of order', 'broken', true, 'GitHub did not answer the server.', true],
  ['no verified e-mail', 'ok', false, 'has no verified email', false],
] as const) test(`${name} says so and leads back to the password form`, async ({ page }) => {
  github.signInAs(person(103, 'someone-else@archtime.e2e', verified), mood);
  await page.goto('/login');
  await withGitHub(page);
  await expect(page.getByRole('alert')).toContainText(text);
  await expect(page.getByRole('button', { name: 'Try GitHub again' })).toHaveCount(again ? 1 : 0);
  await page.getByRole('link', { name: 'Sign in with email and password' }).click();
  await page.locator('input[name="email"]').fill(USERS.mentor);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/\/login/);
});

test('a server without GitHub says so before the click; the password still works', async ({ page }) => {
  await page.route('**/api/auth/options', route => route.fulfill({ json: { success: true, data: { github: false, email: true } } }));
  await page.goto('/login');
  await expect(page.getByRole('button', { name: /GitHub/ })).toBeDisabled();
  await expect(page.getByText('GitHub sign-in is not set up on this server.')).toBeVisible();
  await signIn(page, 'mentor');
});

test('a forgotten password is set again with the code from the e-mail', async ({ page }) => {
  const box = await openMailbox();
  try {
    await page.goto('/forgot-password');
    await page.getByLabel('Email address').fill(USERS.newcomer);
    await page.getByRole('button', { name: 'Send reset code' }).click();
    await expect(page.getByRole('status')).toContainText('a reset code has been sent');
    await expect.poll(() => box.mails.length).toBeGreaterThan(0);
    const plain = box.mails.at(-1)!.text.replace(/=3D/g, '='), code = /\b[A-Za-z0-9_-]{32,}\b|\b\d{6}\b/.exec(plain.slice(plain.indexOf('\n\n')))?.[0] ?? '';
    await page.getByLabel('Reset code').fill(code);
    await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Confirm new password').fill(PASSWORD);
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByRole('status')).toContainText('Your password has been changed');
  } finally { await box.close(); }
  await signIn(page, 'newcomer');
});
