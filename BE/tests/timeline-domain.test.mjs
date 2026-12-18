import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineFromRevList, timelineUpdates } from '../src/domain/mining/timeline.ts';

// Decision Q-30 (review ARCH-03 / BIZ-02): the default architecture timeline is the default branch's first-parent line.
// `git rev-list --first-parent` lists it newest first; a position counts from the line's root.

const h = (c) => c.repeat(40);

test('the timeline numbers the first-parent line from its root, and names the branch without its remote', () => {
  const line = timelineFromRevList('origin/main', `${h('c')}\n${h('b')}\n${h('a')}\n`);
  assert.equal(line.branch, 'main');
  assert.equal(line.head, h('c'), 'the tip is the newest commit of the line');
  assert.deepEqual([...line.index], [[h('c'), 2], [h('b'), 1], [h('a'), 0]]);
  assert.equal(timelineFromRevList('origin/main', '\n'), null, 'an empty line is no timeline: the pages keep the date order');
});

test('only snapshots whose stored position changed are written: marked, cleared, or found by a short hash', () => {
  const line = timelineFromRevList('origin/main', `${h('c')}\n${h('a')}\n`);
  const rows = [
    { _id: 1, hash: 'aaaaaaa', fullHash: h('a'), timelineIndex: 0 }, // already right: left alone
    { _id: 2, hash: 'ccccccc', fullHash: h('c') }, // never marked: marked
    { _id: 3, hash: 'fffffff', fullHash: h('f'), timelineIndex: 4 }, // a feature commit marked on an older line: cleared
    { _id: 4, hash: 'eeeeeee', fullHash: h('e'), timelineIndex: null }, // off the line and stored so: left alone
    { _id: 5, hash: 'ccccccc' }, // stored before full hashes were kept
  ];
  assert.deepEqual(timelineUpdates(rows, line).map(u => [u.row._id, u.timelineIndex]), [[2, 1], [3, null], [5, 1]]);
});
