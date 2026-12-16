import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { computeHighlight, NO_HIGHLIGHT } from '../src/features/architecture/highlight.ts';
import { ROUTE_MAX_HOPS } from '../src/features/architecture/queries.ts';
import { CLASS_NODE_LIMIT, detailScene } from '../src/features/architecture/navigation.ts';
import { componentScene } from '../src/features/architecture/scene.ts';
import { layoutGraph } from '../src/features/architecture/layout.ts';
import { THEMES } from '../src/features/architecture/theme.ts';
import { getFixture } from '../src/features/architecture/fixtures.ts';
const { default: Inspector } = await import('../src/components/architecture/Inspector.tsx');
const { default: DiagramSvg } = await import('../src/components/architecture/DiagramSvg.tsx');

// UX-20261216-02, wave A: what a dense map said that was not quite true, and what it lit up that it did not need to.

/** A chain n0 -> n1 -> ... -> n(len), plus an unconnected node. */
function chain(len) {
  const nodes = [...Array.from({ length: len + 1 }, (_, i) => ({ id: `n${i}` })), { id: 'alone' }];
  const edges = Array.from({ length: len }, (_, i) => ({ id: `n${i}->n${i + 1}`, source: `n${i}`, target: `n${i + 1}`, weight: 1 }));
  return { mode: 'components', nodes, edges };
}

test('"no dependency path" is said only when nothing connects the two; a chain longer than the search is called out (DENSE-11)', () => {
  const short = computeHighlight(chain(3), { route: ['n0', 'n3'] });
  assert.equal(short.primaryRoute.edges.length, 3);
  assert.equal(short.longerRoute, undefined);
  const long = computeHighlight(chain(ROUTE_MAX_HOPS + 2), { route: ['n0', `n${ROUTE_MAX_HOPS + 2}`] });
  assert.equal(long.primaryRoute, null, 'not drawn: longer than the search');
  assert.equal(long.longerRoute, true, 'but it exists, so the page must not say "no path"');
  assert.equal(computeHighlight(chain(3), { route: ['n0', 'alone'] }).longerRoute, false, 'nothing connects them');
  assert.equal(computeHighlight(chain(3), { route: ['n3', 'n0'] }).longerRoute, false, 'the arrows point the other way');
});

function bigView(n) {
  const classes = Array.from({ length: n }, (_, i) => ({ id: `k${i}`, name: `K${i}`, componentId: 'c', path: `src/app/${i % 2 ? 'web' : 'core'}/f${i}.ts` }));
  return {
    schemaVersion: 1, projectId: 'p', snapshotId: 's', title: '', generator: 'folder', unit: 'file',
    components: [{ id: 'c', name: 'app', role: 'service', label: 'FACT', description: '', memberIds: classes.map(c => c.id) }],
    edges: [], classes, classEdges: [],
  };
}

test('inside a component folded into folders the overview counts its files, not the boxes drawn (DENSE-09)', () => {
  const view = bigView(CLASS_NODE_LIMIT + 20);
  const scene = detailScene(view, 'c', null);
  assert.equal(scene.nodes.filter(n => n.kind === 'class').length, 0, 'only folders are drawn');
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Inspector, {
    view, scene, theme: THEMES.dark, highlight: NO_HIGHLIGHT, onSelectNode() {}, onSelectEdge() {}, onOpen() {},
  })));
  assert.match(html, new RegExp(`${CLASS_NODE_LIMIT + 20} files, folded into 2 folders`));
  assert.doesNotMatch(html, /\b0 files\b/);
  const small = detailScene(bigView(12), 'c', null);
  const plain = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Inspector, {
    view: bigView(12), scene: small, theme: THEMES.dark, highlight: NO_HIGHLIGHT, onSelectNode() {}, onSelectEdge() {}, onOpen() {},
  })));
  assert.match(plain, /12 files\. Dashed boxes/);
});

test('when many arrows are lit, only the selected one carries its number; a few lit arrows keep theirs (DENSE-04)', () => {
  const scene = componentScene(getFixture('shophub').view);
  const layout = layoutGraph(scene.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), scene.edges);
  const ids = scene.edges.map(e => e.id);
  const labels = (lit, selectedEdge) => (renderToStaticMarkup(createElement(DiagramSvg, {
    scene, layout, theme: THEMES.dark, title: 'Shop', selectedEdge,
    highlight: { nodes: new Set(scene.nodes.map(n => n.id)), edges: new Set(lit), primaryRoute: null, routes: [] },
  })).match(/<g transform="translate\([^"]*\)" pointer-events="none"><rect/g) ?? []).length;
  assert.equal(labels(ids.slice(0, 3)), 3, 'three lit arrows: each shows its number');
  assert.equal(labels(ids.slice(0, 20)), 0, 'twenty lit arrows: no number until one is picked');
  assert.equal(labels(ids.slice(0, 20), ids[0]), 1, 'the selected one shows its number');
});

