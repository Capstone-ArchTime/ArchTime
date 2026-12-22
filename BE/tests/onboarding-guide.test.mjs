import test from 'node:test';
import assert from 'node:assert/strict';
import { componentDependencies, folderGroups, hotspots, readingOrder } from '../src/domain/onboarding/guide.ts';

const components = [
  { id: 'api', name: 'API', files: ['src/api/a.ts', 'src/api/b.ts'] },
  { id: 'svc', name: 'Services', files: ['src/svc/s.ts'] },
  { id: 'dom', name: 'Domain', files: ['src/dom/d.ts', 'src/dom/e.ts'] },
  { id: 'util', name: 'Utils', files: ['src/util/u.ts'] },
];
const edges = [
  { source: 'src/api/a.ts', target: 'src/svc/s.ts' }, { source: 'src/api/b.ts', target: 'src/svc/s.ts' },
  { source: 'src/svc/s.ts', target: 'src/dom/d.ts' }, { source: 'src/dom/d.ts', target: 'src/dom/e.ts' },
  { source: 'src/svc/s.ts', target: 'src/util/u.ts' }, { source: 'src/api/a.ts', target: 'gone.ts' },
];

test('imports between components are counted from file imports, without internal or unknown ones', () => {
  assert.deepEqual(componentDependencies(components, edges), [
    { from: 'api', to: 'svc', imports: 2 }, { from: 'svc', to: 'dom', imports: 1 }, { from: 'svc', to: 'util', imports: 1 },
  ]);
});

test('the reading order puts what is used before what uses it, the most used first among equals', () => {
  const steps = readingOrder(components, componentDependencies(components, edges));
  assert.deepEqual(steps.map(s => s.componentIds), [['dom'], ['util'], ['svc'], ['api']]);
  assert.deepEqual(steps.map(s => s.reason), ['foundation', 'foundation', 'builds-on', 'builds-on']);
  assert.deepEqual(steps[2].buildsOn, ['dom', 'util']);
  assert.equal(steps[2].usedBy, 2);
  assert.deepEqual(steps.map(s => s.order), [1, 2, 3, 4]);
});

test('components that import each other are read together, as one step', () => {
  const deps = [{ from: 'api', to: 'svc', imports: 1 }, { from: 'svc', to: 'api', imports: 1 }, { from: 'svc', to: 'dom', imports: 3 }];
  const steps = readingOrder(components, deps);
  const cycle = steps.find(s => s.reason === 'cycle');
  assert.deepEqual(cycle.componentIds, ['api', 'svc']);
  assert.deepEqual(cycle.buildsOn, ['dom']);
  assert.ok(steps.findIndex(s => s.componentIds.includes('dom')) < steps.indexOf(cycle));
  assert.equal(steps.flatMap(s => s.componentIds).length, components.length, 'every component appears once');
});

test('the cycle example of the 6436dc2 review: A→B, B→C, C→A, D→B reads A, B, C together, then D', () => {
  const parts = ['A', 'B', 'C', 'D'].map(id => ({ id, name: id, files: [] }));
  const dep = (from, to) => ({ from, to, imports: 1 });
  const steps = readingOrder(parts, [dep('A', 'B'), dep('B', 'C'), dep('C', 'A'), dep('D', 'B')]);
  assert.deepEqual(steps.map(s => s.componentIds), [['A', 'B', 'C'], ['D']]);
  assert.deepEqual(steps.map(s => s.reason), ['cycle', 'builds-on']);
  assert.deepEqual(steps[1].buildsOn, ['A', 'B', 'C'], 'D builds on the whole group, not on B alone');
});

test('among the ready, the most imports first: three from one group outweigh one each from two (review of da15652)', () => {
  const parts = ['P', 'Q', 'R', 'X', 'Y'].map(id => ({ id, name: id, files: [] }));
  const steps = readingOrder(parts, [{ from: 'P', to: 'X', imports: 3 }, { from: 'Q', to: 'Y', imports: 1 }, { from: 'R', to: 'Y', imports: 1 }]);
  assert.deepEqual(steps.slice(0, 2).map(s => [s.names[0], s.usedBy]), [['X', 3], ['Y', 2]]);
});

test('a long chain does not overflow the stack', () => {
  const many = Array.from({ length: 20000 }, (_, i) => ({ id: `c${i}`, name: `C${String(i).padStart(5, '0')}`, files: [] }));
  const deps = many.slice(1).map((c, i) => ({ from: c.id, to: `c${i}`, imports: 1 }));
  const steps = readingOrder(many, deps);
  assert.equal(steps.length, 20000);
  assert.equal(steps[0].componentIds[0], 'c0');
});

