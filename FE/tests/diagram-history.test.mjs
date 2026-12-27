import test from 'node:test';
import assert from 'node:assert/strict';
import { HISTORY_LIMIT, noHistory, record, redo, undo } from '../src/features/diagram-history.ts';

test('steps are taken back and done again in order', () => {
  let history = record(record(noHistory, 'one'), 'two');
  const back = undo(history, 'three');
  assert.equal(back.state, 'two');
  const further = undo(back.history, back.state);
  assert.equal(further.state, 'one');
  assert.equal(undo(further.history, further.state), null, 'nothing before the first state');
  const again = redo(further.history, further.state);
  assert.equal(again.state, 'two');
  const last = redo(again.history, again.state);
  assert.equal(last.state, 'three');
  assert.equal(redo(last.history, last.state), null);
});

test('a new step drops what was undone, and only so many steps are kept', () => {
  const back = undo(record(noHistory, 'one'), 'two');
  assert.equal(redo(record(back.history, back.state), 'other'), null);
  let history = noHistory;
  for (let i = 0; i < HISTORY_LIMIT + 5; i++) history = record(history, i);
  assert.equal(history.past.length, HISTORY_LIMIT);
  assert.equal(history.past[0], 5);
});
