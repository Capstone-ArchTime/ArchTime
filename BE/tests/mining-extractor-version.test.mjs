import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ARCH-07: snapshots keep the extractor version that read them, and a baseline read by another version is not diffed.
// Three states stay apart: no baseline, an incompatible baseline, and a comparison that found no change.

const src = (p) => pathToFileURL(path.resolve(import.meta.dirname, '../src', p)).href;
const { sameExtraction, baselineStatusOf } = await import(src('domain/mining/baseline.ts'));

test('graphs of different extractor versions compare only when neither has a Go file', () => {
  const ts = { nodes: [{ id: 'src/a.ts' }] };
  const go = { nodes: [{ id: 'cmd/main.go' }] };
  assert.equal(sameExtraction({ ...go, extractor: 'current' }, { ...go, extractor: 'current' }), true);
  assert.equal(sameExtraction(go, { ...go, extractor: 'v1' }), true, 'absent means v1');
  assert.equal(sameExtraction(go, { ...go, extractor: 'current' }), false);
  assert.equal(sameExtraction({ ...ts, extractor: 'current' }, go), false, 'a Go file on either side is enough');
  assert.equal(sameExtraction(ts, { ...ts, extractor: 'current' }), true, 'both versions read TypeScript alike');
});

test('the baseline status of snapshots mined before it was kept comes from their baseHash', () => {
  assert.equal(baselineStatusOf({ baseHash: 'abc' }), 'compared');
  assert.equal(baselineStatusOf({ baseHash: '' }), 'none');
  assert.equal(baselineStatusOf({}), 'none');
  assert.equal(baselineStatusOf({ baselineStatus: 'incompatible', baseHash: '' }), 'incompatible');
});

