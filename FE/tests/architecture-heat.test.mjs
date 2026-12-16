import test from 'node:test';
import assert from 'node:assert/strict';
import { componentHeat, parseSnapshotChanges } from '../src/features/architecture/heat.ts';
import { getFixture } from '../src/features/architecture/fixtures.ts';
import { FLAME_LAYERS, flamePath, flameSeed } from '../src/features/architecture/flame.ts';

// Hotspots on the architecture page: the server sends the files each commit of the window changed; the page counts them
// on the components it draws with the rule of "Where to start" (features/architecture/hotspots.ts, shared with the server).

const shop = getFixture('shophub').view;
const filesOf = id => shop.classes.filter(c => c.componentId === id).map(c => c.path || c.id);
const window = { from: '2024-01-01T00:00:00.000Z', to: '2024-03-31T00:00:00.000Z', days: 90 };

/** Changes in the server's shape: each commit lists paths, sent once in `files` and referred to by index. */
function changesOf(commits) {
  const files = [...new Set(commits.flat())];
  return { snapshot: { id: 's1', hash: 'abc', date: window.to }, window, files, changes: commits.map(c => c.map(f => files.indexOf(f))), truncated: false };
}

test('each drawn component gets its commits and level from the files it holds', () => {
  const [order] = filesOf('order'), [catalog] = filesOf('catalog'), web = filesOf('web');
  const commits = [[order], [order, web[0]], [order], [order, catalog], [web[1]], [catalog], ['README.md']];
  const heat = componentHeat(shop, changesOf(commits));
  assert.equal(heat.commits, 6, 'a commit that changed no drawn file is not counted');
  assert.equal(Object.keys(heat.components).length, shop.components.length, 'every drawn component has a row');
  assert.equal(heat.components.order.commits, 4);
  assert.equal(heat.components.order.level, 'hot', 'top quarter and at least three commits');
  assert.equal(heat.components.web.commits, 2);
  assert.equal(heat.components.web.level, 'active');
  assert.equal(heat.components.catalog.level, 'active');
  assert.equal(heat.components.customer.commits, 0);
  assert.equal(heat.components.customer.level, 'stable');
  assert.deepEqual(heat.components.order.topFiles.map(f => [f.file, f.commits]), [[order, 4]]);
  assert.equal(heat.components.web.changedFiles, 2);
  assert.deepEqual(heat.window, window);
});

test('a quiet history calls nothing hot, however it ranks', () => {
  const [order] = filesOf('order');
  const heat = componentHeat(shop, changesOf([[order], [order]]));
  assert.equal(heat.components.order.level, 'active', 'two commits are under the floor of three');
  assert.ok(Object.values(heat.components).every(c => c.level !== 'hot'));
});

test('the server answer is checked: a broken one throws, unknown indexes are dropped', () => {
  assert.throws(() => parseSnapshotChanges(null), /invalid list of changed files/);
  assert.throws(() => parseSnapshotChanges({ snapshot: { id: 's' }, window, files: 'x', changes: [] }), /invalid/);
  const parsed = parseSnapshotChanges({ snapshot: { id: 's', hash: 'h', date: 'd' }, window, files: ['a.ts'], changes: [[0, 3, -1, 'x']], truncated: true, unavailable: 'other' });
  assert.deepEqual(parsed.changes, [[0]]);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.unavailable, undefined, 'only the two known reasons are kept');
  assert.equal(parseSnapshotChanges({ snapshot: { id: 's' }, window, files: [], changes: [], unavailable: 'no-clone' }).unavailable, 'no-clone');
});

test('flames surround the card: closed, outside it on every side, highest at the top, the same each time', () => {
  for (const level of ['hot', 'active']) {
    for (const layer of FLAME_LAYERS[level]) {
      const d = flamePath(220, 90, layer, flameSeed('order'));
      assert.match(d, /^M[-\d.]+,[-\d.]+ /);
      assert.match(d, / Z$/);
      const nums = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]);
      const xs = nums.map(([x]) => x), ys = nums.map(([, y]) => y);
      assert.ok(Math.min(...xs) < 0 && Math.max(...xs) > 220, 'out on both sides');
      assert.ok(Math.max(...ys) > 90, 'below the card');
      assert.ok(Math.min(...ys) < -layer.margin - layer.rise * 0.4, 'tongues rise above the top');
      assert.ok(Math.min(...ys) >= -28, 'inside the room the layout leaves above the first row');
      assert.equal(flamePath(220, 90, layer, flameSeed('order')), d, 'deterministic');
    }
  }
  assert.notEqual(flamePath(220, 90, FLAME_LAYERS.hot[0], flameSeed('order')), flamePath(220, 90, FLAME_LAYERS.hot[0], flameSeed('web')), 'each card has its own flames');
  assert.equal(FLAME_LAYERS.stable.length, 0, 'a stable component has none');
  assert.ok(FLAME_LAYERS.hot.length > FLAME_LAYERS.active.length && FLAME_LAYERS.hot[0].rise > FLAME_LAYERS.active[0].rise, 'hot burns higher than active');
});

