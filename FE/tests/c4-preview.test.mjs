// C4 UI prototype (PO decision, C4 phase 1): C2 containers, C3 components and a component's files, read through one
// data-source interface. The demo source is ArchTime's own repository, labelled DEMO, offered only in development or an
// approved preview; real workspaces get the API source (the server's static analysis), which never falls back to the demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { c4DemoEnabled, c4SourceFor, createApiC4Source, C4_DEMO_ID } from '../src/features/c4/source.ts';
import { overviewIds, focusFiles, defaultFileFocus } from '../src/features/c4/layout.ts';
import { folderBasisText, limitationText, localizeContainerView, localizeEvidence } from '../src/features/c4/localize.ts';
import { demoC4Source } from '../src/features/c4/demo/archtime.ts';
import { evidenceSearch, pageEvidence } from '../src/features/c4/evidencePage.ts';
import { boundaryTitleBox, labelBox, layoutComponents, layoutContainers, layoutFiles, wrap } from '../src/features/c4/layout.ts';

const words = { person: 'Person', 'web-app': 'Container', api: 'Container', worker: 'Container', datastore: 'Container: Data store', external: 'External system', component: 'Component', file: 'File' };
const data = r => { assert.ok(['ready', 'demo', 'degraded'].includes(r.status), `expected data, got ${r.status}`); return r.data; };
const overlap = (a, b, gap = 0) => a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
// The longest subtitle each level shows (C4Explorer messages), so labels are checked against the real title width.
const SUB = { c2: '[Software system] Containers: the applications and data stores it is made of', c3: '[Container] Các thành phần bên trong', files: '[Thành phần] Các tệp và import qua lại với thành phần khác' };
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

/** The whole evidence list of a demo relationship (the source gives 200 items when no limit is asked for). */
const ALL = { limit: 2000 };

test('the demo is offered only on the development server or in a preview built with VITE_C4_DEMO=true', async () => {
  assert.equal(c4DemoEnabled({ DEV: true }), true);
  assert.equal(c4DemoEnabled({ VITE_C4_DEMO: 'true' }), true);
  assert.equal(c4DemoEnabled({ DEV: false }), false);
  assert.equal(c4DemoEnabled({ DEV: false, VITE_C4_DEMO: 'false' }), false);
  assert.equal(c4DemoEnabled({}), false);
  assert.equal((await c4SourceFor({ sampleId: C4_DEMO_ID }, { DEV: true })).kind, 'demo');
  assert.equal((await c4SourceFor({ sampleId: C4_DEMO_ID }, { DEV: false })).kind, 'api', 'a production build without the flag never serves the demo');
  assert.equal((await c4SourceFor({ sampleId: 'shophub' }, { DEV: true })).kind, 'api');
  assert.equal((await c4SourceFor({}, { DEV: true })).kind, 'api', 'a real workspace never reads the demo');
});

