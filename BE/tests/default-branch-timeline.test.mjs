import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { SnapshotModel } from '../src/infrastructure/database/models/SnapshotModel.ts';
import { ProjectModel } from '../src/infrastructure/database/models/ProjectModel.ts';
import { ArchitectureMappingModel } from '../src/infrastructure/database/models/ArchitectureMappingModel.ts';
import { ALGORITHM_VERSION, graphHash } from '../src/domain/architecture/buildView.ts';
import { ArchitectureService } from '../src/infrastructure/services/ArchitectureService.ts';
import { StepRevisionService } from '../src/infrastructure/services/StepRevisionService.ts';
import { MongoSnapshotRepository } from '../src/infrastructure/repositories/MongoSnapshotRepository.ts';
import { latestMinedCommit } from '../src/infrastructure/services/latestCommit.ts';
import { mentorData, productMentorData } from '../src/infrastructure/services/projectChatSources.ts';
import { mentorProjectData, namedHashes } from '../src/application/use-cases/llm/ProjectChatUseCase.ts';
import { chooseSnapshot, defaultSnapshot, timelineInfo } from '../src/infrastructure/services/snapshotPolicy.ts';

// Decision Q-30 (review ARCH-03 / BIZ-02): when no snapshot is asked for, every page shows the same one, the newest mined
// commit of the default branch's first-parent line (its nearest mined ancestor while the tip is not mined), never a
// commit a force-push removed. A snapshot asked for by id still opens, on the line or not. Before mining read the line,
// the newest snapshot by date (still in the repository). The research path (mentorData, evaluation) is unchanged.
// Runs on a throwaway database of a real MongoDB; skipped only when none is usable (CI provides one).

const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
let unavailable = null;
before(async () => {
  try { await mongoose.connect(uri, { dbName: `archtime_test_timeline_${randomUUID().slice(0, 8)}`, serverSelectionTimeoutMS: 1500 }); }
  catch (err) { unavailable = `MongoDB is not usable: ${err.message}`; }
});
after(async () => {
  if (!unavailable) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const full = (c) => c.repeat(40);
const files = ['src/shop/Cart.java', 'src/shop/Item.java', 'src/shop/Price.java', 'src/user/User.java', 'src/user/Login.java', 'src/user/Session.java'];
const nodes = files.map(id => ({ id, name: id.split('/').pop(), type: 'file' }));

/** A mined snapshot of commit `c` (one letter) and, unless `mapped` is false, its stored grouping. */
async function snapshot(projectId, c, day, { timelineIndex, missingSince = null, mapped = true, depAdded = 0, hash } = {}) {
  const snap = await SnapshotModel.create({
    projectId, hash: hash ?? c.repeat(7), fullHash: hash ? hash.padEnd(40, '0') : full(c), title: `commit ${c}`, author: 'dev', date: new Date(Date.UTC(2026, 9, day)),
    nodes, edges: [], depAdded, missingSince, ...(timelineIndex !== undefined ? { timelineIndex } : {}),
  });
  if (mapped) {
    await ArchitectureMappingModel.create({
      projectId, snapshotId: String(snap._id), generator: 'cluster-only', algorithmVersion: ALGORITHM_VERSION,
      graphHash: graphHash({ nodes, edges: [] }), options: { minComponents: 2, maxComponents: 10 },
      components: [
        { id: 'shop', name: 'Shop', role: 'service', label: 'INFERENCE', memberIds: files.slice(0, 3) },
        { id: 'users', name: 'Users', role: 'service', label: 'INFERENCE', memberIds: files.slice(3) },
      ],
    });
  }
  return String(snap._id);
}

// main: a (0) -> b (1) -> c (2) -> d (3, the tip, not mined). f: a feature commit, newer than c. x: newest of all, but a
// force-push removed it.
const P = new mongoose.Types.ObjectId().toString();
const ids = {};
async function seed() {
  await ProjectModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(P), timeline: { branch: 'main', head: full('d'), readAt: new Date() } });
  ids.a = await snapshot(P, 'a', 1, { timelineIndex: 0 });
  ids.b = await snapshot(P, 'b', 3, { timelineIndex: 1, depAdded: 2 });
  ids.c = await snapshot(P, 'c', 5, { timelineIndex: 2 });
  ids.f = await snapshot(P, 'f', 6, { timelineIndex: null, depAdded: 9 });
  ids.x = await snapshot(P, 'e', 8, { timelineIndex: null, missingSince: new Date(), mapped: false });
}

