// C4 UI prototype (PO decision, C4 phase 1): C2 containers, C3 components and a component's files, read through one
// data-source interface. The demo source is ArchTime's own repository, labelled DEMO, offered only in development or an
// approved preview; real workspaces get the API source, which says "unavailable" and never falls back to the demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { apiC4Source, c4DemoEnabled, c4SourceFor, C4_DEMO_ID } from '../src/features/c4/source.ts';
import { demoC4Source } from '../src/features/c4/demo/archtime.ts';
import { boundaryTitleBox, labelBox, layoutComponents, layoutContainers, layoutFiles, wrap } from '../src/features/c4/layout.ts';

const words = { person: 'Person', 'web-app': 'Container', api: 'Container', worker: 'Container', datastore: 'Container: Data store', external: 'External system', component: 'Component', file: 'File' };
const data = r => { assert.ok(['ready', 'demo', 'degraded'].includes(r.status), `expected data, got ${r.status}`); return r.data; };
const overlap = (a, b, gap = 0) => a.x < b.x + b.width + gap && b.x < a.x + a.width + gap && a.y < b.y + b.height + gap && b.y < a.y + a.height + gap;
// The longest subtitle each level shows (C4Explorer messages), so labels are checked against the real title width.
const SUB = { c2: '[Software system] Containers: the applications and data stores it is made of', c3: '[Container] Các thành phần bên trong', files: '[Thành phần] Các tệp và import qua lại với thành phần khác' };
const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;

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

test('the API source says the analysis is not built, asks nothing over the network, and never answers with demo data', async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('no network in this test'); };
  try {
    for (const result of [await apiC4Source.getContainers('p1'), await apiC4Source.getComponents('p1', 'api'), await apiC4Source.getComponentFiles('p1', 'api', 'x'), await apiC4Source.getRelationshipEvidence('p1', 'web-api')]) {
      assert.deepEqual(result, { status: 'unavailable', reason: 'not-built' });
    }
  } finally { globalThis.fetch = realFetch; }
  assert.equal(calls, 0);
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

  const evidence = data(await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, 'web-api'));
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
    const ev = await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, r.id);
    if (r.evidenceCount) assert.equal(data(ev).length, r.evidenceCount, r.id);
  }
  const view = data(await demoC4Source.getComponents(C4_DEMO_ID, 'api'));
  assert.equal(view.components.length, 7);
  for (const c of view.components) { assert.equal(c.basis, 'DEMO', `${c.id}: the grouping is hand-made`); assert.ok(c.members.length > 0); }
  const known = new Set([...view.components.map(c => c.id), ...view.neighbors.map(n => n.id)]);
  for (const r of view.relationships) {
    assert.ok(known.has(r.source) && known.has(r.target), r.id);
    if (r.evidenceCount) assert.equal(data(await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, r.id)).length, r.evidenceCount, r.id);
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
    const ev = await demoC4Source.getRelationshipEvidence(C4_DEMO_ID, r.id);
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

test('the C4 prototype is read-only and outside the research path: no network call, no write, no mining or architecture service', () => {
  // The demo data quotes client code (its evidence), so it is checked by what it imports, not by its text.
  const demo = readFileSync(new URL('../src/features/c4/demo/archtime.ts', import.meta.url), 'utf8');
  const imports = [...demo.matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]);
  assert.deepEqual(imports, ['../../../i18n/index.ts', '../source.ts', '../types.ts']);
  assert.match(demo, /^import type \{ ArchitectureC4DataSource \}/m);
  const dirs = ['src/features/c4', 'src/components/c4'];
  for (const dir of dirs) for (const name of readdirSync(new URL(`../${dir}/`, import.meta.url))) {
    if (!/\.tsx?$/.test(name)) continue;
    const text = readFileSync(new URL(`../${dir}/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /\bfetch\(|apiRequest|XMLHttpRequest|method:\s*['"](POST|PUT|PATCH|DELETE)/, `${dir}/${name} makes no request`);
    assert.doesNotMatch(text, /from ['"][^'"]*(?:features\/architecture\/api|BE\/src)/, `${dir}/${name} imports no server or architecture API`);
  }
  // The workspace loads the demo only through the source, never by importing the fixture.
  const page = readFileSync(new URL('../src/pages/developer-analyst/ArchitectureWorkspace.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /c4\/demo/);
  assert.match(page, /c4SourceFor\(/);
});
