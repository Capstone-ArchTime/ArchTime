import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { buildProjectContext, citedEvidence } from '../src/application/use-cases/llm/ProjectChatContext.ts';
import { mentorProjectData } from '../src/application/use-cases/llm/ProjectChatUseCase.ts';
import { chatFocusSource } from '../src/infrastructure/services/chatFocusSource.ts';
import { mentorData, productMentorData } from '../src/infrastructure/services/projectChatSources.ts';
import { SnapshotModel } from '../src/infrastructure/database/models/SnapshotModel.ts';
import { CommitChangeModel } from '../src/infrastructure/database/models/CommitChangeModel.ts';
import { EvidenceModel } from '../src/infrastructure/database/models/EvidenceModel.ts';

// ARCH-02A (decision Q-29): the product's mentor gives file dependencies first and names raw imports apart, the same way in
// the snapshot lines, the evidence lines, the largest changes and the citations. The research path (mentorData, used by
// scripts/rq2.ts and mentor-trial.ts) and ARCHTIME_METHOD=v1 read exactly as before.

const project = { id: 'p1', name: 'Shop', description: '', repoUrl: 'https://github.com/org/shop.git' };
const day = (d) => `2026-10-0${d}T10:00:00Z`;
// S1: './b' rewritten './b.js' (raw +1/-1, resolved 0/0: no evidence in the product). S3: g.ts added (raw 0/0, resolved +1/-0).
const s1 = { hash: '1111111', fullHash: '1'.repeat(40), title: 'S1 rewrite import', author: 'a', date: day(2), files: 3, archChanges: 1, depAdded: 1, depRemoved: 1, resolvedAdded: 0, resolvedRemoved: 0 };
const s3 = { hash: '3333333', fullHash: '3'.repeat(40), title: 'S3 add g.ts', author: 'a', date: day(4), files: 4, archChanges: 0, depAdded: 0, depRemoved: 0, resolvedAdded: 1, resolvedRemoved: 0 };
const e3 = { commit: '3333333', changeTitle: 'S3 add g.ts', type: 'DEPENDENCY CHANGE', date: day(4), files: 1, summary: 's', depsAdded: 0, depsRemoved: 0, resolvedAdded: 1, resolvedRemoved: 0, sourceFiles: ['g.ts'] };
const legacy = { hash: '0000000', title: 'old', author: 'a', date: day(1), files: 2, archChanges: 1, depAdded: 4, depRemoved: 1 };
const legacyEvidence = { commit: '0000000', changeTitle: 'old', type: 'DEPENDENCY CHANGE', date: day(1), files: 2, summary: 'o', depsAdded: 4, depsRemoved: 1, sourceFiles: [] };
const input = { project, snapshots: [s3, s1, legacy], snapshotTotal: 3, evidences: [e3, legacyEvidence], evidenceTotal: 2, structure: null };
const lineOf = (text, hash, prefix) => text.split('\n').find(l => l.startsWith(prefix) && l.includes(`\`${hash}\``));

test('S1 and S3: the snapshot line and the evidence line give the same file dependencies, with raw imports named apart', () => {
  const { text } = buildProjectContext(input, { version: '1.3', counts: 'resolved' });
  assert.match(text, /^COUNTS: "file dependencies" are imports between files/m);
  assert.match(lineOf(text, '3333333', '- `'), /: 4 files, \+1\/-0 file dependencies, raw imports \+0\/-0$/);
  assert.match(lineOf(text, '3333333', '- ['), /\(1 files, \+1\/-0 file dependencies, raw imports \+0\/-0; files: g\.ts\)$/);
  assert.match(lineOf(text, '1111111', '- `'), /: 3 files, \+0\/-0 file dependencies, raw imports \+1\/-1$/, 'S1: no file dependency changed');
  assert.doesNotMatch(text, /dependency changes/, 'the raw archChanges flag is not given as a count of changes');
  assert.match(lineOf(text, '0000000', '- `'), /raw imports \+4\/-1 \(file dependencies not counted for this snapshot\)$/);
  assert.match(lineOf(text, '0000000', '- ['), /raw imports \+4\/-1 \(file dependencies not counted for this record\)/);
});

