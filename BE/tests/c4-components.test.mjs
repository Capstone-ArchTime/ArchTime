import test from 'node:test';
import assert from 'node:assert/strict';
import { projectComponents, componentFiles } from '../src/domain/c4/components.ts';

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
  const routeFile = { file: 'api/routes/orders.ts', line: 3, handler: 'orders.list' };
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
      ['rel-api-pay', [ev('unique', 'api/services/pay.ts', { file: 'pay/server.ts', line: 9 }, 'POST', '/charges/{id}'), ev('unique', 'api/services/pay.ts', { file: 'pay/server.ts', line: 9 }, 'POST', '/charges', 'shared code'), ev('weak', 'api/services/pay.ts', { file: 'pay/server.ts', line: 9 })]],
    ]),
    mapping: { info: { source: 'proposed', stale: false, confirmed: null }, components: [
      { id: 'auto-order', name: 'Order', memberIds: ['api/routes/orders.ts'] }, { id: 'auto-pay', name: 'Pay', memberIds: ['api/services/pay.ts'] },
    ] },
  };
  const { view } = projectComponents(input);
  const order = view.components.find(c => c.id === 'auto-order');
  assert.deepEqual(order.interface, {
    provides: [{ method: 'GET', path: '/orders', file: 'api/routes/orders.ts', line: 3, handler: 'orders.list', calls: 2 }, { method: 'POST', path: '/orders', file: 'api/routes/orders.ts', line: 4, calls: 0 }],
    requires: [], providesTotal: 2, requiresTotal: 0,
  }, 'the ambiguous call is not counted; a route in an unassigned file belongs to no component');
  const pay = view.components.find(c => c.id === 'auto-pay');
  assert.deepEqual(pay.interface.requires, [{ method: 'POST', path: '/charges', target: 'pay', calls: 1, file: 'api/services/pay.ts', line: 7 }], 'the declared route path, not the call pattern; shared code and weak matches left out');
  // Analyses stored before routes were kept: no interface rather than a guessed one.
  assert.equal(projectComponents({ ...input, routes: undefined }).view.components.find(c => c.id === 'auto-order').interface, undefined);
});
