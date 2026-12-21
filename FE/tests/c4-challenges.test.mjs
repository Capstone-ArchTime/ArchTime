import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, makeChallenges, twoWay } from '../src/features/c4/challenges.ts';

const route = (method, path, calls, file = 'routes/x.ts', line = 1) => ({ method, path, file, line, calls, handler: `${path}Handler` });
const comp = (id, provides = []) => ({ id, name: id.toUpperCase(), responsibility: '', basis: 'INFERENCE', members: [{ path: `${id}.ts` }], interface: { provides, requires: [], providesTotal: provides.length, requiresTotal: 0 } });
const rel = (id, source, target, evidenceCount = 1) => ({ id, source, target, label: 'import', type: 'x', detection: 'x', basis: 'FACT', metrics: [], evidenceCount });
const view = {
  container: { id: 'api', name: 'API' },
  components: [
    comp('orders', [route('POST', '/orders', 12), route('GET', '/health', 50), route('PUT', '/orders/:id/lines/:line', 0)]),
    comp('users', [route('GET', '/users', 30), route('GET', '/health', 40)]),
    comp('auth', [route('POST', '/login', 5)]),
    comp('audit'),
  ],
  neighbors: [{ id: 'db', name: 'MongoDB' }],
  relationships: [
    rel('o-u', 'orders', 'users', 6), rel('a-u', 'auth', 'users', 2), rel('au-u', 'audit', 'users', 1),
    rel('u-a', 'users', 'auth', 3), rel('o-db', 'orders', 'db', 4), rel('o-o', 'orders', 'orders'),
  ],
  focus: [], limitations: [], provenance: {},
};
const all = { nodes: new Set(['orders', 'users', 'auth', 'audit', 'db']), edges: new Set(view.relationships.map(r => r.id)) };

test('three challenges from what is drawn; a route two components declare is never asked', () => {
  const [owner, impact, cycle] = makeChallenges(view, all);
  assert.equal(owner.kind, 'owner');
  assert.equal(`${owner.route.method} ${owner.route.path}`, 'GET /users', 'the most called route only one component declares');
  assert.equal(owner.answer, 'users');
  assert.deepEqual(impact, { kind: 'impact', target: 'users', answers: ['audit', 'auth', 'orders'] });
  assert.deepEqual(cycle, { kind: 'cycle', answers: ['a-u', 'u-a'] });
  const next = makeChallenges(view, all, 1);
  assert.equal(next[0].answer, 'orders', 'another round asks about another component');
  assert.equal(`${next[0].route.method} ${next[0].route.path}`, 'POST /orders', 'its most called route, not its last');
});

test('a box or line hidden by the focus is left out of the questions', () => {
  const some = { nodes: new Set(['orders', 'auth', 'db']), edges: new Set(['o-db']) };
  const made = makeChallenges(view, some);
  assert.deepEqual(made.map(c => c.kind), ['owner']);
  assert.ok(['orders', 'auth'].includes(made[0].answer));
  assert.deepEqual(twoWay(view.relationships, some), []);
});

test('judging clicks: the owner, every user of a component, a line both ways', () => {
  const [owner, impact, cycle] = makeChallenges(view, all);
  assert.deepEqual(judge(owner, { type: 'node', id: 'orders' }, []), { status: 'wrong', reason: 'not-owner', found: [], done: false });
  assert.equal(judge(owner, { type: 'edge', id: 'o-u' }, []).reason, 'want-box');
  assert.deepEqual(judge(owner, { type: 'node', id: 'users' }, []), { status: 'right', found: ['users'], done: true });

  assert.equal(judge(impact, { type: 'node', id: 'users' }, []).reason, 'itself');
  assert.equal(judge(impact, { type: 'node', id: 'db' }, []).reason, 'not-user');
  let r = judge(impact, { type: 'node', id: 'auth' }, []);
  assert.deepEqual([r.status, r.found, r.done], ['found', ['auth'], false]);
  assert.equal(judge(impact, { type: 'node', id: 'auth' }, r.found).status, 'again');
  r = judge(impact, { type: 'node', id: 'orders' }, r.found);
  r = judge(impact, { type: 'node', id: 'audit' }, r.found);
  assert.deepEqual([r.status, r.done], ['found', true]);

  assert.equal(judge(cycle, { type: 'edge', id: 'o-u' }, []).reason, 'one-way');
  assert.equal(judge(cycle, { type: 'node', id: 'auth' }, []).reason, 'want-line');
  assert.equal(judge(cycle, { type: 'edge', id: 'u-a' }, []).status, 'right');
});

test('nothing fair to ask gives no challenge rather than a made-up one', () => {
  const bare = { ...view, components: [comp('solo')], relationships: [] };
  assert.deepEqual(makeChallenges(bare, { nodes: new Set(['solo']), edges: new Set() }), []);
});
