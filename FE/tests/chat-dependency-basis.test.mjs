// ARCH-02A: the mentor's citations say what their dependency counts are: file dependencies, raw imports, or (answers
// saved before the count was kept) dependencies, as they always said.
import test from 'node:test';
import assert from 'node:assert/strict';
import { depsLabel } from '../src/features/chat-answer.ts';

test('a count is called by what it counts', () => {
  assert.equal(depsLabel('resolved'), 'file deps');
  assert.equal(depsLabel('raw'), 'raw imports');
  assert.equal(depsLabel(undefined), 'deps', 'older answers read as before');
});
