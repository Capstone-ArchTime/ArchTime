import test from 'node:test';
import assert from 'node:assert/strict';
import { planMining, roughly, secondsLeft } from '../src/features/mining-plan.ts';
import { parsePace, parseResources } from '../src/features/mining-api.ts';

test('a small job starts at once; a large one, or little memory or disk, is asked about', () => {
  assert.deepEqual(planMining(20, null, null), { commits: 20, seconds: null, warnings: [], ask: false });
  assert.deepEqual(planMining(500, null, null).warnings, ['large']);
  assert.deepEqual(planMining(20, null, { freeMemoryMb: 300, freeDiskMb: 100 }).warnings, ['memory', 'disk']);
  const busy = planMining(20, null, { otherJobs: 1 });
  assert.deepEqual([busy.warnings, busy.ask], [['busy'], false], 'waiting for a turn is no reason to stop someone');
  assert.equal(planMining(0, null, { freeDiskMb: 1 }).ask, false);
});

test('a time is given only from a measured pace, as a span that is wider when little was measured', () => {
  assert.equal(planMining(100, null, null).seconds, null);
  assert.deepEqual(planMining(300, { secondsPerCommit: 1, commits: 100 }, null).seconds, { low: 200, high: 450 });
  assert.deepEqual(planMining(300, { secondsPerCommit: 1, commits: 5 }, null).seconds, { low: 120, high: 750 });
});

test('the rest of a running job is told from its own speed, once enough is done', () => {
  const seen = { at: 0, processed: 10 };
  assert.equal(secondsLeft({ processed: 12, total: 100 }, seen, 60_000), null);
  assert.equal(secondsLeft({ processed: 20, total: 100 }, seen, 1_000), null);
  assert.equal(secondsLeft({ processed: 30, total: 100 }, seen, 40_000), 140);
  assert.equal(secondsLeft({ processed: 100, total: 100 }, seen, 40_000), null);
  assert.equal(secondsLeft({ processed: 30, total: 100 }, null, 40_000), null);
});

test('durations are rounded to what the estimate is worth', () => {
  assert.deepEqual([1, 42, 60, 540, 1900, 7300].map(roughly), [{ unit: 'seconds', n: 5 }, { unit: 'seconds', n: 45 }, { unit: 'minutes', n: 1 }, { unit: 'minutes', n: 9 }, { unit: 'minutes', n: 30 }, { unit: 'hours', n: 2 }]);
});

test('what an older server leaves out, or sends as null, stays unknown', () => {
  assert.equal(parsePace(undefined), null);
  assert.equal(parsePace({ secondsPerCommit: 0, commits: 3 }), null);
  assert.deepEqual(parsePace({ secondsPerCommit: 0.4, commits: 3 }), { secondsPerCommit: 0.4, commits: 3 });
  assert.equal(parseResources({ freeMemoryMb: null, freeDiskMb: null, otherJobs: null }), null);
  assert.deepEqual(parseResources({ freeMemoryMb: 0, freeDiskMb: 'x', otherJobs: 2 }), { freeMemoryMb: 0, otherJobs: 2 });
});