test('the API source returns the server\'s answer, follows an analysis in progress, and never answers with demo data', async () => {
  const sent = [];
  let analyzing = 2;
  const view = { system: { name: 'Shop' }, elements: [], relationships: [], limitations: [], provenance: { source: 'analysis', analysisVersion: 'c4-static-v1', snapshot: { hash: 'abc1234' }, generatedAt: 'x', notes: [] } };
  const request = async (path, init) => {
    sent.push([init.method ?? 'GET', path]);
    if (path.includes('/containers?') || path.endsWith('/containers')) return { success: true, data: analyzing-- > 0 ? { status: 'analyzing' } : { status: 'ready', data: view } };
    if (path.includes('/evidence')) return { success: true, data: { status: 'unavailable', reason: 'not-analyzed' } };
    if (path.includes('/components')) return { success: true, data: { status: 'ready', data: path.includes('/files') ? { files: [] } : { components: [] } } };
    return { success: true, data: { nonsense: true } };
  };
  const source = createApiC4Source(request, { pollMs: 1 });
  assert.equal(source.kind, 'api');
  assert.deepEqual(await source.getContainers('p 1', 's1'), { status: 'ready', data: view });
  assert.deepEqual(sent.map(([, p]) => p), Array(3).fill('/projects/p%201/architecture/containers?snapshotId=s1'), 'asked again while the server was analysing');
  assert.deepEqual(await source.getRelationshipEvidence('p1', 'rel-a:b', 's1'), { status: 'unavailable', reason: 'not-analyzed' });
  assert.equal(sent.at(-1)[1], '/projects/p1/architecture/relationships/rel-a%3Ab/evidence?snapshotId=s1');
  // C4-BE-08A: the page, the status filter and the search go to the server.
  await source.getRelationshipEvidence('p1', 'rel-a', undefined, undefined, { offset: 100, limit: 100, status: ['specific', 'order'], q: ' users ' });
  assert.equal(sent.at(-1)[1], '/projects/p1/architecture/relationships/rel-a/evidence?offset=100&limit=100&status=specific%2Corder&q=users');
  assert.deepEqual(await source.getComponents('p1', 'api-be', 's1'), { status: 'ready', data: { components: [] } });
  assert.equal(sent.at(-1)[1], '/projects/p1/architecture/containers/api-be/components?snapshotId=s1');
  assert.deepEqual(await source.getComponentFiles('p1', 'api-be', 'c1', 's1'), { status: 'ready', data: { files: [] } });
  assert.equal(sent.at(-1)[1], '/projects/p1/architecture/containers/api-be/components/c1/files?snapshotId=s1');
  const odd = createApiC4Source(async () => ({ success: true, data: { nonsense: true } }));
  assert.equal((await odd.getContainers('p1')).status, 'error', 'an answer it cannot read is an error, not a drawing');
  const failing = createApiC4Source(async () => { throw new Error('Không tìm thấy workspace'); });
  assert.deepEqual(await failing.getContainers('p1'), { status: 'error', message: 'Không tìm thấy workspace' });
});

test('the API source stops asking as soon as the page no longer needs the answer', async () => {
  let calls = 0;
  const source = createApiC4Source(async () => { calls++; return { data: { status: 'analyzing' } }; }, { pollMs: 20, polls: 100 });
  const controller = new AbortController();
  const pending = source.getContainers('p1', undefined, controller.signal);
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(pending);
  const seen = calls;
  await new Promise(r => setTimeout(r, 60));
  assert.equal(calls, seen, 'no request after the abort');
  assert.ok(seen <= 3);
});

test('analysing again posts to the server and follows a long run', async () => {
  const sent = [];
  const source = createApiC4Source(async (path, init) => {
    sent.push([init.method ?? 'GET', path, init.body]);
    return init.method === 'POST' ? { data: { status: 'analyzing' } } : { data: { status: 'empty', reason: 'no-manifest' } };
  }, { pollMs: 1 });
  assert.deepEqual(await source.analyze('p1', 's1'), { status: 'empty', reason: 'no-manifest' });
  assert.deepEqual(sent.map(([m, p, b]) => [m, p, b]), [['POST', '/projects/p1/architecture/containers/analyze', '{"snapshotId":"s1"}'], ['GET', '/projects/p1/architecture/containers?snapshotId=s1', undefined]]);
});