test('the default snapshot is the newest mined commit of the default branch, not the newest of any branch', async t => {
  if (unavailable) return t.skip(unavailable);
  await seed();
  assert.equal((await defaultSnapshot(P, 'hash')).hash, 'ccccccc', 'not the feature commit f, nor the removed e');
  assert.equal((await chooseSnapshot(P, ids.f, 'hash')).hash, 'fffffff', 'a snapshot asked for still opens off the line');
  assert.equal((await chooseSnapshot(P, ids.x, 'hash')).hash, 'eeeeeee', 'and so does one whose commit was removed');
  assert.deepEqual(await timelineInfo(P, await defaultSnapshot(P, 'fullHash timelineIndex')),
    { basis: 'default-branch', branch: 'main', head: full('d'), headMined: false }, 'the tip d is not mined: c is its nearest mined ancestor');
});

test('the Architecture Map, the confirmation baseline, step pins, the report and the AI graph read that same commit', async t => {
  if (unavailable) return t.skip(unavailable);
  const overview = await ArchitectureService.overview(P);
  assert.equal(overview.snapshot.hash, 'ccccccc');
  assert.deepEqual(overview.timeline, { basis: 'default-branch', branch: 'main', head: full('d'), headMined: false });
  const asked = await ArchitectureService.overview(P, ids.f);
  assert.equal(asked.snapshot.hash, 'fffffff');
  assert.equal('timeline' in asked, false, 'nothing to say about a snapshot the user picked');

  assert.equal(await latestMinedCommit(P), 'ccccccc');
  assert.equal((await StepRevisionService.pin(P, {})).commit, full('c'));
  const repo = new MongoSnapshotRepository();
  assert.equal((await repo.latestGraph(P))._id.toString(), ids.c);
  const { first, latest } = await repo.firstAndLatest(P);
  assert.deepEqual([first.hash, latest.hash], ['aaaaaaa', 'ccccccc'], 'the stretch of the default branch the report covers');
});

test('the lineage follows the default branch\'s line and says how many groupings sit off it; the research evaluation is unchanged', async t => {
  if (unavailable) return t.skip(unavailable);
  const lineage = await ArchitectureService.lineage(P);
  assert.deepEqual(lineage.snapshots.map(s => s.hash), ['aaaaaaa', 'bbbbbbb', 'ccccccc'], 'no step jumps to the feature branch and back');
  assert.deepEqual(lineage.timeline, { basis: 'default-branch', branch: 'main', offTimeline: 1 });
  assert.equal(lineage.steps.length, 2);
  const evaluation = await ArchitectureService.evaluation(P);
  assert.deepEqual(evaluation.snapshots.map(s => s.snapshot.hash), ['aaaaaaa', 'bbbbbbb', 'ccccccc', 'fffffff'], 'every mapped snapshot by date, as published');
});

test('the product mentor reads the default branch\'s line; the research data source reads every snapshot by date, as before', async t => {
  if (unavailable) return t.skip(unavailable);
  assert.equal((await productMentorData.latestGraph(P)).hash, 'ccccccc');
  assert.deepEqual((await productMentorData.recentSnapshots(P, 10)).map(s => s.hash), ['ccccccc', 'bbbbbbb', 'aaaaaaa']);
  assert.equal(await productMentorData.countSnapshots(P), 3);
  assert.deepEqual((await productMentorData.mappedSnapshots(P, Object.values(ids))).map(s => s.hash), ['aaaaaaa', 'bbbbbbb', 'ccccccc']);
  assert.deepEqual((await productMentorData.topChanges(P, 10)).map(s => s.hash), ['bbbbbbb'], 'the feature commit\'s change is not on the line');
  assert.deepEqual((await productMentorData.countedTopChanges(P, 10)).changes.map(s => s.hash), ['bbbbbbb']);

  assert.equal((await mentorData.latestGraph(P)).hash, 'eeeeeee', 'research: the newest snapshot by date, unchanged');
  assert.equal((await mentorData.recentSnapshots(P, 10)).length, 5);
  assert.deepEqual((await mentorData.mappedSnapshots(P, Object.values(ids))).map(s => s.hash), ['aaaaaaa', 'bbbbbbb', 'ccccccc', 'fffffff', 'eeeeeee'], 'every id given, by date, removed commits included');
  assert.deepEqual((await mentorData.topChanges(P, 10)).map(s => s.hash), ['fffffff', 'bbbbbbb']);
});

