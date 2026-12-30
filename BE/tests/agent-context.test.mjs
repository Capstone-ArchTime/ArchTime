import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { agentContextFor, buildAgentsMd, hashAgentToken, newAgentToken, tokenDays, COMMIT_CONVENTION } from '../src/domain/agent/context.ts';
import { AgentContextUseCases, AgentTokenUseCases, assertMayRead, MAX_ACTIVE_TOKENS } from '../src/application/use-cases/agent/AgentUseCases.ts';
import { MongoAgentTokenRepository, AgentTokenModel } from '../src/infrastructure/repositories/MongoAgentTokenRepository.ts';
import { AppError } from '../src/shared/errors/AppError.ts';

// D7 — agent context API (RF-09, UC-42 – UC-44, BR-30, BR-31): project tokens stored as a hash, expiring within 90 days
// and revocable; for one file, the component, allowed / forbidden dependencies, ADRs and commit convention, no code.

const workspace = () => ({
  revision: 7,
  diagram: {
    components: [
      { id: 'web', name: 'Web', kind: 'UI', description: 'The pages', pathPrefixes: ['FE/src'] },
      { id: 'billing', name: 'Billing', kind: 'Service', description: 'Invoices | payments', pathPrefixes: ['BE/src/billing'] },
      { id: 'orders', name: 'Orders', kind: 'Service', description: 'Order lifecycle', pathPrefixes: ['BE/src/orders'] },
      { id: 'db', name: 'Database', kind: 'Database', description: 'Persistence', pathPrefixes: ['BE/src/db'] },
      { id: 'legacy', name: 'Legacy', kind: 'Service', description: '', pathPrefixes: ['BE/src/billing/legacy'] },
    ],
    dependencies: [
      { id: 'e1', source: 'billing', target: 'db', label: 'SQL' },
      { id: 'e2', source: 'billing', target: 'orders', label: '' },
      { id: 'e3', source: 'web', target: 'billing', label: 'HTTPS' },
    ],
    revision: 7, confirmedAt: new Date('2026-11-10T00:00:00Z'), baselineCommit: 'abc1234def',
  },
  rules: [
    { id: 'r1', name: 'Billing never reads Orders', source: 'billing', target: 'Orders', constraint: 'forbidden', severity: 'error', rationale: 'Events only.', enabled: true },
    { id: 'r2', name: 'Billing writes through the database', source: 'Billing', target: 'db', constraint: 'required', severity: 'warning', rationale: '', enabled: true },
    { id: 'r3', name: 'Web never touches the database', source: 'web', target: 'db', constraint: 'forbidden', severity: 'error', rationale: 'Go through the API.', enabled: true },
    { id: 'r4', name: 'Switched off', source: 'billing', target: 'web', constraint: 'forbidden', severity: 'error', rationale: '', enabled: false },
  ],
  decisions: [
    { id: 'a1', number: 1, title: 'Invoices are immutable', status: 'Accepted', decision: 'Corrections are new invoices.', consequences: 'More rows.', componentIds: ['billing'] },
    { id: 'a2', number: 2, title: 'Old pricing', status: 'Deprecated', decision: 'x', consequences: '', componentIds: ['billing'] },
    { id: 'a3', number: 3, title: 'Card payments via a gateway', status: 'Proposed', decision: 'Use the gateway SDK.', consequences: '', componentIds: ['billing', 'web'] },
    { id: 'a4', number: 4, title: 'Orders own the cart', status: 'Accepted', decision: 'y', consequences: '', componentIds: ['orders'] },
  ],
});

test('the context names the file\'s component by the longest prefix, normalizing the path', () => {
  const ctx = agentContextFor('./BE\\src\\billing\\invoice.ts', workspace());
  assert.equal(ctx.file, 'BE/src/billing/invoice.ts');
  assert.deepEqual(ctx.component, { id: 'billing', name: 'Billing', kind: 'Service', description: 'Invoices | payments', pathPrefixes: ['BE/src/billing'] });
  assert.equal(agentContextFor('BE/src/billing/legacy/old.ts', workspace()).component.id, 'legacy');
  assert.deepEqual(ctx.diagram, { confirmedAt: '2026-11-10T00:00:00.000Z', baselineCommit: 'abc1234def', revision: 7 });
});