test('the server\'s codes are said in the reader\'s language; a demo view is left as written', () => {
  const view = {
    system: { name: 'Shop' },
    elements: [
      { id: 'api-apps-auth', name: 'Backend API (auth)', key: 'api', qualifier: 'auth', kind: 'api', technology: [], outside: false, basis: 'INFERENCE', evidence: [], assumptions: ['deployed-separately'] },
      { id: 'store-sql', name: 'SQL database', key: 'store:sql', kind: 'datastore', technology: [], outside: false, basis: 'INFERENCE', evidence: [] },
    ],
    relationships: [{ id: 'r', source: 'a', target: 'b', label: 'HTTP / JSON', type: 'http-request', detection: 'static-http-matching', basis: 'INFERENCE', metrics: [], evidenceCount: 0 }],
    limitations: ['api-be: routes-without-known-prefix (1 route declarations under no mount the analysis could follow)', 'no-manifest', 'something new'],
    provenance: { source: 'analysis', analysisVersion: 'v', snapshot: { hash: 'h' }, generatedAt: 'g', notes: ['static-analysis', 'other-note'] },
  };
  const vi = localizeContainerView(view, 'vi');
  assert.deepEqual(vi.elements.map(e => e.name), ['auth', 'Cơ sở dữ liệu SQL'], 'one of several APIs is named by its own folder');
  assert.match(vi.elements[0].description, /^Backend API\. Ứng dụng phía server/);
  assert.match(vi.elements[0].assumptions[0], /triển khai/);
  assert.equal(vi.relationships[0].type, 'Yêu cầu HTTP');
  assert.match(vi.limitations[0], /^api-be: Một số route .*\(1 khai báo\)$/);
  assert.match(vi.limitations[1], /package\.json/);
  assert.equal(vi.limitations[2], 'something new', 'an unknown code is shown as sent');
  assert.deepEqual(vi.provenance.notes, ['Suy ra bằng phân tích tĩnh mã nguồn tại commit của snapshot.', 'other-note']);
  assert.equal(localizeContainerView(view, 'en').elements[0].name, 'auth');
  assert.equal(localizeContainerView(view, 'en').elements[1].name, 'SQL database');
  assert.equal(limitationText('evidence-truncated (only the first 1000 items)', 'en'), 'Evidence lists were shortened to keep the stored result small (only the first 1000 items)');
  const demo = { ...view, provenance: { ...view.provenance, source: 'demo' } };
  assert.equal(localizeContainerView(demo, 'vi'), demo);
  const [ev] = localizeEvidence([{ id: 'r:1', kind: 'http-call', source: { file: 'a.ts', note: 'via apiRequest' }, status: 'order', detection: 'Static analysis (TypeScript compiler API): client call matched to a declared server route (rule: order; a static route registered later is shadowed)', snapshot: 'h', analysisVersion: 'v' }], 'vi');
  assert.match(ev.detection, /^Phân tích tĩnh .*\(luật: order; một route tĩnh khai báo sau bị che khuất\)$/);
  assert.equal(ev.source.note, 'qua apiRequest');
  // c4-static-v2: truncation per relationship, server ports, unreached shared code, shared-library evidence.
  assert.equal(limitationText('rel-web-app-fe-api-be: evidence-truncated (500 of 2400 items kept)', 'vi'), 'rel-web-app-fe-api-be: Danh sách bằng chứng được rút gọn để kết quả lưu trữ không quá lớn (500 of 2400 items kept)');
  assert.match(limitationText('ports-from-code-defaults (a port is the value written in the listen call)', 'vi'), /^Cổng của server là giá trị viết trong mã/);
  assert.match(limitationText('http-calls-in-unreached-code (9 calls in 1 files)', 'vi'), /web worker hoặc qua IPC.*\(9 calls in 1 files\)$/);
  const [link, call] = localizeEvidence([
    { id: 'r:1', kind: 'import', source: { file: 'apps/gw/main.ts', line: 2 }, status: 'observed', detection: 'Imports the shared module that uses it (only the names it imports are followed)', snapshot: 'h', analysisVersion: 'v' },
    { id: 'r:2', kind: 'driver', source: { file: 'libs/redis.ts', line: 1, note: 'shared code' }, status: 'observed', detection: 'Creates or calls a Redis client client', snapshot: 'h', analysisVersion: 'v' },
  ], 'vi');
  assert.match(link.detection, /^Import module dùng chung/);
  assert.equal(call.source.note, 'mã dùng chung');
  const [weak] = localizeEvidence([{ id: 'c:1', kind: 'http-call', source: { file: 'a.ts' }, status: 'weak', candidates: ['GET /users/me'], targetFit: { fit: 'relative', agreement: 'none' }, detection: 'Static analysis (TypeScript compiler API): client call compared with the routes servers declare (rule: placeholder-on-literal)', snapshot: 'h', analysisVersion: 'v' }], 'vi');
  assert.equal(weak.detection, 'Phân tích tĩnh (TypeScript compiler API): lời gọi client được so với các route mà server khai báo (luật: placeholder-on-literal)');
});

