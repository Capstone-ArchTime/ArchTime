import './setup-env.mjs';
// The steps of GitHub sign-in outlive a restart and are shared by several servers: each is used once, whoever asks and
// however many ask at the same moment. Real MongoDB; GitHub is a stand-in on this machine.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import { createGitHubRouter, signInOptions } from '../src/presentation/routes/github.routes.ts';
import { AUTH_LIMITS, githubStartAllowed } from '../src/presentation/middlewares/authRateLimits.ts';
import { MAX_WAITING_FLOWS, MongoOAuthFlowStore } from '../src/infrastructure/repositories/MongoOAuthFlowStore.ts';
import { OAuthFlowModel } from '../src/infrastructure/database/models/OAuthFlowModel.ts';
import { GitHubIdentityService } from '../src/infrastructure/services/GitHubIdentityService.ts';
import { ConflictError } from '../src/shared/errors/AppError.ts';
import { parseGitHubUrl } from '../src/config/env.ts';

const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
let connected = false;
before(async () => {
  try { await mongoose.connect(uri, { dbName: `archtime_test_ghflow_${randomUUID().slice(0, 8)}`, serverSelectionTimeoutMS: 1500 }); await OAuthFlowModel.syncIndexes(); connected = true; } catch { connected = false; }
});
after(async () => { if (connected) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const FE = 'http://localhost:5173';
const s256 = text => createHash('sha256').update(text).digest('base64url');
const listen = async app => { const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r)); return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)) }; };

/** One server instance; a new one with the same database is the server after a restart, or another beside it. */
async function instance({ web, api, login = async () => 'user1', callback = 'http://localhost:4000/api/auth/github/callback', cors = FE, mayStart } = {}) {
  const config = { githubClientId: 'id', githubClientSecret: 'client-secret', githubCallbackUrl: callback, corsOrigin: cors, githubWebUrl: web };
  const identity = web ? new GitHubIdentityService('id', 'client-secret', callback, fetch, { web, api }) : { identify: async () => ({ id: '1', email: 'a@b.test', name: 'A' }) };
  const app = express(); app.use(express.json());
  app.use('/api/auth/github', createGitHubRouter(config, identity, { execute: login }, { findById: async id => ({ id, role: 'developer-analyst', isVerified: true, tokenVersion: 0 }) },
    { generateTokens: id => ({ accessToken: `access-${id}`, refreshToken: 'refresh' }) }, undefined, new MongoOAuthFlowStore(), mayStart));
  const { base, close } = await listen(app);
  const call = (path, options = {}) => fetch(`${base}/api/auth/github${path}`, { redirect: 'manual', ...options });
  return { close, call,
    start: async query => { const res = await call(`/${query ?? ''}`); return { res, cookie: res.headers.get('set-cookie')?.split(';')[0], state: new URL(res.headers.get('location')).searchParams.get('state'), to: new URL(res.headers.get('location')) }; },
    callback: (state, cookie, more = '&code=good') => call(`/callback?state=${state}${more}`, { headers: cookie ? { cookie } : {} }),
    exchange: (body, { cookie, origin = FE } = {}) => call('/exchange', { method: 'POST', headers: { 'Content-Type': 'application/json', origin, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }) };
}
const hashOf = res => new URLSearchParams(new URL(res.headers.get('location')).hash.slice(1));

test('a sign-in started before a restart ends after it, each step on another server', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  const [a, b, c] = [await instance(), await instance(), await instance()];
  try {
    const { cookie, state } = await a.start();
    await a.close();
    const code = hashOf(await b.callback(state, cookie)).get('code');
    assert.ok(code);
    const tokens = await c.exchange({ code }, { cookie });
    assert.equal((await tokens.json()).data.accessToken, 'access-user1');
    assert.equal(await OAuthFlowModel.countDocuments(), 0, 'nothing is left of a finished sign-in');
  } finally { await b.close(); await c.close(); }
});

test('of many who use one step at once, on two servers, exactly one gets it', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  let signIns = 0;
  const login = async () => { signIns++; return 'user1'; }, a = await instance({ login }), b = await instance({ login });
  try {
    const { cookie, state } = await a.start();
    const back = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).callback(state, cookie)));
    const codes = back.map(r => hashOf(r)).filter(h => h.get('code')).map(h => h.get('code'));
    assert.equal(codes.length, 1); assert.equal(signIns, 1);
    assert.equal(back.filter(r => hashOf(r).get('error') === 'invalid_state').length, 19);
    const swaps = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).exchange({ code: codes[0] }, { cookie })));
    assert.deepEqual(swaps.map(r => r.status).sort(), [200, ...Array(19).fill(401)]);
  } finally { await a.close(); await b.close(); }
});

