// The Path Explorer's graph and searches: steps are only relationships of the views (or calls matched to a route a
// component of another container declares), components are keyed by container and id, kinds of step are kept apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { componentGraph, containerGraph, findPaths, pathOnView, pathSearchStatus, reachFrom, readPathQuery, scopeComplete, writePathQuery, DEFAULT_KINDS, PATH_KINDS } from '../src/features/c4/paths.ts';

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

// PATH-01: at C3 a container stands for all its code. A line from a component into container B and a line out of B into
// a component of C may come from two unrelated components of B: B is never a step in between.
test('PATH-01: an application container is an end of a C3 path, never a bridge between two components', () => {
  const c2x = { elements: [...c2.elements, { id: 'jobs', name: 'Jobs', kind: 'worker' }], relationships: c2.relationships };
  const a = { container: { id: 'web' }, neighbors: [{ id: 'api' }], components: [comp('auto-a', ['web/a.ts'])], relationships: [rel('c3:web:ctx:auto-a:api', 'auto-a', 'api', 'http-request')] };
  // In the worker's view, a call from the API reaches its component auto-c (attributed by route file).
  const c = { container: { id: 'jobs' }, neighbors: [{ id: 'api' }], components: [comp('auto-c', ['jobs/c.ts'])], relationships: [rel('c3:jobs:ctx:api:auto-c', 'api', 'auto-c', 'http-request')] };
  const g = componentGraph([a, c], c2x);
  const r = findPaths(g, 'web/auto-a', 'jobs/auto-c', PATH_KINDS);
  assert.deepEqual([r.routes.length, r.reachable], [0, false], 'web/auto-a → API → jobs/auto-c would be made up: no evidence joins the two lines inside the API');
  // The container itself stays a valid end, from either side.
  assert.deepEqual(findPaths(g, 'web/auto-a', 'api').routes.map(x => x.nodes), [['web/auto-a', 'api']]);
  assert.deepEqual(findPaths(g, 'api', 'jobs/auto-c').routes.map(x => x.nodes), [['api', 'jobs/auto-c']]);
  // Downstream reaches the container but does not walk out of it; upstream reaches it but does not walk into it.
  assert.deepEqual(reachFrom(g, 'web/auto-a', 'downstream').nodes.map(n => n.key), ['api']);
  assert.deepEqual(reachFrom(g, 'jobs/auto-c', 'upstream').nodes.map(n => n.key), ['api']);
  // At C2 containers are the elements themselves: a path through one stays a path.
  assert.deepEqual(findPaths(containerGraph(c2), 'web', 'store-mongodb').routes.map(x => x.nodes), [['web', 'api', 'store-mongodb']]);
});

// PATH-03: the routes listed in a component's interface are cut at 100; the links searched are its whole `targets`.
test('PATH-03: a link past the 100 routes listed is still searched', () => {
  const listed = Array.from({ length: 100 }, (_, i) => ({ method: 'GET', path: `/api/a/${i}`, target: 'api', calls: 1, file: 'web/client.ts', line: i + 1, declared: { file: 'api/a.ts', line: i + 1 } }));
  const client = { ...comp('auto-client', ['web/client.ts'], listed), interface: { provides: [], requires: listed, providesTotal: 0, requiresTotal: 101, targets: [{ container: 'api', file: 'api/a.ts', calls: 100, routes: 100 }, { container: 'api', file: 'api/z.ts', calls: 1, routes: 1 }] } };
  const w = { container: { id: 'web' }, neighbors: [{ id: 'api' }], components: [client], relationships: [] };
  const a = {
    container: { id: 'api' }, neighbors: [{ id: 'store-mongodb' }], components: [comp('auto-a', ['api/a.ts']), comp('auto-z', ['api/z.ts'])],
    relationships: [rel('c3:api:ctx:auto-z:store-mongodb', 'auto-z', 'store-mongodb', 'Database driver')],
  };
  const g = componentGraph([w, a], c2);
  const r = findPaths(g, 'web/auto-client', 'store-mongodb');
  assert.deepEqual([r.reachable, r.routes.map(x => x.nodes)], [true, [['web/auto-client', 'api/auto-z', 'store-mongodb']]], 'the 101st route, the only link to auto-z, is searched');
  const z = g.edges.find(e => e.id === 'http:web/auto-client>api/auto-z');
  assert.deepEqual([z.count, z.routesTotal, z.routes.length], [1, 1, 0], 'counted from the whole list; its route is not among those listed');
  assert.deepEqual(g.edges.find(e => e.id === 'http:web/auto-client>api/auto-a').routes.length, 100);
  assert.equal(g.partial, undefined);
  // An interface from an older API (no `targets`) listed in part: the search says it may miss links.
  const older = { ...client, interface: { ...client.interface, targets: undefined } };
  const g2 = componentGraph([{ ...w, components: [older] }, a], c2);
  assert.deepEqual([g2.partial, findPaths(g2, 'web/auto-client', 'store-mongodb').reachable], [['web'], false]);
});

