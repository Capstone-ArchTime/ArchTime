import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { CLUSTER_ALGORITHMS, clusterFiles } from '../src/domain/architecture/cluster.ts';
import { ALGORITHM_VERSION, graphHash, proposeMapping, staleReasons } from '../src/domain/architecture/buildView.ts';
import { groupingAlgorithm } from '../src/config/method.ts';
import { ArchitectureService } from '../src/infrastructure/services/ArchitectureService.ts';
import { SnapshotModel } from '../src/infrastructure/database/models/SnapshotModel.ts';
import { ArchitectureMappingModel } from '../src/infrastructure/database/models/ArchitectureMappingModel.ts';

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
  assert.deepEqual([match.before.stale, match.after.stale], [true, false]);
});
