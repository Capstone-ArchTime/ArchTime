import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The onboarding guide read from a real Git clone (made below) and stubbed snapshot and mapping documents: the reading
// order follows the imports and the hotspots count the commits of the window that ends at the snapshot.

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'guide-'));
const home = process.cwd();
process.chdir(tmp); // the clone cache (mining-cache/) is read from here
// Windows can still hold a file of a Git process that has just ended: try again for a moment.
after(() => { process.chdir(home); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* On Windows the compiler tsx started from this folder (after a source file changed) keeps it until the process ends. */ } });

const { OnboardingGuideService } = await import('../src/infrastructure/services/OnboardingGuideService.ts');
const { OnboardingGuideUseCase } = await import('../src/application/use-cases/onboarding/OnboardingGuideUseCase.ts');
const { SnapshotModel } = await import('../src/infrastructure/database/models/SnapshotModel.ts');
const { ArchitectureMappingModel } = await import('../src/infrastructure/database/models/ArchitectureMappingModel.ts');
const { WorkspaceModel } = await import('../src/infrastructure/database/models/WorkspaceModel.ts');
const { ProjectModel } = await import('../src/infrastructure/database/models/ProjectModel.ts');
const { CommitChangeModel } = await import('../src/infrastructure/database/models/CommitChangeModel.ts');

const PROJECT = '6b0000000000000000000001', NO_CLONE = '6b0000000000000000000002', SNAP = '6b00000000000000000000aa';
const repo = path.join(tmp, 'mining-cache', PROJECT);
fs.mkdirSync(repo, { recursive: true });
const git = (args, date) => execFileSync('git', args, {
  cwd: repo, stdio: 'pipe',
  env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com' },
}).toString().trim();
git(['init', '-q', '-b', 'main'], '2026-01-01T00:00:00Z');
const commit = (date, files) => {
  for (const f of files) { fs.mkdirSync(path.join(repo, path.dirname(f)), { recursive: true }); fs.appendFileSync(path.join(repo, f), `// ${date}\n`); }
  git(['add', '-A'], date);
  git(['commit', '-q', '-m', `change ${files.join(' ')}`], date);
};
commit('2026-01-10T00:00:00Z', ['src/api/a.ts', 'src/svc/s.ts', 'src/dom/d.ts']); // before the window
commit('2026-03-02T00:00:00Z', ['src/api/a.ts']);
commit('2026-03-03T00:00:00Z', ['src/api/a.ts', 'src/svc/s.ts']);
commit('2026-03-04T00:00:00Z', ['src/api/a.ts']);
commit('2026-03-05T00:00:00Z', ['src/api/a.ts']);
const head = git(['rev-parse', 'HEAD'], '2026-03-05T00:00:00Z');
commit('2026-03-20T00:00:00Z', ['src/dom/d.ts']); // after the snapshot: not counted

const snapshot = {
  _id: SNAP, projectId: PROJECT, hash: head.slice(0, 7), fullHash: head, version: 'v1.0', date: new Date('2026-03-05T00:00:00Z'),
  nodes: ['src/api/a.ts', 'src/svc/s.ts', 'src/dom/d.ts'].map(id => ({ id, name: path.basename(id), type: 'module' })),
  edges: [{ source: 'src/api/a.ts', target: 'src/svc/s.ts', type: 'imports' }, { source: 'src/svc/s.ts', target: 'src/dom/d.ts', type: 'imports' }],
};
const q = value => ({ sort: () => q(value), select: () => q(value), lean: async () => value, then: (r, j) => Promise.resolve(value).then(r, j) });
let mapping = null;
SnapshotModel.findOne = filter => q([PROJECT, NO_CLONE].includes(filter.projectId) && (!filter._id || filter._id === SNAP) ? { ...snapshot, projectId: filter.projectId } : null);
ArchitectureMappingModel.findOne = () => q(mapping);
SnapshotModel.findById = () => q(snapshot);
let workspace = null;
const sel = value => ({ select: () => q(value) });
WorkspaceModel.findOne = () => sel(workspace);
ProjectModel.findById = () => sel({ name: 'acme-api' });
// No changed files recorded (a history read before J1): the hotspots are read from the clone, as this file checks.
// onboarding-hotspot-history.test.mjs checks the recorded history.
CommitChangeModel.find = () => sel([]);

// J3: the changes managers confirmed, none unless a test sets some.
const { ChangeReviewModel, ArchitectureVersionModel } = await import('../src/infrastructure/database/models/ArchitectureReviewModels.ts');
const { ArchitectureService } = await import('../src/infrastructure/services/ArchitectureService.ts');
let reviews = [];
let confirmedVersions = [];
let mappings = [];
const list = value => ({ sort: () => list(value), limit: () => list(value), lean: async () => value });
ChangeReviewModel.find = () => list(reviews);
ArchitectureVersionModel.find = () => list(confirmedVersions);
ArchitectureMappingModel.find = () => list(mappings);