test('demo C2: every relationship joins drawn elements, and the Web -> Backend counts add up as the inspector states them', async () => {
  const view = data(await demoC4Source.getContainers(C4_DEMO_ID));
  assert.equal(view.provenance.source, 'demo');
  assert.match(view.provenance.repository.commit, /^[0-9a-f]{40}$/);
  const ids = new Set(view.elements.map(e => e.id));
  assert.equal(ids.size, view.elements.length);
  for (const id of ['user', 'web', 'api', 'mongo', 'git', 'jira', 'llm', 'github', 'smtp', 'pay']) assert.ok(ids.has(id), id);
  for (const r of view.relationships) assert.ok(ids.has(r.source) && ids.has(r.target), r.id);
  // People cannot be read from code: drawn for the demo, and said so.
  assert.equal(view.elements.find(e => e.id === 'user').basis, 'DEMO');
  assert.equal(view.relationships.find(r => r.id === 'user-web').basis, 'DEMO');
  // Every element drawn from the code carries evidence; assumptions are listed, not hidden.
  for (const e of view.elements.filter(x => x.basis !== 'DEMO')) assert.ok(e.evidence.length > 0, e.id);
  assert.ok(view.elements.find(e => e.id === 'mongo').assumptions?.length, 'who owns the database is an assumption');

  const web = view.relationships.find(r => r.id === 'web-api');
  const metric = Object.fromEntries(web.metrics.map(x => [x.key, x.value]));
  assert.deepEqual(metric, { callSites: 216, uniqueMatches: 200, resolvedByRules: 10, ambiguous: 6, unmatched: 0 });
  assert.equal(metric.uniqueMatches + metric.resolvedByRules + metric.ambiguous + metric.unmatched, metric.callSites);
  assert.doesNotMatch(JSON.stringify(web), /accuracy"|precision"|recall"/i, 'match rates are never named accuracy');

  const evidence = data(await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, 'web-api', undefined, undefined, ALL));
  assert.equal(evidence.length, web.evidenceCount);
  const count = s => evidence.filter(e => s.includes(e.status)).length;
  assert.equal(count(['unique']), 200);
  assert.equal(count(['specific', 'order']), 10);
  assert.equal(count(['ambiguous']), 6);
  for (const e of evidence) {
    assert.ok(e.source.file && e.source.line > 0, e.id);
    assert.equal(e.snapshot, view.provenance.snapshot.hash);
    assert.ok(e.analysisVersion);
    if (e.status === 'ambiguous') assert.ok(e.candidates?.length >= 2, `${e.id} lists the routes that fit`);
    else assert.ok(e.target?.file && e.target.line > 0, `${e.id} names its route`);
  }
  assert.ok(evidence.some(e => e.method === 'POST' && e.endpoint === '/api/projects/:p/architecture' && e.target?.file.endsWith('project.routes.ts') && e.target.handler === 'projectController.generateArchitecture'));
});

test('demo C3 and files: components are DEMO, relationships and file imports join known boxes, and every count matches its evidence', async () => {
  const c2 = data(await demoC4Source.getContainers(C4_DEMO_ID));
  for (const r of c2.relationships) {
    const ev = await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, r.id, undefined, undefined, ALL);
    if (r.evidenceCount) assert.equal(data(ev).length, r.evidenceCount, r.id);
  }
  const view = data(await demoC4Source.getComponents(C4_DEMO_ID, 'api'));
  assert.equal(view.components.length, 7);
  for (const c of view.components) { assert.equal(c.basis, 'DEMO', `${c.id}: the grouping is hand-made`); assert.ok(c.members.length > 0); }
  const known = new Set([...view.components.map(c => c.id), ...view.neighbors.map(n => n.id)]);
  for (const r of view.relationships) {
    assert.ok(known.has(r.source) && known.has(r.target), r.id);
    if (r.evidenceCount) assert.equal(data(await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, r.id, undefined, undefined, ALL)).length, r.evidenceCount, r.id);
  }
  for (const f of view.focus) for (const id of f.componentIds) assert.ok(view.components.some(c => c.id === id), `${f.id}: ${id}`);
  // A member file belongs to one component only.
  const owners = view.components.flatMap(c => c.members.map(m => m.path));
  assert.equal(new Set(owners).size, owners.length);

  const files = data(await demoC4Source.getComponentFiles(C4_DEMO_ID, 'api', 'architecture-recovery'));
  const paths = new Set(files.files.map(f => f.path));
  for (const e of files.edges) { assert.ok(paths.has(e.from) && paths.has(e.to)); assert.ok(e.line > 0); }
  assert.ok(files.files.filter(f => f.member).length === view.components.find(c => c.id === 'architecture-recovery').members.length);

  // The demo has components only for the Backend API; anything else is unavailable, never invented.
  assert.equal((await demoC4Source.getComponents(C4_DEMO_ID, 'web')).status, 'unavailable');
  assert.equal((await demoC4Source.getComponentFiles(C4_DEMO_ID, 'api', 'nope')).status, 'unavailable');
});