// --- in-memory stand-ins for the mongoose models the worker touches (as in mining-baseline.test.mjs) ---
let seq = 0;
function matches(doc, q = {}) {
  return Object.entries(q).every(([k, cond]) => {
    const v = doc[k];
    if (cond === null) return v === null || v === undefined;
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('$exists' in cond && (v !== undefined) !== cond.$exists) return false;
      if ('$ne' in cond) return cond.$ne === null ? v !== null && v !== undefined : String(v) !== String(cond.$ne);
      if ('$in' in cond) return cond.$in.map(String).includes(String(v));
      if ('$nin' in cond) return !cond.$nin.map(String).includes(String(v));
      if ('$lt' in cond) return v < cond.$lt;
      if ('$exists' in cond) return true;
    }
    return String(v) === String(cond);
  });
}
function collection() {
  const rows = [];
  const query = (result) => {
    const q = {
      select: () => q, populate: () => q, lean: () => q,
      sort: (s) => { const [[k, dir]] = Object.entries(s); result = [...result].sort((a, b) => (a[k] > b[k] ? 1 : -1) * dir); return q; },
      cursor: () => (async function* () { yield* result; })(),
      then: (res, rej) => Promise.resolve(result).then(res, rej),
    };
    return q;
  };
  const make = (d) => ({ _id: `id${++seq}`, ...d });
  return {
    rows,
    create: async (d) => { const x = Object.assign(make(d), { save: async () => x }); x.id = x._id; rows.push(x); return x; },
    insertMany: async (docs) => { docs.forEach((d) => rows.push(make(d))); return docs; },
    bulkWrite: async (ops) => {
      for (const { replaceOne } of ops) {
        const i = rows.findIndex((r) => matches(r, replaceOne.filter));
        if (i >= 0) rows[i] = { _id: rows[i]._id, ...replaceOne.replacement }; else rows.push(make(replaceOne.replacement));
      }
    },
    find: (q) => query(rows.filter((r) => matches(r, q))),
    findById: async (id) => rows.find((r) => r._id === String(id)) ?? null,
    findOne: (q) => {
      const qq = query(rows.filter((r) => matches(r, q)));
      const then = qq.then;
      qq.then = (res, rej) => then.call(qq, (list) => res(list[0] ?? null), rej);
      return qq;
    },
    exists: async (q) => (rows.some((r) => matches(r, q)) ? { _id: 1 } : null),
    updateOne: async (q, u) => { const r = rows.find((x) => matches(x, q)); if (r) Object.assign(r, u.$set); },
    updateMany: async (q, u) => { const hit = rows.filter((x) => matches(x, q)); hit.forEach((r) => Object.assign(r, u.$set)); return { modifiedCount: hit.length }; },
    deleteMany: async (q) => { for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], q)) rows.splice(i, 1); },
    countDocuments: async (q) => rows.filter((r) => matches(r, q)).length,
  };
}

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = 'true';
const savedEnv = { ARCHTIME_EXTRACTOR: process.env.ARCHTIME_EXTRACTOR, ARCHTIME_METHOD: process.env.ARCHTIME_METHOD };
delete process.env.ARCHTIME_EXTRACTOR;
delete process.env.ARCHTIME_METHOD;
test.after(() => {
  for (const [k, v] of Object.entries(savedEnv)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
});
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-extractor-'));
process.chdir(tmp);
const { ProjectModel } = await import(src('infrastructure/database/models/ProjectModel.ts'));
const { MiningJobModel } = await import(src('infrastructure/database/models/MiningJobModel.ts'));
const { SnapshotModel } = await import(src('infrastructure/database/models/SnapshotModel.ts'));
const { EvidenceModel } = await import(src('infrastructure/database/models/EvidenceModel.ts'));
const { CommitChangeModel } = await import(src('infrastructure/database/models/CommitChangeModel.ts'));
const { MiningService } = await import(src('infrastructure/services/MiningService.ts'));
const fakes = { project: collection(), job: collection(), snap: collection(), evid: collection() };
Object.assign(ProjectModel, { findById: fakes.project.findById, findOne: fakes.project.findOne, updateOne: fakes.project.updateOne });
Object.assign(MiningJobModel, { create: fakes.job.create, findById: fakes.job.findById, updateOne: fakes.job.updateOne, exists: fakes.job.exists, find: fakes.job.find });
Object.assign(SnapshotModel, { find: fakes.snap.find, findOne: fakes.snap.findOne, insertMany: fakes.snap.insertMany, bulkWrite: fakes.snap.bulkWrite, updateOne: fakes.snap.updateOne, updateMany: fakes.snap.updateMany, deleteMany: fakes.snap.deleteMany, countDocuments: fakes.snap.countDocuments });
Object.assign(EvidenceModel, { insertMany: fakes.evid.insertMany, deleteMany: fakes.evid.deleteMany });
// The changed files recorded for the onboarding hotspots (J1) are not what this file checks: nothing is recorded.
Object.assign(CommitChangeModel, { find: () => ({ select: () => ({ lean: async () => [] }) }), bulkWrite: async () => ({}) });

const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x.io', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x.io' };
/** A repository whose commits are [date, { file: content }] pairs; returns its folder and the commit hashes, oldest first. */
function repository(name, commits) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  const git = (args, when) => execFileSync('git', args, { cwd: dir, env: when ? { ...env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : env, encoding: 'utf8' }).trim();
  git(['init', '-q', '-b', 'main']);
  commits.forEach(([when, files], i) => {
    for (const [file, body] of Object.entries(files)) {
      fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), body);
    }
    git(['add', '.']);
    git(['commit', '-q', '-m', `c${i}`], when);
  });
  return { dir, hashes: git(['log', '--reverse', '--format=%H']).split('\n') };
}
const settled = async (jobId) => {
  for (let i = 0; i < 400; i++) {
    const job = fakes.job.rows.find((j) => j._id === jobId);
    if (!['queued', 'running'].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('job did not finish');
};
const mine = async (project, request) => {
  const job = await settled(await MiningService.startMiningJob(project._id, 'u1', request));
  assert.equal(job.status, 'completed', job.error);
};
const range = (until, force = false) => ({ mode: 'range', since: new Date('2026-09-01T00:00:00Z'), until: new Date(until), force });
const asV1 = async (run) => { process.env.ARCHTIME_EXTRACTOR = 'v1'; try { await run(); } finally { delete process.env.ARCHTIME_EXTRACTOR; } };

// g0 domain; g1 order -> domain; g2 rest -> order; g3 docs only; g4 rest -> domain as well.
const go = repository('go', [
  ['2026-10-01T10:00:00Z', { 'go.mod': 'module example.com/shop\n\ngo 1.22\n', 'domain/order.go': 'package domain\n' }],
  ['2026-10-02T10:00:00Z', { 'order/service.go': 'package order\n\nimport "example.com/shop/domain"\n' }],
  ['2026-10-03T10:00:00Z', { 'rest/handler.go': 'package rest\n\nimport "example.com/shop/order"\n' }],
  ['2026-10-04T10:00:00Z', { 'README.md': '# shop\n' }],
  ['2026-10-05T10:00:00Z', { 'rest/handler.go': 'package rest\n\nimport (\n  "example.com/shop/domain"\n  "example.com/shop/order"\n)\n' }],
]);
const goProject = await fakes.project.create({ name: 'go', repoUrl: pathToFileURL(go.dir).href, visibility: 'public', userId: 'u1', status: 'PENDING' });
const snapOf = (projectId, hash) => fakes.snap.rows.find((r) => String(r.projectId) === String(projectId) && r.fullHash === hash);
const state = (projectId, hash) => {
  const s = snapOf(projectId, hash);
  return { extractor: s.extractor, status: s.baselineStatus, baseHash: s.baseHash, incompatibleBase: s.incompatibleBase ?? null, counts: [s.depAdded, s.depRemoved], archChanges: s.archChanges };
};
const evidenceOf = (hash) => fakes.evid.rows.filter((e) => e.commit === hash.substring(0, 7));
const [g0, g1, g2, g3, g4] = go.hashes;

test('a Go project mined with v1 and continued with the current extractor: the boundary is incompatible, not a burst of changes', async () => {
  await asV1(() => mine(goProject, range('2026-10-02T23:59:59Z')));
  assert.deepEqual(state(goProject._id, g0), { extractor: 'v1', status: 'none', baseHash: '', incompatibleBase: null, counts: [0, 0], archChanges: 0 });
  assert.deepEqual(state(goProject._id, g1), { extractor: 'v1', status: 'compared', baseHash: g0, incompatibleBase: null, counts: [0, 0], archChanges: 0 },
    'v1 finds no Go import: compared, and no change seen');

  await mine(goProject, { mode: 'remaining', force: false });
  assert.deepEqual(state(goProject._id, g2), { extractor: 'current', status: 'incompatible', baseHash: '', incompatibleBase: g1, counts: [0, 0], archChanges: 0 },
    'g1 was read by v1: not diffed, and the skipped baseline is kept for tracing');
  assert.deepEqual(evidenceOf(g2), [], 'no evidence for a change that was not measured');
  assert.deepEqual(state(goProject._id, g3), { extractor: 'current', status: 'compared', baseHash: g2, incompatibleBase: null, counts: [0, 0], archChanges: 0 },
    'zero changes: compared against g2 and nothing changed');
  assert.deepEqual(state(goProject._id, g4), { extractor: 'current', status: 'compared', baseHash: g3, incompatibleBase: null, counts: [1, 0], archChanges: 1 });
  assert.equal(evidenceOf(g4).length, 1);
});

test('a scan leaves an incompatible baseline as it is, without recounting it every time', async () => {
  const before = { ...snapOf(goProject._id, g2) };
  const loads = [];
  const findOne = SnapshotModel.findOne;
  SnapshotModel.findOne = (q) => { loads.push(q); return findOne(q); };
  try {
    const job = await settled(await MiningService.startScanJob(goProject._id, 'u1'));
    assert.equal(job.status, 'completed', job.error);
  } finally {
    SnapshotModel.findOne = findOne;
  }
  assert.deepEqual({ ...snapOf(goProject._id, g2) }, before);
  assert.equal(loads.filter((q) => q.fullHash === g2 || q.fullHash === g1).length, 0, 'no graph was reloaded to recheck it');
});

test('mining everything again with one extractor turns the boundary into a real comparison', async () => {
  await mine(goProject, range('2026-12-31T00:00:00Z', true));
  assert.deepEqual(state(goProject._id, g1), { extractor: 'current', status: 'compared', baseHash: g0, incompatibleBase: null, counts: [1, 0], archChanges: 1 });
  assert.deepEqual(state(goProject._id, g2), { extractor: 'current', status: 'compared', baseHash: g1, incompatibleBase: null, counts: [1, 0], archChanges: 1 });
  assert.equal(evidenceOf(g2).length, 1);
});

test('a TypeScript project is compared across versions as before: both versions read it alike', async () => {
  const web = repository('web', [
    ['2026-10-01T10:00:00Z', { 'src/core.ts': 'export const core = 1;\n' }],
    ['2026-10-02T10:00:00Z', { 'src/app.ts': "import { core } from './core';\n" }],
  ]);
  const project = await fakes.project.create({ name: 'web', repoUrl: pathToFileURL(web.dir).href, visibility: 'public', userId: 'u1', status: 'PENDING' });
  await asV1(() => mine(project, range('2026-10-01T23:59:59Z')));
  await mine(project, { mode: 'remaining', force: false });
  assert.deepEqual(state(project._id, web.hashes[1]), { extractor: 'no-package-links', status: 'compared', baseHash: web.hashes[0], incompatibleBase: null, counts: [1, 0], archChanges: 1 });
});

// BIZ-04: a baseline mined again (same commit, new graph) must have the snapshots measured against it recounted.
test('re-mining only the baseline with the other extractor recounts the snapshot measured against it, both ways', async () => {
  const repo = repository('go-remine', [
    ['2026-10-01T10:00:00Z', { 'go.mod': 'module example.com/app\n\ngo 1.22\n', 'domain/user.go': 'package domain\n' }],
    ['2026-10-02T10:00:00Z', { 'users/service.go': 'package users\n\nimport "example.com/app/domain"\n' }],
    ['2026-10-03T10:00:00Z', { 'api/users.go': 'package api\n\nimport "example.com/app/users"\n' }],
  ]);
  const [a0, a, b] = repo.hashes;
  const project = await fakes.project.create({ name: 'go-remine', repoUrl: pathToFileURL(repo.dir).href, visibility: 'public', userId: 'u1', status: 'PENDING' });
  const only = (hash) => ({ mode: 'range', since: new Date(snapOf(project._id, hash)?.date ?? 0), until: new Date(snapOf(project._id, hash)?.date ?? 0), force: true });

  // A (and its parent) read by v1, B by the current extractor: B's baseline is incompatible.
  await asV1(() => mine(project, range('2026-10-02T23:59:59Z')));
  await mine(project, { mode: 'remaining', force: false });
  assert.equal(state(project._id, b).status, 'incompatible');

  // A mined again on its own with the current extractor: same hash, new graph. B can now be compared with it.
  await mine(project, only(a));
  assert.equal(state(project._id, a).extractor, 'current');
  assert.deepEqual(state(project._id, b), { extractor: 'current', status: 'compared', baseHash: a, incompatibleBase: null, counts: [1, 0], archChanges: 1 });
  assert.equal(evidenceOf(b).length, 1);

  // The other way: A mined again with v1 while B stays current. B's comparison no longer holds.
  await asV1(() => mine(project, only(a)));
  assert.deepEqual(state(project._id, b), { extractor: 'current', status: 'incompatible', baseHash: '', incompatibleBase: a, counts: [0, 0], archChanges: 0 });
  assert.deepEqual(evidenceOf(b), []);
  assert.equal(state(project._id, a0).status, 'none');
});

// BIZ-04, second case: a baseline whose graph is the same under both versions (Go files, no import between them). Its
// fingerprint does not move when it is mined again, but its version does: the status must follow the version.
test('re-mining a baseline whose graph does not change still recounts when its extractor version changed, both ways', async () => {
  const repo = repository('go-flat', [
    ['2026-10-01T10:00:00Z', { 'go.mod': 'module example.com/flat\n\ngo 1.22\n', 'domain/user.go': 'package domain\n' }],
    ['2026-10-02T10:00:00Z', { 'users/service.go': 'package users\n\nimport "example.com/flat/domain"\n' }],
  ]);
  const [a, b] = repo.hashes;
  const project = await fakes.project.create({ name: 'go-flat', repoUrl: pathToFileURL(repo.dir).href, visibility: 'public', userId: 'u1', status: 'PENDING' });
  const onlyA = () => ({ mode: 'range', since: new Date(snapOf(project._id, a).date), until: new Date(snapOf(project._id, a).date), force: true });

  await asV1(() => mine(project, range('2026-10-01T23:59:59Z')));
  const v1Fingerprint = snapOf(project._id, a).graphHash;
  await mine(project, { mode: 'remaining', force: false });
  assert.equal(state(project._id, b).status, 'incompatible');

  await mine(project, onlyA());
  assert.equal(snapOf(project._id, a).graphHash, v1Fingerprint, 'A has no import: the same graph under both versions');
  assert.deepEqual(state(project._id, b), { extractor: 'current', status: 'compared', baseHash: a, incompatibleBase: null, counts: [1, 0], archChanges: 1 });

  await asV1(() => mine(project, onlyA()));
  assert.deepEqual(state(project._id, b), { extractor: 'current', status: 'incompatible', baseHash: '', incompatibleBase: a, counts: [0, 0], archChanges: 0 });
});

// Java imports are read by type since the "java-types" label; snapshots mined before hold package-wide edges.
test('a Java project mined before imports were read by type: the boundary is incompatible, and mining again compares it', async () => {
  const repo = repository('java', [
    ['2026-10-01T10:00:00Z', { 'src/shop/order/Order.java': 'package shop.order;\npublic class Order {}\n', 'src/shop/order/Line.java': 'package shop.order;\npublic class Line {}\n' }],
    ['2026-10-02T10:00:00Z', { 'src/shop/App.java': 'package shop;\nimport shop.order.Order;\nclass App {}\n' }],
    ['2026-10-03T10:00:00Z', { 'src/shop/Cart.java': 'package shop;\nimport shop.order.Line;\nclass Cart {}\n' }],
  ]);
  const [j0, j1, j2] = repo.hashes;
  const project = await fakes.project.create({ name: 'java', repoUrl: pathToFileURL(repo.dir).href, visibility: 'public', userId: 'u1', status: 'PENDING' });
  await asV1(() => mine(project, range('2026-10-02T23:59:59Z')));
  assert.deepEqual(state(project._id, j1).counts, [2, 0], 'v1 links the import to both files of the package');

  await mine(project, { mode: 'remaining', force: false });
  assert.deepEqual(state(project._id, j2), { extractor: 'java-types', status: 'incompatible', baseHash: '', incompatibleBase: j1, counts: [0, 0], archChanges: 0 });
  assert.deepEqual(evidenceOf(j2), []);

  await mine(project, range('2026-12-31T00:00:00Z', true));
  assert.deepEqual(state(project._id, j1), { extractor: 'java-types', status: 'compared', baseHash: j0, incompatibleBase: null, counts: [1, 0], archChanges: 1 });
  assert.deepEqual(state(project._id, j2), { extractor: 'java-types', status: 'compared', baseHash: j1, incompatibleBase: null, counts: [1, 0], archChanges: 1 });
});