// UX-20261216-02, wave B (Q-24, Q-25): a dense map fades its arrows; red is kept for the arrows suggested for review.
const { isDense, loopGroups, DENSE_EDGES } = await import('../src/features/architecture/density.ts');
const { deriveComponentEdges } = await import('../src/features/architecture/derive.ts');
const { default: Minimap } = await import('../src/components/architecture/Minimap.tsx');

const shopScene = () => {
  const scene = componentScene(getFixture('shophub').view);
  return { scene, layout: layoutGraph(scene.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), scene.edges) };
};
const RED = THEMES.dark.cycle;
const redArrows = html => (html.match(new RegExp(`<path d="[^"]*" fill="none" stroke="${RED}"`, 'g')) ?? []).length;

test('a map is dense with many arrows, or with several arrows a box on a small map (thresholds are an ASSUMPTION)', () => {
  assert.equal(isDense(30, DENSE_EDGES - 1), false);
  assert.equal(isDense(30, DENSE_EDGES), true);
  assert.equal(isDense(6, 20), true, '20 arrows over 6 boxes: more than 3 a box');
  assert.equal(isDense(7, 20), false, '20 arrows over 7 boxes: fewer than 3 a box');
  assert.equal(isDense(4, 12), false, 'a small map is never dense under 20 arrows');
  assert.equal(isDense(13, 35), false, 'the shophub sample stays as it is');
});

test('loop groups are numbered biggest first, ties by their first id, so a drawing always gets the same numbers', () => {
  const e = (s, t) => ({ id: `${s}->${t}`, source: s, target: t });
  const groups = loopGroups([e('x', 'y'), e('y', 'x'), e('b', 'c'), e('c', 'd'), e('d', 'b'), e('a', 'z'), e('z', 'a'), e('q', 'x')]);
  assert.deepEqual(groups, [{ n: 1, members: ['b', 'c', 'd'] }, { n: 2, members: ['a', 'z'] }, { n: 3, members: ['x', 'y'] }]);
  assert.deepEqual(loopGroups([e('a', 'b'), e('b', 'c')]), [], 'no loop, no group');
});

test('loop arrows are not red; the suggested ones are while a loop is shown, and upward arrows are dashed in a loop too (Q-24)', () => {
  const { scene, layout } = shopScene();
  assert.ok(layout.edges.some(e => e.inCycle), 'the sample has loops');
  const draw = props => renderToStaticMarkup(createElement(DiagramSvg, { scene, layout, theme: THEMES.dark, title: 'Shop', ...props }));
  assert.equal(redArrows(draw({})), 0, 'nothing is red while no loop issue is shown');
  const loopEdge = layout.edges.find(e => e.inCycle).id;
  assert.equal(redArrows(draw({ suggested: new Set([loopEdge]) })), 1, 'the arrow suggested for review is red');
  const reversed = layout.edges.filter(e => e.reversed);
  assert.ok(reversed.some(e => e.inCycle), 'a loop has an upward arrow');
  assert.equal((draw({}).match(/stroke-dasharray="6 4"/g) ?? []).length, reversed.length, 'every upward arrow is dashed, in a loop or not');
  const loops = { order: { label: 'L3 · 2 components', title: 'In dependency loop L3, with 2 boxes that depend on each other.' } };
  const labelled = draw({ loops });
  assert.match(labelled, /data-loop="L3 · 2 components"/);
  const card = scene.nodes.find(n => n.id === 'order');
  assert.ok(labelled.includes(`aria-label="${card.aria} ${loops.order.title}"`), 'the loop is read out with the card');
});

test('on a dense map the arrows sit far back until something is lit; a picture of it stays faded, less so (Q-25, Q-27)', () => {
  const { scene, layout } = shopScene();
  const opacities = props => (renderToStaticMarkup(createElement(DiagramSvg, { scene, layout, theme: THEMES.dark, title: 'Shop', ...props }))
    .match(/<path d="[^"]*" fill="none" stroke="[^"]*" stroke-width="[^"]*"(?: stroke-dasharray="[^"]*")? stroke-linejoin="round" marker-end="[^"]*" opacity="([^"]*)"/g) ?? [])
    .map(p => p.match(/opacity="([^"]*)"$/)[1]);
  const n = layout.edges.length;
  assert.deepEqual(opacities({}), Array(n).fill('0.4'));
  assert.deepEqual(opacities({ dense: true }), Array(n).fill('0.12'));
  assert.deepEqual(opacities({ interactive: false }), Array(n).fill('1'), 'a picture of a plain map is at full strength');
  assert.deepEqual(opacities({ dense: true, interactive: false }), Array(n).fill('0.3'), 'a picture of a faded map stays faded, less so');
  const lit = layout.edges[0].id;
  assert.equal(opacities({ dense: true, highlight: { nodes: new Set(scene.nodes.map(x => x.id)), edges: new Set([lit]), primaryRoute: null, routes: [] } }).filter(o => o === '1').length, 1, 'a lit arrow is at full strength');
});

