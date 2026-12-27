import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// What a stopped checkout leaves in the clone must not be read as part of other commits. The evaluation of 26/12/2026
// found a snapshot with 939 files where Git has 760; a checkout that stops half way and is never cleaned up gives that.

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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-checkout-'));
const home = process.cwd();
process.chdir(tmp);
test.after(() => { process.chdir(home); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* On Windows the compiler tsx started from this folder (after a source file changed) keeps it until the process ends. */ } });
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
// The changed files recorded for the onboarding hotspots (J1), one record per commit.
const recorded = [];
Object.assign(CommitChangeModel, {
  find: (q) => ({ select: () => ({ lean: async () => recorded.filter((r) => r.projectId === q.projectId && !(q.files && r.files.some((f) => q.files.$not.test(f)))) }) }),
  bulkWrite: async (ops) => {
    for (const { updateOne: { filter, update } } of ops) {
      const old = recorded.find((r) => r.projectId === filter.projectId && r.hash === filter.hash);
      if (old) Object.assign(old, update.$set); else recorded.push({ ...update.$setOnInsert, ...update.$set });
    }
  },
});

const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x.io', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x.io' };
const settled = async (jobId) => {
  for (let i = 0; i < 400; i++) {
    const job = fakes.job.rows.find((j) => j._id === jobId);
    if (!['queued', 'running'].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('job did not finish');
};
const run = async (project, request) => settled(await MiningService.startMiningJob(project._id, 'u1', request));
const mine = async (project, request) => {
  const job = await run(project, request);
  assert.equal(job.status, 'completed', job.error);
};
const asV1 = async (run) => { process.env.ARCHTIME_METHOD = 'v1'; try { await run(); } finally { delete process.env.ARCHTIME_METHOD; } };

const git = (cwd, args, input) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, env, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
/** A commit made from objects only, so that it can hold a file no file system can create. */
function commit(repo, files, parent, message) {
  const index = path.join(repo, '.git', `index-${message}`), own = { ...env, GIT_INDEX_FILE: index };
  const run = (args, input) => execFileSync('git', args, { cwd: repo, env: own, encoding: 'utf8', input }).trim();
  for (const [name, text] of Object.entries(files)) run(['update-index', '--add', '--cacheinfo', `100644,${run(['hash-object', '-w', '--stdin'], text)},${name}`]);
  return run(['commit-tree', run(['write-tree']), ...(parent ? ['-p', parent] : []), '-m', message]);
}
async function project(name, commits) {
  const repo = path.join(tmp, name);
  fs.mkdirSync(repo); git(repo, ['init', '-q', '-b', 'main']);
  let last = null;
  for (const [message, files] of commits) last = commit(repo, files, last, message);
  git(repo, ['update-ref', 'refs/heads/main', last]);
  return fakes.project.create({ name, repoUrl: pathToFileURL(repo).href });
}
const filesOf = (p, title) => fakes.snap.rows.find((s) => s.projectId === p._id && s.title === title)?.nodes.map((n) => n.id).sort();

// A folder name longer than Windows, Linux and macOS allow: Git stops there, with the files before it already written.
const UNWRITABLE = `src/${'x'.repeat(300)}/f.ts`;
const HISTORY = [
  ['one', { 'src/a.ts': 'export const a = 1;' }],
  ['two', { 'src/a.ts': 'export const a = 1;', 'src/gone1.ts': 'export {};', 'src/gone2.ts': 'export {};', [UNWRITABLE]: 'export {};', 'src/z-gone.ts': 'export {};' }],
  ['three', { 'src/a.ts': 'export const a = 3;', 'src/b.ts': "import './a';" }],
];

test('the files of a commit that could not be checked out are not counted in the next one', async () => {
  const p = await project('stopped', HISTORY);
  await mine(p, { mode: 'all' });
  assert.equal(filesOf(p, 'two'), undefined, 'the commit itself is reported as failed, as before');
  assert.deepEqual(filesOf(p, 'one'), ['src/a.ts']);
  assert.deepEqual(filesOf(p, 'three'), ['src/a.ts', 'src/b.ts']);
});

test('files left by a run that was stopped inside a checkout are not counted in the next run', async () => {
  const p = await project('killed', [HISTORY[0]]);
  await mine(p, { mode: 'all' });
  const clone = MiningService.cloneDir(p._id);
  fs.mkdirSync(path.join(clone, 'left', 'over'), { recursive: true });
  fs.writeFileSync(path.join(clone, 'left', 'over', 'c.ts'), 'export {};');
  fs.writeFileSync(path.join(clone, 'src', 'd.ts'), 'export {};');
  // A killed checkout leaves Git's lock too. An old one is of no checkout any more; a fresh one can still be in use.
  const lock = path.join(clone, '.git', 'index.lock');
  fs.writeFileSync(lock, '');
  assert.match((await run(p, { mode: 'all', force: true })).error, /index\.lock/);
  assert.ok(fs.existsSync(lock));
  const before = new Date(Date.now() - 120_000);
  fs.utimesSync(lock, before, before);
  await mine(p, { mode: 'all', force: true });
  assert.deepEqual(filesOf(p, 'one'), ['src/a.ts']);
});

test('a path longer than Windows allows by default is read', async () => {
  const deep = `${Array.from({ length: 9 }, (_, i) => `folder-with-a-long-name-${i}`.padEnd(40, 'x')).join('/')}/deep.ts`;
  const p = await project('deep', [['one', { 'src/a.ts': 'export {};', [deep]: 'export {};' }]]);
  await mine(p, { mode: 'all' });
  assert.deepEqual(filesOf(p, 'one'), [deep, 'src/a.ts']);
});

test('the frozen method does not read the long paths the current one left in the clone', async () => {
  const deep = `${'y'.repeat(200)}/${'z'.repeat(100)}.ts`, a = { 'src/a.ts': 'export {};' }, ab = { ...a, 'src/b.ts': 'export {};' };
  const p = await project('switched', [['one', a], ['two', ab], ['three', { ...a, [deep]: 'export {};' }]]);
  await mine(p, { mode: 'all' });
  assert.deepEqual(filesOf(p, 'three'), ['src/a.ts', deep]);
  await asV1(() => mine(p, { mode: 'all', force: true }));
  assert.deepEqual([filesOf(p, 'one'), filesOf(p, 'two')], [['src/a.ts'], ['src/a.ts', 'src/b.ts']]);
});

test('a Git program that a repository brings along is not run', async () => {
  // Only Windows looks for programs in the current folder first, and only there the server turns that off.
  if (process.platform === 'win32') assert.equal(process.env.NoDefaultCurrentDirectoryInExePath, '1');
  const { resolveCommit } = await import(src('infrastructure/c4/gitTree.ts'));
  const repo = path.join(tmp, 'planted');
  fs.mkdirSync(repo); git(repo, ['init', '-q', '-b', 'main']);
  const hash = commit(repo, HISTORY[0][1], null, 'one');
  if (process.platform === 'win32') fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'whoami.exe'), path.join(repo, 'git.exe'));
  else fs.writeFileSync(path.join(repo, 'git'), '#!/bin/sh\necho planted\n', { mode: 0o755 });
  assert.equal(await resolveCommit(repo, hash), hash);
});

