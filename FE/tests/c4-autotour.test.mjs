import test from 'node:test';
import assert from 'node:assert/strict';
import { autoTour, centralComponents, entryCandidates, mainContainer, planTour } from '../src/features/c4/autotour.ts';
import { catalog, matchesTarget } from '../src/features/c4/tour.ts';

const snapshotId = 'a'.repeat(24);
const el = (id, name, extra = {}) => ({ id, name, kind: 'api', technology: [], outside: false, basis: 'FACT', evidence: [], ...extra });
const rel = (id, source, target, evidenceCount, label = 'HTTP') => ({ id, source, target, label, type: 'x', detection: 'x', basis: 'FACT', metrics: [], evidenceCount });
const root = {
  system: { name: 'Shop' },
  analysis: { snapshotId },
  limitations: [], provenance: {},
  elements: [
    el('web', 'Web App', { kind: 'web-app', drillable: true, technology: ['React'] }),
    el('api', 'API', { drillable: true, technology: ['Express', 'TypeScript', 'Mongoose'] }),
    el('db', 'MongoDB', { kind: 'datastore' }),
    el('pay', 'Payment Gateway', { kind: 'external', outside: true }),
    el('user', 'Customer', { kind: 'person', outside: true }),
  ],
  relationships: [rel('web-api', 'web', 'api', 40), rel('api-db', 'api', 'db', 12, 'Mongoose'), rel('api-pay', 'api', 'pay', 3, 'SDK')],
};
const comp = (id, name, files, responsibility = '') => ({ id, name, responsibility, basis: 'INFERENCE', members: Array.from({ length: files }, (_, i) => ({ path: `${id}/${i}.ts` })) });
const apiView = {
  container: root.elements[1],
  components: [comp('orders', 'Orders', 5, 'Takes orders and charges them. Also refunds.'), comp('auth', 'Auth', 3), comp('users', 'Users', 8), comp('lonely', 'Lonely', 1)],
  neighbors: [root.elements[2], root.elements[3]],
  relationships: [rel('o-u', 'orders', 'users', 6, 'import'), rel('a-u', 'auth', 'users', 2, 'import'), rel('o-db', 'orders', 'db', 4, 'Mongoose'), rel('o-pay', 'orders', 'pay', 3, 'SDK')],
  focus: [], limitations: [], provenance: {},
};
const webView = { container: root.elements[0], components: [comp('pages', 'Pages', 4)], neighbors: [], relationships: [], focus: [], limitations: [], provenance: {} };
const entries = [
  { id: 'get-orders', containerId: 'api', method: 'GET', path: '/api/orders', file: 'orders/0.ts', componentId: 'orders', handler: 'list' },
  { id: 'post-orders', containerId: 'api', method: 'POST', path: '/api/orders', file: 'orders/0.ts', componentId: 'orders', componentName: 'Orders', handler: 'create' },
  { id: 'post-login', containerId: 'api', method: 'POST', path: '/api/auth/login', file: 'auth/0.ts', componentId: 'auth', handler: 'login' },
];

test('the main container is the drillable one with the most traffic; central components by their lines', () => {
  assert.equal(mainContainer(root).id, 'api');
  assert.deepEqual(centralComponents(apiView).map(c => c.id), ['users']);
});

test('endpoints of the central component come first, writes before reads', () => {
  assert.deepEqual(entryCandidates(entries, ['orders', 'users']).map(e => e.id), ['post-orders', 'get-orders', 'post-login']);
});