test('with a mapping: the reading order follows the imports, and the hotspots count the window before the snapshot', async () => {
  mapping = { components: [
    { id: 'api', name: 'API', memberIds: ['src/api/a.ts'] },
    { id: 'svc', name: 'Services', memberIds: ['src/svc/s.ts'] },
    { id: 'dom', name: 'Domain', memberIds: ['src/dom/d.ts', 'src/dom/gone.ts'] },
  ] };
  const guide = await OnboardingGuideService.get(PROJECT, undefined, { days: 30 });
  assert.equal(guide.source, 'mapping');
  assert.deepEqual(guide.components, [{ id: 'api', name: 'API', files: 1 }, { id: 'svc', name: 'Services', files: 1 }, { id: 'dom', name: 'Domain', files: 1 }]);
  assert.deepEqual(guide.readingOrder.map(s => s.componentIds[0]), ['dom', 'svc', 'api']);
  assert.equal(guide.hotspots.commits, 4, 'the January commit and the one after the snapshot are out');
  assert.equal(guide.hotspots.truncated, false);
  const level = Object.fromEntries(guide.hotspots.components.map(c => [c.componentId, [c.commits, c.level]]));
  assert.deepEqual(level, { api: [4, 'hot'], svc: [1, 'stable'], dom: [0, 'stable'] });
  assert.equal(guide.snapshot.version, 'v1.0');
});

test('without a mapping the folders are the components; without a clone there are no hotspots, and it says why', async () => {
  mapping = null;
  const guide = await OnboardingGuideService.get(NO_CLONE);
  assert.equal(guide.source, 'folders');
  assert.ok(guide.components.length >= 1);
  assert.equal(guide.hotspots, null);
  assert.equal(guide.hotspotsUnavailable, 'no-clone');
});

test('the use case checks the snapshot id and the window', async () => {
  const calls = [];
  const useCase = new OnboardingGuideUseCase(async (...args) => { calls.push(args); return {}; });
  await assert.rejects(useCase.get(PROJECT, { snapshotId: 'nope' }), /Invalid snapshot ID/);
  await assert.rejects(useCase.get(PROJECT, { days: '3' }), /from 7 to 365/);
  await assert.rejects(useCase.get(PROJECT, { days: '30.5' }), /from 7 to 365/);
  await useCase.get(PROJECT, { snapshotId: SNAP, days: '60' });
  await useCase.get(PROJECT, {});
  assert.deepEqual(calls, [[PROJECT, SNAP, { days: 60 }], [PROJECT, undefined, {}]]);
});

test('the changed files of the architecture page are checked the same way as the guide', async () => {
  const calls = [];
  const useCase = new OnboardingGuideUseCase(undefined, undefined, async (...args) => { calls.push(args); return {}; });
  await assert.rejects(useCase.changes(PROJECT, { snapshotId: 'nope' }), /Invalid snapshot ID/);
  await assert.rejects(useCase.changes(PROJECT, { days: '400' }), /from 7 to 365/);
  await useCase.changes(PROJECT, { snapshotId: SNAP, days: '30' });
  await useCase.changes(PROJECT, { snapshotId: '' });
  assert.deepEqual(calls, [[PROJECT, SNAP, { days: 30 }], [PROJECT, undefined, {}]]);
});

test('a path draft runs over the diagram components, by their path prefixes, and saves nothing', async () => {
  workspace = { diagram: { components: [
    { id: 'web', name: 'Web API', pathPrefixes: ['src/api'] },
    { id: 'core', name: 'Core', pathPrefixes: ['src/svc', 'src/dom'] },
    { id: 'ui', name: 'UI', pathPrefixes: ['web'] },
  ] }, decisions: [{ id: 'adr-1', title: 'Thin controllers', status: 'Accepted', componentIds: ['web'] }] };
  const draft = await OnboardingGuideService.draft(PROJECT, 'vi');
  assert.equal(draft.title, 'Làm quen với acme-api');
  assert.deepEqual(draft.steps.map(s => s.componentId ?? s.adrId), ['core', 'web', 'adr-1']);
  assert.match(draft.steps[1].body, /Nó dựa trên Core/);
  assert.match(draft.steps[1].body, /5 commit trong 90 ngày/, "the January commit is inside 90 days");
  assert.deepEqual(draft.skippedComponents, ['UI']);
  assert.equal(draft.unmappedFiles, 0);

  workspace = { diagram: { components: [{ id: 'x', name: 'X', pathPrefixes: [] }] }, decisions: [] };
  await assert.rejects(OnboardingGuideService.draft(PROJECT, 'en'), /no component with a path prefix/);
  // No diagram and nothing mined either: there is nothing to draft from.
  workspace = null;
  await assert.rejects(OnboardingGuideService.draft(PROJECT, 'en'), /neither a component diagram nor a mined architecture/);
});