test('a step is over when its time is, before MongoDB has removed it', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  let now = Date.now();
  const store = new MongoOAuthFlowStore(() => now), token = await store.put('state', { verifier: 'v' }, { ttlMs: 60_000, proof: 'p' });
  now += 60_001;
  assert.equal(await store.take('state', token, 'p'), null);
  const again = await store.put('state', { verifier: 'v' }, { ttlMs: 60_000, proof: 'p' });
  assert.equal(await store.take('state', again, 'other'), null, 'a wrong proof');
  assert.equal(await store.take('state', again), null, 'no proof');
  assert.equal(await store.take('handoff', again, 'p'), null, 'the code of another step');
  assert.deepEqual(await store.take('state', again, 'p'), { verifier: 'v' }, 'none of these used it up');
  const ttl = (await OAuthFlowModel.listIndexes()).find(i => i.key.expiresAt);
  assert.equal(ttl.expireAfterSeconds, 0);
  const small = new MongoOAuthFlowStore(() => now, { state: 1, handoff: 1, link: 1, 'link-confirm': 1 });
  assert.ok(await small.put('state', {}, { ttlMs: 1000 }));
  assert.equal(await small.put('state', {}, { ttlMs: 1000 }), null, 'a flood is refused');
  for (const kind of ['handoff', 'link', 'link-confirm']) assert.ok(await small.put(kind, {}, { ttlMs: 1000 }), `starts nobody finishes leave room for ${kind}`);
  now += 1001;
  assert.ok(await small.put('state', {}, { ttlMs: 1000 }), 'what is over takes no room');
  await OAuthFlowModel.deleteMany({});
});

test('one address that starts too many sign-ins is told so on the page, keeps no record, and can finish what it began', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  const counts = new Map(), { limit, windowSeconds } = AUTH_LIMITS.githubStart.ip;
  assert.ok(limit < MAX_WAITING_FLOWS.state / 10 && windowSeconds >= 600, 'one address stays far below what everybody shares');
  const limiter = { hit: async (key, max) => { const n = (counts.get(key) ?? 0) + 1; counts.set(key, n); return { allowed: n <= max }; } };
  const a = await instance({ mayStart: githubStartAllowed(limiter) });
  try {
    const { cookie, state } = await a.start();
    for (let i = 1; i < limit; i++) await limiter.hit([...counts.keys()][0], limit);
    const before = await OAuthFlowModel.countDocuments(), refused = await a.call('/');
    assert.equal(refused.status, 302); assert.equal(hashOf(refused).get('error'), 'busy');
    assert.equal(await OAuthFlowModel.countDocuments(), before);
    assert.ok(hashOf(await a.callback(state, cookie)).get('code'));
  } finally { await a.close(); await OAuthFlowModel.deleteMany({}); }
});

test('the database holds no code, cookie, verifier or account that could be used', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  const a = await instance({ login: async () => 'account-42' });
  try {
    const { cookie, state } = await a.start(), open = JSON.stringify(await OAuthFlowModel.find().lean());
    for (const secret of [state, cookie.split('=')[1]]) assert.ok(!open.includes(secret));
    assert.ok(!/verifier/.test(open));
    const code = hashOf(await a.callback(state, cookie)).get('code'), handed = JSON.stringify(await OAuthFlowModel.find().lean());
    for (const secret of [code, 'account-42', cookie.split('=')[1]]) assert.ok(!handed.includes(secret));
  } finally { await a.close(); await OAuthFlowModel.deleteMany({}); }
});

test("a page's own secret stands in for the cookie, and the cookie never for the secret", async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  const a = await instance();
  try {
    const secret = randomBytes(32).toString('base64url'), begin = async query => { const { cookie, state } = await a.start(query); return { cookie, code: hashOf(await a.callback(state, cookie)).get('code') }; };
    const { cookie, code } = await begin(`?handoff=${s256(secret)}`);
    const refused = async (body, options, kind = 'TOKEN_INVALID') => { const res = await a.exchange(body, options); assert.equal(res.status, 401); assert.equal((await res.json()).error.code, kind); };
    await refused({ code }, { cookie });
    await refused({ code, verifier: 'wrong' }, { cookie });
    for (const verifier of ['', null, 7, {}, s256(secret)]) await refused({ code, verifier }, { cookie });
    await refused({ code }, {}, 'COOKIE_MISSING');
    assert.equal((await a.exchange({ code, verifier: secret }, { cookie, origin: 'https://evil.example' })).status, 403);
    assert.equal((await a.exchange({ code, verifier: secret })).status, 200, 'without any cookie');
    await refused({ code, verifier: secret }, { cookie });
    // A page of an earlier version sends no secret; a flow it began is not finished by one.
    const old = await begin('');
    await refused({ code: old.code, verifier: secret }, { cookie: old.cookie });
    assert.equal((await a.exchange({ code: old.code }, { cookie: old.cookie })).status, 200);
    for (const bad of ['?handoff=short', '?handoff=', `?handoff=${s256('a')}&handoff=${s256('b')}`, `?handoff=${'!'.repeat(43)}`])
      assert.equal(hashOf(await a.call(`/${bad}`)).get('error'), 'invalid_state', bad);
  } finally { await a.close(); }
});

