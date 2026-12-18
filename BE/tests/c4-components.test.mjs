import test from 'node:test';
import assert from 'node:assert/strict';
import { projectComponents, componentFiles, httpCallStats } from '../src/domain/c4/components.ts';
import { packCalls, unpackCalls } from '../src/infrastructure/c4/ContainerAnalysisService.ts';

test('C3 and file drilldown share snapshot boundaries, type-only detection and pair deduplication', () => {
  const paths = ['a.ts', 'b.ts', 'c.ts', 'extra.ts'];
  const input = {
    containerId: 'web', owners: new Map([['web', paths]]), shared: new Map(), evidence: new Map(),
    view: { elements: [{ id: 'web', kind: 'web-app' }], relationships: [], provenance: { snapshot: { hash: '1234567' } } },
    mapping: { info: { source: 'saved', confirmed: {}, stale: true }, components: paths.slice(0, 3).map(id => ({ id, name: id, memberIds: [id] })) },
    dependencies: [{ source: 'a.ts', target: 'b.ts' }, { source: 'c.ts', target: 'a.ts' }],
    files: new Map([
      ['a.ts', { imports: [{ to: 'b.ts', typeOnly: true, line: 1 }, { to: 'b.ts', typeOnly: false, line: 2 }, { to: 'c.ts', typeOnly: false, line: 3 }] }],
      ['c.ts', { imports: [{ to: 'a.ts', typeOnly: true, line: 4 }] }],
    ]),
  };
  const projection = projectComponents(input);
  const { view, evidence } = projection;
  assert.deepEqual(view.coverage.unassignedFiles, ['extra.ts']);
  assert.ok(view.components.every(c => c.basis === 'INFERENCE'));
  assert.deepEqual(view.relationships.map(r => r.type), ['import', 'type-import']);
  assert.deepEqual(view.relationships.flatMap(r => evidence.get(r.id).map(e => e.source.line)), [2, 4]);
  const files = componentFiles(input, projection, 'a.ts');
  assert.deepEqual(files.edges.map(e => [e.line, e.typeOnly]), [[2, false], [4, true]]);
  assert.equal(componentFiles(input, projection, 'missing'), null);
});

test('C3 interface: routes a component declares, with the calls matched to each, and the routes its calls reach', () => {
  const ev = (status, source, target, method = 'GET', endpoint = '/x', note) => ({ kind: 'http-call', source: { file: source, line: 7, ...(note ? { note } : {}) }, target, method, endpoint, status, detection: 'd', snapshot: 's', analysisVersion: 'v' });
  const routeFile = { file: 'api/routes/orders.ts', line: 3, handler: 'orders.list', route: { method: 'GET', path: '/orders' } };
  const charges = { file: 'pay/server.ts', line: 9, route: { method: 'POST', path: '/charges' } };
  const input = {
    containerId: 'api', shared: new Map(), files: new Map(), dependencies: [],
    owners: new Map([['api', ['api/routes/orders.ts', 'api/services/pay.ts', 'api/routes/admin.ts']], ['web', ['web/App.tsx']], ['pay', ['pay/server.ts']]]),
    routes: new Map([
      ['api', [{ method: 'GET', path: '/orders', file: 'api/routes/orders.ts', line: 3, handler: 'orders.list' }, { method: 'POST', path: '/orders', file: 'api/routes/orders.ts', line: 4 }, { method: 'GET', path: '/admin', file: 'api/routes/admin.ts', line: 1 }]],
      ['pay', [{ method: 'POST', path: '/charges', file: 'pay/server.ts', line: 9 }]],
    ]),
    view: {
      elements: [{ id: 'api', kind: 'api' }, { id: 'web', kind: 'web-app' }, { id: 'pay', kind: 'api' }],
      relationships: [{ id: 'rel-web-api', source: 'web', target: 'api', type: 'http-request', label: 'HTTP' }, { id: 'rel-api-pay', source: 'api', target: 'pay', type: 'http-request', label: 'HTTP' }],
      provenance: { snapshot: { hash: '1234567' } },
    },
    evidence: new Map([
      ['rel-web-api', [ev('unique', 'web/App.tsx', routeFile), ev('specific', 'web/App.tsx', routeFile), ev('ambiguous', 'web/App.tsx', routeFile)]],
      ['rel-api-pay', [ev('unique', 'api/services/pay.ts', charges, 'POST', '/charges/{id}'), ev('unique', 'api/services/pay.ts', charges, 'POST', '/charges', 'shared code'), ev('weak', 'api/services/pay.ts', charges)]],
    ]),
    mapping: { info: { source: 'proposed', stale: false, confirmed: null }, components: [
      { id: 'auto-order', name: 'Order', memberIds: ['api/routes/orders.ts'] }, { id: 'auto-pay', name: 'Pay', memberIds: ['api/services/pay.ts'] },
    ] },
  };
  const calls = httpCallStats(input.view, input.evidence);
  const { view } = projectComponents({ ...input, calls });
  const order = view.components.find(c => c.id === 'auto-order');
  assert.deepEqual(order.interface, {
    provides: [{ method: 'GET', path: '/orders', file: 'api/routes/orders.ts', line: 3, handler: 'orders.list', calls: 2 }, { method: 'POST', path: '/orders', file: 'api/routes/orders.ts', line: 4, calls: 0 }],
    requires: [], providesTotal: 2, requiresTotal: 0, complete: true, targets: [],
  }, 'the ambiguous call is not counted; a route in an unassigned file belongs to no component');
  const pay = view.components.find(c => c.id === 'auto-pay');
  assert.deepEqual(pay.interface.requires, [{ method: 'POST', path: '/charges', target: 'pay', calls: 1, file: 'api/services/pay.ts', line: 7, declared: { file: 'pay/server.ts', line: 9 } }], 'the matched route path, not the call pattern; shared code and weak matches left out');
  // Without call statistics (an analysis stored before them) the counts come from the stored evidence and say so.
  const older = projectComponents(input).view.components.find(c => c.id === 'auto-order').interface;
  assert.equal(older.complete, false);
  assert.equal(older.provides[0].calls, 2);
  // Analyses stored before routes were kept: no interface rather than a guessed one.
  assert.equal(projectComponents({ ...input, routes: undefined }).view.components.find(c => c.id === 'auto-order').interface, undefined);
});