test('the minimap of a dense map draws only the boxes and the part on screen (DENSE-10)', () => {
  const { scene, layout } = shopScene();
  const draw = edges => renderToStaticMarkup(createElement(Minimap, { scene, layout, theme: THEMES.dark, view: { x: 0, y: 0, width: 100, height: 100 }, onMove() {}, edges }));
  assert.equal((draw(true).match(/<path/g) ?? []).length, layout.edges.length);
  assert.equal((draw(false).match(/<path/g) ?? []).length, 0);
  assert.equal((draw(false).match(/<rect/g) ?? []).length, layout.nodes.length + 1, 'every box, and the part on screen');
});

test('the viewer says when it faded a dense map and offers "Show all clearly"; loop cards carry their group (Q-24, Q-25)', async () => {
  const { default: ArchitectureViewer } = await import('../src/components/architecture/ArchitectureViewer.tsx');
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: { innerWidth: 1700, localStorage: { getItem: () => null, setItem() {} } } });
  const shop = getFixture('shophub').view;
  const render = view => renderToStaticMarkup(createElement(ArchitectureViewer, { view, base: { view: 'shophub' }, hash: '', commit() {}, focusMode: false, onFocusMode() {} }));
  const plain = render(shop);
  assert.doesNotMatch(plain, /Dense map/);
  for (const n of [1, 2, 3]) assert.match(plain, new RegExp(`data-loop="L${n} · 2 components"`), 'each of the three loops of two is labelled');
  // Every component calling every other: 156 arrows over 13 boxes.
  const first = Object.fromEntries(shop.components.map(c => [c.id, c.memberIds[0]]));
  const owner = Object.fromEntries(shop.components.flatMap(c => c.memberIds.map(m => [m, c.id])));
  const classEdges = [...shop.classEdges];
  for (const a of shop.components) for (const b of shop.components) if (a.id !== b.id) classEdges.push({ source: first[a.id], target: first[b.id], kind: 'calls', path: 'x.java', line: 1 });
  const dense = render({ ...shop, classEdges, edges: deriveComponentEdges(owner, classEdges) });
  assert.match(dense, /role="status"[^>]*><span class="min-w-0">Dense map · connections faded\. Select or point at a box to see its arrows\.<\/span><button type="button" aria-pressed="false"[^>]*>Show all clearly<\/button>/);
  assert.match(dense, /data-loop="L1 · 13 components"/, 'one loop holds them all');
  assert.equal(redArrows(dense), 0, 'and none of its 156 arrows is red');
});

// UX-20261216-02, wave C (Q-26, Q-27, DENSE-08): a big component opens folded, the Folder view's depth can be chosen,
// and pictures keep what is on screen.
const { FOLD_FILES, FOLD_EDGES } = await import('../src/features/architecture/navigation.ts');
const { getArchitectureOverview } = await import('../src/features/architecture/api.ts');
const { mockGlobal } = await import('./mock-global.mjs');

/** A component of n files in two folders (or one), with `edges` dependencies between its files. */
function component(n, { edges = 0, folders = 2 } = {}) {
  const view = { ...bigView(n), title: 'App' };
  view.classes = view.classes.map((c, i) => ({ ...c, path: folders === 1 ? `src/app/f${i}.ts` : c.path }));
  // Distinct pairs: each file to the next one, then to the one after, and so on.
  view.classEdges = Array.from({ length: edges }, (_, i) => ({ source: `k${i % n}`, target: `k${(i % n + 1 + Math.floor(i / n)) % n}`, kind: 'imports', path: 'x.ts' }));
  return view;
}