test('allowed: declared or required; forbidden: enabled rules, and a forbidden rule wins over a declared dependency', () => {
  const ctx = agentContextFor('BE/src/billing/invoice.ts', workspace());
  assert.deepEqual(ctx.allowedDependencies, [{ id: 'db', name: 'Database', kind: 'Database', reason: 'declared' }]);
  assert.deepEqual(ctx.forbiddenDependencies, [{ id: 'orders', name: 'Orders', kind: 'Service', rule: 'Billing never reads Orders', severity: 'error', rationale: 'Events only.' }]);
  const db = agentContextFor('BE/src/db/client.ts', workspace());
  assert.deepEqual(db.forbiddenCallers.map(c => [c.name, c.rule]), [['Web', 'Web never touches the database']]);
});

test('a required dependency the diagram does not declare is still allowed, with its rule', () => {
  const ws = workspace();
  ws.diagram.dependencies = ws.diagram.dependencies.filter(d => d.id !== 'e1');
  assert.deepEqual(agentContextFor('BE/src/billing/a.ts', ws).allowedDependencies, [{ id: 'db', name: 'Database', kind: 'Database', reason: 'required', rule: 'Billing writes through the database' }]);
});

test('design decisions about the component, newest first, deprecated ones left out; the commit convention comes along', () => {
  const ctx = agentContextFor('BE/src/billing/invoice.ts', workspace());
  assert.deepEqual(ctx.decisions.map(d => [d.number, d.status]), [[3, 'Proposed'], [1, 'Accepted']]);
  assert.equal(ctx.commitConvention, COMMIT_CONVENTION);
  assert.ok(ctx.guidance.some(g => /adds or removes.*Arch-Change/.test(g) && /none only when/.test(g)));
});

test('a file no prefix covers gets no component and is told to ask; a path outside the repository is refused', () => {
  const ctx = agentContextFor('scripts/seed.ts', workspace());
  assert.equal(ctx.component, null);
  assert.deepEqual([ctx.allowedDependencies, ctx.forbiddenDependencies, ctx.decisions], [[], [], []]);
  assert.match(ctx.guidance[0], /Ask a project manager/);
  for (const bad of ['../etc/passwd', '', 'C:/x', 42]) assert.equal(agentContextFor(bad, workspace()), null);
});

test('FE-16-TC01 (F-15): the context holds names, paths and decisions only: no field carries source code (BR-31)', () => {
  const ctx = agentContextFor('BE/src/billing/invoice.ts', workspace());
  const keys = new Set();
  JSON.stringify(ctx, (k, v) => { keys.add(k); return v; });
  for (const k of ['source', 'code', 'content', 'diff', 'body', 'text']) assert.ok(!keys.has(k), k);
});

