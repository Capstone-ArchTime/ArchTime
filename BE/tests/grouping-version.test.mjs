import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { CLUSTER_ALGORITHMS, clusterFiles } from '../src/domain/architecture/cluster.ts';
import { ALGORITHM_VERSION, graphHash, proposeMapping, staleReasons } from '../src/domain/architecture/buildView.ts';
import { regroupedBetween } from '../src/domain/architecture/regrouped.ts';
import { groupingAlgorithm } from '../src/config/method.ts';
import { ArchitectureService } from '../src/infrastructure/services/ArchitectureService.ts';
import { SnapshotModel } from '../src/infrastructure/database/models/SnapshotModel.ts';
import { ArchitectureMappingModel } from '../src/infrastructure/database/models/ArchitectureMappingModel.ts';
import { EvidenceModel } from '../src/infrastructure/database/models/EvidenceModel.ts';
import { ArchitectureReviewService } from '../src/infrastructure/services/ArchitectureReviewService.ts';
import { MiningService } from '../src/infrastructure/services/MiningService.ts';

// cluster-louvain-2 (the product) keeps the number of components in range on code whose parts import nothing from each
// other; cluster-louvain-1 stays exactly what the published results were made with.

const FROZEN = CLUSTER_ALGORITHMS['cluster-louvain-1'];
const uri = process.env.MONGODB_TEST_URI ?? 'mongodb://127.0.0.1:27017';
const dbName = `archtime_test_grouping_${randomUUID().slice(0, 8)}`;
let unavailable = null;

before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
    await Promise.all([SnapshotModel.syncIndexes(), ArchitectureMappingModel.syncIndexes()]);
  } catch (err) {
    unavailable = `MongoDB is not usable: ${err.message}`;
  }
});