test('once the tip is mined it is the default snapshot, and the page says so', async t => {
  if (unavailable) return t.skip(unavailable);
  await snapshot(P, 'd', 7, { timelineIndex: 3, mapped: false });
  const overview = await ArchitectureService.overview(P);
  assert.equal(overview.snapshot.hash, 'ddddddd');
  assert.equal(overview.timeline.headMined, true);
});

test('before mining read the default branch, the newest snapshot by date is shown, never a removed commit', async t => {
  if (unavailable) return t.skip(unavailable);
  const L = new mongoose.Types.ObjectId().toString();
  await ProjectModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(L) });
  const one = await snapshot(L, '1', 1);
  const two = await snapshot(L, '2', 2);
  await snapshot(L, '3', 3, { missingSince: new Date(), mapped: false });
  assert.equal((await defaultSnapshot(L, 'hash')).hash, '2222222');
  const overview = await ArchitectureService.overview(L);
  assert.deepEqual(overview.timeline, { basis: 'latest-date', branch: null, head: null, headMined: false });
  const lineage = await ArchitectureService.lineage(L);
  assert.deepEqual(lineage.snapshots.map(s => s.id), [one, two]);
  assert.deepEqual(lineage.timeline, { basis: 'latest-date', branch: null, offTimeline: 0 });
});

// Review PR3-01 / PR3-03: once mining read the default branch, its lineage is never built from other branches' groupings,
// nor from commits a force-push removed, even when the line itself has no grouping yet.
test('with the default branch read but no grouping on its line, the lineage is empty instead of chaining feature branches', async t => {
  if (unavailable) return t.skip(unavailable);
  const K = new mongoose.Types.ObjectId().toString();
  await ProjectModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(K), timeline: { branch: 'main', head: full('a'), readAt: new Date() } });
  await snapshot(K, 'a', 1, { timelineIndex: 0, mapped: false });
  await snapshot(K, 'g', 2, { timelineIndex: null });
  await snapshot(K, 'h', 3, { timelineIndex: null });
  await snapshot(K, 'r', 4, { timelineIndex: null, missingSince: new Date() });
  const lineage = await ArchitectureService.lineage(K);
  assert.deepEqual(lineage.snapshots, [], 'the feature groupings g and h are not chained');
  assert.deepEqual(lineage.steps, []);
  assert.deepEqual(lineage.timeline, { basis: 'default-branch', branch: 'main', offTimeline: 2 }, 'the removed r is not counted as another branch');
  const evaluation = await ArchitectureService.evaluation(K);
  assert.deepEqual(evaluation.snapshots.map(s => s.snapshot.hash), ['ggggggg', 'hhhhhhh', 'rrrrrrr'], 'research: every mapped snapshot by date, as published');
});

test('with the default branch read but none of its commits mined, the newest snapshot by date is shown with its own warning, and no lineage is inferred from it', async t => {
  if (unavailable) return t.skip(unavailable);
  const U = new mongoose.Types.ObjectId().toString();
  await ProjectModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(U), timeline: { branch: 'main', head: full('m'), readAt: new Date() } });
  await snapshot(U, 'p', 1, { timelineIndex: null });
  await snapshot(U, 'q', 2, { timelineIndex: null });
  const overview = await ArchitectureService.overview(U);
  assert.equal(overview.snapshot.hash, 'qqqqqqq', 'the fallback by date is allowed');
  assert.deepEqual(overview.timeline, { basis: 'default-branch-unmined', branch: 'main', head: full('m'), headMined: false }, 'and named as such');
  assert.equal(overview.snapshot.onTimeline, false);
  assert.deepEqual((await ArchitectureService.get(U)).timeline, overview.timeline);
  const lineage = await ArchitectureService.lineage(U);
  assert.deepEqual(lineage.snapshots, [], 'p -> q is not presented as the evolution of main');
  assert.deepEqual(lineage.timeline, { basis: 'default-branch', branch: 'main', offTimeline: 2 });
});

