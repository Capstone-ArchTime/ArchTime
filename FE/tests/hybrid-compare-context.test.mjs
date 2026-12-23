// Two moments keep being the two that were asked for: across the drawing, the page by file and the way back, and at the
// level they were asked at. Each case is one a reviewer could see go wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { askedPair } from '../src/hybrid/lib/moment.ts';
import { askedRevisions } from '../src/features/compare-revisions.ts';
import { backToDrawing, compareHref, withPair } from '../src/features/compare-link.ts';

const line = ['A', 'B', 'C', 'D'].map(id => ({ id, hash: id })), ids = r => [r.a?.id, r.b?.id];

test('one moment named twice is said to be one: no other is put beside it', () => {
  for (const id of ['A', 'B', 'C', 'D']) {
    const r = askedPair(line, id, id);
    assert.deepEqual(ids(r), [undefined, undefined], id);
    assert.equal(r.same?.id, id); assert.equal(r.first, undefined, id);
  }
});
test('an address that names the later moment only keeps its answer', () => {
  assert.deepEqual(ids(askedPair(line, null, 'C')), ['B', 'C']);
  assert.equal(askedPair(line, null, 'A').first, true);
  assert.deepEqual(ids(askedPair([line[0], line[1], line[2], { ...line[3], baseline: line[1] }], undefined, 'D')), ['B', 'D']);
  assert.equal(askedPair(line, 'C', 'A').turned, true);
});

// ---- by file ----
const newest = [...line].reverse().map((s, i) => ({ id: s.id, date: `2026-12-2${4 - i}`, fullHash: `full${s.id}` })), released = newest.map(r => (r.id === 'C' || r.id === 'D' ? { ...r, tags: [`v${r.id}`] } : r));
const q = href => new URLSearchParams(href.split('?')[1]), asks = (list, base, target) => { const r = askedRevisions(list, base, target); return r && [r.baseId, r.targetId, r.mode, r.note]; };

test('the page by file compares B and C when B and C are asked for, with and without releases', () => {
  assert.deepEqual(asks(newest, 'B', 'C'), ['B', 'C', 'commit', undefined]);
  assert.deepEqual(asks(released, 'B', 'C'), ['B', 'C', 'commit', undefined]); // C and D are the releases: not what was asked
  assert.deepEqual(asks(released, 'C', 'D'), ['C', 'D', 'release', undefined]);
  assert.equal(askedRevisions(released, null, null), null); // nothing asked: the page chooses, as before
});
test('a pair that cannot be had by file is said, and no other one takes its place', () => {
  assert.deepEqual(asks(released, 'B', 'B'), ['', 'B', 'commit', 'same']);
  assert.deepEqual(asks(released, 'B', 'gone'), ['B', '', 'commit', 'missing']);
  assert.deepEqual(asks(released, 'gone', 'C'), ['', 'C', 'commit', 'missing']);
  assert.deepEqual(asks(released, null, 'A'), ['', 'A', 'commit', 'first']);
  assert.deepEqual(asks(newest.slice(0, 1), 'D', null), ['', 'D', 'commit', 'first']);
  assert.deepEqual(asks([], 'A', 'B'), ['', '', 'commit', 'missing']);
  assert.deepEqual(asks(newest, 'C', 'B'), ['B', 'C', 'commit', 'turned']);
});
test('with one version named by file, the other is the one before it, or the commit it was mined against', () => {
  assert.deepEqual(asks(newest, null, 'C'), ['B', 'C', 'commit', undefined]);
  assert.deepEqual(asks(newest.map(r => (r.id === 'D' ? { ...r, baseHash: 'fullB' } : r)), null, 'D'), ['B', 'D', 'commit', undefined]);
  assert.deepEqual(asks(newest, 'B', null), ['B', 'D', 'commit', undefined]); assert.deepEqual(asks(newest, 'D', null), ['C', 'D', 'commit', undefined]);
});

// ---- the level ----
test('the level is meant in three ways, and an old link keeps its meaning', () => {
  assert.equal(q(compareHref('p', { view: 'c4', base: 'B', target: 'C' })).get('container'), null);
  assert.equal(q(compareHref('p', { view: 'c4', base: 'B', target: 'C', level: '' })).get('container'), '');
  assert.equal(q(compareHref('p', { view: 'c4', base: 'B', target: 'C', level: 'api-be' })).get('container'), 'api-be');
});
test('to the page by file and back: the level, the layout and the change of the same pair come back', () => {
  for (const level of [undefined, '', 'api-be']) {
    const there = compareHref('p', { view: 'overview', base: 'B', target: 'C', level, layout: 'side', change: 'x' }), back = q(backToDrawing('p', q(there), 'B', 'C'));
    assert.deepEqual([back.get('view'), back.get('base'), back.get('target'), back.get('container'), back.get('layout'), back.get('change')], ['c4', 'B', 'C', level ?? null, 'side', 'x']);
    const other = q(backToDrawing('p', q(there), 'A', 'D')); // another pair was chosen there
    assert.deepEqual([other.get('base'), other.get('target'), other.get('container'), other.get('change')], ['A', 'D', level ?? null, null]);
  }
});
test('the pair compared by file is written into the address; the change of the pair before is not', () => {
  const now = q(compareHref('p', { view: 'overview', base: 'B', target: 'C', level: '', change: 'x' }));
  assert.equal(withPair(now, 'B', 'C').get('change'), 'x');
  const next = withPair(now, 'A', 'D'); assert.deepEqual([next.get('base'), next.get('target'), next.get('container'), next.get('change')], ['A', 'D', '', null]);
  assert.equal(now.get('base'), 'B');
});