test('the demo shows no configuration, environment file or secret: only code lines, with sensitive ones dropped', async () => {
  const c2 = data(await demoC4Source.getContainers(C4_DEMO_ID));
  const c3 = data(await demoC4Source.getComponents(C4_DEMO_ID, 'api'));
  const refs = [...c2.elements.flatMap(e => e.evidence)];
  for (const r of [...c2.relationships, ...c3.relationships]) {
    const ev = await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, r.id, undefined, undefined, ALL);
    if (ev.status === 'demo') for (const e of ev.data) refs.push(e.source, ...(e.target ? [e.target] : []));
  }
  assert.ok(refs.length > 216);
  for (const r of refs) {
    assert.doesNotMatch(r.file, /(^|\/)\.env|(^|\/)secrets?\.|\.(pem|key|p12)$|(^|\/)token\.json$/i, r.file);
    if (r.code) assert.doesNotMatch(r.code, /token|secret|password|passwd|authorization|bearer|api[_-]?key|credential|private[_-]?key/i, `${r.file}:${r.line}`);
  }
});

test('C2 layout: no boxes overlap, the system boundary holds its containers only, and labels sit off every box', async () => {
  const view = data(await demoC4Source.getContainers(C4_DEMO_ID));
  const layout = layoutContainers(view, words, SUB.c2);
  assert.deepEqual(layoutContainers(view, words, SUB.c2), layout, 'the same view always gives the same drawing');
  assert.equal(layout.nodes.length, view.elements.length);
  for (let i = 0; i < layout.nodes.length; i++) for (let j = i + 1; j < layout.nodes.length; j++) {
    assert.ok(!overlap(layout.nodes[i], layout.nodes[j], 8), `${layout.nodes[i].id} / ${layout.nodes[j].id}`);
  }
  for (const n of layout.nodes) {
    const el = view.elements.find(e => e.id === n.id);
    assert.equal(inside(n, layout.boundary), !el.outside, n.id);
    assert.ok(n.x >= 0 && n.y >= 0 && n.x + n.width <= layout.width && n.y + n.height <= layout.height, `${n.id} is within the drawing`);
  }
  labelsClear(layout);
  for (const e of layout.edges) assert.match(e.path, /^M[\d.]+,[\d.]+ C/);
});

/** No label pill covers a box or another label, and every label is inside the drawing (C4-UI-03). */
function labelsClear(layout) {
  const labels = layout.edges.filter(e => e.text).map(e => ({ id: e.id, box: labelBox(e.label, e.text) }));
  for (const l of labels) {
    for (const n of layout.nodes) assert.ok(!overlap(l.box, n), `label of ${l.id} over ${n.id}`);
    if (layout.boundary) assert.ok(!overlap(l.box, boundaryTitleBox(layout.boundary)), `label of ${l.id} over the boundary title`);
    assert.ok(l.box.x >= 0 && l.box.y >= 0 && l.box.x + l.box.width <= layout.width && l.box.y + l.box.height <= layout.height, `label of ${l.id} is within the drawing`);
  }
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) assert.ok(!overlap(labels[i].box, labels[j].box), `labels ${labels[i].id} / ${labels[j].id}`);
}

