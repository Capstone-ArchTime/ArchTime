import test from 'node:test';
import assert from 'node:assert/strict';
import { dependencyCounts, readResolvedCompare } from '../src/features/dependency-counts.ts';

// ARCH-02 / BIZ-03: resolved file dependencies and raw import edges are read apart; older records have raw counts only.

test('an evidence record or a snapshot gives its raw counts, and its resolved ones only when mining kept them', () => {
  assert.deepEqual(dependencyCounts({ depsAdded: 1, depsRemoved: 1, resolvedAdded: 0, resolvedRemoved: 0 }), { resolved: { added: 0, removed: 0 }, raw: { added: 1, removed: 1 } },
    'S1: a raw change that is no file dependency change; 0 is a count, not a missing one');
  assert.deepEqual(dependencyCounts({ depAdded: 0, depRemoved: 0, resolvedAdded: 1, resolvedRemoved: 0 }), { resolved: { added: 1, removed: 0 }, raw: { added: 0, removed: 0 } }, 'snapshot field names');
  assert.deepEqual(dependencyCounts({ depsAdded: 3, depsRemoved: 2 }).resolved, null, 'an older record');
  assert.deepEqual(dependencyCounts({ depsAdded: 3, resolvedAdded: null, resolvedRemoved: null }).resolved, null, 'not compared');
  assert.deepEqual(dependencyCounts({ depsAdded: -1, depsRemoved: 'x', resolvedAdded: 2 }), { resolved: null, raw: { added: 0, removed: 0 } }, 'half a pair or bad values');
  for (const bad of [null, undefined, 'x', 4]) assert.deepEqual(dependencyCounts(bad), { resolved: null, raw: { added: 0, removed: 0 } });
});

test('the resolved block of a Compare answer is read, or null from an older server', () => {
  const out = readResolvedCompare({ resolved: { totals: { pairsAdded: 600, pairsRemoved: 1, filesAdded: 2, filesRemoved: 0 }, pairsAdded: [{ source: 'a.ts', target: 'b.ts' }, { source: '', target: 'x' }, null, 'y'], pairsRemoved: [{ source: 'c.ts', target: 'd.ts' }], cap: 500 } });
  assert.deepEqual(out, { comparable: true, totals: { pairsAdded: 600, pairsRemoved: 1, filesAdded: 2, filesRemoved: 0 }, pairsAdded: [{ source: 'a.ts', target: 'b.ts' }], pairsRemoved: [{ source: 'c.ts', target: 'd.ts' }], cap: 500 },
    'the total counts every pair; the list is what the server listed');
  assert.equal(readResolvedCompare({ diff: {} }), null);
  for (const bad of [null, undefined, 'x', { resolved: null }, { resolved: { totals: 3 } }]) assert.equal(readResolvedCompare(bad), null);
  const listed = readResolvedCompare({ resolved: { totals: { pairsAdded: 0 }, pairsAdded: [{ source: 'a', target: 'b' }] } });
  assert.equal(listed.totals.pairsAdded, 1, 'never fewer than the pairs listed');
  const many = readResolvedCompare({ resolved: { totals: {}, pairsAdded: Array.from({ length: 900 }, (_, i) => ({ source: `f${i}`, target: 'x'.repeat(1000) })) } });
  assert.equal(many.pairsAdded.length, 500);
  assert.equal(many.pairsAdded[0].target.length, 400);
});

test('BIZ-03A: revisions read by different extractor versions keep their file changes and give no dependency count', () => {
  const out = readResolvedCompare({ resolved: { comparable: false, reason: 'extractor-version', totals: { pairsAdded: null, pairsRemoved: null, filesAdded: 1, filesRemoved: 0 }, pairsAdded: [{ source: 'a', target: 'b' }], pairsRemoved: [], cap: 500 } });
  assert.deepEqual(out, { comparable: false, totals: { pairsAdded: null, pairsRemoved: null, filesAdded: 1, filesRemoved: 0 }, pairsAdded: [], pairsRemoved: [], cap: 500 }, 'a listed pair is dropped, never shown');
});