after(async () => {
  if (!unavailable) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

/** Runs `body` as the frozen research method (ARCHTIME_METHOD=v1). */
async function frozen(body) {
  const method = process.env.ARCHTIME_METHOD;
  process.env.ARCHTIME_METHOD = 'v1';
  try { return await body(); } finally { if (method === undefined) delete process.env.ARCHTIME_METHOD; else process.env.ARCHTIME_METHOD = method; }
}

/** `count` packages that import nothing from each other; the first one is much larger than the others. */
function monorepo(count, size, big) {
  const files = [], edges = [];
  for (let p = 0; p < count; p++) {
    const n = p === 0 ? big : size, area = p % 3 ? 'libs' : 'apps';
    const names = Array.from({ length: n }, (_, i) => `packages/${area}/p${p}/src/${p === 0 ? `part${i % 6}/` : ''}f${i}.ts`);
    files.push(...names);
    for (let i = 1; i < n; i++) edges.push({ source: names[i], target: names[p === 0 ? Math.max(0, i - 6) : 0] });
  }
  return { files, edges: edges.filter(e => e.source !== e.target) };
}

test('packages that import nothing from each other still give a readable number of components', () => {
  const { files, edges } = monorepo(40, 5, 160);
  const now = clusterFiles({ files, edges });
  assert.ok(now.groups.length >= 8 && now.groups.length <= 15, `got ${now.groups.length}`);
  assert.equal(now.groups.flat().length, files.length, 'every file is in a component');
  assert.ok(now.groups[0].length <= Math.ceil(files.length / 4), `the largest component has ${now.groups[0].length} of ${files.length} files`);
  assert.ok(clusterFiles({ files, edges }, FROZEN).groups.length > 15, 'the frozen version leaves the range here');
});

/** `count` packages of `size` files side by side in one folder; `linked`: the files of a package import its first one. */
function siblings(count, size, linked = true, root = 'packages') {
  const files = Array.from({ length: count }, (_, p) => Array.from({ length: size }, (_, i) => `${root}/pkg${p}/src/f${i}.ts`));
  return { files: files.flat(), edges: linked ? files.flatMap(names => names.slice(1).map(source => ({ source, target: names[0] }))) : [] };
}
const largest = ({ groups }) => Math.max(...groups.map(g => g.length));

test('many packages in one folder are spread over the components: none of them takes the rest', () => {
  for (const linked of [true, false]) for (const [count, size] of [[20, 10], [30, 10], [60, 10], [200, 5]]) {
    const graph = siblings(count, size, linked), result = clusterFiles(graph), what = `${count} packages of ${size}, ${linked ? 'with' : 'without'} imports`;
    assert.ok(result.groups.length >= 8 && result.groups.length <= 15, `${what}: ${result.groups.length} components`);
    assert.ok(largest(result) <= graph.files.length * 0.15, `${what}: the largest component has ${largest(result)} files`);
    assert.deepEqual([...result.groups.flat(), ...result.leftovers].sort(), [...graph.files].sort());
  }
});

test('a package that all others import does not take more than a quarter of the files', () => {
  const graph = siblings(30, 10);
  for (let p = 1; p < 30; p++) graph.edges.push({ source: `packages/pkg${p}/src/f0.ts`, target: 'packages/pkg0/src/f0.ts' });
  assert.ok(largest(clusterFiles(graph)) <= graph.files.length / 4);
});

test('packages of one file are spread over the components too', () => {
  for (const [ones, threes] of [[30, 10], [40, 20], [100, 0]]) {
    const files = [...siblings(ones, 1, false, 'libs').files, ...siblings(threes, 3, false, 'libs/more').files], result = clusterFiles({ files, edges: [] });
    assert.ok(result.groups.length >= 8 && result.groups.length <= 15, `${ones} + ${threes}: ${result.groups.length} components`);
    assert.ok(largest(result) <= files.length / 4, `${ones} + ${threes}: the largest component has ${largest(result)} of ${files.length} files`);
  }
});

test('a new package that nothing imports leaves most components as they were', () => {
  const names = files => new Set(clusterFiles({ files, edges: [] }).groups.map(g => g.join()));
  for (const step of [3, 7]) {
    const files = Array.from({ length: 40 }, (_, p) => Array.from({ length: 3 + (p * step) % 13 }, (_, i) => `packages/p${String(p).padStart(2, '0')}/src/f${i}.ts`)).flat();
    const before = names(files), after = names([...files, ...['a', 'b', 'c'].map(n => `packages/p12x/src/${n}.ts`)]);
    const same = [...before].filter(g => after.has(g)).length;
    assert.ok(same >= before.size - 4, `${same} of ${before.size} components are unchanged`);
  }
});

test('thousands of files in hundreds of packages are grouped at once', () => {
  const graph = siblings(1000, 5), start = Date.now(), result = clusterFiles(graph);
  assert.ok(Date.now() - start < 5_000, `took ${Date.now() - start} ms; the server answers nobody else meanwhile`);
  assert.ok(result.groups.length >= 8 && result.groups.length <= 15);
});

test('few packages with more folders than there is room for are still split into the asked number', () => {
  for (const [packages, modules, size, linked] of [[4, 13, 3, true], [5, 20, 3, true], [7, 20, 6, true], [6, 13, 2, false], [7, 40, 3, false]]) {
    const files = [], edges = [];
    for (let p = 0; p < packages; p++) for (let m = 0; m < modules; m++) for (let i = 0; i < size; i++) {
      files.push(`packages/p${p}/src/m${m}/f${i}.ts`);
      if (linked) edges.push({ source: files.at(-1), target: `packages/p${p}/src/m0/f0.ts` });
    }
    const { groups } = clusterFiles({ files, edges });
    assert.ok(groups.length >= 8 && groups.length <= 15, `${packages} packages x ${modules} folders: ${groups.length} components`);
  }
});

test('files with no dependency and nothing near them are still listed apart, not guessed into a component', () => {
  const { files, edges } = monorepo(10, 6, 30);
  const { groups, leftovers } = clusterFiles({ files: [...files, 'tools/once.ts', 'Makefile.ts'], edges });
  assert.deepEqual(leftovers, ['Makefile.ts', 'tools/once.ts']);
  assert.equal(groups.flat().length, files.length);
  // The same when all code lies in one folder.
  const inside = clusterFiles({ files: [...files, 'tools/once.ts', 'Makefile.ts'].map(f => `BE/src/${f}`), edges: edges.map(e => ({ source: `BE/src/${e.source}`, target: `BE/src/${e.target}` })) });
  assert.deepEqual(inside.leftovers, ['BE/src/Makefile.ts', 'BE/src/tools/once.ts']);
  // And when a config file lies beside that folder.
  const modules = Array.from({ length: 60 }, (_, i) => `src/m${i % 10}/f${i}.ts`), links = modules.slice(10).map((source, i) => ({ source, target: modules[i % 10] }));
  assert.deepEqual(clusterFiles({ files: [...modules, 'src/tools/once.ts', 'vite.config.ts'], edges: links }).leftovers, ['src/tools/once.ts', 'vite.config.ts']);
  // But not when that would leave most files over: the folders are then all there is to go by.
  assert.deepEqual(clusterFiles({ files: Array.from({ length: 40 }, (_, i) => `src/m${i}/f.xyz`), edges: [] }).leftovers, []);
  // Two files of one folder hold each other, as before.
  assert.deepEqual(clusterFiles({ files: [...files, 'tools/a.ts', 'tools/b.ts'], edges }).leftovers, []);
  assert.deepEqual(clusterFiles({ files: ['a/x.ts', 'b/y.ts'], edges: [] }), { groups: [], leftovers: ['a/x.ts', 'b/y.ts'], resolution: 1 });
});

test('the order of the input does not change the components', () => {
  const { files, edges } = monorepo(30, 4, 80);
  assert.deepEqual(clusterFiles({ files: [...files].reverse(), edges: [...edges].reverse() }), clusterFiles({ files, edges }));
});

test('the frozen version gives the groups the published results were made with', () => {
  const rng = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; };
  const h = createHash('sha1');
  for (let seed = 1; seed <= 40; seed++) {
    const r = rng(seed * 104729), n = 20 + Math.floor(r() * 260), folders = 2 + Math.floor(r() * 40), files = Array.from({ length: n }, (_, i) => `p${i % folders}/d${i % 3}/f${i}.ts`), edges = [];
    for (let i = 0; i < n * (seed % 3); i++) { const a = Math.floor(r() * n), b = seed % 2 ? (a + folders * (1 + Math.floor(r() * 3))) % n : Math.floor(r() * n); if (a !== b) edges.push({ source: files[a], target: files[b] }); }
    h.update(JSON.stringify(clusterFiles({ files, edges }, FROZEN)));
  }
  // Computed with cluster.ts as of 97b61f2, before cluster-louvain-2 existed.
  assert.equal(h.digest('hex'), '5325f818dece8cdf216856242a190e04865934f4');
});

test('ARCHTIME_METHOD=v1 groups with the frozen version, the product with the current one', () => {
  assert.equal(groupingAlgorithm({}), ALGORITHM_VERSION);
  assert.equal(groupingAlgorithm({ ARCHTIME_METHOD: ' V1 ' }), 'cluster-louvain-1');
  assert.equal(groupingAlgorithm({ ARCHTIME_METHOD: 'current' }), 'cluster-louvain-2');
  const { files, edges } = monorepo(40, 5, 160), graph = { nodes: files.map(id => ({ id })), edges };
  assert.ok(proposeMapping(graph).components.length <= 15);
  assert.ok(proposeMapping(graph, {}, 'cluster-louvain-1').components.length > 15);
});

test('a mapping made by another version of the algorithm is old, one a person made is not', () => {
  const graph = { nodes: [{ id: 'a.ts' }], edges: [] }, hash = graphHash(graph);
  const of = (generator, algorithmVersion, h = hash) => staleReasons({ generator, algorithmVersion, graphHash: h }, graph);
  assert.deepEqual(of('cluster-only', ALGORITHM_VERSION), []);
  assert.deepEqual(of('cluster+llm', 'cluster-louvain-1'), ['algorithm-changed']);
  assert.deepEqual(of('manual', 'cluster-louvain-1'), []);
  assert.deepEqual(of('manual', 'cluster-louvain-1', 'other'), ['graph-changed']);
});

test('the map and the evidence page say why a grouping is old, and a confirmed one is not old because of a newer algorithm', async t => {
  if (unavailable) return t.skip(unavailable);
  const projectId = 'p-confirmed', graph = { nodes: ['a', 'b', 'c'].map(n => ({ id: `src/${n}.ts`, name: n, type: 'file' })), edges: [] };
  const snapshotId = String((await SnapshotModel.create({ projectId, hash: 'v300001', title: 'one', author: 'dev', date: new Date('2026-01-01'), ...graph }))._id);
  await ArchitectureMappingModel.create({ projectId, snapshotId, generator: 'cluster+llm', algorithmVersion: 'cluster-louvain-1', graphHash: graphHash(graph), options: { minComponents: 2, maxComponents: 10 },
    components: [{ id: 'core', name: 'Core', role: 'service', label: 'INFERENCE', memberIds: graph.nodes.map(n => n.id) }] });
  const evidence = await EvidenceModel.create({ projectId, changeTitle: 'one', type: 'DEPENDENCY CHANGE', repository: 'r', commit: 'v300001', files: 1, date: new Date('2026-01-01'), summary: 's' });
  const read = async () => {
    const map = (await ArchitectureService.get(projectId, snapshotId)).mapping, page = (await ArchitectureService.evidenceImpact(projectId, String(evidence._id))).mapping;
    assert.deepEqual([page.stale, page.staleReasons], [map.stale, map.staleReasons], 'both pages say the same');
    return [map.stale, map.staleReasons, map.confirmed];
  };
  assert.deepEqual(await read(), [true, ['algorithm-changed'], false]);
  await ArchitectureReviewService.setVersion(projectId, { snapshotId, milestone: true, confirmed: true }, 'pm');
  assert.deepEqual(await read(), [false, undefined, true]);
  // The confirmation was for these files: mined again with one more, it no longer holds, and neither does it after a regrouping.
  await SnapshotModel.updateOne({ _id: snapshotId }, { $push: { nodes: { id: 'src/d.ts', name: 'd', type: 'file' } } });
  assert.deepEqual(await read(), [true, ['graph-changed', 'algorithm-changed'], false]);
  await ArchitectureService.generate(projectId, snapshotId);
  assert.deepEqual(await read(), [false, undefined, false]);
});

test('no change of the code is claimed between groupings made by different versions of the algorithm', async t => {
  if (unavailable) return t.skip(unavailable);
  const projectId = 'p-versions', files = ['a', 'b', 'c', 'd', 'e', 'f'].map(n => `src/${n}.ts`);
  const add = async (hash, date, algorithmVersion, groups, nodes = files, extractor = undefined) => {
    const list = nodes.map(id => ({ id, name: id, type: 'file' }));
    const snap = await SnapshotModel.create({ projectId, hash, title: hash, author: 'dev', date: new Date(date), nodes: list, edges: [], ...(extractor ? { extractor } : {}) });
    await ArchitectureMappingModel.create({ projectId, snapshotId: String(snap._id), generator: 'cluster-only', algorithmVersion, graphHash: graphHash({ nodes: list, edges: [] }), options: { minComponents: 2, maxComponents: 10 },
      components: Object.entries(groups).map(([name, memberIds]) => ({ id: name.toLowerCase(), name, role: 'service', label: 'INFERENCE', memberIds })) });
    return String(snap._id);
  };
  const more = [...files, 'src/g.ts', 'src/h.ts', 'src/i.ts', 'src/j.ts'];
  const s1 = await add('v100001', '2026-01-01', 'cluster-louvain-1', { All: files });
  await add('v200002', '2026-02-01', ALGORITHM_VERSION, { Left: more.slice(0, 5), Right: more.slice(5) }, more);
  const s3 = await add('v200003', '2026-03-01', ALGORITHM_VERSION, { Left: more.slice(0, 5) }, more.slice(0, 5));
  // The same files read by the version that links workspace packages: not comparable with the ones read before it.
  await add('v200004', '2026-04-01', ALGORITHM_VERSION, { Left: more.slice(0, 5), New: ['src/x.ts', 'src/y.ts', 'src/z.ts'] }, [...more.slice(0, 5), 'src/x.ts', 'src/y.ts', 'src/z.ts'], 'package-links');
  const { steps, lineages } = await ArchitectureService.lineage(projectId);
  assert.deepEqual(steps.map(s => [s.regrouped ?? false, s.changes.length > 0]), [[true, false], [false, true], [true, false]]);
  assert.ok(lineages.length > 0);
  // The mentor gets the same answer for the milestones it picks, in its order and from the database's own fields.
  const all = (await SnapshotModel.find({ projectId }).sort({ date: 1 }).select('_id').lean()).map(s => String(s._id));
  assert.deepEqual((await ArchitectureService.groupingSteps(projectId, all)).map(s => s.regrouped), [false, true, false, true]);
  assert.deepEqual((await ArchitectureService.groupingSteps(projectId, [all[0], all[2], all[1]])).map(s => s.regrouped), [false, true, false]);
  // Compare still answers, with the older side marked as old so that the page can say so.
  const match = await ArchitectureService.match(projectId, s1, s3);
  assert.deepEqual([match.before.stale, match.after.stale, match.regrouped, match.regenerate], [true, false, true, ['before']]);
  // Confirmed, it is not marked as old any more, but it is still the side to regenerate.
  await ArchitectureReviewService.setVersion(projectId, { snapshotId: s1, milestone: true, confirmed: true }, 'pm');
  const confirmed = await ArchitectureService.match(projectId, s1, s3);
  assert.deepEqual([confirmed.before.stale, confirmed.regrouped, confirmed.regenerate], [false, true, ['before']]);
  // None of these changes can be decided on: they may be ArchTime's own. Taking an earlier decision back is allowed.
  const review = status => ArchitectureReviewService.review(projectId, { before: s1, after: s3, changeKey: 'renamed:all>left', status }, 'pm');
  await assert.rejects(review('confirmed'), err => err.statusCode === 409 && /grouped these two snapshots in different ways/.test(err.message));
  await assert.rejects(review('rejected'), err => err.statusCode === 409);
  assert.equal((await review('detected')).status, 'detected');
  // The frozen method compares every pair, as when the results were published.
  assert.deepEqual(await frozen(async () => [(await ArchitectureService.match(projectId, s1, s3)).regrouped, (await review('confirmed')).status]), [false, 'confirmed']);
});

test('two groupings do not compare either when only one of them is from an earlier reading of its snapshot', async t => {
  const one = (over = {}, snapshot = {}) => ({ generator: 'cluster-only', algorithmVersion: ALGORITHM_VERSION, graphHash: 'g', savedAt: 3, ...over, snapshot: { graphHash: 'g', readAt: 2, nodes: [{ id: 'a.ts' }], ...snapshot } });
  const old = one({}, { graphHash: 'read again' });
  assert.equal(regroupedBetween(one(), one()), false);
  assert.deepEqual([regroupedBetween(one(), old), regroupedBetween(old, one())], [true, true]);
  assert.equal(regroupedBetween(old, old), false, 'both from the earlier reading');
  const unchanged = one({ savedAt: 1 });
  assert.deepEqual([regroupedBetween(unchanged, old), regroupedBetween(old, unchanged)], [false, false], 'mined again, one graph changed, neither grouped since');
  // The unchanged one has imports through an alias: the other was grouped before ArchTime linked those, or may have been.
  const readBy = extractor => ({ extractor });
  assert.equal(regroupedBetween(one({ savedAt: 1 }, readBy('package-links')), one({}, { graphHash: 'read again', ...readBy('package-links') })), true);
  assert.equal(regroupedBetween(one({ savedAt: 1 }, readBy('no-package-links')), one({}, { graphHash: 'read again', ...readBy('package-links') })), false);
  assert.equal(regroupedBetween(one(), one({ algorithmVersion: 'cluster-louvain-1' })), true);
  assert.equal(regroupedBetween(one({}, { extractor: 'current' }), one({}, { extractor: 'package-links' })), true);
  for (const other of [old, one({ algorithmVersion: 'cluster-louvain-1' })]) assert.equal(regroupedBetween(one({ generator: 'manual' }), other), false, 'a person made it');
  assert.equal(regroupedBetween(one(), null), false, 'not grouped');

  if (unavailable) return t.skip(unavailable);
  const projectId = 'p-read-again', graph = { nodes: ['a', 'b', 'c'].map(n => ({ id: `src/${n}.ts`, name: n, type: 'file' })), edges: [] }, ids = [];
  for (const [i, hash] of ['v400001', 'v400002'].entries()) {
    const snapshotId = String((await SnapshotModel.create({ projectId, hash, title: hash, author: 'dev', date: new Date(2026, i, 1), ...graph }))._id);
    await ArchitectureMappingModel.create({ projectId, snapshotId, generator: 'cluster-only', algorithmVersion: ALGORITHM_VERSION, graphHash: graphHash(graph), options: { minComponents: 2, maxComponents: 10 },
      components: [{ id: 'all', name: 'All', role: 'service', label: 'INFERENCE', memberIds: graph.nodes.map(n => n.id) }] });
    ids.push(snapshotId);
  }
  const answers = async () => [(await ArchitectureService.match(projectId, ...ids)).regrouped, await ArchitectureService.regrouped(projectId, ...ids), (await ArchitectureService.groupingSteps(projectId, ids))[1].regrouped, !!(await ArchitectureService.lineage(projectId)).steps[0].regrouped];
  // Mining again, as MiningService does it: both commits are written anew, and those in `linked` have one more import.
  const mineAgain = async (...linked) => {
    await new Promise(done => setTimeout(done, 5));
    await MiningService.replaceSnapshots(projectId, ['v400001', 'v400002'].map((hash, i) => ({ projectId, hash, title: hash, author: 'dev', date: new Date(2026, i, 1), nodes: graph.nodes,
      edges: linked.includes(i) ? [{ source: 'src/a.ts', target: 'src/b.ts', type: 'imports' }] : [] })));
    await new Promise(done => setTimeout(done, 5));
  };
  const [compared, notCompared] = [[false, false, false, false], [true, true, true, true]];
  assert.deepEqual(await answers(), compared);
  await mineAgain(1);
  assert.deepEqual(await answers(), compared, 'only one graph changed, but both groupings are from the earlier reading');
  await ArchitectureService.generate(projectId, ids[0]);
  assert.deepEqual(await answers(), notCompared, 'the first one is from the last reading now');
  assert.deepEqual((await ArchitectureService.match(projectId, ...ids)).regenerate, ['after']);
  assert.deepEqual(await frozen(answers), compared);
  await ArchitectureService.generate(projectId, ids[1]);
  assert.deepEqual(await answers(), compared);
  assert.equal((await ArchitectureService.match(projectId, ...ids)).regenerate, undefined);
  await mineAgain();
  assert.deepEqual(await answers(), compared);
});

test('the stability of a grouping is not measured against one made by another version', async t => {
  if (unavailable) return t.skip(unavailable);
  const projectId = 'p-stability', { files, edges } = monorepo(30, 8, 8), graph = list => ({ nodes: list.map(id => ({ id, name: id, type: 'file' })), edges: edges.map(e => ({ ...e, type: 'imports' })) });
  const add = async (hash, date, g) => {
    const snapshotId = String((await SnapshotModel.create({ projectId, hash, title: hash, author: 'dev', date: new Date(date), ...g }))._id);
    await ArchitectureMappingModel.create({ projectId, snapshotId, generator: 'cluster-only', algorithmVersion: 'cluster-louvain-1', graphHash: graphHash(g), options: { minComponents: 8, maxComponents: 15 }, components: proposeMapping(g, {}, 'cluster-louvain-1').components });
    return snapshotId;
  };
  const s1 = await add('v500001', '2026-01-01', graph(files)), s2 = await add('v500002', '2026-02-01', graph([...files, 'packages/libs/p1/src/new.ts', 'packages/libs/p2/src/new.ts']));
  const stability = async () => (await ArchitectureService.get(projectId, s2)).quality.stability;
  assert.equal((await stability()).score, 1);
  assert.equal((await ArchitectureService.generate(projectId, s2)).quality.stability, undefined);
  assert.equal(await stability(), undefined);
  assert.equal((await frozen(stability)).snapshotId, s1, 'the frozen method measures it as before');
  await ArchitectureService.generate(projectId, s1);
  assert.equal((await stability()).snapshotId, s1, 'both are from the current version again');
});