test('the research path reads exactly as before, even on records that carry resolved counts', () => {
  const research = buildProjectContext(input, { version: '1.3' });
  assert.equal(research.text, buildProjectContext(input, { version: '1.3', counts: 'raw' }).text);
  assert.doesNotMatch(research.text, /COUNTS:|file dependencies|raw imports/);
  assert.match(lineOf(research.text, '3333333', '- `'), /: 4 files, 0 dependency changes, \+0\/-0 dependencies$/);
  assert.match(lineOf(research.text, '3333333', '- ['), /\(1 files, \+0\/-0 dependencies; files: g\.ts\)$/);
});

test('citations count in one unit: file dependencies when every cited record has them, raw imports otherwise', () => {
  const s3Only = citedEvidence('See `3333333`.', input.evidences, input.snapshots, { counts: 'resolved' });
  assert.deepEqual([s3Only.dependencies, s3Only.dependencyBasis, s3Only.rawDependencies], [{ added: 1, removed: 0 }, 'resolved', { added: 0, removed: 0 }]);
  assert.deepEqual([s3Only.items[0].dependencies, s3Only.items[0].dependencyBasis, s3Only.items[0].rawDependencies], [{ added: 1, removed: 0 }, 'resolved', { added: 0, removed: 0 }]);
  const mixed = citedEvidence('See `3333333` and `0000000`.', input.evidences, input.snapshots, { counts: 'resolved' });
  assert.deepEqual([mixed.dependencies, mixed.dependencyBasis], [{ added: 4, removed: 1 }, 'raw'], 'never a sum of two units');
  assert.equal(mixed.items.find(i => i.commit === '0000000').dependencyBasis, 'raw');
  const s1Snapshot = citedEvidence('See `1111111`.', input.evidences, input.snapshots, { counts: 'resolved' });
  assert.deepEqual([s1Snapshot.items[0].kind, s1Snapshot.items[0].dependencies, s1Snapshot.items[0].rawDependencies], ['snapshot', { added: 0, removed: 0 }, { added: 1, removed: 1 }]);
  const research = citedEvidence('See `3333333`.', input.evidences, input.snapshots);
  assert.deepEqual(research, { commits: ['3333333'], files: 1, dependencies: { added: 0, removed: 0 }, items: [{ commit: '3333333', kind: 'evidence', title: 'S3 add g.ts', type: 'DEPENDENCY CHANGE', date: '2026-10-04T10:00:00.000Z', summary: 's', files: 1, dependencies: { added: 0, removed: 0 }, sourceFiles: ['g.ts'], moreFiles: 0 }] },
    'research citations have no new field');
});

/** A data source with one grouped snapshot, so the 1.3 context has its ARCHITECTURE block and largest changes. */
const source = (extra = {}) => ({
  recentSnapshots: async () => input.snapshots, countSnapshots: async () => 3,
  recentEvidences: async () => input.evidences, countEvidences: async () => 2,
  latestGraph: async () => ({ hash: '3333333', title: 't', nodes: [{ id: 'a.ts', name: 'a.ts', type: 'file' }, { id: 'g.ts', name: 'g.ts', type: 'file' }], edges: [] }),
  mappings: async () => [{ snapshotId: 's3', generator: 'cluster-only', components: [{ id: 'core', name: 'Core', memberIds: ['a.ts', 'g.ts'] }] }],
  mappedSnapshots: async () => [{ _id: 's3', hash: '3'.repeat(40), date: new Date(day(4)), nodes: [{ id: 'a.ts', name: 'a.ts', type: 'file' }, { id: 'g.ts', name: 'g.ts', type: 'file' }], edges: [] }],
  topChanges: async () => [{ hash: '1'.repeat(40), date: day(2), depAdded: 1, depRemoved: 1 }],
  ...extra,
});

