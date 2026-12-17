import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Decision Q-30 (review ARCH-03 / BIZ-02): mining reads the remote's default branch and marks where each snapshot sits on
// its first-parent line (Snapshot.timelineIndex, null off it), and keeps the branch and its tip on the project, so the
// pages can show the newest mined commit of that branch instead of the newest commit of any branch.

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
      for (const { replaceOne, updateOne } of ops) {
        if (updateOne) { const r = rows.find((x) => matches(x, updateOne.filter)); if (r) Object.assign(r, updateOne.update.$set); continue; }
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-timeline-'));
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
const done = async (jobId) => { const job = await settled(await jobId); assert.equal(job.status, 'completed', job.error); };

// main: c0 -> c1 -> m (merges topic's t1) -> c2. feature: branched from m, f1 is the newest commit of all and not merged.
const dir = path.join(tmp, 'origin');
fs.mkdirSync(dir);
const git = (args, when) => execFileSync('git', args, { cwd: dir, env: when ? { ...env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when } : env, encoding: 'utf8' }).trim();
const commit = (file, when, message) => {
  fs.writeFileSync(path.join(dir, file), `export const ${file.replace(/\W/g, '_')} = 1;\n`);
  git(['add', '-A']);
  git(['commit', '-q', '-m', message], when);
  return git(['rev-parse', 'HEAD']);
};
git(['init', '-q', '-b', 'main']);
commit('a.ts', '2026-10-01T10:00:00Z', 'c0');
git(['switch', '-q', '-c', 'topic']);
commit('t.ts', '2026-10-02T10:00:00Z', 't1');
git(['switch', '-q', 'main']);
commit('b.ts', '2026-10-03T10:00:00Z', 'c1');
git(['merge', '-q', '--no-ff', '-m', 'merge topic', 'topic'], '2026-10-04T10:00:00Z');
git(['switch', '-q', '-c', 'feature']);
const f1 = commit('f.ts', '2026-10-06T10:00:00Z', 'f1');
git(['switch', '-q', 'main']);
const c2 = commit('c.ts', '2026-10-05T10:00:00Z', 'c2');

const project = await fakes.project.create({ name: 'timeline', repoUrl: pathToFileURL(dir).href, visibility: 'public', userId: 'u1', status: 'PENDING' });
const positions = () => Object.fromEntries(fakes.snap.rows.map((r) => [r.title, r.timelineIndex]));

test('each mined snapshot says where it sits on the default branch\'s first-parent line; other branches are off it', async () => {
  await done(MiningService.startMiningJob(project._id, 'u1', { mode: 'remaining', force: false }));
  assert.deepEqual(positions(), { c0: 0, t1: null, c1: 1, 'merge topic': 2, f1: null, c2: 3 },
    'a merged branch\'s own commit and an unmerged feature are off the line, however new');
  assert.deepEqual([project.timeline.branch, project.timeline.head], ['main', c2]);
});

test('a scan moves the tip when the branch moves on, before the new commit is mined, and leaves the positions as they are', async () => {
  const c3 = commit('d.ts', '2026-10-07T10:00:00Z', 'c3');
  await done(MiningService.startScanJob(project._id, 'u1'));
  assert.equal(project.timeline.head, c3, 'the tip is known: pages can say it is not mined yet');
  assert.equal(fakes.snap.rows.some((r) => r.fullHash === c3), false);
  assert.deepEqual(positions(), { c0: 0, t1: null, c1: 1, 'merge topic': 2, f1: null, c2: 3 });
});

test('when the remote\'s default branch changes, the next scan follows the new branch and re-marks the snapshots', async () => {
  git(['symbolic-ref', 'HEAD', 'refs/heads/feature']);
  await done(MiningService.startScanJob(project._id, 'u1'));
  assert.deepEqual([project.timeline.branch, project.timeline.head], ['feature', f1]);
  assert.deepEqual(positions(), { c0: 0, t1: null, c1: 1, 'merge topic': 2, f1: 3, c2: null });
});
