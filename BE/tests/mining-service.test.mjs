import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// --- minimal in-memory stand-ins for the mongoose models the worker touches ---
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
      if ('$gt' in cond) return v > cond.$gt;
      if ('$exists' in cond) return true;
    }
    return String(v) === String(cond);
  });
}
function collection(withDefaults = (d) => d) {
  const rows = [];
  const query = (result) => {
    const q = {
      select: () => q, populate: () => q, lean: () => q,
      sort: (s) => { const [[k, dir]] = Object.entries(s); result = [...result].sort((a, b) => (a[k] > b[k] ? 1 : -1) * dir); return q; },
      limit: (n) => { result = result.slice(0, n); return q; },
      cursor: () => (async function* () { yield* result; })(),
      then: (res, rej) => Promise.resolve(Array.isArray(result) ? result : result).then(res, rej),
    };
    return q;
  };
  const one = (q) => { const query1 = query(q); const orig = query1.sort; query1.sort = (s) => { orig(s); return query1; }; return query1; };
  const make = (d) => withDefaults({ _id: `id${++seq}`, ...d });
  const withSave = (d) => Object.assign(d, { id: d._id, save: async () => d });
  const api = {
    rows,
    create: async (d) => { const x = withSave(make(d)); rows.push(x); return x; },
    insertMany: async (docs) => { docs.forEach((d) => rows.push(make(d))); return docs; },
    find: (q) => query(rows.filter((r) => matches(r, q))),
    findById: async (id) => rows.find((r) => r._id === String(id)) ?? null,
    findOne: (q) => {
      const found = rows.filter((r) => matches(r, q));
      const qq = query(found);
      const sortQ = qq.sort;
      let sorted = found;
      qq.sort = (s) => { sortQ(s); return qq; };
      const origThen = qq.then;
      qq.then = (res, rej) => origThen.call(qq, (list) => res(Array.isArray(list) ? (list[0] ?? null) : list), rej);
      return qq;
    },
    exists: async (q) => (rows.some((r) => matches(r, q)) ? { _id: 1 } : null),
    updateOne: async (q, u) => { const r = rows.find((x) => matches(x, q)); if (r) Object.assign(r, u.$set); },
    updateMany: async (q, u) => { const hit = rows.filter((x) => matches(x, q)); hit.forEach((r) => Object.assign(r, u.$set)); return { modifiedCount: hit.length }; },
    deleteMany: async (q) => { for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], q)) rows.splice(i, 1); },
    countDocuments: async (q) => rows.filter((r) => matches(r, q)).length,
  };
  return api;
}

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = 'true'; // the test remote is a local file:// repository
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mining-svc-'));
process.chdir(tmp);
const src = (p) => pathToFileURL(path.resolve(import.meta.dirname, '../src', p)).href;
const { ProjectModel } = await import(src('infrastructure/database/models/ProjectModel.ts'));
const { MiningJobModel } = await import(src('infrastructure/database/models/MiningJobModel.ts'));
const { SnapshotModel } = await import(src('infrastructure/database/models/SnapshotModel.ts'));
const { EvidenceModel } = await import(src('infrastructure/database/models/EvidenceModel.ts'));
const { CommitChangeModel } = await import(src('infrastructure/database/models/CommitChangeModel.ts'));
const { MiningService } = await import(src('infrastructure/services/MiningService.ts'));

const fakes = { project: collection(), job: collection(), snap: collection(), evid: collection(), changes: collection() };
const patch = (model, fake) => Object.assign(model, fake);
patch(ProjectModel, { findById: fakes.project.findById, findOne: fakes.project.findOne, updateOne: fakes.project.updateOne });
patch(MiningJobModel, { create: fakes.job.create, findById: fakes.job.findById, updateOne: fakes.job.updateOne, exists: fakes.job.exists, find: fakes.job.find, countDocuments: fakes.job.countDocuments });
patch(SnapshotModel, { find: fakes.snap.find, findOne: fakes.snap.findOne, insertMany: fakes.snap.insertMany, updateOne: fakes.snap.updateOne, updateMany: fakes.snap.updateMany, deleteMany: fakes.snap.deleteMany, countDocuments: fakes.snap.countDocuments ,
  // Where each snapshot sits on the default branch's line (Q-30), set by id.
  bulkWrite: async (ops) => { for (const { updateOne } of ops) await fakes.snap.updateOne(updateOne.filter, updateOne.update); },
});
patch(EvidenceModel, { insertMany: fakes.evid.insertMany, deleteMany: fakes.evid.deleteMany });
// The changed files recorded for the onboarding hotspots (J1): upserts keyed by hash.
patch(CommitChangeModel, {
  find: fakes.changes.find,
  deleteMany: fakes.changes.deleteMany,
  bulkWrite: async (ops) => {
    for (const { updateOne } of ops) if (!fakes.changes.rows.some((r) => r.hash === updateOne.filter.hash)) await fakes.changes.create(updateOne.update.$setOnInsert);
  },
});

