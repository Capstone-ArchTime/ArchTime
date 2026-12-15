import test from 'node:test';
import assert from 'node:assert/strict';
const { wrapTitle, mainFolder, tierOf, tierBands, collapseTiers, isFoldedEdgeId, TIER_PREFIX } = await import('../src/features/architecture/tiers.ts');
const { layoutGraph } = await import('../src/features/architecture/layout.ts');
const { componentScene } = await import('../src/features/architecture/scene.ts');

test('wrapTitle keeps short titles, breaks long ones at a word or case change, and shortens only the second line', () => {
  assert.deepEqual(wrapTitle('Orders', 23), ['Orders']);
  assert.deepEqual(wrapTitle('OrganizationMembershipController', 23), ['OrganizationMembership', 'Controller']);
  assert.deepEqual(wrapTitle('payment gateway adapters for stripe', 23), ['payment gateway', 'adapters for stripe']);
  assert.deepEqual(wrapTitle('src/infrastructure/persistence', 23), ['src/infrastructure/', 'persistence']);
  // No break point: hard cut; a long remainder gets "…".
  const [a, b] = wrapTitle('x'.repeat(60), 23);
  assert.equal(a.length, 23);
  assert.equal(b.length, 23);
  assert.ok(b.endsWith('…'));
});

test('mainFolder picks the folder holding most files, the shorter on a tie', () => {
  assert.equal(mainFolder(['src/a/x.ts', 'src/a/y.ts', 'src/b/z.ts']), 'src/a');
  assert.equal(mainFolder(['src/a/b/x.ts', 'src/c/y.ts']), 'src/c');
  assert.equal(mainFolder(['root.ts']), '.');
  assert.equal(mainFolder([]), '');
});

function view() {
  const comp = (id, role, files, layer) => ({ id, name: id.toUpperCase(), role, label: 'FACT', description: '', memberIds: files, layer });
  const classes = ['a1', 'a2', 'b1', 'c1', 'd1'].map(id => ({ id, name: id, componentId: id[0], path: `src/${id[0]}/${id}.ts` }));
  const edge = (source, target, weight) => ({ id: `${source}->${target}`, source, target, weight, evidence: [], kinds: { import: weight } });
  return {
    unit: 'file', classes, classEdges: [],
    components: [comp('a', 'controller', ['a1', 'a2'], 0), comp('b', 'service', ['b1'], 1), comp('c', 'service', ['c1'], 1), comp('d', 'repository', ['d1'], 2)],
    edges: [edge('a', 'b', 2), edge('a', 'c', 3), edge('b', 'c', 1), edge('b', 'd', 4), edge('c', 'd', 5)],
  };
}

test('component cards carry a hover hint with the full name and main folder', () => {
  const scene = componentScene(view());
  assert.equal(scene.nodes.find(n => n.id === 'a').hint, 'A\nsrc/a');
});

test('tierBands names each row by its most common roles', () => {
  const scene = componentScene(view());
  const layout = layoutGraph(scene.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), scene.edges);
  const bands = tierBands(scene, layout);
  assert.deepEqual(bands.map(b => [b.index, b.roles, b.count, b.collapsed]), [[0, ['controller'], 1, false], [1, ['service'], 2, false], [2, ['repository'], 1, false]]);
});

test('collapseTiers folds a row into one box, merges its edges and keeps the other rows in place', () => {
  const scene = componentScene(view());
  const layout = layoutGraph(scene.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), scene.edges);
  const rows = tierOf(layout);
  const text = (row, count) => ({ title: `T${row}`, subtitle: `${count}`, aria: '', hint: '' });
  assert.equal(collapseTiers(scene, rows, new Set(), text), scene);

  const shown = collapseTiers(scene, rows, new Set([1]), text);
  const box = `${TIER_PREFIX}1`;
  assert.deepEqual(shown.nodes.map(n => n.id).sort(), ['a', 'd', box].sort());
  assert.equal(shown.nodes.find(n => n.id === box).members, 2);
  const byId = new Map(shown.edges.map(e => [e.id, e]));
  // b->c was inside the row and disappears; the rest merge by pair.
  assert.deepEqual([...byId.keys()].sort(), [`a->${box}`, `${box}->d`].sort());
  assert.equal(byId.get(`a->${box}`).weight, 5);
  assert.equal(byId.get(`${box}->d`).weight, 9);
  assert.deepEqual(byId.get(`${box}->d`).kinds, { import: 9 });

  // The folded box sits in its own row, so the drawing keeps three rows and names the folded one.
  const folded = layoutGraph(shown.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), shown.edges);
  const bands = tierBands(shown, folded);
  assert.deepEqual(bands.map(b => [b.index, b.collapsed, b.count]), [[0, false, 1], [1, true, 2], [2, false, 1]]);
  // Untouched edges keep their ids, so a selected edge stays valid.
  const kept = collapseTiers(scene, rows, new Set([2]), text);
  assert.ok(kept.edges.some(e => e.id === 'a->b'));
});

test('V-13: an arrow into a folded row can be selected while the row is folded, and lapses once it opens', () => {
  const scene = componentScene(view());
  const layout = layoutGraph(scene.nodes.map(n => ({ id: n.id, width: n.width, height: n.height, layer: n.layer })), scene.edges);
  const rows = tierOf(layout);
  const shown = collapseTiers(scene, rows, new Set([1]), () => ({ title: '', subtitle: '', aria: '', hint: '' }));
  const components = new Set(scene.nodes.map(n => n.id));
  const merged = shown.edges.filter(e => !scene.edges.some(x => x.id === e.id)).map(e => e.id);
  assert.equal(merged.length, 2);
  for (const id of merged) assert.ok(isFoldedEdgeId(id, [1], components), `${id} is accepted while row 1 is folded`);
  for (const id of merged) assert.equal(isFoldedEdgeId(id, [], components), false, 'not once the row is open');
  assert.equal(isFoldedEdgeId(`a->${TIER_PREFIX}2`, [1], components), false, 'a row that is not folded');
  assert.equal(isFoldedEdgeId(`nobody->${TIER_PREFIX}1`, [1], components), false, 'an end that is not a component');
  assert.equal(isFoldedEdgeId('a->b', [1], components), false, 'an arrow between components is checked against the scene, not here');
  assert.equal(isFoldedEdgeId(`${TIER_PREFIX}1->${TIER_PREFIX}1`, [1], components), false);
});