// C3-01 (Codex review of PR #128, WDP301 f7b2d40 rankingRoute.js): one declaration line makes several routes when a
// router is mounted under two prefixes, or when it declares two methods. Each route keeps its own calls and its own path.
test('C3 interface: a router mounted under two prefixes and two methods on one line are separate routes', () => {
  const file = 'api/routes/ranking.js';
  const routes = [
    { method: 'GET', path: '/api/rankings/list', file, line: 11 },
    { method: 'GET', path: '/api/contests/:id/list', file, line: 11 },
    { method: 'GET', path: '/api/items', file, line: 20 },
    { method: 'POST', path: '/api/items', file, line: 20 },
  ];
  const call = (source, line, method, path) => ({ kind: 'http-call', source: { file: source, line }, target: { file, line: routes.find(r => r.method === method && r.path === path).line, route: { method, path } }, method, endpoint: path, status: 'unique', detection: 'd', snapshot: 's', analysisVersion: 'v' });
  const input = {
    containerId: 'web', shared: new Map(), files: new Map(), dependencies: [],
    owners: new Map([['api', [file]], ['web', ['web/contest.ts', 'web/items.ts']]]),
    routes: new Map([['api', routes]]),
    view: {
      elements: [{ id: 'api', kind: 'api' }, { id: 'web', kind: 'web-app' }],
      relationships: [{ id: 'rel-web-api', source: 'web', target: 'api', type: 'http-request', label: 'HTTP' }],
      provenance: { snapshot: { hash: '1234567' } },
    },
    evidence: new Map([['rel-web-api', [
      call('web/contest.ts', 3, 'GET', '/api/contests/:id/list'), call('web/contest.ts', 4, 'GET', '/api/contests/:id/list'), call('web/contest.ts', 5, 'GET', '/api/contests/:id/list'),
      call('web/items.ts', 1, 'POST', '/api/items'),
    ]]]),
    mapping: { info: { source: 'proposed', stale: false, confirmed: null }, components: [
      { id: 'auto-contest', name: 'Contest', memberIds: ['web/contest.ts'] }, { id: 'auto-item', name: 'Item', memberIds: ['web/items.ts'] },
    ] },
  };
  const calls = httpCallStats(input.view, input.evidence);
  const web = projectComponents({ ...input, calls }).view;
  assert.deepEqual(web.components.find(c => c.id === 'auto-contest').interface.requires.map(r => [r.method, r.path, r.calls, r.declared.line]), [['GET', '/api/contests/:id/list', 3, 11]], 'the path the call matched, not the first route declared on its line');
  assert.deepEqual(web.components.find(c => c.id === 'auto-item').interface.requires.map(r => [r.method, r.path, r.calls]), [['POST', '/api/items', 1]]);
  const api = projectComponents({ ...input, containerId: 'api', calls, mapping: { ...input.mapping, components: [{ id: 'auto-ranking', name: 'Ranking', memberIds: [file] }] } }).view;
  assert.deepEqual(api.components[0].interface.provides.map(r => [r.method, r.path, r.calls]), [
    ['GET', '/api/contests/:id/list', 3], ['GET', '/api/items', 0], ['POST', '/api/items', 1], ['GET', '/api/rankings/list', 0],
  ], 'each route counts only its own calls: nothing counted twice');
});