test('without a drawn diagram the draft runs over the mined architecture of its snapshot, and says so', async () => {
  workspace = { decisions: [] };
  mapping = { snapshotId: SNAP, components: [
    { id: 'api', name: 'API', role: 'controller', description: 'Routes.', memberIds: ['src/api/a.ts'] },
    { id: 'svc', name: 'Services', role: 'service', description: '', memberIds: ['src/svc/s.ts', 'src/dom/d.ts'] },
  ] };
  try {
    const draft = await OnboardingGuideService.draft(PROJECT, 'en');
    assert.deepEqual(draft.steps.map(s => s.componentId), ['svc', 'api'], 'the mined components, in reading order');
    assert.equal(draft.unmappedFiles, 0);
    assert.deepEqual(draft.architecture, { source: 'mined', workspace: { id: PROJECT, name: 'acme-api' }, snapshot: { id: SNAP, hash: head.slice(0, 7), version: 'v1.0', date: '2026-03-05T00:00:00.000Z' } });

    const { pathArchitecture } = await import('../src/infrastructure/services/OnboardingArchitecture.ts');
    const arch = await pathArchitecture(PROJECT);
    assert.equal(arch.source, 'mined');
    assert.deepEqual(arch.components.map(c => [c.id, c.kind, c.files]), [['api', 'controller', 1], ['svc', 'service', 2]]);
    assert.deepEqual(arch.dependencies, [{ id: 'api>svc', source: 'api', target: 'svc', label: '1 import' }]);

    // A drawn diagram, once there is one, comes first.
    workspace = { diagram: { components: [{ id: 'web', name: 'Web API', pathPrefixes: ['src/api'] }] }, decisions: [] };
    assert.equal((await pathArchitecture(PROJECT)).source, 'diagram');
    assert.equal((await OnboardingGuideService.draft(PROJECT, 'en')).architecture.source, 'diagram');
  } finally {
    workspace = null; mapping = null;
  }
});

test('the draft use case passes the language, English unless Vietnamese is asked for', async () => {
  const calls = [];
  const useCase = new OnboardingGuideUseCase(undefined, async (...args) => { calls.push(args); return {}; });
  await useCase.draft(PROJECT, { language: 'vi' });
  await useCase.draft(PROJECT, { language: 'fr' });
  await useCase.draft(PROJECT, {});
  assert.deepEqual(calls, [[PROJECT, 'vi'], [PROJECT, 'en'], [PROJECT, 'en']]);
});

test('J3: a change a manager confirmed becomes a commit step beside the component its files fall under', async t => {
  workspace = { diagram: { components: [
    { id: 'web', name: 'Web API', pathPrefixes: ['src/api'] },
    { id: 'core', name: 'Core', pathPrefixes: ['src/svc', 'src/dom'] },
  ] }, decisions: [] };
  reviews = [{ projectId: PROJECT, beforeSnapshotId: 'BEFORE', afterSnapshotId: SNAP, changeKey: 'merged:c1,c2>c3', status: 'confirmed' }];
  confirmedVersions = [{ snapshotId: SNAP }];
  const files = n => Array.from({ length: n }, (_, i) => `src/svc/f${i}.ts`);
  mappings = [
    { snapshotId: 'BEFORE', components: [{ id: 'c1', memberIds: files(6) }, { id: 'c2', memberIds: ['src/dom/d.ts', ...files(5)] }] },
    { snapshotId: SNAP, components: [{ id: 'c3', memberIds: [...files(11), 'src/dom/d.ts'] }] },
  ];
  let regrouped = false;
  t.mock.method(ArchitectureService, 'match', async () => ({
    regrouped,
    before: { snapshot: { id: 'BEFORE' }, components: [{ id: 'c1', name: 'Sales', files: 6 }, { id: 'c2', name: 'Orders', files: 6 }] },
    after: { snapshot: { id: SNAP }, components: [{ id: 'c3', name: 'Commerce', files: 12 }] },
  }));
  try {
    const draft = await OnboardingGuideService.draft(PROJECT, 'en');
    const change = draft.steps.find(s => s.kind === 'commit');
    assert.ok(change, 'the confirmed change is a step');
    assert.equal(change.commit, head);
    assert.match(change.title, /Sales, Orders merged into Commerce/);
    assert.match(change.body, /confirmed the version it belongs to/);
    const at = draft.steps.indexOf(change);
    assert.equal(draft.steps[at - 1].componentId, 'core', 'right after the component its files are in');
    // One of the two was since grouped in a way that does not compare: the change can no longer be told from ArchTime's own.
    regrouped = true;
    assert.equal((await OnboardingGuideService.draft(PROJECT, 'en')).steps.some(s => s.kind === 'commit'), false);
  } finally {
    reviews = []; confirmedVersions = []; mappings = [];
  }
});
