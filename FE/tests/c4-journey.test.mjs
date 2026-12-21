// Feature Journey: a walk along the flow's own edges from the start to a chosen box; folds on the way opened, other
// calls named without an order, the basis of every step kept.
import test from 'node:test';
import assert from 'node:assert/strict';
import { journeyKey, journeyLit, journeyPaths, journeyRoot, journeySteps, journeyTargets, journeyView, resolveJourney, startJourney, TO_DATA } from '../src/features/c4/journey.ts';
import { visibleFlow } from '../src/features/c4/flow.ts';

// entry → auth (middleware) ; entry → handler → uc → repo → User → store ; uc → format (helper) ; uc ⚡→ job → mail
// handler → cb (INFERENCE callback) → repo : a second, longer way to repo
const N = (id, kind, extra = {}) => ({ id, kind, name: id, basis: 'FACT', ...extra });
const E = (source, target, kind = 'METHOD_CALL', extra = {}) => ({ id: `${source}>${target}`, source, target, kind, basis: 'FACT', count: 1, timing: 'await', ...extra });
const flow = {
  nodes: [N('entry', 'endpoint'), N('auth', 'middleware'), N('handler', 'handler', { role: 'controller' }), N('uc', 'method', { role: 'use-case' }),
    N('repo', 'method', { role: 'repository' }), N('User', 'model', { basis: 'INFERENCE' }), N('store', 'datastore', { basis: 'INFERENCE' }),
    N('format', 'function', { role: 'util' }), N('job', 'method', { role: 'service' }), N('mail', 'external', { basis: 'INFERENCE' }),
    N('cb', 'function', { basis: 'INFERENCE' }), N('lonely', 'function')],
  edges: [E('entry', 'auth', 'MIDDLEWARE', { timing: 'sync' }), E('entry', 'handler', 'ROUTE_HANDLER', { timing: 'sync' }), E('handler', 'uc'),
    E('uc', 'repo', 'METHOD_CALL', { basis: 'INFERENCE' }), E('repo', 'User', 'DATABASE_READ'), E('User', 'store', 'DATABASE_ACCESS', { timing: 'sync' }),
    E('uc', 'format', 'FUNCTION_CALL', { timing: 'sync' }), E('uc', 'job', 'METHOD_CALL', { timing: 'fire-and-forget' }), E('job', 'mail', 'EXTERNAL_API'),
    E('handler', 'cb', 'FUNCTION_CALL', { timing: 'callback', basis: 'INFERENCE' }), E('cb', 'repo', 'METHOD_CALL')],
};

test('Journey: starts at the screen when there is one, else at the endpoint', () => {
  assert.equal(journeyRoot(flow).id, 'entry');
  assert.equal(journeyRoot({ nodes: [N('s', 'screen'), ...flow.nodes] }).id, 's');
});

test('Journey: destinations put data and systems first, then code by distance; no middleware, no start, nothing unreached', () => {
  const t = journeyTargets(flow);
  assert.deepEqual(t.slice(0, 3).map(x => [x.node.id, x.group]), [['User', 'data'], ['store', 'data'], ['mail', 'external']]);
  assert.deepEqual(t.filter(x => x.group === 'code').map(x => x.node.id), ['handler', 'cb', 'uc', 'format', 'job', 'repo']);
  assert.ok(!t.some(x => ['entry', 'auth', 'lonely'].includes(x.node.id)));
});

test('Journey: ways follow only the edges returned, fewest steps first, then fewest non-FACT or indirect steps', () => {
  const ways = journeyPaths(flow, 'repo');
  assert.equal(ways.length, 2, 'through uc and through the callback');
  // Same length and one INFERENCE step each; the way through the callback also runs apart from the call, so it comes second.
  assert.deepEqual(ways.map(w => w.map(e => e.id).join(' ')), ['entry>handler handler>uc uc>repo', 'entry>handler handler>cb cb>repo']);
  for (const w of ways) for (const e of w) assert.ok(flow.edges.includes(e), 'every step is one of the flow\'s edges');
  assert.deepEqual(journeyPaths(flow, 'lonely'), [], 'no edge leads there');
  assert.deepEqual(journeyPaths(flow, 'nope'), []);
  assert.deepEqual(journeyPaths(flow, 'entry'), [[]]);
  // A tiny budget still offers the fewest-steps way.
  assert.equal(journeyPaths(flow, 'store', 3, 0)[0].map(e => e.target).join(' '), 'handler uc repo User store');
});