test('the plan reads from the system down to one request, facts only', () => {
  const steps = planTour({ root, main: apiView, others: [webView], flow: { entry: entries[1], boxes: 7, reachesData: true }, language: 'en' });
  assert.deepEqual(steps.map(s => [s.level, s.type, s.id]), [
    ['containers', 'overview', undefined], ['containers', 'edge', 'web-api'],
    ['components', 'overview', undefined], ['components', 'node', 'users'],
    ['flows', 'entry', 'post-orders'], ['components', 'overview', undefined],
  ]);
  assert.match(steps[0].body, /Shop is made of API \(Express, TypeScript\), MongoDB, Web App \(React\)\. It relies on Payment Gateway/);
  assert.doesNotMatch(steps[0].body, /Customer/);
  assert.equal(steps[1].title, 'How Web App reaches API');
  assert.match(steps[3].body, /^It is used by Orders, Auth\.\n8 files\./);
  assert.match(steps[4].body, /enters at create in Orders and reaches the data through 7 boxes/);
  assert.equal(steps[5].container, 'web');
  for (const s of steps) assert.match(s.body, /not by an AI\.$/);
  const vi = planTour({ root, main: apiView, language: 'vi' });
  assert.equal(vi[0].title, 'Toàn cảnh hệ thống');
  assert.equal(vi.length, 4);
  // A responsibility that already counts the files is not followed by the count again; a component used by nothing is not central.
  const wiring = { ...apiView, components: [...apiView.components, comp('wire', 'Container', 2, '2 files in src.')], relationships: [...apiView.relationships,
    rel('w-o', 'wire', 'orders', 9), rel('w-u', 'wire', 'users', 9), rel('w-a', 'wire', 'auth', 9), rel('o-a', 'orders', 'auth', 1), rel('o-w', 'orders', 'wire', 1)] };
  assert.deepEqual(centralComponents(wiring).map(c => c.id), ['users', 'auth', 'orders']);
  const w = planTour({ root, main: { ...wiring, components: [comp('wire', 'Container', 2, '2 files in src.'), ...apiView.components] }, language: 'en' });
  assert.ok(w.every(s => !/2 files in src\.\n.*2 files\./s.test(s.body)));
});

test('autoTour binds every step to a target a learner will find, and picks a flow that reaches the data', async () => {
  const flows = { 'post-orders': { nodes: [1, 2, 3], coverage: { data: 'none-found' } }, 'get-orders': { nodes: [1, 2, 3, 4, 5, 6], coverage: { data: 'reached' } },
    'post-login': { nodes: [1, 2, 3, 4], coverage: { data: 'reached' } } };
  const api = {
    getContainers: async () => ({ status: 'ready', data: root }),
    getComponents: async (_p, id) => ({ status: 'ready', data: id === 'api' ? apiView : webView }),
    getEntrypoints: async () => ({ status: 'ready', data: { snapshotId, entries } }),
    getFlow: async (_p, _c, id) => (flows[id] ? { status: 'ready', data: flows[id] } : { status: 'empty' }),
  };
  const signal = new AbortController().signal;
  const made = await autoTour(api, 'p', 'en', signal);
  assert.equal(made.snapshotId, snapshotId);
  assert.equal(made.steps.length, 6);
  const flow = made.steps.find(s => s.tour.type === 'entry');
  assert.equal(flow.tour.id, 'post-login', 'the smallest flow that reaches the data');
  assert.match(flow.body, /reaches the data through 4 boxes/);
  for (const s of made.steps) {
    assert.equal(s.tour.snapshotId, snapshotId);
    const c = await catalog(api, 'p', s.tour.level, s.tour.container, signal);
    assert.equal(await matchesTarget(c, s.tour), true, s.title);
  }
});

test('a stale mapping leaves its component steps out instead of pointing elsewhere', async () => {
  const stale = { ...apiView, mapping: { stale: true } };
  const api = {
    getContainers: async () => ({ status: 'ready', data: root }),
    getComponents: async (_p, id) => ({ status: 'ready', data: id === 'api' ? stale : webView }),
  };
  const made = await autoTour(api, 'p', 'en', new AbortController().signal);
  assert.deepEqual(made.steps.map(s => s.tour.level + ':' + s.tour.type), ['containers:overview', 'containers:edge', 'components:overview']);
  assert.equal(made.steps[2].tour.container, 'web');
});