test('a component opens folded from FOLD_FILES files or FOLD_EDGES arrows; "Show all files" draws them, up to the hard limit (Q-26)', () => {
  assert.equal(detailScene(component(FOLD_FILES), 'c', null).folded, false, 'up to 80 files: drawn as they are');
  const big = detailScene(component(FOLD_FILES + 1), 'c', null);
  assert.equal(big.folded, true);
  assert.equal(big.canUnfold, true);
  assert.equal(detailScene(component(FOLD_FILES + 1), 'c', null, { allFiles: true }).folded, false, 'every file on request');
  const tangled = component(60, { edges: FOLD_EDGES + 10 });
  assert.ok(classSceneEdges(tangled) >= FOLD_EDGES, 'the sample has enough arrows');
  assert.equal(detailScene(tangled, 'c', null).folded, true, 'few files, many arrows: folded too');
  assert.equal(detailScene(component(FOLD_FILES + 20, { folders: 1 }), 'c', null).folded, false, 'one folder only: folding would draw one box');
  const huge = detailScene(component(CLASS_NODE_LIMIT + 2), 'c', null, { allFiles: true });
  assert.equal(huge.folded, true, 'above the hard limit the files stay folded');
  assert.equal(huge.canUnfold, false);
});
function classSceneEdges(view) { return detailScene(view, 'c', null, { allFiles: true }).edges.length; }

test('the viewer offers "Show all files" in a big component, and the Folder view its depth with Auto (Q-26, DENSE-08)', async () => {
  const { default: ArchitectureViewer } = await import('../src/components/architecture/ArchitectureViewer.tsx');
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: { innerWidth: 1700, localStorage: { getItem: () => null, setItem() {} } } });
  const render = (view, props) => renderToStaticMarkup(createElement(ArchitectureViewer, { view, base: {}, hash: '', commit() {}, focusMode: false, onFocusMode() {}, ...props }));
  const inner = render(component(FOLD_FILES + 10), { hash: '#detail=c' });
  assert.match(inner, /90 files, grouped by folder\. Double-click a folder to open it\.<\/span><button type="button"[^>]*>Show all files<\/button>/);
  const folders = getFixture('shophub').view;
  const depth = (d, auto) => render({ ...folders, generator: 'folder' }, { folderDepth: { depth: d, auto, loading: false, onChange() {} } });
  const auto = depth(3, true);
  assert.match(auto, new RegExp(`Depth 3 \\(auto\\) · ${folders.components.length} folders`));
  assert.match(auto, /aria-label="Shallower: fewer, bigger folders"/);
  assert.doesNotMatch(auto, />Auto<\/span><\/button>/, 'already Auto');
  const chosen = depth(6, false);
  assert.match(chosen, /Depth 6 · /);
  assert.match(chosen, /<button[^>]*disabled=""[^>]*aria-label="Deeper: more, smaller folders"|<button[^>]*aria-label="Deeper: more, smaller folders"[^>]*disabled=""/, 'the deepest the server draws is 6');
  assert.match(chosen, />Auto<\/span><\/button>/, 'back to the server\'s own choice');
  assert.doesNotMatch(render(folders, {}), /Depth \d/, 'no depth on the components map');
});

test('the Folder view asks the server for a chosen depth, and for its own choice otherwise (DENSE-08)', async t => {
  const urls = [];
  const none = { getItem: () => null, setItem() {}, removeItem() {} };
  mockGlobal(t, 'sessionStorage', none);
  mockGlobal(t, 'localStorage', none);
  t.mock.method(globalThis, 'fetch', async url => { urls.push(url); return Response.json({ success: true, data: {} }); });
  await getArchitectureOverview('p1', 's1', undefined, 3).catch(() => {});
  await getArchitectureOverview('p1', 's1').catch(() => {});
  await getArchitectureOverview('p1').catch(() => {});
  assert.deepEqual(urls.map(u => u.slice(u.indexOf('/projects'))), [
    '/projects/p1/architecture/overview?snapshotId=s1&depth=3', '/projects/p1/architecture/overview?snapshotId=s1', '/projects/p1/architecture/overview',
  ]);
});

test('a picture keeps what is on screen: the selection, no numbers unless shown, the full tags (Q-27)', () => {
  const { scene, layout } = shopScene();
  const order = scene.nodes.find(n => n.id === 'order');
  const draw = props => renderToStaticMarkup(createElement(DiagramSvg, { scene, layout, theme: THEMES.dark, title: 'Shop', interactive: false, ...props }));
  const numbers = html => (html.match(/<g transform="translate\([^"]*\)" pointer-events="none"><rect/g) ?? []).length;
  assert.equal(numbers(draw({})), 0, 'numbers off on screen: none in the picture');
  assert.equal(numbers(draw({ showWeights: true })), layout.edges.length);
  const lit = computeHighlight(scene, { focus: 'order' });
  const focused = draw({ highlight: lit, selectedNode: 'order' });
  assert.match(focused, /data-node="[^"]*"[^>]*opacity="0.3"/, 'what is not connected to the selection is dimmed');
  assert.ok(!focused.includes('aria-pressed'), 'still a picture: no buttons');
  assert.ok(draw({}).includes(`>${order.tag}</text>`), 'tags stay: a picture has no legend');
});