test('C3 and file layouts: no boxes overlap, components sit inside their container, callers above and context below', async () => {
  const view = data(await demoC4Source.getComponents(C4_DEMO_ID, 'api'));
  for (const [only, context] of [undefined, ...view.focus.map(f => f.componentIds)].flatMap(only => [[only, true], [only, false]])) {
    const layout = layoutComponents(view, words, SUB.c3, only, context);
    labelsClear(layout);
    if (!context) assert.ok(layout.nodes.every(n => n.kind === 'component'), 'without context only components are drawn');
    for (let i = 0; i < layout.nodes.length; i++) for (let j = i + 1; j < layout.nodes.length; j++) assert.ok(!overlap(layout.nodes[i], layout.nodes[j]), `${layout.nodes[i].id} / ${layout.nodes[j].id}`);
    const comps = layout.nodes.filter(n => n.kind === 'component');
    assert.equal(comps.length, only ? only.length : view.components.length);
    for (const c of comps) assert.ok(inside(c, layout.boundary), c.id);
    const web = layout.nodes.find(n => n.id === 'web');
    if (web) assert.ok(web.y + web.height <= Math.min(...comps.map(c => c.y)), 'the caller is above the components');
    for (const n of layout.nodes.filter(x => x.kind === 'external' || x.kind === 'datastore')) assert.ok(n.y >= Math.max(...comps.map(c => c.y + c.height)), `${n.id} is below`);
  }
  const files = data(await demoC4Source.getComponentFiles(C4_DEMO_ID, 'api', 'architecture-recovery'));
  const layout = layoutFiles(files, words, SUB.files, id => id);
  for (let i = 0; i < layout.nodes.length; i++) for (let j = i + 1; j < layout.nodes.length; j++) assert.ok(!overlap(layout.nodes[i], layout.nodes[j]));
  for (const n of layout.nodes) assert.equal(inside(n, layout.boundary), files.files.find(f => f.path === n.id).member, n.id);
});

test('box text wraps on spaces and ends a cut line with an ellipsis', () => {
  assert.deepEqual(wrap('one two three', 20, 2), ['one two three']);
  assert.deepEqual(wrap('alpha beta gamma delta', 11, 2), ['alpha beta', 'gamma delta']);
  const cut = wrap('alpha beta gamma delta epsilon', 11, 2);
  assert.equal(cut.length, 2);
  assert.match(cut[1], /…$/);
});

