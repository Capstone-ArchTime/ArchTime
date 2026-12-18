// Diagram Mentor on the page: a selection is sent by its evidence id (never a display id), an answer lights only what it
// cites on the snapshot shown, and its links open only the application's own read-only views.
import test from 'node:test';
import assert from 'node:assert/strict';
import { litAnswer, localSelection, openDiagram, selectionFor } from '../src/features/c4/mentor.ts';

const SNAP = '66f000000000000000000011';
const BASE = '66f000000000000000000010';
const layout = {
  nodes: [{ id: 'a', text: { title: 'A' } }, { id: 'b', text: { title: 'B' } }],
  edges: [{ id: 'ab', source: 'a', target: 'b', text: 'a→b' }],
};
const cite = (over) => ({ type: 'node', id: 'a', snapshotId: SNAP, hash: 'h', basis: 'FACT', text: 'A', ...over });
const answer = (citations, over = {}) => ({ answer: '', citations, limitations: [], snapshotId: SNAP,
  diagramAction: { action: 'HIGHLIGHT', snapshotId: SNAP, nodeIds: citations.filter((c) => c.type === 'node').map((c) => c.id), edgeIds: citations.filter((c) => c.type === 'edge').map((c) => c.id) }, ...over });

test('Mentor: a selection is sent as itself, or through the display map by its evidence id and side', () => {
  assert.deepEqual(selectionFor({ project: 'p', snapshotId: SNAP }, { type: 'node', id: 'a' }), { type: 'node', id: 'a' });
  assert.equal(selectionFor({ project: 'p', snapshotId: SNAP }, null), undefined);
  const scope = { project: 'p', snapshotId: SNAP, baseId: BASE, refs: [{ local: 'f0', type: 'edge', target: 'ev-1' }, { local: 'gone', type: 'node', base: 'old-1' }] };
  assert.deepEqual(selectionFor(scope, { type: 'edge', id: 'f0' }), { type: 'edge', id: 'ev-1', side: 'target' });
  assert.deepEqual(selectionFor(scope, { type: 'node', id: 'gone' }), { type: 'node', id: 'old-1', side: 'base' });
  assert.equal(selectionFor(scope, { type: 'node', id: 'unmapped' }), undefined, 'a display id is never sent as evidence');
});

test('Mentor: a citation is located on the diagram only on the snapshot it comes from, and an edge only between its own ends', () => {
  const scope = { project: 'p', snapshotId: SNAP };
  assert.deepEqual(localSelection(scope, layout, cite()), { type: 'node', id: 'a' });
  assert.equal(localSelection(scope, layout, cite({ snapshotId: BASE })), undefined);
  assert.deepEqual(localSelection(scope, layout, cite({ type: 'edge', id: 'ab', source: 'a', target: 'b' })), { type: 'edge', id: 'ab' });
  assert.equal(localSelection(scope, layout, cite({ type: 'edge', id: 'ab', source: 'b', target: 'a' })), undefined);
  assert.equal(localSelection(scope, layout, cite({ id: 'not-drawn' })), undefined);
});

test('Mentor: an answer lights what it cites, never what its action names without a citation, and never on another snapshot', () => {
  const scope = { project: 'p', snapshotId: SNAP };
  const lit = litAnswer(scope, layout, answer([cite({ type: 'edge', id: 'ab', source: 'a', target: 'b' })]));
  assert.deepEqual([[...lit.nodes].sort(), [...lit.edges]], [['a', 'b'], ['ab']]);
  const padded = answer([cite()]);
  padded.diagramAction.nodeIds.push('b');
  assert.deepEqual([...litAnswer(scope, layout, padded).nodes], ['a']);
  assert.equal(litAnswer(scope, layout, answer([cite()], { snapshotId: BASE })), undefined);
  assert.equal(litAnswer(scope, layout, answer([cite()], { diagramAction: { action: 'OPEN_URL', snapshotId: SNAP, nodeIds: ['a'], edgeIds: [] } })), undefined);
});

test('Mentor: links open only the workspace views of the cited container, component or flow, on a snapshot in scope', () => {
  const scope = { project: 'p1', snapshotId: SNAP };
  const comp = cite({ id: 'orders', container: 'api', component: 'orders', flowId: 'post-1', route: 'POST /orders' });
  const flow = new URL(openDiagram(scope, comp, 'OPEN_FLOW'), 'http://x');
  assert.equal(flow.pathname, '/workspace/p1');
  assert.deepEqual(Object.fromEntries(flow.searchParams), { container: 'api', c4: 'flows', entry: 'post-1' });
  assert.equal(new URLSearchParams(flow.hash.slice(1)).get('snapshot'), SNAP);
  assert.deepEqual(Object.fromEntries(new URL(openDiagram(scope, comp, 'OPEN_COMPONENT'), 'http://x').searchParams), { container: 'api', c4: 'files', component: 'orders' });
  assert.equal(openDiagram(scope, cite({ id: 'api', container: 'api' }), 'OPEN_FLOW'), undefined, 'no flow id, no flow link');
  assert.equal(openDiagram(scope, { ...comp, snapshotId: '66f000000000000000000099' }, 'OPEN_COMPONENT'), undefined);
  assert.equal(openDiagram(scope, { ...comp, type: 'edge' }, 'OPEN_COMPONENT'), undefined);
});