test('the diagram draws flames around hot and active cards, under everything else, and reads the level out', async () => {
  await import('./register-tsx.mjs');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { componentScene } = await import('../src/features/architecture/scene.ts');
  const { layoutGraph } = await import('../src/features/architecture/layout.ts');
  const { THEMES } = await import('../src/features/architecture/theme.ts');
  const { default: DiagramSvg } = await import('../src/components/architecture/DiagramSvg.tsx');
  const scene = componentScene(getFixture('ledger').view);
  const layout = layoutGraph(scene.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), scene.edges);
  const [first, second, third] = scene.nodes;
  const render = (heat, marks) => renderToStaticMarkup(createElement(DiagramSvg, { scene, layout, theme: THEMES.dark, title: 'Ledger', heat, marks }));

  const title = 'Changes often: 12 commits in the 90 days before this snapshot.';
  const svg = render({ [first.id]: { level: 'hot', title }, [second.id]: { level: 'active', title: 'Changing: 2 commits.' }, [third.id]: { level: 'stable', title: 'Stable: 0 commits.' } });
  assert.equal((svg.match(/data-flame="hot"/g) ?? []).length, 1);
  assert.equal((svg.match(/data-flame="active"/g) ?? []).length, 1);
  assert.doesNotMatch(svg, /data-flame="stable"/, 'no flames for a stable one');
  assert.equal((svg.match(/class="at-flame"/g) ?? []).length, FLAME_LAYERS.hot.length + FLAME_LAYERS.active.length);
  assert.match(svg, /class="at-flame"[^>]*style="animation-duration:[\d.]+s/, 'the flames sway (Q-21)');
  assert.equal((svg.match(/class="at-ember"/g) ?? []).length, 4, 'embers only around the hot card');
  assert.ok(svg.indexOf('data-flame') < svg.indexOf('data-edge') && svg.indexOf('data-flame') < svg.indexOf('data-node'), 'under the arrows and the cards');
  assert.ok(svg.includes(`${first.aria} ${title}`), 'the card is read out with its level');
  assert.ok(svg.includes(`${third.aria} Stable: 0 commits.`), 'a stable card says so too');
  const both = render({ [first.id]: { level: 'hot', title } }, { [first.id]: { label: 'NEW', color: '#22c55e', from: [] } });
  assert.ok(both.includes(`${first.aria} New since the previous snapshot. ${title}`), 'with an evolution mark, both are read out');
  assert.doesNotMatch(render(undefined), /data-flame/);
});

test('one "Show" selector puts at most one layer on the map; nothing extra by default (UX-05)', async () => {
  await import('./register-tsx.mjs');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { default: ArchitectureViewer } = await import('../src/components/architecture/ArchitectureViewer.tsx');
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: { innerWidth: 1700, localStorage: { getItem: () => null, setItem() {} } } });
  const render = props => renderToStaticMarkup(createElement(ArchitectureViewer, { view: shop, base: { view: 'shophub' }, hash: '', commit() {}, focusMode: false, onFocusMode() {}, ...props }));
  const selector = /<button type="button" aria-label="Show on the map: Nothing extra\. Choose another layer"/;
  const workspace = render({ projectId: 'p1', snapshotId: 's1' });
  assert.match(workspace, selector, 'a workspace snapshot can show how often each component changed');
  assert.doesNotMatch(workspace, /data-flame/, 'nothing is drawn or asked for until chosen');
  assert.doesNotMatch(render({}), selector, 'a sample has no history and no previous snapshot: no selector');
  const marked = render({ marks: { order: { kind: 'added', label: 'NEW', color: '#34d399', from: [] } } });
  assert.match(marked, selector, 'changes since the previous snapshot are one of the layers');
  assert.doesNotMatch(marked, /New since the previous snapshot/, 'the evolution marks stay off the cards until chosen');
});

test('the tag most cards share is said once in the legend, not on every card; UNKNOWN and exports keep theirs (UX-04)', async () => {
  await import('./register-tsx.mjs');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { componentScene } = await import('../src/features/architecture/scene.ts');
  const { layoutGraph } = await import('../src/features/architecture/layout.ts');
  const { THEMES } = await import('../src/features/architecture/theme.ts');
  const { default: DiagramSvg } = await import('../src/components/architecture/DiagramSvg.tsx');
  const scene = componentScene(shop);
  const nodes = scene.nodes.map((n, i) => ({ ...n, tag: i === 0 ? 'UNKNOWN' : 'INFERRED' }));
  const odd = { ...scene, nodes };
  const layout = layoutGraph(nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), scene.edges);
  const render = (props) => renderToStaticMarkup(createElement(DiagramSvg, { scene: odd, layout, theme: THEMES.dark, title: 'Shop', ...props }));
  const tags = svg => (svg.match(/>(UNKNOWN|INFERRED)<\/text>/g) ?? []).map(t => t.slice(1, -7));
  assert.deepEqual(tags(render({ quietTag: 'INFERRED' })), ['UNKNOWN'], 'only the unusual card keeps its tag');
  assert.equal(tags(render({})).length, nodes.length, 'without a common tag every card shows its own');
  assert.equal(tags(render({ quietTag: 'INFERRED', interactive: false })).length, nodes.length, 'an exported picture has no legend, so it keeps every tag');
});
