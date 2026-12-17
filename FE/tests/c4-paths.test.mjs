// The Path Explorer's graph and searches: steps are only relationships of the views (or calls matched to a route a
// component of another container declares), components are keyed by container and id, kinds of step are kept apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { componentGraph, containerGraph, findPaths, reachFrom, readPathQuery, writePathQuery, DEFAULT_KINDS, PATH_KINDS } from '../src/features/c4/paths.ts';

const rel = (id, source, target, type, metrics = [], evidenceCount = 1) => ({ id, source, target, type, label: type, metrics, evidenceCount, basis: 'INFERENCE', detection: '' });
const c2 = {
  elements: [
    { id: 'web', name: 'Web', kind: 'web-app' }, { id: 'api', name: 'API', kind: 'api' },
    { id: 'store-mongodb', name: 'MongoDB', kind: 'datastore' }, { id: 'ext-llm', name: 'LLM', kind: 'external' },
  ],
  relationships: [
    rel('rel-web-api', 'web', 'api', 'http-request', [{ key: 'uniqueMatches', value: 7 }, { key: 'resolvedByRules', value: 2 }]),
    rel('rel-api-store-mongodb', 'api', 'store-mongodb', 'Database driver'),
    rel('rel-api-ext-llm', 'api', 'ext-llm', 'AI model API'),
  ],
};
const comp = (id, members, requires) => ({ id, name: id.replace('auto-', ''), members: members.map(path => ({ path })), ...(requires ? { interface: { provides: [], requires, providesTotal: 0, requiresTotal: requires.length } } : {}) });
// Both containers have a component "auto-project" (as ArchTime's front end and back end do): never one node.
const web = {
  container: { id: 'web' }, neighbors: [{ id: 'api' }],
  components: [
    comp('auto-project', ['web/project.ts'], [{ method: 'GET', path: '/api/projects', target: 'api', calls: 3, file: 'web/project.ts', line: 4, declared: { file: 'api/routes/project.ts', line: 9 } }]),
    comp('auto-page', ['web/page.tsx']),
  ],
  relationships: [rel('c3:web:dep:auto-page:auto-project', 'auto-page', 'auto-project', 'import', [{ key: 'filePairs', value: 2 }]), rel('c3:web:ctx:auto-project:api', 'auto-project', 'api', 'http-request')],
};
const api = {
  container: { id: 'api' }, neighbors: [{ id: 'web' }, { id: 'store-mongodb' }, { id: 'ctx-auto-llm-x' }, { id: 'ext-llm' }],
  components: [comp('auto-project', ['api/routes/project.ts']), comp('auto-model', ['api/models/project.ts']), comp('auto-types', ['api/types.ts'])],
  relationships: [
    rel('c3:api:dep:auto-project:auto-model', 'auto-project', 'auto-model', 'import', [{ key: 'filePairs', value: 4 }]),
    rel('c3:api:dep:auto-project:auto-types', 'auto-project', 'auto-types', 'type-import', [{ key: 'typeOnlyPairs', value: 1 }]),
    rel('c3:api:dep:auto-types:auto-model', 'auto-types', 'auto-model', 'import', [{ key: 'filePairs', value: 1 }]),
    rel('c3:api:ctx:auto-model:store-mongodb', 'auto-model', 'store-mongodb', 'Database driver'),
    rel('c3:api:ctx:web:auto-project', 'web', 'auto-project', 'http-request'),
  ],
};

test('C2 path graph: elements and their lines, each step with its kind', () => {
  const g = containerGraph(c2);
  assert.deepEqual(g.edges.map(e => [e.id, e.kind, e.count]), [['rel-web-api', 'http', 9], ['rel-api-store-mongodb', 'data', 1], ['rel-api-ext-llm', 'external', 1]]);
  const r = findPaths(g, 'web', 'store-mongodb');
  assert.deepEqual(r.routes.map(x => x.nodes), [['web', 'api', 'store-mongodb']]);
  assert.equal(findPaths(g, 'store-mongodb', 'web').reachable, false, 'lines are directed: no path back');
});