test('AGENTS.md lists components with their paths, allowed dependencies, enabled rules, live decisions, the convention and the API', () => {
  const md = buildAgentsMd('Shop', workspace(), 'https://archtime.example/api/');
  assert.match(md, /^# AGENTS\.md — Shop/);
  assert.match(md, /confirmed 2026-11-10, revision 7, baseline commit abc1234/);
  assert.ok(md.includes('| Billing | Service | `BE/src/billing` | Invoices \\| payments |'), 'pipes escaped in table cells');
  assert.ok(md.includes('- Billing → Database (SQL)'));
  assert.ok(md.includes('**Forbidden** (error): Billing → Orders — Billing never reads Orders. Events only.'));
  assert.ok(!md.includes('Switched off'));
  assert.ok(md.includes('**ADR-1 Invoices are immutable** (Accepted; Billing)') && !md.includes('Old pricing'));
  assert.ok(md.includes('Arch-Change:'));
  assert.ok(md.includes('"https://archtime.example/api/agent/context?file=<path/in/repo>"'));
});

test('tokens: atk_ followed by 256 random bits; only the hash is kept, with a short prefix; 1 to 90 days, 30 by default', () => {
  const a = newAgentToken(), b = newAgentToken();
  assert.match(a.token, /^atk_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a.token, b.token);
  assert.equal(a.hash, hashAgentToken(a.token));
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.equal(a.prefix, a.token.slice(0, 10));
  assert.deepEqual([undefined, '', 1, 90, '45'].map(tokenDays), [30, 30, 1, 90, 45]);
  assert.deepEqual([0, 91, 1.5, 'x', -3].map(tokenDays), [null, null, null, null, null]);
});

// ── Use cases with an in-memory repository ───────────────────────────────────

function memoryTokens() {
  const rows = [], secrets = new Map();
  return {
    rows, secrets,
    async create(t, plain) {
      const row = { ...t, id: `t${rows.length + 1}`, revealable: !!plain };
      rows.push(row); if (plain) secrets.set(row.id, plain);
      return { ...row };
    },
    async listByProject(p) { return rows.filter(r => r.projectId === p).map(r => ({ ...r })); },
    async findByHash(h) { const r = rows.find(x => x.tokenHash === h); return r ? { ...r } : null; },
    async secretOf(p, id) { const r = rows.find(x => x.id === id && x.projectId === p); return r ? { token: { ...r }, secret: secrets.get(id) ?? null } : null; },
    async revoke(p, id, by, at) { const r = rows.find(x => x.id === id && x.projectId === p && !x.revokedAt); if (!r) return null; Object.assign(r, { revokedAt: at, revokedBy: by }); return { ...r }; },
    async remove(p, id, now) {
      const i = rows.findIndex(x => x.id === id && x.projectId === p && (x.revokedAt || x.expiresAt <= now));
      return i < 0 ? null : { ...rows.splice(i, 1)[0] };
    },
    async removeInactive(p, now) {
      const before = rows.length;
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].projectId === p && (rows[i].revokedAt || rows[i].expiresAt <= now)) rows.splice(i, 1);
      return before - rows.length;
    },
    async touch(id, at) { const r = rows.find(x => x.id === id); if (r) r.lastUsedAt = at; },
    async countActive(p, now) { return rows.filter(r => r.projectId === p && !r.revokedAt && r.expiresAt > now).length; },
  };
}
const projects = { findById: async id => (['p1', 'p2'].includes(id) ? { id, name: id === 'p1' ? 'Shop' : 'Other' } : null) };

test('FE-16-TC02 (F-15): creating a token: in the answer, never the hash afterwards, expiry within 90 days, audited', async () => {
  let now = new Date('2026-11-15T00:00:00Z');
  const repo = memoryTokens(), audit = [];
  const uc = new AgentTokenUseCases(repo, projects, async e => { audit.push(e); }, () => now);
  const { token, record } = await uc.create({ projectId: 'p1', userId: 'u1', name: ' Claude on CI ', expiresInDays: 90 });
  assert.match(token, /^atk_/);
  assert.equal(repo.rows[0].tokenHash, hashAgentToken(token));
  assert.ok(!('tokenHash' in record) && !JSON.stringify(record).includes(token));
  assert.deepEqual([record.name, record.status, record.expiresAt.toISOString()], ['Claude on CI', 'active', '2027-02-13T00:00:00.000Z']);
  assert.deepEqual(audit.map(a => [a.action, a.userId, a.targetId, a.details.prefix]), [['AGENT_TOKEN_CREATE', 'u1', 'p1', record.prefix]]);
  assert.ok(!JSON.stringify(audit).includes(token), 'the token never reaches the audit log');
  const listed = await uc.list('p1');
  assert.ok(!JSON.stringify(listed).includes(repo.rows[0].tokenHash));
  now = new Date('2027-03-01T00:00:00Z');
  assert.equal((await uc.list('p1'))[0].status, 'expired');
});