const day = d => new Date(Date.UTC(2026, 9, d)).toISOString();

test('hotspots count commits per component inside the window that ends at the latest commit', () => {
  const changes = [
    ...[1, 2, 3, 4, 5].map(d => ({ date: day(d + 20), files: ['src/api/a.ts'] })),
    { date: day(26), files: ['src/api/b.ts', 'src/api/a.ts', 'src/svc/s.ts'] },
    { date: day(27), files: ['src/svc/s.ts'] },
    { date: day(28), files: ['src/dom/d.ts'] },
    { date: day(29), files: ['deleted.ts'] },
    { date: '2026-01-01T00:00:00Z', files: ['src/util/u.ts', 'src/util/u.ts'] },
  ];
  const report = hotspots(components, changes, { until: day(30), days: 30 });
  assert.equal(report.window.days, 30);
  assert.equal(report.commits, 8, 'the old commit and the one touching only a deleted file are out');
  const level = Object.fromEntries(report.components.map(c => [c.componentId, c.level]));
  assert.deepEqual(level, { api: 'hot', svc: 'active', dom: 'stable', util: 'stable' });
  const api = report.components[0];
  assert.equal(api.commits, 6);
  assert.equal(api.changedFiles, 2);
  assert.deepEqual(api.topFiles[0], { file: 'src/api/a.ts', componentId: 'api', commits: 6 });
  assert.deepEqual(report.files.map(f => f.file), ['src/api/a.ts', 'src/svc/s.ts', 'src/api/b.ts', 'src/dom/d.ts']);
});

test('a quiet repository has no hot component, even in its top quarter', () => {
  const report = hotspots(components, [{ date: day(10), files: ['src/api/a.ts'] }, { date: day(11), files: ['src/api/a.ts'] }], { until: day(12) });
  assert.deepEqual(report.components.map(c => c.level), ['active', 'stable', 'stable', 'stable']);
  assert.deepEqual(hotspots(components, [], { until: day(12) }).components.map(c => c.level), ['stable', 'stable', 'stable', 'stable']);
});

// J5: without an architecture mapping, "where to start" groups files by folder. Files at the root share one group, a
// folder too large for one group is split into its subfolders, and subfolders too small to stand alone stay with their
// parent: a repository like ArchTime gives BE/src/domain and BE/src/application rather than one BE/src.
test("folders too large for one group are split into their subfolders, and root files share one group", () => {
  const many = (folder, n) => Array.from({ length: n }, (_, i) => `${folder}/f${i}.ts`);
  const files = [
    "build.js", "eslint.config.js",
    ...many("BE/src/domain", 30), ...many("BE/src/application", 25), ...many("BE/src/presentation", 20),
    "BE/src/app.ts", ...many("BE/src/config", 2), ...many("BE/tests", 15),
    ...many("FE/src/pages", 30), ...many("FE/src/features", 20),
    ...many("docs/samples", 2),
  ];
  const groups = folderGroups(files);
  const sizes = Object.fromEntries(groups.map(g => [g.name, g.files.length]));
  assert.deepEqual(sizes, {
    "(root)": 2,
    "BE/src": 3, // its own file and the 2 files of BE/src/config, too small to stand alone
    "BE/src/application": 25, "BE/src/domain": 30, "BE/src/presentation": 20, "BE/tests": 15,
    "FE/src/features": 20, "FE/src/pages": 30, // FE has a single subfolder, src: no empty FE or FE/src group
    "docs/samples": 2,
  });
  assert.equal(groups[0].name, "(root)", "root files first");
  assert.equal(groups.reduce((n, g) => n + g.files.length, 0), files.length, "every file in exactly one group");
  assert.deepEqual(groups.find(g => g.name === "BE/src").files, ["BE/src/app.ts", "BE/src/config/f0.ts", "BE/src/config/f1.ts"]);
  assert.ok(groups.every(g => g.id === `folder:${g.name}`));
});

test("a small repository is not cut into single files, yet is not one group holding everything", () => {
  const small = folderGroups(["src/api/a.ts", "src/svc/s.ts", "src/dom/d.ts"]);
  assert.deepEqual(small.map(g => [g.name, g.files.length]), [["src/api", 1], ["src/dom", 1], ["src/svc", 1]],
    "src alone would be the whole repository; each subfolder is tiny, so each still gets its line");
  assert.deepEqual(folderGroups(["README.ts", "index.ts"]).map(g => g.name), ["(root)"]);
  assert.deepEqual(folderGroups(["a\\b.ts", "./a/c.ts"]).map(g => [g.name, g.files]), [["a", ["a/b.ts", "a/c.ts"]]], "Windows separators and ./ are normalised");
  assert.deepEqual(folderGroups([]), []);
});