// --- a real git repo with 6 commits over 3 months; every commit adds an import edge ---
const repo = path.join(tmp, 'origin');
fs.mkdirSync(repo);
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x.io', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x.io' };
const git = (...a) => execFileSync('git', a, { cwd: repo, env, encoding: 'utf8' });
git('init', '-q', '-b', 'main');
const dates = ['2024-01-10', '2024-01-20', '2024-02-05', '2024-02-15', '2024-03-05', '2024-03-15'];
dates.forEach((d, i) => {
  fs.writeFileSync(path.join(repo, `m${i}.js`), i ? `import './m${i - 1}.js';\n` : 'export {};\n');
  git('add', '.');
  execFileSync('git', ['commit', '-q', '-m', `commit ${i}`, '--date', `${d}T12:00:00Z`], { cwd: repo, env: { ...env, GIT_COMMITTER_DATE: `${d}T12:00:00Z` } });
});

const project = await fakes.project.create({ name: 'demo', repoUrl: pathToFileURL(repo).href, visibility: 'public', userId: 'u1', status: 'PENDING' });
const settled = async (jobId) => {
  for (let i = 0; i < 300; i++) {
    const job = fakes.job.rows.find((j) => j._id === jobId);
    if (!['queued', 'running'].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('job did not finish');
};

test('scan records history without analyzing any commit', async () => {
  const job = await settled(await MiningService.startScanJob(project._id, 'u1'));
  assert.equal(job.status, 'completed', job.error);
  assert.equal(project.history.totalCommits, 6);
  assert.deepEqual(project.history.monthly.map((m) => m.commits), [2, 2, 2]);
  assert.equal(fakes.snap.rows.length, 0);
  assert.equal(fakes.changes.rows.length, 6, 'the changed files of every commit are recorded');
  const { languages, files, contributors, latestTag, branch } = project.overview;
  assert.deepEqual([languages.map((l) => [l.language, l.files]), files, contributors, latestTag, branch],
    [[['JavaScript', 6]], 6, { count: 1, top: [{ name: 't', commits: 6 }] }, null, 'main'], 'the repository at a glance is recorded');
});

test('FE-03-TC01 (F-03), DS-01b, SM-01 forbidden second job (MSG04): a single job per project at a time', async () => {
  const id = await MiningService.startScanJob(project._id, 'u1');
  await assert.rejects(MiningService.startScanJob(project._id, 'u1'), /already queued or running/);
  await settled(id);
});

test('SM-01 PENDING -> ANALYZING -> PARTIAL: mining a date range analyzes only that range, in batches', async () => {
  const request = { mode: 'range', since: new Date('2024-02-01T00:00:00Z'), until: new Date('2024-02-28T23:59:59Z'), force: false };
  const estimate = await MiningService.estimate(project, request);
  assert.deepEqual([estimate.inRange, estimate.toMine], [2, 2]);
  const job = await settled(await MiningService.startMiningJob(project._id, 'u1', request));
  assert.equal(job.status, 'completed', job.error);
  assert.deepEqual([job.total, job.processed, job.batchCount, job.progress], [2, 2, 1, 100]);
  assert.equal(fakes.snap.rows.length, 2);
  assert.equal(project.status, 'PARTIAL');
  const all = { ...request, until: new Date('2024-12-31T00:00:00Z') }, counts = async (force) => { const e = await MiningService.estimate(project, { ...all, force }); return [e.inRange, e.alreadyMined, e.toMine]; };
  assert.deepEqual([await counts(false), await counts(true)], [[4, 2, 2], [4, 2, 4]], 'mining again counts the mined commits as well');
  const [first, second] = [...fakes.snap.rows].sort((a, b) => a.date - b.date);
  assert.equal(first.depAdded, 0, 'no earlier mined snapshot, so there is no baseline to diff against');
  assert.equal(second.depAdded, 1);
});

test('FE-03-TC03 (F-03), SM-01 PARTIAL -> ANALYZING -> COMPLETED: continuing mines only what is left and finishes the project', async () => {
  const job = await settled(await MiningService.startMiningJob(project._id, 'u1'));
  assert.equal(job.status, 'completed', job.error);
  assert.equal(job.total, 4);
  assert.equal(fakes.snap.rows.length, 6);
  assert.equal(new Set(fakes.snap.rows.map((s) => s.fullHash)).size, 6);
  assert.equal(project.status, 'COMPLETED');
  const feb5 = fakes.snap.rows.find((s) => s.date.toISOString().startsWith('2024-02-05'));
  assert.equal(feb5.depAdded, 1, 'its baseline moved from nothing to the January snapshot once January was mined');
  const again = await settled(await MiningService.startMiningJob(project._id, 'u1'));
  assert.equal(again.total, 0);
  assert.equal(fakes.snap.rows.length, 6);
});

test('FE-03-TC02 (F-03), N-03, SM-01 ANALYZING -> PARTIAL on cancel: cancelling stops at a batch boundary and keeps finished batches', async () => {
  fakes.snap.rows.length = 0;
  fakes.evid.rows.length = 0;
  process.env.MINING_BATCH_SIZE = '2';
  const original = SnapshotModel.insertMany;
  let jobId;
  SnapshotModel.insertMany = async (docs, opts) => { // user clicks cancel right after the first batch is saved
    const result = await original(docs, opts);
    await MiningService.cancelJob(jobId, 'u1');
    return result;
  };
  try {
    jobId = await MiningService.startMiningJob(project._id, 'u1');
    const job = await settled(jobId);
    assert.equal(job.status, 'cancelled');
    assert.deepEqual([job.total, job.batchCount, fakes.snap.rows.length], [6, 3, 2]);
    assert.equal(project.status, 'PARTIAL');
  } finally {
    SnapshotModel.insertMany = original;
    delete process.env.MINING_BATCH_SIZE;
  }
  const resumed = await settled(await MiningService.startMiningJob(project._id, 'u1'));
  assert.deepEqual([resumed.status, resumed.total, fakes.snap.rows.length], ['completed', 4, 6]);
});

test('a scan flags snapshots whose commit was force-pushed away, and clears the flag when it comes back', async () => {
  const tip = git('rev-parse', 'HEAD').trim();
  const snapOf = (hash) => fakes.snap.rows.find((s) => s.fullHash === hash);
  assert.ok(snapOf(tip), 'the tip was mined by the earlier tests');

  git('reset', '-q', '--hard', 'HEAD~1'); // rewrite history: the last commit is no longer on any branch
  try {
    const job = await settled(await MiningService.startScanJob(project._id, 'u1'));
    assert.equal(job.status, 'completed', job.error);
    assert.ok(snapOf(tip).missingSince instanceof Date, 'the vanished commit is flagged');
    const flagged = fakes.snap.rows.filter((s) => s.missingSince);
    assert.equal(flagged.length, 1, 'commits still on the branch are not flagged');
  } finally {
    git('reset', '-q', '--hard', tip);
  }

  const back = await settled(await MiningService.startScanJob(project._id, 'u1'));
  assert.equal(back.status, 'completed', back.error);
  assert.equal(snapOf(tip).missingSince, null, 'pushed back: the flag is cleared');
});

test('milestones: tagged commits are mined first, the rest follows, nothing is mined twice, and tags name the snapshots', async () => {
  fakes.snap.rows.length = 0;
  fakes.evid.rows.length = 0;
  const hashes = git('log', '--reverse', '--format=%H').trim().split('\n');
  git('tag', 'v0.1.0', hashes[1]); // lightweight
  git('tag', '-a', 'v0.2.0', '-m', 'release', hashes[4]); // annotated: points at a tag object, peeled to the commit
  try {
    const forecastOf = async (milestonesOnly) => { const e = await MiningService.estimate(project, { mode: 'milestones', force: false, milestonesOnly }); return [e.inRange, e.alreadyMined, e.toMine]; };
    await settled(await MiningService.startScanJob(project._id, 'u1')); // brings the new tags
    assert.deepEqual([await forecastOf(true), await forecastOf(false)], [[6, 0, 2], [6, 0, 6]], 'the estimate counts what that choice will mine');
    const only = await settled(await MiningService.startMiningJob(project._id, 'u1', { mode: 'milestones', force: false, milestonesOnly: true }));
    assert.deepEqual([await forecastOf(true), await forecastOf(false)], [[6, 2, 0], [6, 2, 4]]);
    assert.equal(only.status, 'completed', only.error);
    assert.equal(only.total, 2, 'only the two releases');
    assert.deepEqual(fakes.snap.rows.map((s) => s.fullHash).sort(), [hashes[1], hashes[4]].sort());
    assert.deepEqual(fakes.snap.rows.map((s) => s.version).sort(), ['v0.1.0', 'v0.2.0']);
    const v2 = fakes.snap.rows.find((s) => s.fullHash === hashes[4]);
    assert.deepEqual(v2.tags, ['v0.2.0']);
    assert.equal(v2.depAdded, 3, 'measured against the previous release on the same line: three imports were added in between');
    assert.deepEqual([v2.scope, v2.rangeCommits], ['range', 3]);
    // ARCH-08: the change is cumulative over the three commits since v0.1.0, not the work of the release commit alone.
    const cumulative = fakes.evid.rows.find((e) => e.commit === hashes[4].substring(0, 7));
    assert.deepEqual([cumulative.scope, cumulative.rangeCommits, cumulative.baseHash], ['range', 3, hashes[1]]);
    assert.deepEqual([...cumulative.sourceFiles].sort(), ['m2.js', 'm3.js', 'm4.js']);
    assert.match(cumulative.summary, /over 3 commits since .* \(cumulative, not this commit alone\)/);

    const order = [];
    const original = SnapshotModel.insertMany;
    SnapshotModel.insertMany = async (docs, opts) => { order.push(...docs.map((d) => d.fullHash)); return original(docs, opts); };
    try {
      const rest = await settled(await MiningService.startMiningJob(project._id, 'u1', { mode: 'milestones', force: false }));
      assert.equal(rest.status, 'completed', rest.error);
      assert.equal(rest.total, 4, 'the releases are already mined');
    } finally {
      SnapshotModel.insertMany = original;
    }
    assert.deepEqual(order, [hashes[0], hashes[2], hashes[3], hashes[5]], 'the remaining commits, oldest first');
    assert.equal(fakes.snap.rows.length, 6);
    assert.equal(new Set(fakes.snap.rows.map((s) => s.fullHash)).size, 6, 'no duplicate snapshots');
    assert.equal(fakes.snap.rows.find((s) => s.fullHash === hashes[4]).depAdded, 1, 'rebaselined once the commit before it was mined');
    assert.deepEqual(['scope', 'rangeCommits'].map((k) => fakes.snap.rows.find((s) => s.fullHash === hashes[4])[k]), ['commit', 1], 'the rebaselined snapshot no longer claims a range');
    const own = fakes.evid.rows.filter((e) => e.commit === hashes[4].substring(0, 7));
    assert.equal(own.length, 1, 'the cumulative record is replaced, not kept beside the new one');
    assert.deepEqual([own[0].scope, own[0].rangeCommits, own[0].sourceFiles], ['commit', 1, ['m4.js']]);

    git('tag', 'v0.0.1', hashes[0]); // a release tagged after its commit was mined
    const scan = await settled(await MiningService.startScanJob(project._id, 'u1'));
    assert.equal(scan.status, 'completed', scan.error);
    assert.equal(fakes.snap.rows.find((s) => s.fullHash === hashes[0]).version, 'v0.0.1', 'a scan names already mined snapshots too');
  } finally {
    for (const t of ['v0.0.1', 'v0.1.0', 'v0.2.0']) { try { git('tag', '-d', t); } catch {} }
  }
});

test('WF07-07 after each mined batch, its commits (with their Task: trailers) are linked to the tasks they name', async () => {
  const { LinkCommitsToTasksUseCase } = await import(src('application/use-cases/tasks/TaskUseCases.ts'));
  const { InMemoryTaskRepository, minedCommits } = await import('./task-fakes.mjs');
  const tasks = new InMemoryTaskRepository();
  tasks.tasks.push({ id: 't1', projectId: String(project._id), key: 'ARCH-12', removed: false }, { id: 't2', projectId: String(project._id), key: 'T22', removed: false });
  const linker = new LinkCommitsToTasksUseCase(tasks, minedCommits());
  const batches = [];
  MiningService.onBatchSaved = async (projectId, commits) => { batches.push(commits); return linker.execute(projectId, commits); };
  process.env.MINING_BATCH_SIZE = '1';
  try {
    fs.writeFileSync(path.join(repo, 'task.js'), "import './m0.js';\n");
    git('add', '.');
    execFileSync('git', ['commit', '-q', '-m', 'feat(tasks): wire T22 import\n\nTask: ARCH-12\nArch-Change: none'], { cwd: repo, env });
    fs.writeFileSync(path.join(repo, 'task.js'), "import './m1.js';\n");
    execFileSync('git', ['commit', '-q', '-am', 'chore: no task here'], { cwd: repo, env });
    assert.equal((await settled(await MiningService.startScanJob(project._id, 'u1'))).status, 'completed');
    const job = await settled(await MiningService.startMiningJob(project._id, 'u1'));
    assert.equal(job.status, 'completed', job.error);
    assert.equal(batches.length, 2, 'the hook runs once per saved batch');
    const tagged = batches.flat().find(c => c.title === 'feat(tasks): wire T22 import');
    assert.deepEqual(tagged.trailers, ['Task: ARCH-12', 'Arch-Change: none']);
    assert.deepEqual(tasks.links.map(l => [l.taskKey, l.source]).sort(), [['ARCH-12', 'trailer'], ['T22', 'subject']]);
    assert.ok(tasks.links.every(l => l.hash === tagged.hash));
    const stored = fakes.snap.rows.find(s => s.title === 'feat(tasks): wire T22 import');
    assert.deepEqual(stored.trailers, ['Task: ARCH-12', 'Arch-Change: none'], 'the snapshot keeps the trailers for later relinks');
  } finally {
    MiningService.onBatchSaved = null;
    delete process.env.MINING_BATCH_SIZE;
  }
});

test('a failing link hook is logged and never fails the mining job', async () => {
  MiningService.onBatchSaved = async () => { throw new Error('database down'); };
  const errors = [];
  const original = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    fs.writeFileSync(path.join(repo, 'task.js'), "import './m2.js';\n");
    execFileSync('git', ['commit', '-q', '-am', 'feat: ARCH-12 again'], { cwd: repo, env });
    await settled(await MiningService.startScanJob(project._id, 'u1'));
    const job = await settled(await MiningService.startMiningJob(project._id, 'u1'));
    assert.equal(job.status, 'completed', job.error);
    assert.ok(errors.some(e => /linking commits/.test(e) && /database down/.test(e)));
  } finally {
    console.error = original;
    MiningService.onBatchSaved = null;
  }
});

// N-03: the restart test once read the project as ANALYZING right after its job said "completed": the job's final status
// was written before the project's. The project is now settled first, then the job ends. These tests hold the project
// write at a gate (no timers): while it is held, the job must still be active, so whoever sees it ended sees the project.
function holdSettle() {
  const original = SnapshotModel.countDocuments; // only settleProjectStatus counts snapshots while a job runs
  let open, reached;
  const gate = new Promise((r) => { open = r; });
  const atGate = new Promise((r) => { reached = r; });
  SnapshotModel.countDocuments = async (q) => { reached(); await gate; return original(q); };
  return { atGate, release: () => { SnapshotModel.countDocuments = original; open(); } };
}
const jobRow = (id) => fakes.job.rows.find((j) => j._id === id);
const ended = (status) => !['queued', 'running'].includes(status);

test('N-03: a mining job is shown ended only once its project is settled: completed, cancelled, failed', async () => {
  const run = async (what, start, expected) => {
    const hold = holdSettle();
    try {
      const jobId = await start();
      await hold.atGate;
      assert.equal(ended(jobRow(jobId).status), false, `${what}: the job is not shown ended while its project is being settled`);
      assert.equal(project.status, 'ANALYZING', `${what}: the project write is the one held`);
      hold.release();
      const job = await settled(jobId);
      assert.deepEqual([job.status, project.status], expected, `${what}: ${job.error ?? ''}`);
    } finally {
      hold.release();
    }
  };

  fakes.snap.rows.length = 0;
  await run('completed', () => MiningService.startMiningJob(project._id, 'u1'), ['completed', 'COMPLETED']);

  fakes.snap.rows.length = 0;
  process.env.MINING_BATCH_SIZE = '2';
  const insert = SnapshotModel.insertMany;
  let cancelId;
  SnapshotModel.insertMany = async (docs, opts) => { const r = await insert(docs, opts); await MiningService.cancelJob(cancelId, { by: 'u1' }); return r; };
  try {
    await run('cancelled', async () => (cancelId = await MiningService.startMiningJob(project._id, 'u1')), ['cancelled', 'PARTIAL']);
  } finally {
    SnapshotModel.insertMany = insert;
    delete process.env.MINING_BATCH_SIZE;
  }

  fakes.snap.rows.length = 0;
  const log = console.error;
  SnapshotModel.insertMany = async () => { throw new Error('disk full'); };
  console.error = () => {};
  try {
    await run('failed', () => MiningService.startMiningJob(project._id, 'u1'), ['failed', 'FAILED']);
  } finally {
    SnapshotModel.insertMany = insert;
    console.error = log;
  }
});

test('N-03: a restart, or a cancel of a job no worker runs, settles the project before the job is shown ended', async () => {
  const ends = { restart: () => MiningService.recoverInterruptedJobs(), cancel: (id) => MiningService.cancelJob(id) };
  for (const [what, end] of Object.entries(ends)) {
    const orphan = await fakes.job.create({ projectId: project._id, userId: 'u1', kind: 'mine', status: 'running', stage: 'Batch 1/3 saved' });
    project.status = 'ANALYZING'; // the dead worker's mark
    const hold = holdSettle();
    try {
      const done = end(orphan._id);
      await hold.atGate;
      assert.equal(orphan.status, 'running', `${what}: not shown ended while the project is being settled`);
      hold.release();
      await done;
    } finally {
      hold.release();
    }
    assert.equal(ended(orphan.status), true, what);
    assert.notEqual(project.status, 'ANALYZING', `${what}: the project no longer says it is mining`);
  }
});

test('N-03: a project status that cannot be written is logged, and the job still ends instead of holding the workspace', async () => {
  const count = SnapshotModel.countDocuments;
  const log = console.error;
  const errors = [];
  SnapshotModel.countDocuments = async () => { throw new Error('database down'); };
  console.error = (...args) => { errors.push(args.map(String).join(' ')); };
  try {
    const job = await settled(await MiningService.startMiningJob(project._id, 'u1'));
    assert.equal(job.status, 'completed', job.error);
    assert.ok(errors.some((e) => /could not be settled/.test(e) && /database down/.test(e)));
  } finally {
    SnapshotModel.countDocuments = count;
    console.error = log;
  }
  assert.equal(await MiningService.startScanJob(project._id, 'u1').then(settled).then((j) => j.status), 'completed', 'the next job can start');
});

test('a run that could read no commit fails with the reason; one that could read some completes and counts the rest', async () => {
  const measure = MiningService.measure;
  const [warn, log] = [console.warn, console.error];
  const warnings = [];
  const total = project.history.totalCommits;
  console.warn = (...args) => { warnings.push(args.map(String).join(' ')); };
  console.error = () => {};
  const mine = async () => settled(await MiningService.startMiningJob(project._id, 'u1'));
  try {
    fakes.snap.rows.length = 0;
    MiningService.measure = () => { throw new Error('error: unable to create file a/b.java: Filename too long'); };
    const none = await mine();
    assert.equal(none.status, 'failed');
    assert.match(none.error, /^None of the \d+ commits could be read\. First error, at [0-9a-f]{7}: error: unable to create file a\/b\.java: Filename too long$/);
    assert.equal(none.stage, `Failed: ${none.error}`);
    assert.deepEqual([none.processed, none.failedCommits], [total, total], 'the counts are those of the whole run');
    assert.equal(fakes.snap.rows.length, 0);
    assert.equal(project.status, 'FAILED');
    assert.equal(warnings.filter((w) => /could not be read: .*Filename too long/.test(w)).length, total, 'every reason is in the server log');

    let calls = 0;
    MiningService.measure = (...args) => { if (++calls === 1) throw new Error('one bad commit'); return measure.apply(MiningService, args); };
    const some = await mine();
    assert.equal(some.status, 'completed', some.error);
    assert.deepEqual([some.stage, some.processed, some.failedCommits], ['Completed, 1 unreadable', total, 1]);
    assert.equal(fakes.snap.rows.length, total - 1);
    assert.equal(project.status, 'PARTIAL');
  } finally {
    MiningService.measure = measure;
    [console.warn, console.error] = [warn, log];
  }
  // The commit left out is read by the next run.
  assert.equal((await mine()).status, 'completed');
  assert.equal(fakes.snap.rows.length, total);
});

test('a project registered with a local path is refused at mining time too', async () => {
  delete process.env.ARCHTIME_ALLOW_LOCAL_REPOS;
  try {
    const job = await settled(await MiningService.startScanJob(project._id, 'u1'));
    assert.equal(job.status, 'failed');
    assert.match(job.error, /Only HTTPS/);
  } finally {
    process.env.ARCHTIME_ALLOW_LOCAL_REPOS = 'true';
  }
});

test.after(() => {
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {}
});
