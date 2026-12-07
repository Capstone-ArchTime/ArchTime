import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultPair, isNewer, newestFirst, targetAfter } from '../src/features/compare-revisions.ts';

const r = (id, date) => ({ id, date });
// The server's order is not trusted: sorted by date, newest first; equal dates keep their order.
const list = newestFirst([r('b', '2026-02-01'), r('d', '2026-04-01'), r('a', '2026-01-01'), r('c1', '2026-03-01'), r('c2', '2026-03-01')]);

test('revisions are listed newest first by commit date', () => {
  assert.deepEqual(list.map(x => x.id), ['d', 'c1', 'c2', 'b', 'a']);
});

test('Compare opens with the oldest as Before and the newest as After', () => {
  assert.deepEqual(defaultPair(list), { baseId: 'a', targetId: 'd' });
  assert.deepEqual(defaultPair([r('only', '2026-01-01')]), { baseId: 'only', targetId: 'only' });
  assert.deepEqual(defaultPair([]), { baseId: '', targetId: '' });
});

test('After must be newer than Before', () => {
  assert.equal(isNewer(list, 'd', 'a'), true);
  assert.equal(isNewer(list, 'a', 'd'), false, 'older');
  assert.equal(isNewer(list, 'b', 'b'), false, 'the same revision');
  assert.equal(isNewer(list, 'c1', 'c2'), true, 'same date: the server order decides');
  assert.equal(isNewer(list, 'x', 'a'), false, 'unknown');
});

test('choosing a Before keeps After when it is still newer, otherwise After goes to the newest', () => {
  assert.equal(targetAfter(list, 'a', 'c1'), 'c1');
  assert.equal(targetAfter(list, 'c1', 'b'), 'd', 'After was older than the new Before');
  assert.equal(targetAfter(list, 'b', 'b'), 'd', 'After was the new Before itself');
});
