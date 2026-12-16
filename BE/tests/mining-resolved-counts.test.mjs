import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ARCH-02 / BIZ-03 (decision Q-29): mining keeps the raw counts (depAdded, depRemoved, archChanges: the research reads them)
// and adds the resolved file-dependency counts the views use. In the product an evidence record is made when the resolved
// dependencies change; under ARCHTIME_METHOD=v1 it is made from the raw counts, as every published result was mined.
// Scenarios S1-S4 of the review: an import written differently, an import that starts to resolve (twice), a moved file.

const src = (p) => pathToFileURL(path.resolve(import.meta.dirname, '../src', p)).href;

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-resolved-'));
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
const asV1 = async (run) => { process.env.ARCHTIME_METHOD = 'v1'; try { await run(); } finally { delete process.env.ARCHTIME_METHOD; } };

// c0 base; c1 S1 './b' -> './b.js' (b.ts exists); c2 S2 e.ts added, so d.ts's './e' resolves; c3 S3 g.ts added, so f.ts's
// './g.js' resolves; c4 S4 i.ts moved to i/index.ts.
const COMMITS = [
  ['2026-10-01T10:00:00Z', { 'a.ts': "import x from './b';\n", 'b.ts': 'export default 1;\n', 'd.ts': "import y from './e';\n", 'f.ts': "import z from './g.js';\n", 'h.ts': "import w from './i';\n", 'i.ts': 'export default 4;\n' }],
  ['2026-10-02T10:00:00Z', { 'a.ts': "import x from './b.js';\n" }],
  ['2026-10-03T10:00:00Z', { 'e.ts': 'export default 2;\n' }],
  ['2026-10-04T10:00:00Z', { 'g.ts': 'export default 3;\n' }],
  ['2026-10-05T10:00:00Z', { 'i/index.ts': 'export default 4;\n' }, ['i.ts']],
];
/** A repository of COMMITS ([date, files to write, files to delete]); returns its folder and the commit hashes, oldest first. */
function repository(name) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  const git = (args, when) => execFileSync('git', args, { cwd: dir, env: when ? { ...env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : env, encoding: 'utf8' }).trim();
  git(['init', '-q', '-b', 'main']);
  COMMITS.forEach(([when, files, gone = []], i) => {
    for (const [file, body] of Object.entries(files)) {
      fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), body);
    }
    for (const file of gone) fs.rmSync(path.join(dir, file));
    git(['add', '-A']);
    git(['commit', '-q', '-m', `c${i}`], when);
  });
  return { dir, hashes: git(['log', '--reverse', '--format=%H']).split('\n') };
}
const project = async (name) => {
  const repo = repository(name);
  return { repo, project: await fakes.project.create({ name, repoUrl: pathToFileURL(repo.dir).href, visibility: 'public', userId: 'u1', status: 'PENDING' }) };
};
const counts = (projectId, hash) => {
  const s = fakes.snap.rows.find((r) => String(r.projectId) === String(projectId) && r.fullHash === hash);
  return { raw: [s.depAdded, s.depRemoved], resolved: [s.resolvedAdded, s.resolvedRemoved], archChanges: s.archChanges };
};
const evidenceOf = (projectId, hash) => fakes.evid.rows.filter((e) => String(e.projectId) === String(projectId) && e.commit === hash.substring(0, 7));
const EXPECTED = [
  null,
  { raw: [1, 1], resolved: [0, 0], archChanges: 1 }, // S1: the same dependency, written './b.js'
  { raw: [1, 1], resolved: [1, 0], archChanges: 1 }, // S2: d.ts -> e.ts is new; the unresolved './e' was never a file dependency
  { raw: [0, 0], resolved: [1, 0], archChanges: 0 }, // S3: the raw edge is unchanged, f.ts -> g.ts is new
  { raw: [1, 1], resolved: [1, 1], archChanges: 1 }, // S4: a moved file reads as removed and added
];

let product;
test('the snapshot keeps the raw counts as they were and adds the resolved ones (S1-S4)', async () => {
  product = await project('product');
  const { repo, project: p } = product;
  await mine(p, { mode: 'remaining', force: false });
  const [c0, ...rest] = repo.hashes;
  assert.deepEqual(counts(p._id, c0), { raw: [0, 0], resolved: [null, null], archChanges: 0 }, 'nothing to compare with: no resolved count either');
  rest.forEach((hash, i) => assert.deepEqual(counts(p._id, hash), EXPECTED[i + 1], `c${i + 1}`));
});

test('in the product, an evidence record is made when the resolved dependencies change, and says which count it gives', async () => {
  const { repo, project: p } = product;
  const [, c1, c2, c3, c4] = repo.hashes;
  assert.deepEqual(evidenceOf(p._id, c1), [], 'S1: a rewritten import is not a change');
  for (const hash of [c2, c3, c4]) assert.equal(evidenceOf(p._id, hash).length, 1);
  const [s3] = evidenceOf(p._id, c3);
  assert.deepEqual([s3.countBasis, s3.depsAdded, s3.depsRemoved, s3.resolvedAdded, s3.resolvedRemoved], ['resolved', 0, 0, 1, 0], 'S3: raw counts kept as they are');
  assert.match(s3.summary, /1 file dependencies added, 0 removed \(resolved imports; raw import edges \+0\/-0\)/);
});

test('under ARCHTIME_METHOD=v1 the evidence is made from the raw counts, with the text the research data was mined with', async () => {
  const { repo, project: p } = await project('research');
  await asV1(() => mine(p, { mode: 'remaining', force: false }));
  const [, c1, c2, c3, c4] = repo.hashes;
  repo.hashes.slice(1).forEach((hash, i) => assert.deepEqual(counts(p._id, hash), EXPECTED[i + 1], 'the counts do not depend on the rule'));
  for (const hash of [c1, c2, c4]) assert.equal(evidenceOf(p._id, hash).length, 1);
  assert.deepEqual(evidenceOf(p._id, c3), [], 'S3: no raw change, no record (as v1 always did)');
  const [s1] = evidenceOf(p._id, c1);
  assert.equal(s1.countBasis, 'raw');
  assert.equal(s1.summary, 'Detected structural change: 1 dependencies added, 1 dependencies removed.');
});

test('a snapshot recounted against a nearer baseline gets its resolved counts and its evidence under the same rule', async () => {
  const { repo, project: p } = await project('gap');
  const [c0, c1, c2] = repo.hashes;
  await mine(p, { mode: 'range', since: new Date('2026-10-03T00:00:00Z'), until: new Date('2026-12-31T00:00:00Z'), force: false });
  assert.deepEqual(counts(p._id, c2), { raw: [0, 0], resolved: [null, null], archChanges: 0 }, 'c2 is the first mined commit for now');
  await mine(p, { mode: 'remaining', force: false });
  assert.deepEqual(counts(p._id, c2), EXPECTED[2], 'recounted against c1 once it was mined');
  const [record] = evidenceOf(p._id, c2);
  assert.deepEqual([record?.countBasis, record?.resolvedAdded, record?.depsAdded], ['resolved', 1, 1]);
  assert.deepEqual(evidenceOf(p._id, c1), []);
  assert.ok(counts(p._id, c0));
});