// PATH-03: the lists shown are cut at 100 entries; the links a path search needs are not.
test('C3 interface: every declaring file a component calls is kept, past the 100 routes listed', () => {
  // 100 routes in api/a.js, sorted before the 101st, the only one declared in api/z.js.
  const routes = [...Array.from({ length: 100 }, (_, i) => ({ method: 'GET', path: `/api/a/${String(i).padStart(3, '0')}`, file: 'api/a.js', line: i + 1 })), { method: 'GET', path: '/api/z', file: 'api/z.js', line: 1 }];
  const items = routes.map((r, i) => ({ kind: 'http-call', source: { file: 'web/client.ts', line: i + 1 }, target: { file: r.file, line: r.line, route: { method: r.method, path: r.path } }, method: 'GET', endpoint: r.path, status: 'unique', detection: 'd', snapshot: 's', analysisVersion: 'v' }));
  const view = { elements: [{ id: 'api', kind: 'api' }, { id: 'web', kind: 'web-app' }], relationships: [{ id: 'rel-web-api', source: 'web', target: 'api', type: 'http-request', label: 'HTTP' }], provenance: { snapshot: { hash: '1234567' } } };
  const evidence = new Map([['rel-web-api', items]]);
  const iface = projectComponents({
    containerId: 'web', shared: new Map(), files: new Map(), dependencies: [], view, evidence, calls: httpCallStats(view, evidence),
    owners: new Map([['api', ['api/a.js', 'api/z.js']], ['web', ['web/client.ts']]]), routes: new Map([['api', routes]]),
    mapping: { info: { source: 'proposed', stale: false, confirmed: null }, components: [{ id: 'auto-client', name: 'Client', memberIds: ['web/client.ts'] }] },
  }).view.components[0].interface;
  assert.deepEqual([iface.requires.length, iface.requiresTotal], [100, 101], 'the list shown stays cut');
  assert.ok(!iface.requires.some(r => r.declared.file === 'api/z.js'), 'the 101st route is not in the list shown');
  assert.deepEqual(iface.targets, [{ container: 'api', file: 'api/a.js', calls: 100, routes: 100 }, { container: 'api', file: 'api/z.js', calls: 1, routes: 1 }]);
});

// C3-02: interface counts come from statistics taken over all the evidence, before the evidence is shortened for storage.
test('C3 interface: call counts from statistics kept before the evidence was shortened', () => {
  const route = { file: 'api/server.ts', line: 4, route: { method: 'GET', path: '/api/items' } };
  const items = Array.from({ length: 30 }, (_, i) => ({ kind: 'http-call', source: { file: 'web/api.ts', line: i + 1 }, target: route, method: 'GET', endpoint: '/api/items', status: 'unique', detection: 'd', snapshot: 's', analysisVersion: 'v' }));
  const view = { elements: [{ id: 'api', kind: 'api' }, { id: 'web', kind: 'web-app' }], relationships: [{ id: 'rel-web-api', source: 'web', target: 'api', type: 'http-request', label: 'HTTP' }], provenance: { snapshot: { hash: '1234567' } } };
  const full = httpCallStats(view, [['rel-web-api', items]]);
  assert.deepEqual(full, [{ rel: 'rel-web-api', file: 'web/api.ts', line: 1, shared: false, route: { container: 'api', method: 'GET', path: '/api/items', file: 'api/server.ts', line: 4 }, calls: 30 }]);
  // Stored compactly and read back unchanged.
  assert.deepEqual(unpackCalls(packCalls(full), view), full);
  const input = {
    containerId: 'api', shared: new Map(), files: new Map(), dependencies: [], view,
    owners: new Map([['api', ['api/server.ts']], ['web', ['web/api.ts']]]),
    routes: new Map([['api', [{ method: 'GET', path: '/api/items', file: 'api/server.ts', line: 4 }]]]),
    evidence: new Map([['rel-web-api', items.slice(0, 20)]]), truncated: new Set(['rel-web-api']),
    mapping: { info: { source: 'proposed', stale: false, confirmed: null }, components: [{ id: 'auto-items', name: 'Items', memberIds: ['api/server.ts'] }] },
  };
  const counted = projectComponents({ ...input, calls: full }).view.components[0].interface;
  assert.deepEqual([counted.provides[0].calls, counted.complete], [30, true]);
  const shortened = projectComponents(input).view.components[0].interface;
  assert.deepEqual([shortened.provides[0].calls, shortened.complete], [20, false], 'counted from the shortened evidence: said to be incomplete');
});
