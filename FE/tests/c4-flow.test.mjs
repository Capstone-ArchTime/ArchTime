// Feature Flow on the page: the server's flow of one endpoint, searched, opened from a route of the C3 Interface,
// filtered (middleware, helpers), folded and focused without adding a step, laid out as a C4 drawing, said in Vietnamese.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiC4Source } from '../src/features/c4/source.ts';
import { ICON_ROOM, labelBox, labelLead, layoutSteps, reflow } from '../src/features/c4/layout.ts';
import { entryLocator, flowNoteText, foldable, isAsyncBoundary, isHelper, limitationParts, resolveEntry, searchEntries, visibleFlow } from '../src/features/c4/flow.ts';

const entries = [
  { id: 'post-0123456789abcdef', containerId: 'api', method: 'POST', path: '/api/auth/login', file: 'src/routes/auth.ts', line: 12, handler: 'AuthController.login', componentName: 'Auth' },
  { id: 'get-0123456789abcdee', containerId: 'api', method: 'GET', path: '/api/billing/orders', file: 'src/routes/billing.ts', line: 40, handler: '(inline handler)', componentName: 'Billing' },
  { id: 'post-0123456789abcded', containerId: 'api', method: 'POST', path: '/api/billing/orders', file: 'src/routes/billing.ts', line: 41, componentName: 'Billing' },
];

test('Feature Flow: endpoints searched by method, URL, handler or component; a route of the C3 Interface opens its endpoint', () => {
  assert.deepEqual(searchEntries(entries, '').length, 3);
  assert.deepEqual(searchEntries(entries, 'post billing').map((e) => e.line), [41], 'every word must match');
  assert.deepEqual(searchEntries(entries, 'AUTHCONTROLLER').map((e) => e.path), ['/api/auth/login'], 'case ignored, handler searched');
  assert.deepEqual(searchEntries(entries, 'billing').length, 2, 'component searched');
  assert.equal(resolveEntry(entries, 'get-0123456789abcdee').line, 40, 'by id');
  const loc = entryLocator({ method: 'POST', path: '/api/billing/orders', file: 'src/routes/billing.ts', line: 41 });
  assert.equal(resolveEntry(entries, loc).id, 'post-0123456789abcded', 'by the route locator: same method, path, file and line');
  assert.equal(resolveEntry(entries, entryLocator({ ...entries[2], line: 99 })), undefined, 'another line is another route');
  assert.equal(resolveEntry(entries, 'get-ffffffffffffffff'), undefined);
  assert.equal(resolveEntry(entries, undefined), undefined);
});

// entry → auth (middleware) ; entry → handler → useCase → repo → model → store ; useCase → format (helper) ; useCase ⚡→ job → mail
const N = (id, kind, extra = {}) => ({ id, kind, name: id, basis: 'FACT', ...extra });
const E = (source, target, kind = 'METHOD_CALL', extra = {}) => ({ id: `${source}>${target}`, source, target, kind, basis: 'FACT', count: 1, timing: 'await', ...extra });
const flow = {
  nodes: [N('entry', 'endpoint'), N('auth', 'middleware'), N('handler', 'handler', { role: 'controller' }), N('uc', 'method', { role: 'use-case' }),
    N('repo', 'method', { role: 'repository' }), N('User', 'model', { basis: 'INFERENCE' }), N('store', 'datastore', { basis: 'INFERENCE' }),
    N('format', 'function', { role: 'util' }), N('job', 'method', { role: 'service' }), N('mail', 'external', { basis: 'INFERENCE' })],
  edges: [E('entry', 'auth', 'MIDDLEWARE', { timing: 'sync' }), E('entry', 'handler', 'ROUTE_HANDLER', { timing: 'sync' }), E('handler', 'uc'), E('uc', 'repo', 'METHOD_CALL', { basis: 'INFERENCE' }),
    E('repo', 'User', 'DATABASE_READ'), E('User', 'store', 'DATABASE_ACCESS', { timing: 'sync' }), E('uc', 'format', 'FUNCTION_CALL', { timing: 'sync' }),
    E('uc', 'job', 'METHOD_CALL', { timing: 'fire-and-forget' }), E('job', 'mail', 'EXTERNAL_API')],
};
const ids = (v) => v.nodes.map((n) => n.id).sort();