test('the C4 views only read, and stay outside the research path: requests go through the source, to the C4 endpoints only', () => {
  // The demo data quotes client code (its evidence), so it is checked by what it imports, not by its text.
  const demo = readFileSync(new URL('../src/features/c4/demo/archtime.ts', import.meta.url), 'utf8');
  const imports = [...demo.matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]);
  assert.deepEqual(imports, ['../../../i18n/index.ts', '../evidencePage.ts', '../source.ts', '../types.ts']);
  assert.match(demo, /^import type \{ ArchitectureC4DataSource \}/m);
  const dirs = ['src/features/c4', 'src/components/c4'];
  for (const dir of dirs) for (const name of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
    if (!/\.tsx?$/.test(name)) continue;
    const text = readFileSync(new URL(`../${dir}/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /from ['"][^'"]*(?:features\/architecture\/api|BE\/src)/, `${dir}/${name} imports no server or architecture API`);
    if (`${dir}/${name}` === 'src/features/c4/source.ts') continue;
    assert.doesNotMatch(text, /\bfetch\(|apiRequest|XMLHttpRequest|method:\s*['"](POST|PUT|PATCH|DELETE)/, `${dir}/${name} makes no request of its own`);
  }
  // The source asks only the C4 endpoints; POSTs are limited to an explicit Mentor question and a requested reanalysis.
  const source = readFileSync(new URL('../src/features/c4/source.ts', import.meta.url), 'utf8');
  const paths = [...source.matchAll(/`\$\{project\(projectId\)\}(\/[^`$?]*)/g)].map(m => m[1]);
  assert.deepEqual([...new Set(paths)].sort(), ['/containers', '/containers/', '/containers/analyze', '/mentor', '/relationships/', '/timeline']);
  assert.deepEqual([...source.matchAll(/method:\s*'(POST|PUT|PATCH|DELETE)'/g)].map(m => m[1]), ['POST','POST']);
  assert.deepEqual([...source.matchAll(/\x60\$\{project\(projectId\)\}(\/[^\x60]*?)\x60, \{\s*method: 'POST'/g)].map(m=>m[1]).sort(), ['/containers/analyze','/mentor']);
  // The workspace loads the demo only through the source, never by importing the fixture.
  const page = readFileSync(new URL('../src/pages/developer-analyst/ArchitectureWorkspace.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /c4\/demo/);
  assert.match(page, /c4SourceFor\(/);
});

test('C4-BE-08A: the demo pages its evidence as the server does: filter and search reach past the first page; counts cover all', async () => {
  const all = data(await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, 'web-api', undefined, undefined, ALL));
  const first = await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, 'web-api');
  assert.equal(first.data.length, Math.min(200, all.length));
  assert.deepEqual([first.page.stored, first.page.matched], [all.length, all.length]);
  assert.equal(Object.values(first.page.counts).reduce((a, b) => a + b, 0), all.length);
  const last = all.at(-1);
  const found = pageEvidence(all, { q: last.endpoint.toUpperCase() });
  assert.ok(found.data.some((e) => e.id === last.id), 'an item past the first page is found, case ignored');
  const ambiguous = pageEvidence(all, { status: ['ambiguous'], limit: 1 });
  assert.equal(ambiguous.page.matched, all.filter((e) => e.status === 'ambiguous').length);
  assert.ok(ambiguous.data.every((e) => e.status === 'ambiguous'));
  assert.equal(evidenceSearch({}), '');
  assert.equal(evidenceSearch({ offset: 0, limit: 50, q: '  ' }), 'limit=50');
});

test('C3 translates static grouping limits and keeps only direct imports in file focus', () => {
  assert.match(limitationText("mapping-proposed (computed now)", 'vi'), /bộ nhớ/);
  assert.match(limitationText("incoming-http-by-route-file (server)", 'vi'), /khai báo route/);
  assert.match(localizeEvidence([{ source: {}, detection: 'Static import between member files' }], 'vi')[0].detection, /Import tĩnh/);
  const files = ['a','b','c','d','e'].map(path => ({ path, member: path !== 'd' }));
  const edges = [{from:'a',to:'b'}, {from:'b',to:'d'}, {from:'d',to:'c'}];
  const view = { files, edges };
  assert.deepEqual(focusFiles(view, 'b').edges, edges.slice(0,2));
  assert.deepEqual(focusFiles(view, 'b').files.map(f => f.path), ['a','b','d']);
  assert.deepEqual(focusFiles(view, 'e').files, [files[4]]);
  assert.equal(focusFiles(view, 'd'), view);
  // Its own files only: the imports leaving the component are left out of the drawing.
  assert.deepEqual(focusFiles(view, '@members').files.map(f => f.path), ['a','b','c','e']);
  assert.deepEqual(focusFiles(view, '@members').edges, [edges[0]]);
  assert.equal(defaultFileFocus(view), '');
  const many = { files: Array.from({ length: 41 }, (_, i) => ({ path: `f${i}`, member: i < 30 })) };
  assert.equal(defaultFileFocus(many), '@members');
  assert.equal(defaultFileFocus({ files: many.files.map(f => ({ ...f, member: true })) }), '');
});

test('Large proposed C3 diagrams start with the six largest groups and retain the full mapping', () => {
  const components = Array.from({ length: 18 }, (_, i) => ({ id: String(i), members: Array(i + 1) }));
  const view = { components, mapping: { source: 'proposed' }, focus: [] };
  assert.deepEqual(overviewIds(view), ['17','16','15','14','13','12']);
  assert.equal(view.components[0].id, '0');
  assert.equal(view.components.length, 18);
  assert.equal(overviewIds({ ...view, mapping: { source: 'saved' } }), undefined);
  assert.equal(overviewIds({ ...view, components: components.slice(0, 15) }), undefined);
});

test('A component name inferred from its folder says so in the language shown', () => {
  assert.equal(folderBasisText('4 files in src/orders. Most depended on: a.ts, b.ts. No folder naming convention identifies a role.', 'vi'),
    '4 tệp trong src/orders. Được phụ thuộc nhiều nhất: a.ts, b.ts. Không có quy ước tên thư mục nào cho biết vai trò.');
  assert.equal(folderBasisText('2 files in several folders. Most depended on: a.ts.', 'en'), '2 files in several folders. Most depended on: a.ts.');
});

test('adaptive layout keeps boundary membership, evidence IDs and labels across sizes and orientations', async () => {
  const { layoutPicker, fitDrawing, centerCard } = await import('../src/features/c4/viewport.ts');
  const c2 = layoutContainers(data(await demoC4Source.getContainers(C4_DEMO_ID)), words, SUB.c2);
  const c3 = layoutComponents(data(await demoC4Source.getComponents(C4_DEMO_ID, 'api')), words, SUB.c3);
  const files = layoutFiles(data(await demoC4Source.getComponentFiles(C4_DEMO_ID, 'api', 'architecture-recovery')), words, SUB.files, id => id);
  const size = { w: 900, h: 450 };
  for (const base of [c2, c3, files]) {
    const pick = layoutPicker(base, base === c2);
    for (const direction of ['auto', 'vertical', 'horizontal']) for (const density of ['auto', 'full', 'compact']) {
      const { layout } = pick(size, direction, density);
      assert.deepEqual(layout.edges.map(e => [e.id, e.source, e.target]).sort(), base.edges.map(e => [e.id, e.source, e.target]).sort());
      assert.deepEqual(layout.nodes.map(n => n.id).sort(), base.nodes.map(n => n.id).sort());
      for (const n of layout.nodes) {
        assert.equal(n.inside ? inside(n, layout.boundary) : !overlap(n, layout.boundary), true, n.id);
        assert.ok(!overlap(n, boundaryTitleBox(layout.boundary)), n.id);
      }
      labelsClear(layout);
      const view = fitDrawing(layout, size);
      assert.ok(view.x >= 11.99 && view.y >= 11.99);
      const n = layout.nodes.at(-1);
      const centered = centerCard(n, size);
      assert.ok(Math.abs(centered.x + n.x + n.width / 2 - size.w / 2) < 0.01);
    }
    if (base === c3) assert.ok(fitDrawing(pick(size, 'auto', 'auto').layout, size).k > fitDrawing(base, size).k);
  }
  assert.ok(fitDrawing({ width: 10000, height: 4000 }, size).k < 0.1);
});

test('a timeline step drawn ahead is not laid out again, in the orientation the sequence keeps', async () => {
  const { layoutPicker, keepSequence, prepareSequence } = await import('../src/features/c4/viewport.ts');
  const c3 = layoutComponents(data(await demoC4Source.getComponents(C4_DEMO_ID, 'api')), words, SUB.c3);
  const size = { w: 900, h: 450 };
  // The orientation reported is the one drawn, so a sequence can keep it.
  const across = layoutPicker(c3, false)(size, 'horizontal', 'full');
  assert.equal(across.horizontal, true);
  assert.equal(layoutPicker(c3, false)(size, 'vertical', 'full').horizontal, false);
  // Prepared ahead, the next picker of the same drawing gets the very same layout back (no second reflow).
  keepSequence({ horizontal: true, compact: true });
  const next = layoutComponents(data(await demoC4Source.getComponents(C4_DEMO_ID, 'api')), words, SUB.c3);
  prepareSequence(next, false);
  const first = layoutPicker(next, false)(size, 'horizontal', 'compact').layout;
  assert.equal(layoutPicker(next, false)(size, 'horizontal', 'compact').layout, first);
  assert.notEqual(first, next);
});

test('an empty C4 view tells a reader who can fix it, not to run a scan they cannot run', async () => {
  const { readerReason } = await import('../src/features/c4/unavailable.ts');
  assert.equal(readerReason('source-not-available', true), 'source-not-available');
  assert.equal(readerReason('no-snapshot', true), 'no-snapshot');
  assert.equal(readerReason('source-not-available', false), null);
  // Reasons with no maintainer remedy read the same for everyone.
  assert.equal(readerReason('no-manifest', true), null);
});