test('C3-03: components of two containers with the same id stay apart; containers are joined only by matched calls', () => {
  const g = componentGraph([web, api], c2);
  assert.ok(g.nodes.has('web/auto-project') && g.nodes.has('api/auto-project'));
  assert.equal([...g.nodes.values()].filter(n => n.id === 'auto-project').length, 2);
  // The call of web's Project to the route declared in api/routes/project.ts reaches api's Project, with the routes it calls.
  const http = g.edges.find(e => e.id === 'http:web/auto-project>api/auto-project');
  assert.deepEqual([http.kind, http.count, http.relId, http.routes[0].declared], ['http', 3, undefined, { file: 'api/routes/project.ts', line: 9 }]);
  // No other line between the two "auto-project": nothing joined by name.
  assert.deepEqual(g.edges.filter(e => e.source.endsWith('auto-project') && e.target.endsWith('auto-project')).map(e => e.id), [http.id]);
  const r = findPaths(g, 'web/auto-page', 'store-mongodb');
  assert.deepEqual(r.routes.map(x => x.nodes), [['web/auto-page', 'web/auto-project', 'api/auto-project', 'api/auto-model', 'store-mongodb']]);
  assert.deepEqual(r.routes[0].edges.map(e => e.kind), ['import', 'http', 'import', 'data']);
  // Type-only imports are a step only when asked for.
  assert.equal(findPaths(g, 'api/auto-project', 'api/auto-model', DEFAULT_KINDS).routes.length, 1);
  assert.equal(findPaths(g, 'api/auto-project', 'api/auto-model', PATH_KINDS).routes.length, 2);
  // One container alone: its components and the C2 elements its lines reach, the call kept as a line to the container.
  const alone = componentGraph([web], c2);
  assert.ok(!alone.nodes.has('api/auto-project'));
  assert.deepEqual(findPaths(alone, 'web/auto-page', 'api').routes.map(x => x.nodes), [['web/auto-page', 'web/auto-project', 'api']]);
});

test('Upstream and downstream: what depends on an element and what it depends on, with the fewest steps', () => {
  const g = componentGraph([web, api], c2);
  assert.deepEqual(reachFrom(g, 'api/auto-model', 'upstream').nodes, [
    { key: 'api/auto-project', steps: 1 }, { key: 'api/auto-types', steps: 1 }, { key: 'web', steps: 2 }, { key: 'web/auto-project', steps: 2 }, { key: 'web/auto-page', steps: 3 },
  ]);
  assert.deepEqual(reachFrom(g, 'api/auto-project', 'downstream').nodes.map(n => n.key), ['api/auto-model', 'store-mongodb']);
});

test('Paths longer than the limit are reported, not drawn', () => {
  const chain = { elements: Array.from({ length: 6 }, (_, i) => ({ id: `n${i}`, name: `n${i}`, kind: 'api' })), relationships: Array.from({ length: 5 }, (_, i) => rel(`r${i}`, `n${i}`, `n${i + 1}`, 'http-request')) };
  const r = findPaths(containerGraph(chain), 'n0', 'n5', DEFAULT_KINDS, { maxHops: 3 });
  assert.deepEqual([r.routes.length, r.reachable, r.shortest], [0, true, 5]);
});

test('The Path Explorer query survives the address', () => {
  const q = { mode: 'route', from: 'web/auto-project', to: 'store-mongodb', across: true, kinds: ['http', 'import', 'data'] };
  assert.equal(writePathQuery(q), 'route~web/auto-project~store-mongodb~x~hid');
  assert.deepEqual(readPathQuery(writePathQuery(q)), q);
  assert.deepEqual(readPathQuery('upstream~api'), { mode: 'upstream', from: 'api', across: false, kinds: DEFAULT_KINDS });
  assert.equal(readPathQuery('walk~a~b'), null);
});

test('The shortest path comes first even in a dense graph with many longer ones', () => {
  // a -> every b, the b's all linked to each other, every b -> z, and one direct line a -> z whose id sorts last:
  // a search that stops after a few hundred routes found depth first never reaches the direct one.
  const bs = Array.from({ length: 6 }, (_, i) => `b${i}`);
  const elements = ['a', 'z', ...bs].map(id => ({ id, name: id, kind: 'api' }));
  const relationships = [
    ...bs.map(b => rel(`e-a-${b}`, 'a', b, 'http-request')), ...bs.map(b => rel(`e-${b}-z`, b, 'z', 'http-request')),
    ...bs.flatMap(x => bs.filter(y => y !== x).map(y => rel(`e-${x}-${y}`, x, y, 'http-request'))),
    rel('zz-direct', 'a', 'z', 'http-request'),
  ];
  const r = findPaths(containerGraph({ elements, relationships }), 'a', 'z');
  assert.equal(r.shortest, 1);
  assert.deepEqual(r.routes[0].nodes, ['a', 'z']);
  assert.deepEqual(r.routes.map(x => x.edges.length), [1, 2, 2, 2, 2, 2, 2, 3], 'shortest first, then one step longer');
});
