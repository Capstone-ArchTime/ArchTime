import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { canRetryGitHub, getSignInOptions, githubFailure, githubFailureText, startGitHubSignIn, takeKeptSignIn } from '../src/features/github-sign-in.ts';
import { mockGlobal } from './mock-global.mjs';

const store = (start = []) => { const m = new Map(start); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), size: () => m.size }; };

test('leaving for GitHub sends only the fingerprint of a secret this tab keeps, and the secret is read once', async t => {
  mockGlobal(t, 'sessionStorage', store());
  let went;
  await startGitHubSignIn({ rememberMe: true, from: '/projects' }, url => { went = url; });
  const handoff = new URL(went).searchParams.get('handoff');
  const kept = takeKeptSignIn();
  assert.equal(handoff.length, 43);
  assert.equal(handoff, createHash('sha256').update(kept.secret).digest('base64url'));
  assert.ok(!went.includes(kept.secret));
  assert.deepEqual([kept.rememberMe, kept.from], [true, '/projects']);
  assert.deepEqual(takeKeptSignIn(), { rememberMe: false }, 'nothing is left behind');
});

test('without Web Crypto the sign-in still starts, the older way', async t => {
  mockGlobal(t, 'sessionStorage', store());
  mockGlobal(t, 'crypto', {});
  let went;
  await startGitHubSignIn({ rememberMe: false }, url => { went = url; });
  assert.match(went, /\/auth\/github$/);
  assert.equal(takeKeptSignIn().secret, undefined);
});

test('a damaged or older note of the sign-in page is not trusted', t => {
  mockGlobal(t, 'sessionStorage', store([['github-login', '{broken']]));
  assert.deepEqual(takeKeptSignIn(), { rememberMe: false });
  sessionStorage.setItem('github-login', JSON.stringify({ rememberMe: 'yes', from: 5 }));
  assert.deepEqual(takeKeptSignIn(), { rememberMe: false });
});

test('every failure says what happened; the account that needs linking and the blocked cookie say what to do next', () => {
  assert.equal(githubFailure('whatever'), 'failed');
  assert.equal(githubFailure(null), 'failed');
  assert.match(githubFailureText('email_exists').next, /Profile.*Link GitHub/);
  assert.match(githubFailureText('cookie').next, /password/);
  assert.equal(githubFailureText('cancelled').next, null);
  assert.deepEqual(['cancelled', 'network', 'invalid_state', 'unavailable', 'email_exists', 'no_email'].map(canRetryGitHub), [true, true, true, false, false, false]);
});

test('the sign-in options are read, and a server that does not know them switches nothing off', async t => {
  let answer = () => Response.json({ data: { github: false, email: true } });
  t.mock.method(globalThis, 'fetch', async () => answer());
  assert.deepEqual(await getSignInOptions(), { github: false, email: true });
  for (const other of [() => new Response('', { status: 404 }), () => Response.json({ data: {} }), () => new Response('<html>'), () => { throw new TypeError('offline'); }]) { answer = other; assert.equal(await getSignInOptions(), null); }
});