test('behind one address the cookie is Lax, across two sites it is None', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  for (const [callback, cors, want] of [
    ['https://app.example.org/api/auth/github/callback', 'https://app.example.org', /SameSite=Lax/], ['https://api.example.com/api/auth/github/callback', 'https://app.example.org', /SameSite=None/],
  ]) {
    const a = await instance({ callback, cors });
    try { const cookie = (await a.start()).res.headers.get('set-cookie'); assert.match(cookie, want); assert.match(cookie, /Secure/); assert.match(cookie, /HttpOnly/); } finally { await a.close(); }
  }
  await OAuthFlowModel.deleteMany({});
});

test('a whole sign-in against a stand-in of GitHub: PKCE is checked, and each failure has its own reason', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  const asked = new Map();
  let mode = 'ok';
  const gh = express(); gh.use(express.json());
  gh.get('/login/oauth/authorize', (req, res) => { const code = randomUUID(); asked.set(code, req.query); res.redirect(`${req.query.redirect_uri}?code=${code}&state=${req.query.state}`); });
  gh.post('/login/oauth/access_token', (req, res) => {
    if (mode === 'down') { res.status(503).send('unavailable'); return; }
    if (mode === 'html') { res.send('<html>'); return; }
    const q = asked.get(req.body.code); asked.delete(req.body.code);
    const ok = q && s256(req.body.code_verifier) === q.code_challenge && req.body.client_secret === 'client-secret' && req.body.redirect_uri === q.redirect_uri;
    res.json(ok ? { access_token: 'gho_stand_in' } : { error: 'bad_verification_code' });
  });
  gh.get('/user', (req, res) => res.status(req.headers.authorization === 'Bearer gho_stand_in' ? 200 : 401).json({ id: 42, login: 'octo' }));
  gh.get('/user/emails', (_req, res) => res.json([{ email: 'octo@example.test', primary: true, verified: mode !== 'no-email' }]));
  const github = await listen(gh);
  const seen = [], warn = console.warn; console.warn = (...line) => seen.push(line.join(' '));
  const a = await instance({ web: github.base, api: github.base, login: async person => { if (mode === 'exists') throw new ConflictError('taken'); assert.deepEqual(person, { id: '42', name: 'octo', email: 'octo@example.test' }); return 'octo-user'; } });
  const go = async () => {
    const { cookie, state, to } = await a.start();
    const code = new URL((await fetch(to, { redirect: 'manual' })).headers.get('location')).searchParams.get('code');
    return { cookie, code, done: hashOf(await a.callback(state, cookie, `&code=${code}`)) };
  };
  try {
    const { cookie, done } = await go();
    assert.equal((await (await a.exchange({ code: done.get('code') }, { cookie })).json()).data.accessToken, 'access-octo-user');
    for (const [now, reason] of [['no-email', 'no_email'], ['down', 'network'], ['html', 'network'], ['exists', 'email_exists']]) {
      mode = now;
      const failed = await go();
      assert.equal(failed.done.get('error'), reason, now);
      assert.ok(!seen.join('\n').includes(failed.code), 'no code in the log');
    }
    mode = 'ok';
    const { cookie: c2, state } = await a.start();
    assert.equal(hashOf(await a.callback(state, c2, '&code=invented')).get('error'), 'failed');
    await github.close();
    const { cookie: c3, state: s3 } = await a.start();
    assert.equal(hashOf(await a.callback(s3, c3, '&code=x')).get('error'), 'network');
    assert.ok(!/gho_|client-secret/.test(seen.join('\n')));
  } finally { console.warn = warn; await a.close(); }
});

test('what the sign-in page may offer, and where GitHub may be', async () => {
  const app = express();
  app.get('/on', signInOptions({ githubClientId: 'x', githubClientSecret: 'y' })); app.get('/off', signInOptions({ githubClientId: 'x', githubClientSecret: '' }));
  const { base, close } = await listen(app);
  try {
    assert.deepEqual((await (await fetch(`${base}/on`)).json()).data, { github: true, email: true });
    assert.deepEqual((await (await fetch(`${base}/off`)).json()).data, { github: false, email: true });
  } finally { await close(); }
  assert.equal(parseGitHubUrl('X', undefined, 'https://github.com'), 'https://github.com');
  assert.equal(parseGitHubUrl('X', 'http://127.0.0.1:9/', ''), 'http://127.0.0.1:9');
  assert.throws(() => parseGitHubUrl('X', 'http://github.example', ''), /https/);
  assert.throws(() => parseGitHubUrl('X', 'nonsense', ''), /web address/);
});

test('in production GitHub is only reached over https, also at an address of this machine', () => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    assert.throws(() => parseGitHubUrl('GITHUB_WEB_URL', 'http://127.0.0.1:9999', ''), /https/);
    assert.equal(parseGitHubUrl('GITHUB_WEB_URL', 'https://github.example.com/', ''), 'https://github.example.com');
  } finally { if (before === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = before; }
});