test('creating a token refuses a missing name, a bad expiry, an unknown project, and more than the active limit', async () => {
  const uc = new AgentTokenUseCases(memoryTokens(), projects);
  await assert.rejects(uc.create({ projectId: 'p1', userId: 'u', name: '  ' }), e => e.statusCode === 400);
  await assert.rejects(uc.create({ projectId: 'p1', userId: 'u', name: 'x', expiresInDays: 365 }), e => e.statusCode === 400 && /1 to 90 days/.test(e.message));
  await assert.rejects(uc.create({ projectId: 'nope', userId: 'u', name: 'x' }), e => e.statusCode === 404);
  for (let i = 0; i < MAX_ACTIVE_TOKENS; i++) await uc.create({ projectId: 'p1', userId: 'u', name: `t${i}` });
  await assert.rejects(uc.create({ projectId: 'p1', userId: 'u', name: 'one more' }), e => e.statusCode === 409);
});

test('SM-12 active -> expired: authenticate takes only a known, unexpired, unrevoked token of an existing project, and it binds that project', async () => {
  let now = new Date('2026-11-15T00:00:00Z');
  const repo = memoryTokens();
  const uc = new AgentTokenUseCases(repo, projects, undefined, () => now);
  const { token, record } = await uc.create({ projectId: 'p1', userId: 'u', name: 'agent', expiresInDays: 1 });
  assert.deepEqual(await uc.authenticate(`Bearer ${token}`), { tokenId: record.id, projectId: 'p1', taskKeys: [] });
  await new Promise(r => setImmediate(r));
  assert.deepEqual(repo.rows[0].lastUsedAt, now);
  for (const [header, pattern] of [[undefined, /Bearer atk_/], ['Bearer eyJhbGciOi.jwt.token', /Bearer atk_/], [`Bearer ${newAgentToken().token}`, /not known/], [token, /Bearer atk_/]]) {
    await assert.rejects(uc.authenticate(header), e => e instanceof AppError && e.statusCode === 401 && pattern.test(e.message), String(header));
  }
  now = new Date('2026-11-16T00:00:01Z');
  await assert.rejects(uc.authenticate(`Bearer ${token}`), e => e.statusCode === 401 && /expired/.test(e.message));
});

test('FE-16-TC03 (F-15), SM-12 active -> revoked: revoking takes effect at once, only in its own project, and is audited', async () => {
  const repo = memoryTokens(), audit = [];
  const uc = new AgentTokenUseCases(repo, projects, async e => { audit.push(e); });
  const { token, record } = await uc.create({ projectId: 'p1', userId: 'u', name: 'agent' });
  await assert.rejects(uc.revoke('p2', record.id, 'u2'), e => e.statusCode === 404);
  const revoked = await uc.revoke('p1', record.id, 'u2');
  assert.equal(revoked.status, 'revoked');
  await assert.rejects(uc.authenticate(`Bearer ${token}`), e => e.statusCode === 401 && /revoked/.test(e.message));
  await assert.rejects(uc.revoke('p1', record.id, 'u2'), e => e.statusCode === 404, 'not twice');
  assert.deepEqual(audit.map(a => a.action), ['AGENT_TOKEN_CREATE', 'AGENT_TOKEN_REVOKE']);
  // A token whose project was deleted stops working too.
  const gone = new AgentTokenUseCases(repo, { findById: async () => null });
  const other = await uc.create({ projectId: 'p1', userId: 'u', name: 'b' });
  await assert.rejects(gone.authenticate(`Bearer ${other.token}`), e => e.statusCode === 401 && /no longer exists/.test(e.message));
});