test('Feature Flow: middleware and helpers hidden on request; nothing is ever added', () => {
  const all = visibleFlow(flow, { middleware: true, helpers: true });
  assert.equal(all.nodes.length, flow.nodes.length);
  assert.equal(all.edges.length, flow.edges.length);
  assert.ok(isHelper(flow.nodes.find((n) => n.id === 'format'), flow), 'a util leaf');
  assert.ok(!isHelper(flow.nodes.find((n) => n.id === 'repo'), flow), 'a repository is never a helper');
  assert.ok(!isHelper(flow.nodes.find((n) => n.id === 'job'), flow), 'a function calling further is not a helper');
  const lean = visibleFlow(flow, { middleware: false, helpers: false });
  assert.deepEqual(ids(lean), ['User', 'entry', 'handler', 'job', 'mail', 'repo', 'store', 'uc']);
  assert.equal(lean.hidden, 2);
  assert.ok(lean.edges.every((e) => flow.edges.includes(e)), 'every line drawn is one of the server\'s');
  assert.ok(!lean.edges.some((e) => e.target === 'auth' || e.target === 'format'));
});

test('Feature Flow: a fold hides what is reached only through a box (and says how many); focus keeps one path', () => {
  const folded = visibleFlow(flow, { middleware: true, helpers: true, collapsed: new Set(['uc']) });
  assert.deepEqual(ids(folded), ['auth', 'entry', 'handler', 'uc']);
  assert.equal(folded.folded.get('uc'), 6, 'repo, User, store, format, job, mail');
  assert.ok(!folded.edges.some((e) => e.source === 'uc'));
  assert.ok(foldable(flow, 'uc') && !foldable(flow, 'mail'));
  const focused = visibleFlow(flow, { middleware: true, helpers: true, focus: 'job' });
  assert.deepEqual(ids(focused), ['entry', 'handler', 'job', 'mail', 'uc'], 'from the endpoint to the box, and what it reaches');
  const both = visibleFlow(flow, { middleware: true, helpers: true, focus: 'repo', collapsed: new Set(['repo']) });
  assert.deepEqual(ids(both), ['entry', 'handler', 'repo', 'uc']);
  // A box shared by two branches stays while one of its callers is visible.
  const shared = { nodes: [...flow.nodes, N('log', 'function')], edges: [...flow.edges, E('handler', 'log'), E('job', 'log')] };
  assert.ok(ids(visibleFlow(shared, { middleware: true, helpers: true, collapsed: new Set(['uc']) })).includes('log'));
  assert.ok(isAsyncBoundary(flow.edges.find((e) => e.target === 'job')) && !isAsyncBoundary(flow.edges.find((e) => e.target === 'uc')));
});

test('Feature Flow: laid out as a C4 drawing, callers above what they call; lines only between boxes drawn', () => {
  const v = visibleFlow(flow, { middleware: true, helpers: true });
  const kinds = { endpoint: 'api', model: 'datastore', datastore: 'datastore', external: 'external' };
  const layout = layoutSteps(v.nodes.map((n) => ({ id: n.id, kind: kinds[n.kind] ?? 'component', title: n.name, kindLine: `[${n.kind}]`, body: 'src/x.ts:1' })),
    [...v.edges.map((e) => ({ id: e.id, source: e.source, target: e.target, text: e.kind })), { id: 'ghost', source: 'uc', target: 'nowhere', text: '' }]);
  assert.equal(layout.nodes.length, 10);
  assert.equal(layout.edges.length, 9, 'a line to a box not drawn is dropped');
  const y = (id) => layout.nodes.find((n) => n.id === id).y;
  assert.ok(y('entry') < y('handler') && y('handler') < y('uc') && y('uc') < y('repo') && y('repo') < y('User'), 'top-down by calls');
  assert.equal(layout.boundary, null);
  const horizontal = reflow(layout, true, true);
  const x = id => horizontal.nodes.find(n => n.id === id).x;
  assert.ok(x('entry') < x('handler') && x('handler') < x('uc') && x('uc') < x('repo') && x('repo') < x('User'));
  assert.equal(horizontal.boundary, null);
  assert.deepEqual(horizontal.edges.map(e => e.id).sort(), layout.edges.map(e => e.id).sort());
  for (const n of layout.nodes) assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.width <= layout.width && n.y + n.height <= layout.height);
});