test('before mining read the default branch, the lineage by date leaves out groupings of removed commits', async t => {
  if (unavailable) return t.skip(unavailable);
  const L = new mongoose.Types.ObjectId().toString();
  await ProjectModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(L) });
  const one = await snapshot(L, '4', 1);
  await snapshot(L, '5', 2, { missingSince: new Date() });
  const two = await snapshot(L, '6', 3);
  const lineage = await ArchitectureService.lineage(L);
  assert.deepEqual(lineage.snapshots.map(s => s.id), [one, two]);
  assert.equal('onTimeline' in lineage.snapshots[0], false, 'nothing is said about a line mining has not read');
  assert.equal((await ArchitectureService.evaluation(L)).snapshots.length, 3, 'research unchanged: the removed commit stays');
});

// Review PR3-02: whether a snapshot is on the default branch comes from the snapshot, not from the lineage's window.
test('an old snapshot of the default branch beyond the lineage window is still on the timeline; a feature snapshot is not', async t => {
  if (unavailable) return t.skip(unavailable);
  const W = new mongoose.Types.ObjectId().toString();
  await ProjectModel.collection.insertOne({ _id: new mongoose.Types.ObjectId(W), timeline: { branch: 'main', head: '9'.repeat(40), readAt: new Date() } });
  const line = [];
  for (let i = 0; i < 62; i++) line.push(await snapshot(W, 'w', 1 + (i % 28), { timelineIndex: i, hash: `w${String(i).padStart(6, '0')}` }));
  const feature = await snapshot(W, 'z', 20, { timelineIndex: null });
  const lineage = await ArchitectureService.lineage(W);
  assert.equal(lineage.snapshots.length, 60);
  assert.deepEqual(lineage.truncated, { window: 60 });
  assert.equal(lineage.snapshots.some(s => s.id === line[0]), false, 'the oldest commit of main is outside the window');
  const old = await ArchitectureService.get(W, line[0]);
  assert.equal(old.snapshot.onTimeline, true, 'yet it is on main');
  assert.equal((await ArchitectureService.get(W, feature)).snapshot.onTimeline, false);
  assert.equal(lineage.snapshots.every(s => s.onTimeline === true), true);
});

// The mentor's lists follow the default branch, but a question about one commit keeps that commit's data, whatever its
// branch (never a removed one); the research data source has no such lookup, so its context is unchanged.
test('the product mentor brings commits the question names into its data, from any branch', async t => {
  if (unavailable) return t.skip(unavailable);
  const project = { id: P, name: 'Timeline', description: '', repoUrl: 'https://example.com/team/timeline' };
  const asked = await mentorProjectData(project, productMentorData, { question: 'What did `fffffff` change, and eeeeeee?' });
  assert.match(asked.context.text, /COMMITS NAMED IN THE QUESTION/);
  assert.match(asked.context.text, /`fffffff` \(not on the default branch\)/);
  assert.equal(asked.context.text.includes('eeeeeee'), false, 'the removed commit stays out');
  assert.equal(asked.snapshots.some(s => s.hash === 'fffffff'), true, 'so the answer can cite it');
  const plain = await mentorProjectData(project, productMentorData, { question: 'What changed lately?' });
  assert.equal(plain.context.text.includes('COMMITS NAMED IN THE QUESTION'), false);
  const listed = await mentorProjectData(project, productMentorData, { question: 'And ccccccc?' });
  assert.equal(listed.context.text.includes('COMMITS NAMED IN THE QUESTION'), false, 'a commit already listed is not repeated');
  const research = await mentorProjectData(project, mentorData, { question: 'What did fffffff change?' });
  assert.equal(research.context.text.includes('COMMITS NAMED IN THE QUESTION'), false, 'research context unchanged');
});

test('commit-like tokens of a question become short hashes, at most five', () => {
  assert.deepEqual(namedHashes('look at a1b2c3d4e5 and `DEADBEEF`, not the word facade'), ['a1b2c3d', 'deadbee']);
  assert.deepEqual(namedHashes(undefined), []);
  assert.equal(namedHashes('1111111 2222222 3333333 4444444 5555555 6666666').length, 5);
});