test('the largest changes are ranked by file dependencies in the product, and the context says which count they use', async () => {
  const resolved = await mentorProjectData(project, source({ countBasis: 'resolved', countedTopChanges: async () => ({ basis: 'resolved', changes: [{ hash: '3'.repeat(40), date: day(4), depAdded: 1, depRemoved: 0 }] }) }));
  assert.equal(resolved.counts, 'resolved');
  assert.match(resolved.context.text, /The LARGEST DEPENDENCY CHANGES section below counts file dependencies\./);
  assert.match(resolved.context.text, /- `3333333` 2026-10-04: \+1\/-0 dependencies/);
  assert.doesNotMatch(resolved.context.text, /`1111111` 2026-10-02: \+1\/-1 dependencies/, 'S1 is not among the largest changes');
  const older = await mentorProjectData(project, source({ countBasis: 'resolved', countedTopChanges: async () => ({ basis: 'raw', changes: [{ hash: '0'.repeat(40), date: day(1), depAdded: 4, depRemoved: 1 }] }) }));
  assert.match(older.context.text, /counts raw imports: this workspace was mined before file dependencies were counted/);
  const research = await mentorProjectData(project, source(), { version: '1.3' }); // as scripts/rq2.ts asks for it
  assert.equal(research.counts, 'raw');
  assert.doesNotMatch(research.context.text, /COUNTS:|file dependencies/);
  assert.match(research.context.text, /- `1111111` 2026-10-02: \+1\/-1 dependencies/, 'raw ranking from topChanges, as published');
});

