import test from 'node:test';
import assert from 'node:assert/strict';
import { draftPath } from '../src/domain/onboarding/draft.ts';

const components = [{ id: 'api', name: 'API', files: 3 }, { id: 'svc', name: 'Services', files: 2 }, { id: 'dom', name: 'Domain', files: 4 }, { id: 'docs', name: 'Docs', files: 0 }];
const order = [
  { order: 1, componentIds: ['dom'], names: ['Domain'], buildsOn: [], usedBy: 3, reason: 'foundation' },
  { order: 2, componentIds: ['docs'], names: ['Docs'], buildsOn: [], usedBy: 0, reason: 'foundation' },
  { order: 3, componentIds: ['api', 'svc'], names: ['API', 'Services'], buildsOn: ['dom'], usedBy: 0, reason: 'cycle' },
];
const hotspots = { window: { from: '', to: '', days: 90 }, commits: 9, components: [
  { componentId: 'api', name: 'API', files: 3, commits: 7, changedFiles: 2, level: 'hot', topFiles: [{ file: 'src/api/a.ts', componentId: 'api', commits: 6 }, { file: 'src/api/b.ts', componentId: 'api', commits: 1 }] },
  { componentId: 'dom', name: 'Domain', files: 4, commits: 0, changedFiles: 0, level: 'stable', topFiles: [] },
], files: [] };
const decisions = [
  { id: 'adr-1', title: 'Keep the domain pure', status: 'Accepted', componentIds: ['dom', 'svc'] },
  { id: 'adr-2', title: 'Maybe GraphQL', status: 'Proposed', componentIds: ['api'] },
  { id: 'adr-3', title: 'One gateway', status: 'Accepted', componentIds: ['api'] },
];

test('a draft follows the reading order, states only facts, and puts each accepted decision after its first component', () => {
  const d = draftPath({ workspaceName: 'acme-api', components, order, hotspots, decisions, language: 'en' });
  assert.equal(d.title, 'Getting started in acme-api');
  assert.deepEqual(d.steps.map(s => [s.kind, s.componentId ?? s.adrId]), [
    ['component', 'dom'], ['adr', 'adr-1'], ['component', 'api'], ['adr', 'adr-3'], ['component', 'svc'],
  ]);
  const [dom, , api] = d.steps;
  assert.equal(dom.title, 'Read Domain');
  assert.match(dom.body, /^4 files\.\nIt uses no other component/);
  assert.match(dom.body, /Other components import it 3 times\./);
  assert.match(dom.body, /hardly changed: no commit in the 90 days/);
  assert.match(api.body, /It imports and is imported by Services: read them together\./);
  assert.match(api.body, /It builds on Domain, read in the earlier steps\./);
  assert.match(api.body, /changed most: 7 commits/);
  assert.match(api.body, /Files changed most: src\/api\/a\.ts \(6 commits\)\./, 'files changed once are left out');
  assert.match(api.body, /not by an AI\.$/);
  assert.deepEqual(d.skippedComponents, ['Docs']);
  assert.equal(d.droppedSteps, 0);
});

test('in Vietnamese, without hotspots, and cut at the step limit', () => {
  const d = draftPath({ workspaceName: 'acme-api', components, order, hotspots: null, decisions: [], language: 'vi', maxSteps: 2 });
  assert.equal(d.title, 'Làm quen với acme-api');
  assert.deepEqual(d.steps.map(s => s.title), ['Đọc Domain', 'Đọc API']);
  assert.doesNotMatch(d.steps[0].body, /commit/, 'no change counts without hotspots');
  assert.equal(d.droppedSteps, 1);
});
