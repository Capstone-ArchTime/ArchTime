import test from 'node:test';
import assert from 'node:assert/strict';
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: undefined });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined });
const { changeKey, isLowEvidence, parseChangeReview, reviewCounts, withMilestones } = await import('../src/features/change-review.ts');

const c = (id, files = 10) => ({ id, files });

test('changeKey matches the server format: kind, sorted ids before > sorted ids after', () => {
  assert.equal(changeKey({ kind: 'split', before: [c('b'), c('a')], after: [c('z'), c('y')] }), 'split:a,b>y,z');
  assert.equal(changeKey({ kind: 'added', before: [], after: [c('n')] }), 'added:>n');
});

test('Low evidence: an add/remove/split/merge touching a component under 5 files; renames never; unknown size says nothing', () => {
  assert.equal(isLowEvidence({ kind: 'added', before: [], after: [c('n', 3)] }), true);
  assert.equal(isLowEvidence({ kind: 'added', before: [], after: [c('n', 5)] }), false);
  assert.equal(isLowEvidence({ kind: 'renamed', before: [c('a', 1)], after: [c('b', 1)] }), false);
  assert.equal(isLowEvidence({ kind: 'removed', before: [c('a', 0)], after: [] }), false);
});

test('reviewCounts counts structural rows by decision and Low evidence', () => {
  const rows = [
    { kind: 'added', before: [], after: [c('n', 2)], structural: true },
    { kind: 'removed', before: [c('o')], after: [], structural: true },
    { kind: 'split', before: [c('a')], after: [c('b'), c('c')], structural: true },
    { kind: 'kept', before: [c('k')], after: [c('k')], structural: false },
  ];
  const reviews = new Map([['removed:o>', { status: 'confirmed' }], ['split:a>b,c', { status: 'rejected' }]]);
  assert.deepEqual(reviewCounts(rows, reviews), { detected: 1, confirmed: 1, rejected: 1, lowEvidence: 1 });
});

test('withMilestones names an untagged marked commit and leaves releases and unmarked commits alone', () => {
  const revisions = [{ id: 's1', tags: ['v1.0'] }, { id: 's2', tags: [] }, { id: 's3' }];
  const versions = [
    { snapshotId: 's1', hash: 'aaa', kind: 'release' },
    { snapshotId: 's2', hash: 'bbbbbbbbb', kind: 'milestone' },
  ];
  const out = withMilestones(revisions, versions, h => `M ${h.slice(0, 7)}`);
  assert.deepEqual(out.map(r => r.tags), [['v1.0'], ['M bbbbbbb'], undefined]);
  assert.equal(revisions[1].tags.length, 0, 'the input is not changed');
});

test('V-10: a decision says whether it was made on the groupings shown now; an older record says nothing', () => {
  const base = { changeKey: 'added:>n', status: 'confirmed', note: '', reviewedBy: 'pm', reviewedAt: '2026-12-15T00:00:00Z' };
  assert.equal(parseChangeReview({ ...base, stale: true }).stale, true);
  assert.equal(parseChangeReview({ ...base, stale: false }).stale, false);
  assert.equal(parseChangeReview(base).stale, null, 'a server or record from before this check');
});
