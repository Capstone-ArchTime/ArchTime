import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { busiestFiles, guideRows } = await import('../src/features/onboarding-guide.ts');

const guide = {
  snapshot: { id: 's', hash: 'abc1234', version: 'v1', date: '2026-03-05T00:00:00Z' },
  source: 'mapping',
  components: [{ id: 'api', name: 'API', files: 3 }, { id: 'svc', name: 'Services', files: 2 }, { id: 'dom', name: 'Domain', files: 4 }],
  dependencies: [],
  readingOrder: [
    { order: 1, componentIds: ['dom'], names: ['Domain'], buildsOn: [], usedBy: 5, reason: 'foundation' },
    { order: 2, componentIds: ['api', 'svc'], names: ['API', 'Services'], buildsOn: ['dom'], usedBy: 0, reason: 'cycle' },
  ],
  hotspots: {
    window: { from: '2025-12-05T00:00:00Z', to: '2026-03-05T00:00:00Z', days: 90 }, commits: 9, truncated: false,
    components: [
      { componentId: 'api', name: 'API', files: 3, commits: 7, changedFiles: 2, level: 'hot', topFiles: [] },
      { componentId: 'svc', name: 'Services', files: 2, commits: 2, changedFiles: 1, level: 'active', topFiles: [] },
      { componentId: 'dom', name: 'Domain', files: 4, commits: 0, changedFiles: 0, level: 'stable', topFiles: [] },
    ],
    files: [{ file: 'src/api/a.ts', componentId: 'api', commits: 6 }, { file: 'src/svc/s.ts', componentId: 'svc', commits: 2 }, { file: 'src/api/b.ts', componentId: 'api', commits: 1 }],
  },
};

test('a reading step shows its files, what it builds on and the hottest level among its components', () => {
  const rows = guideRows(guide);
  assert.deepEqual(rows[0], { order: 1, names: ['Domain'], reason: 'foundation', files: 4, usedBy: 5, buildsOn: [], level: 'stable', commits: 0 });
  assert.deepEqual(rows[1], { order: 2, names: ['API', 'Services'], reason: 'cycle', files: 5, usedBy: 0, buildsOn: ['Domain'], level: 'hot', commits: 7 });
});

test('without hotspots the steps have no level, and no busy files are listed', () => {
  const none = { ...guide, hotspots: null, hotspotsUnavailable: 'no-clone' };
  assert.deepEqual(guideRows(none).map(r => [r.level, r.commits]), [[null, null], [null, null]]);
  assert.deepEqual(busiestFiles(none), []);
});

test('the busiest files leave out files changed only once', () => {
  assert.deepEqual(busiestFiles(guide).map(f => f.file), ['src/api/a.ts', 'src/svc/s.ts']);
  assert.deepEqual(busiestFiles(guide, 1).map(f => f.file), ['src/api/a.ts']);
});