// PATH-02 and PATH-05: a path placed on a C3 drawing. A step drawn as itself is exact; a call between components of two
// containers is drawn only as the broader line to the container, said to be an aggregate with its own count.
test('PATH-02/05: one path on a C3 drawing, its own lines told apart from the aggregate lines', () => {
  const g = componentGraph([web, api], c2);
  const [route] = findPaths(g, 'web/auto-page', 'api/auto-model').routes;
  const onWeb = pathOnView(route, g, { ...web, relationships: web.relationships.map(r => r.id === 'c3:web:ctx:auto-project:api' ? { ...r, evidenceCount: 45 } : r) });
  assert.deepEqual([onWeb.components, onWeb.neighbors], [['auto-page', 'auto-project'], ['api']]);
  assert.deepEqual([...onWeb.steps.entries()], [
    ['c3:web:dep:auto-page:auto-project', { id: 'c3:web:dep:auto-page:auto-project', exact: true, label: 'import', count: 1 }],
    ['http:web/auto-project>api/auto-project', { id: 'c3:web:ctx:auto-project:api', exact: false, label: 'http-request', count: 45 }],
  ], 'the 3-call step is drawn as the 45-item line to the API: marked as an aggregate');
  const onApi = pathOnView(route, g, api);
  assert.deepEqual([onApi.components, onApi.neighbors], [['auto-project', 'auto-model'], ['web']]);
  assert.deepEqual([...onApi.steps.values()].map(s => [s.id, s.exact]), [['c3:api:ctx:web:auto-project', false], ['c3:api:dep:auto-project:auto-model', true]]);
});

test('PATH-02: a call between components of two containers carries its own evidence scope, never the whole line', () => {
  const g = componentGraph([web, api], c2);
  const http = g.edges.find(e => e.id === 'http:web/auto-project>api/auto-project');
  assert.deepEqual(http.scope, { relId: 'c3:web:ctx:auto-project:api', targets: ['api/routes/project.ts'] }, 'the calling component\'s line, only the items reaching the route files of the component called');
});

test('PATH-03: more than 500 endpoints: every link searched, the list shown cut', () => {
  // 600 routes over 60 route files of 60 components; the interface lists 100, the links are all 60.
  const files = Array.from({ length: 60 }, (_, i) => `api/routes/r${String(i).padStart(2, '0')}.ts`);
  const requires = Array.from({ length: 100 }, (_, i) => ({ method: 'GET', path: `/api/${i}`, target: 'api', calls: 1, file: 'web/c.ts', line: i + 1, declared: { file: files[Math.floor(i / 10)], line: i + 1 } }));
  const targets = files.map(file => ({ container: 'api', file, calls: 10, routes: 10 }));
  const client = { ...comp('auto-client', ['web/c.ts']), interface: { provides: [], requires, providesTotal: 0, requiresTotal: 600, targets } };
  const apiView = { container: { id: 'api' }, neighbors: [{ id: 'store-mongodb' }], components: files.map((f, i) => comp(`auto-r${i}`, [f])),
    relationships: [rel('c3:api:ctx:auto-r59:store-mongodb', 'auto-r59', 'store-mongodb', 'Database driver')] };
  const g = componentGraph([{ container: { id: 'web' }, neighbors: [{ id: 'api' }], components: [client], relationships: [] }, apiView], c2);
  const http = g.edges.filter(e => e.kind === 'http');
  assert.equal(http.length, 60);
  assert.equal(http.reduce((s, e) => s + e.count, 0), 600);
  assert.equal(http.reduce((s, e) => s + e.routesTotal, 0), 600);
  assert.deepEqual(findPaths(g, 'web/auto-client', 'store-mongodb').routes.map(x => x.nodes), [['web/auto-client', 'api/auto-r59', 'store-mongodb']], 'the last route file, far past the 100 listed, is reached');
});

test('PATH-04: a search over part of the data never says there is no path', () => {
  const none = { routes: [], reachable: false };
  const full = { eligible: 3, loaded: 3, failed: [], limited: [], partial: [], loading: false, across: true };
  assert.equal(pathSearchStatus(none, 8, scopeComplete(full)), 'NOT_FOUND');
  assert.equal(pathSearchStatus(none, 8, scopeComplete({ ...full, loaded: 2, failed: ['Worker'] })), 'INCOMPLETE');
  assert.equal(pathSearchStatus(none, 8, scopeComplete({ ...full, loaded: 2, limited: ['Ninth'] })), 'INCOMPLETE');
  assert.equal(pathSearchStatus(none, 8, scopeComplete({ ...full, loading: true })), 'INCOMPLETE');
  assert.equal(pathSearchStatus(none, 8, scopeComplete({ ...full, partial: ['Web'] })), 'INCOMPLETE');
  assert.equal(pathSearchStatus({ routes: [], reachable: true, shortest: 9 }, 8, false), 'EXCEEDED_LIMIT');
  assert.equal(pathSearchStatus({ routes: [{ nodes: ['a', 'b'], edges: [] }], reachable: true, shortest: 1 }, 8, false), 'FOUND');
  assert.equal(scopeComplete(undefined), true, 'C2: every container is in the view');
});