// --- the production data source on a real MongoDB (skipped only when none is usable; CI provides one) ---
const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
let unavailable = null;
before(async () => {
  try { await mongoose.connect(uri, { dbName: `archtime_test_mentor_${randomUUID().slice(0, 8)}`, serverSelectionTimeoutMS: 1500 }); }
  catch (err) { unavailable = `MongoDB is not usable: ${err.message}`; }
});
after(async () => {
  if (!unavailable) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test('the product ranks largest changes by file dependencies; the research source keeps the raw ranking', async t => {
  if (unavailable) return t.skip(unavailable);
  const row = (projectId, hash, d, extra) => ({ projectId, hash, fullHash: hash.repeat(40 / hash.length), title: hash, author: 'a', date: new Date(day(d)), branches: [], ...extra });
  await SnapshotModel.insertMany([
    row('pm', '1111111', 2, { depAdded: 1, depRemoved: 1, resolvedAdded: 0, resolvedRemoved: 0 }),
    row('pm', '3333333', 4, { depAdded: 0, depRemoved: 0, resolvedAdded: 1, resolvedRemoved: 0 }),
    row('old', '0000000', 1, { depAdded: 4, depRemoved: 1 }),
  ]);
  const saved = process.env.ARCHTIME_METHOD;
  delete process.env.ARCHTIME_METHOD;
  try {
    assert.equal(productMentorData.countBasis, 'resolved');
    assert.deepEqual(await productMentorData.countedTopChanges('pm', 10).then(r => [r.basis, r.changes.map(c => [c.hash, c.depAdded, c.depRemoved])]), ['resolved', [['3333333', 1, 0]]]);
    assert.deepEqual((await mentorData.topChanges('pm', 10)).map(c => c.hash), ['1111111'], 'research: raw ranking');
    assert.deepEqual(await productMentorData.countedTopChanges('old', 10).then(r => [r.basis, r.changes.map(c => c.hash)]), ['raw', ['0000000']]);
    process.env.ARCHTIME_METHOD = 'v1';
    assert.equal(productMentorData.countBasis, 'raw', 'ARCHTIME_METHOD=v1 reads raw in the product too');
  } finally {
    if (saved === undefined) delete process.env.ARCHTIME_METHOD; else process.env.ARCHTIME_METHOD = saved;
  }
  assert.equal(mentorData.countBasis, undefined, 'the research source has no count basis');
});

test('every list of commits the product reads says which extractor read each of them', async t => {
  if (unavailable) return t.skip(unavailable);
  const row = (hash, d, extra) => ({ projectId: 'kt', hash, fullHash: hash.repeat(6).slice(0, 40), title: hash, author: 'a', date: new Date(day(d)), branches: [], depAdded: d, depRemoved: 0, ...extra });
  const rows = await SnapshotModel.insertMany([row('6666666', 6, { extractor: 'current' }), row('7777777', 7, { extractor: 'java-types', resolvedAdded: 1, resolvedRemoved: 0 })]);
  const said = (list) => list.map(s => [s.hash, s.extractor]);
  const both = [['7777777', 'java-types'], ['6666666', 'current']];
  assert.deepEqual(said(await productMentorData.recentSnapshots('kt', 10)), both);
  assert.deepEqual(said(await productMentorData.namedSnapshots('kt', ['6666666', '7777777'])), both);
  assert.deepEqual(said(await productMentorData.mappedSnapshots('kt', rows.map(r => String(r._id)))), [...both].reverse());
  assert.deepEqual(said(await productMentorData.topChanges('kt', 10)), both);
  assert.deepEqual(said((await productMentorData.countedTopChanges('kt', 10)).changes), [both[0]]);
});

test('evidence of a commit that left the repository is not given in the product; the research source and v1 list it', async t => {
  if (unavailable) return t.skip(unavailable);
  const row = (hash, d, extra) => ({ projectId: 'gone', hash, fullHash: hash.repeat(6).slice(0, 40), title: hash, author: 'a', date: new Date(day(d)), branches: [], ...extra });
  await SnapshotModel.insertMany([row('4444444', 4), row('5555555', 5, { missingSince: new Date() })]);
  const record = (projectId, commit, d) => ({ projectId, commit, changeTitle: commit, type: 'DEPENDENCY CHANGE', repository: 'r', date: new Date(day(d)), summary: 's' });
  await EvidenceModel.insertMany([record('gone', '4444444', 4), record('gone', '5555555', 5), record('other', '5555555', 5)]);
  const read = async (source, projectId) => [(await source.recentEvidences(projectId, 10)).map(e => e.commit), await source.countEvidences(projectId)];
  const saved = process.env.ARCHTIME_METHOD;
  delete process.env.ARCHTIME_METHOD;
  try {
    assert.deepEqual(await read(productMentorData, 'gone'), [['4444444'], 1]);
    assert.deepEqual(await read(productMentorData, 'other'), [['5555555'], 1], 'another project keeps its own');
    assert.deepEqual(await read(mentorData, 'gone'), [['5555555', '4444444'], 2]);
    process.env.ARCHTIME_METHOD = 'v1';
    assert.deepEqual(await read(productMentorData, 'gone'), [['5555555', '4444444'], 2]);
  } finally {
    if (saved === undefined) delete process.env.ARCHTIME_METHOD; else process.env.ARCHTIME_METHOD = saved;
  }
});

test('the FOCUS block names only commits a citation can stand on: mined ones still in the repository; v1 lists every record', async t => {
  if (unavailable) return t.skip(unavailable);
  const nodes = [{ id: 'src/a.ts', name: 'a.ts', type: 'module' }];
  const at = (d) => new Date(Date.UTC(2026, 9, d));
  const full = (n) => String(n).padStart(7, '0').padEnd(40, 'a');
  const row = (n, extra) => ({ projectId: 'focus', hash: full(n).slice(0, 7), fullHash: full(n), title: `commit ${n}`, author: 'a', date: at(n), branches: [], nodes, edges: [], ...extra });
  // Commit 28 was squashed away and 3 to 27 were never mined: more of them than the block reads records.
  await SnapshotModel.insertMany([row(1), row(2), row(28, { missingSince: new Date() }), row(30)]);
  await CommitChangeModel.insertMany(Array.from({ length: 28 }, (_, i) => ({ projectId: 'focus', hash: full(i + 1), date: at(i + 1), files: ['src/a.ts'], parents: [] })));
  const named = async () => {
    const { text } = await chatFocusSource.describe('focus', { kind: 'file', id: 'src/a.ts' });
    return text.slice(text.indexOf('Recent commits')).split('\n').map(l => l.replace(/^- `0*(\d+)`.*?( "commit \d+")? \(changed.*$/, '$1$2'));
  };
  const saved = process.env.ARCHTIME_METHOD;
  delete process.env.ARCHTIME_METHOD;
  try {
    assert.deepEqual(await named(), ['Recent commits that changed it (mined commits only):', '2 "commit 2"', '1 "commit 1"']);
    process.env.ARCHTIME_METHOD = 'v1';
    assert.deepEqual(await named(), ['Recent commits that changed it:', '28 "commit 28"', '27', '26', '25', '24']);
  } finally {
    if (saved === undefined) delete process.env.ARCHTIME_METHOD; else process.env.ARCHTIME_METHOD = saved;
  }
});
