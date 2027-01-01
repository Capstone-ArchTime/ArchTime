import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mockGlobal } from './mock-global.mjs';

Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: undefined });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined });
const { isTokenForm, parseRepositoryToken, replaceRepositoryToken } = await import('../src/features/repository-token.ts');
const { parseWorkspace } = await import('../src/features/workspace-summary.ts');
const { localizeServerMessage, setLanguage } = await import('../src/i18n/index.ts');
await setLanguage('vi'); await setLanguage('en'); // loads the Vietnamese sentences
const { unpricedScore } = await import('../src/features/llm-api.ts');
const storage = () => { const v = new Map(); return { kept: v, getItem: k => v.get(k) ?? null, setItem: (k, x) => v.set(k, x) }; };

test('only what the server tells of a Git token is known, and never more than its state', () => {
  const row = x => parseWorkspace({ id: 'p', name: 'P', userRole: 'owner', visibility: 'private', ...x });
  assert.equal('repositoryToken' in row({}), false, 'a member, an organization, an older server');
  assert.deepEqual(row({ repositoryToken: { state: 'unreadable', canReplace: true, token: 'x', last4: 'abcd' } }).repositoryToken, { state: 'unreadable', canReplace: true });
  assert.deepEqual(parseRepositoryToken({ state: 'ok', canReplace: 'yes' }), { state: 'ok', canReplace: false });
  for (const bad of [null, 'ok', {}, { state: 'fine', canReplace: true }]) assert.equal(parseRepositoryToken(bad), null);
});

test('a token is checked for its form, sent once in the body, and kept nowhere', async t => {
  for (const [value, ok] of [['abcdefgh', true], [' abcdefgh ', true], ['', false], ['short', false], ['has space in', false], ['tiếng-việt', false], ['x'.repeat(501), false]]) assert.equal(isTokenForm(value), ok, value.slice(0, 12));
  const session = storage(), local = storage(), calls = [];
  session.setItem('accessToken', 't');
  mockGlobal(t, 'sessionStorage', session); mockGlobal(t, 'localStorage', local);
  mockGlobal(t, 'fetch', async (url, options) => { calls.push([String(url), options]); return new Response(JSON.stringify({ success: true, data: { saved: true, verified: true } }), { status: 200, headers: { 'content-type': 'application/json' } }); });
  assert.equal(await replaceRepositoryToken('a/b', ' sample-token-1 '), undefined);
  const [url, options] = calls[0];
  assert.match(url, /\/projects\/a%2Fb\/repository-token$/);
  assert.equal(options.method, 'PUT');
  assert.deepEqual(JSON.parse(options.body), { token: 'sample-token-1' });
  assert.doesNotMatch(JSON.stringify([...session.kept, ...local.kept]), /sample-token/);
});

test('too many tries: the wait is kept, and said in both languages', async t => {
  mockGlobal(t, 'sessionStorage', storage()); mockGlobal(t, 'localStorage', storage());
  for (const [seconds, said] of [[1, '1 second'], [42, '42 seconds']]) {
    const message = `Too many requests. Try again in ${said}.`;
    mockGlobal(t, 'fetch', async () => new Response(JSON.stringify({ success: false, error: { code: 'RATE_LIMITED', message, retryAfterSeconds: seconds } }), { status: 429, headers: { 'content-type': 'application/json' } }));
    await assert.rejects(replaceRepositoryToken('p', 'sample-token-1'), e => e.status === 429 && e.retryAfter === seconds && e.message === message);
    assert.equal(localizeServerMessage(message, 'RATE_LIMITED', 'vi'), `Bạn thao tác quá nhanh. Hãy thử lại sau ${seconds} giây.`);
  }
});

test('a score without a price says so; an older server that counted it as free is not believed', () => {
  const none = new Set(), unpriced = new Set(['m']);
  assert.equal(unpricedScore({ id: 'm', components: { cost: null }, priceUnset: true }, none), 'left out');
  assert.equal(unpricedScore({ id: 'm', components: { cost: null } }, none), 'no data', 'the price is entered, but no run was counted with it');
  assert.equal(unpricedScore({ id: 'm', components: { cost: 0 }, priceUnset: true }, unpriced), 'left out');
  assert.equal(unpricedScore({ id: 'm', components: { cost: 1 } }, unpriced), 'counted');
  assert.equal(unpricedScore({ id: 'm', components: { cost: 1 } }, none), null);
});