test('Journey: each step keeps its edge and basis, and names the other calls without an order', () => {
  const j = startJourney(flow, 'mail');
  assert.deepEqual(j.steps.map(s => s.node.id), ['entry', 'handler', 'uc', 'job', 'mail']);
  assert.equal(j.steps[0].via, undefined);
  assert.equal(j.steps[3].via.timing, 'fire-and-forget');
  assert.equal(j.steps[4].node.basis, 'INFERENCE', 'the box keeps its own basis');
  assert.deepEqual(j.steps[0].branches.map(e => e.target), [], 'middleware is not a branch to choose');
  assert.deepEqual(j.steps[1].branches.map(e => e.target), ['cb']);
  assert.deepEqual(j.steps[2].branches.map(e => e.target).sort(), ['format', 'repo']);
  assert.equal(startJourney(flow, 'lonely'), undefined);
  assert.equal(journeySteps(flow, []).length, 1);
});

test('Journey: folds on the way are opened, the target\'s own fold kept, and the drawing then shows every box of it', () => {
  const j = startJourney(flow, 'repo');
  const v = journeyView(flow, j, new Set(['handler', 'uc', 'repo', 'job']));
  assert.deepEqual([...v.collapsed].sort(), ['job', 'repo']);
  assert.equal(v.middleware, false);
  const shown = visibleFlow(flow, { middleware: false, helpers: false, collapsed: v.collapsed, focus: 'repo' });
  for (const s of j.steps) assert.ok(shown.nodes.some(n => n.id === s.node.id), `${s.node.id} drawn`);
  // A helper at the end turns helpers on; a middleware target turns middleware on.
  assert.equal(journeyView(flow, startJourney(flow, 'format'), new Set()).helpers, true);
  assert.equal(journeyView(flow, { target: 'auth', steps: journeySteps(flow, [flow.edges[0]]) }, new Set()).middleware, true);
});

test('Journey: what is lit grows with the steps walked', () => {
  const j = startJourney(flow, 'store');
  assert.deepEqual([...journeyLit(j, 0).nodes], ['entry']);
  assert.deepEqual([...journeyLit(j, 0).edges], []);
  const lit = journeyLit(j, 2);
  assert.deepEqual([...lit.nodes], ['entry', 'handler', 'uc']);
  assert.deepEqual([...lit.edges], ['entry>handler', 'handler>uc']);
});

test('Journey: the address names the box by its name when only one box has it, else by its id', () => {
  const twins = { nodes: [...flow.nodes, N('x1', 'function', { name: 'run' }), N('x2', 'function', { name: 'run' })] };
  assert.equal(journeyKey(twins, 'repo'), 'repo');
  assert.equal(journeyKey(twins, 'x1'), 'x1', 'two boxes are called run');
  assert.equal(journeyKey(twins, 'nope'), undefined);
  assert.equal(resolveJourney(twins, 'repo'), 'repo');
  assert.equal(resolveJourney(twins, 'x2'), 'x2', 'by id');
  assert.equal(resolveJourney(twins, 'run'), undefined, 'a name two boxes have names neither');
  assert.equal(resolveJourney(twins, 'nope'), undefined);
});

test('Journey: "to the data" names the nearest box where data is read or written, else the farthest box', () => {
  assert.equal(resolveJourney(flow, TO_DATA), 'User', 'the model read by the repository, before the store behind it');
  const noData = { nodes: flow.nodes.filter(n => !['User', 'store'].includes(n.id)), edges: flow.edges.filter(e => !['User', 'store'].includes(e.target)) };
  assert.equal(resolveJourney(noData, TO_DATA), 'mail', 'farthest box (depth 4)');
  assert.equal(resolveJourney({ nodes: [N('entry', 'endpoint')], edges: [] }, TO_DATA), undefined);
});