test('UC-44 delete: only a revoked or expired token leaves the list, one at a time or all at once, never in another project, and it is audited', async () => {
  let now = new Date('2026-11-15T00:00:00Z');
  const repo = memoryTokens(), audit = [];
  const uc = new AgentTokenUseCases(repo, projects, async e => { audit.push(e); }, () => now);
  const live = (await uc.create({ projectId: 'p1', userId: 'u', name: 'live', expiresInDays: 90 })).record;
  await uc.create({ projectId: 'p1', userId: 'u', name: 'old', expiresInDays: 1 });
  const gone = (await uc.create({ projectId: 'p1', userId: 'u', name: 'gone' })).record;
  const elsewhere = (await uc.create({ projectId: 'p2', userId: 'u', name: 'p2', expiresInDays: 1 })).record;
  await uc.revoke('p1', gone.id, 'u');

  await assert.rejects(uc.remove('p1', live.id, 'u'), e => e.statusCode === 409 && /Revoke it first/.test(e.message), 'an active token is revoked first');
  await assert.rejects(uc.remove('p2', gone.id, 'u'), e => e.statusCode === 404, 'not from another project');
  await assert.rejects(uc.remove('p1', 'nope', 'u'), e => e.statusCode === 404);
  assert.deepEqual(await uc.remove('p1', gone.id, 'u2'), { id: gone.id });
  await assert.rejects(uc.remove('p1', gone.id, 'u2'), e => e.statusCode === 404, 'not twice');
  assert.deepEqual((await uc.list('p1')).map(t => t.name), ['live', 'old']);

  assert.deepEqual(await uc.removeInactive('p1', 'u2'), { deleted: 0 }, 'nothing expired yet');
  now = new Date('2026-11-17T00:00:00Z');
  assert.deepEqual(await uc.removeInactive('p1', 'u2'), { deleted: 1 });
  assert.deepEqual((await uc.list('p1')).map(t => t.name), ['live'], 'the active one stays');
  assert.equal((await uc.list('p2'))[0].id, elsewhere.id, 'another project is untouched');
  assert.deepEqual(audit.filter(a => a.action === 'AGENT_TOKEN_DELETE').map(a => [a.userId, a.targetId, a.details.name ?? a.details.count]),
    [['u2', 'p1', 'gone'], ['u2', 'p1', 1]]);
});

test('UC-44 show again: a working token of the workspace, audited without the token; never a revoked, expired, foreign or unreadable one', async () => {
  let now = new Date('2026-11-15T00:00:00Z');
  const repo = memoryTokens(), audit = [];
  const uc = new AgentTokenUseCases(repo, projects, async e => { audit.push(e); }, () => now);
  const { token, record } = await uc.create({ projectId: 'p1', userId: 'u', name: 'agent', expiresInDays: 1 });
  assert.equal(record.revealable, true);
  const shown = await uc.reveal('p1', record.id, 'u2');
  assert.equal(shown.token, token);
  assert.equal(shown.record.id, record.id);
  assert.ok(!('tokenHash' in shown.record));
  assert.deepEqual(audit.filter(a => a.action === 'AGENT_TOKEN_REVEAL').map(a => [a.userId, a.targetId, a.details.tokenId]), [['u2', 'p1', record.id]]);
  assert.ok(!JSON.stringify(audit).includes(token), 'the token never reaches the audit log');

  await assert.rejects(uc.reveal('p2', record.id, 'u'), e => e.statusCode === 404, 'not from another workspace');
  await assert.rejects(uc.reveal('p1', 'nope', 'u'), e => e.statusCode === 404);
  // A copy that is not this token (swapped in the database) is not shown.
  const other = await uc.create({ projectId: 'p1', userId: 'u', name: 'other' });
  repo.secrets.set(other.record.id, token);
  await assert.rejects(uc.reveal('p1', other.record.id, 'u'), e => e.statusCode === 409 && /no readable copy/.test(e.message));
  // A token from before copies were kept has none.
  repo.secrets.delete(other.record.id);
  await assert.rejects(uc.reveal('p1', other.record.id, 'u'), e => e.statusCode === 409 && /Create a new token/.test(e.message));
  await uc.revoke('p1', other.record.id, 'u');
  await assert.rejects(uc.reveal('p1', other.record.id, 'u'), e => e.statusCode === 409 && /no longer works/.test(e.message), 'revoked');
  now = new Date('2026-11-17T00:00:00Z');
  await assert.rejects(uc.reveal('p1', record.id, 'u'), e => e.statusCode === 409 && /no longer works/.test(e.message), 'expired');
  assert.equal(audit.filter(a => a.action === 'AGENT_TOKEN_REVEAL').length, 1, 'only the look that showed something is audited');
});