test('Feature Flow: an async line carries a drawn icon, not an emoji, and its label pill makes room for it', () => {
  const items = ['a', 'b', 'c'].map(id => ({ id, kind: 'component', title: id, kindLine: '[component]' }));
  const layout = layoutSteps(items, [
    { id: 'sync', source: 'a', target: 'b', text: 'Call' },
    { id: 'async', source: 'b', target: 'c', text: 'Call', icon: 'async' },
  ]);
  const edge = id => layout.edges.find(e => e.id === id);
  assert.equal(edge('async').icon, 'async');
  assert.equal(edge('sync').icon, undefined);
  assert.equal(edge('async').text, 'Call', 'the label text stays plain');
  assert.equal(labelBox(edge('async').label, 'Call', labelLead(edge('async'))).width - labelBox(edge('sync').label, 'Call', labelLead(edge('sync'))).width, ICON_ROOM);
  // The icon survives a re-route (direction, density).
  assert.equal(reflow(layout, true, true).edges.find(e => e.id === 'async').icon, 'async');
});

test('Feature Flow: the server\'s notes and limitations said in Vietnamese; unknown ones kept as written', () => {
  assert.equal(flowNoteText('middleware from the package express-rate-limit; not followed', 'vi'), 'middleware của gói express-rate-limit; không đi tiếp vào trong');
  assert.equal(flowNoteText('3 candidates; none chosen', 'vi'), '3 ứng viên; không chọn ứng viên nào');
  assert.equal(flowNoteText("a function passed in (parameter or field); 1 bound value(s) outside the project's code: 2 candidates; none chosen", 'vi'),
    'hàm được truyền vào (tham số hoặc thuộc tính); 1 giá trị gán nằm ngoài mã của dự án: 2 ứng viên; không chọn ứng viên nào');
  assert.equal(flowNoteText("Mongoose model; the database it is stored in is not determined (2 candidate stores)", 'vi'), 'model Mongoose; chưa xác định được nó lưu ở cơ sở dữ liệu nào (2 kho ứng viên)');
  assert.equal(flowNoteText('something new', 'vi'), 'something new');
  assert.equal(flowNoteText('3 candidates; none chosen', 'en'), '3 candidates; none chosen');
  assert.deepEqual(limitationParts('truncated (depth 10 reached: some calls were not followed)'), { code: 'truncated', detail: 'depth 10 reached: some calls were not followed' });
  assert.deepEqual(limitationParts('handler-in-package (passport)'), { code: 'handler-in-package', detail: 'passport' });
  assert.deepEqual(limitationParts('handler-not-resolved'), { code: 'handler-not-resolved' });
});

test('Feature Flow: the API source asks the container\'s endpoints and one flow, at the snapshot', async () => {
  const sent = [];
  const source = createApiC4Source(async (path, init) => {
    sent.push([init.method ?? 'GET', path]);
    if (path.includes('/entrypoints')) return { success: true, data: { status: 'ready', data: { snapshotId: 's1', fullHash: 'f'.repeat(40), entries } } };
    if (path.includes('/flows/')) return { success: true, data: { status: 'unavailable', reason: 'too-much-code' } };
    return { success: true, data: { nonsense: true } };
  }, { pollMs: 1 });
  assert.equal((await source.getEntrypoints('p 1', 'api-be', 's1')).data.entries.length, 3);
  assert.equal(sent.at(-1)[1], '/projects/p%201/architecture/containers/api-be/entrypoints?snapshotId=s1');
  assert.deepEqual(await source.getFlow('p1', 'api-be', 'post-0123456789abcded'), { status: 'unavailable', reason: 'too-much-code' });
  assert.equal(sent.at(-1)[1], '/projects/p1/architecture/containers/api-be/flows/post-0123456789abcded');
  assert.ok(sent.every(([method]) => method === 'GET'), 'reading a flow never changes anything');
});

test('Feature Flow review fixes: notes on emitters and registrations are shown in Vietnamese', () => {
  assert.equal(flowNoteText('2 listener(s) registered under this name on an emitter not shown to be the one emitting; none followed', 'vi'),
    '2 hàm nghe đăng ký cùng tên sự kiện trên một emitter chưa chứng minh được là emitter đang phát; không đi tiếp hàm nào');
  assert.equal(flowNoteText('an event is emitted; it is joined to the listeners registered on the same emitter under the same name', 'vi'),
    'phát một sự kiện; chỉ nối tới các hàm nghe đăng ký cùng tên sự kiện trên cùng emitter');
  assert.equal(flowNoteText("several route registrations on this line match the route's method and path; none is chosen", 'vi'),
    'nhiều lời gọi đăng ký route trên dòng này khớp method và path của route; không chọn lời gọi nào');
  assert.deepEqual(limitationParts("route-registration-ambiguous (several registrations on the route's line; none chosen)").code, 'route-registration-ambiguous');
});