test('file names with letters outside ASCII are recorded as the snapshot has them', async () => {
  const history = [
    ['one', { 'src/Đơn hàng.ts': 'export {};', 'src/a.ts': 'export {};' }],
    ['two', { 'src/Đơn hàng.ts': "import './a';", 'src/a.ts': 'export {};' }],
  ];
  const names = async (name) => {
    const p = await project(name, history);
    recorded.length = 0;
    await mine(p, { mode: 'all' });
    const [evidence] = fakes.evid.rows.filter((e) => e.projectId === p._id);
    assert.deepEqual(filesOf(p, 'two'), ['src/a.ts', 'src/Đơn hàng.ts']);
    return [evidence.sourceFiles, recorded.flatMap((r) => r.files).sort()];
  };
  assert.deepEqual(await names('viet'), [['src/Đơn hàng.ts'], ['src/a.ts', 'src/Đơn hàng.ts', 'src/Đơn hàng.ts'].sort()]);
  await asV1(async () => assert.match((await names('viet-v1'))[0][0], /^"src\/\\304/, 'the frozen method keeps the names it was run with'));

  // Recorded with the numbered names; mined again, every record has the names of the snapshot, and so has the patch.
  const p = fakes.project.rows.find((x) => x.name === 'viet-v1');
  const recordedNames = () => recorded.filter((r) => r.projectId === p._id).flatMap((r) => r.files).sort();
  assert.match(fakes.evid.rows.find((e) => e.projectId === p._id).diffBefore, /b\/src\/\\304/);
  assert.equal(recordedNames().filter((f) => f.startsWith('"src/\\304')).length, 2);
  await mine(p, { mode: 'all', force: true });
  assert.deepEqual(recordedNames(), ['src/a.ts', 'src/Đơn hàng.ts', 'src/Đơn hàng.ts'].sort());
  assert.match(fakes.evid.rows.filter((e) => e.projectId === p._id).at(-1).diffBefore, /diff --git a\/src\/Đơn hàng\.ts b\/src\/Đơn hàng\.ts/);
});