test('context and AGENTS.md need a confirmed diagram and a file inside the repository', async () => {
  const confirmed = workspace(), draft = { ...workspace(), diagram: { ...workspace().diagram, confirmedAt: null } };
  const uc = ws => new AgentContextUseCases({ findByProjectId: async () => ws }, projects, 'http://api');
  await assert.rejects(uc(draft).context('p1', 'BE/src/billing/a.ts'), e => e.statusCode === 409 && /not confirmed/.test(e.message));
  await assert.rejects(uc(draft).agentsMd('p1'), e => e.statusCode === 409);
  await assert.rejects(uc(confirmed).context('p1', undefined), e => e.statusCode === 400 && /\?file=/.test(e.message));
  await assert.rejects(uc(confirmed).context('p1', '../../etc/passwd'), e => e.statusCode === 400);
  assert.equal((await uc(confirmed).context('p1', 'BE/src/orders/cart.ts')).component.name, 'Orders');
  const md = await uc(confirmed).agentsMd('p1');
  assert.equal(md.filename, 'AGENTS.md');
  assert.match(md.content, /# AGENTS\.md — Shop/);
});

// ── Mongo repository (skipped without a local MongoDB) ───────────────────────

const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
const dbName = `archtime_test_agent_${randomUUID().slice(0, 8)}`;
let connected = false;
before(async () => {
  try { await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 }); await AgentTokenModel.syncIndexes(); connected = true; } catch { connected = false; }
});
after(async () => { if (connected) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

test('the Mongo repository keeps the hash and an encrypted copy only, finds by hash, revokes once and counts active tokens', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  const repo = new MongoAgentTokenRepository();
  const now = new Date('2026-11-15T00:00:00Z');
  const { token, hash, prefix } = newAgentToken();
  const base = { projectId: 'p1', name: 'a', prefix, createdBy: 'u', createdAt: now, revokedAt: null, revokedBy: null, lastUsedAt: null };
  const saved = await repo.create({ ...base, tokenHash: hash, expiresAt: new Date('2026-12-15T00:00:00Z') }, token);
  const old = await repo.create({ ...base, tokenHash: newAgentToken().hash, expiresAt: new Date('2026-11-01T00:00:00Z') });
  const stored = await AgentTokenModel.findById(saved.id).lean();
  assert.ok(!JSON.stringify(stored).includes(token), 'never in plain text');
  assert.ok(stored.secret.ciphertext && stored.secret.iv && stored.secret.tag);
  assert.deepEqual([saved.revealable, old.revealable, 'secret' in saved], [true, false, false], 'the copy never leaves the repository');
  assert.equal((await repo.secretOf('p1', saved.id)).secret, token);
  assert.equal((await repo.secretOf('p1', old.id)).secret, null, 'no copy kept');
  assert.equal(await repo.secretOf('p2', saved.id), null, 'not from another project');
  assert.equal(await repo.secretOf('p1', 'not-an-id'), null);
  await AgentTokenModel.updateOne({ _id: old.id }, { $set: { secret: { ciphertext: 'AAAA', iv: 'AAAAAAAAAAAAAAAA', tag: 'AAAAAAAAAAAAAAAAAAAAAA==' } } });
  assert.equal((await repo.secretOf('p1', old.id)).secret, null, 'an unreadable copy is no copy');
  assert.ok(!('secret' in (await repo.listByProject('p1'))[0]));
  assert.equal((await repo.findByHash(hash)).id, saved.id);
  assert.equal(await repo.countActive('p1', now), 1);
  await assert.rejects(repo.create({ ...base, tokenHash: hash, expiresAt: now }), /duplicate key/);
  assert.equal(await repo.revoke('p2', saved.id, 'u', now), null);
  assert.equal(await repo.revoke('p1', 'not-an-id', 'u', now), null);
  assert.ok((await repo.revoke('p1', saved.id, 'u', now)).revokedAt);
  assert.equal(await repo.revoke('p1', saved.id, 'u', now), null);
  assert.equal(await repo.countActive('p1', now), 0);
});

test('the Mongo repository deletes only revoked or expired tokens of the project', async t => {
  if (!connected) return t.skip('MongoDB is not reachable');
  const repo = new MongoAgentTokenRepository();
  const now = new Date('2026-11-15T00:00:00Z');
  const make = (projectId, extra) => repo.create({ projectId, name: 'x', tokenHash: newAgentToken().hash, prefix: 'atk_x', createdBy: 'u', createdAt: now,
    expiresAt: new Date('2026-12-15T00:00:00Z'), revokedAt: null, revokedBy: null, lastUsedAt: null, ...extra });
  const live = await make('d1'), revoked = await make('d1', { revokedAt: now });
  await make('d1', { expiresAt: new Date('2026-11-01T00:00:00Z') });
  const other = await make('d2', { revokedAt: now });
  assert.equal(await repo.remove('d1', live.id, now), null, 'an active token stays');
  assert.equal(await repo.remove('d1', other.id, now), null, 'another project');
  assert.equal(await repo.remove('d1', 'not-an-id', now), null);
  assert.equal((await repo.remove('d1', revoked.id, now)).id, revoked.id);
  assert.equal(await repo.removeInactive('d1', now), 1);
  assert.deepEqual((await repo.listByProject('d1')).map(x => x.id), [live.id]);
  assert.equal((await repo.listByProject('d2')).length, 1);
});

test('a token can be limited to task keys: kept, shown, audited; a limit that is no list of keys is refused, never read as none', async () => {
  const audit = [], uc = new AgentTokenUseCases(memoryTokens(), projects, async e => { audit.push(e); });
  const { token, record } = await uc.create({ projectId: 'p1', userId: 'u', name: 'T47', taskKeys: [' t47 ', 'T47'] });
  assert.deepEqual(record.taskKeys, ['T47']);
  assert.deepEqual((await uc.authenticate(`Bearer ${token}`)).taskKeys, ['T47']);
  assert.deepEqual(audit.at(-1).details.taskKeys, ['T47']);
  assert.ok(!JSON.stringify(audit).includes(token));
  for (const taskKeys of [[], 'T47', [''], [1], ['T47', null], ['a b'], Array(21).fill('T1'), {}]) {
    await assert.rejects(uc.create({ projectId: 'p1', userId: 'u', name: 'x', taskKeys }), e => e.statusCode === 400, JSON.stringify(taskKeys));
  }
  const open = await uc.create({ projectId: 'p1', userId: 'u', name: 'all' });
  assert.deepEqual([open.record.taskKeys, (await uc.authenticate(`Bearer ${open.token}`)).taskKeys], [[], []]);
});

test('every way in keeps to the limit: files, the overview and other tasks are 403', () => {
  assert.doesNotThrow(() => assertMayRead(['T47'], { task: 't47' }));
  for (const ask of ['file', 'overview', { task: 'T46' }, { task: undefined }, { task: ['T47'] }]) assert.throws(() => assertMayRead(['T47'], ask), e => e.statusCode === 403);
  for (const ask of ['file', 'overview', { task: 'T46' }]) assert.doesNotThrow(() => assertMayRead([], ask));
});
