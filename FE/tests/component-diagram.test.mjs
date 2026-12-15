import test from 'node:test';
import assert from 'node:assert/strict';
const { parseDiagramImport, templateDiagram, TEMPLATES, suggestedDiagram, commonFolder, diagramPositions, canvasSize } = await import('../src/features/component-diagram.ts');

const ids = () => { let n = 0; return () => `id${++n}`; };

test('CF-10 import: an exported file round-trips with new ids, dependencies follow, confirmation is dropped', () => {
  const exported = JSON.stringify({ project: 'p', source: 'archtime', diagram: {
    components: [{ id: 'a', name: 'Web', kind: 'UI', description: 'd', pathPrefixes: ['./FE/src/'], x: 10, y: 20 }, { id: 'b', name: 'Api', kind: 'Nope', description: '', pathPrefixes: [] }],
    dependencies: [{ id: 'e', source: 'a', target: 'b', label: 'HTTPS' }, { id: 'f', source: 'a', target: 'b', label: 'again' }],
    revision: 7, confirmedAt: '2026-01-01T00:00:00Z',
  } });
  const result = parseDiagramImport(exported, ids());
  assert.ok('diagram' in result);
  assert.deepEqual(result.diagram.components, [
    { id: 'id1', name: 'Web', kind: 'UI', description: 'd', pathPrefixes: ['FE/src'], x: 10, y: 20 },
    { id: 'id2', name: 'Api', kind: 'Service', description: '', pathPrefixes: [] },
  ]);
  assert.deepEqual(result.diagram.dependencies, [{ id: 'id3', source: 'id1', target: 'id2', label: 'HTTPS' }], 'a repeated pair is imported once');
  assert.equal('confirmedAt' in result.diagram, false);
});

test('CF-10 import refuses what cannot be a diagram, with the reason', () => {
  assert.deepEqual(parseDiagramImport('{', ids()), { error: 'not-json' });
  assert.deepEqual(parseDiagramImport('{"a":1}', ids()), { error: 'no-diagram' });
  assert.equal(parseDiagramImport(JSON.stringify({ components: [{ name: 'A' }, { name: 'a' }], dependencies: [] }), ids()).error, 'duplicate-name');
  assert.equal(parseDiagramImport(JSON.stringify({ components: [{ id: 'x', name: 'A' }], dependencies: [{ source: 'x', target: 'y' }] }), ids()).error, 'unknown-endpoint');
  assert.equal(parseDiagramImport(JSON.stringify({ components: [{ name: ' ' }], dependencies: [] }), ids()).error, 'no-name');
});

test('CF-10 templates: five styles, every arrow joins two boxes of the template', () => {
  assert.deepEqual(Object.keys(TEMPLATES).sort(), ['clean', 'hexagonal', 'layered', 'modular-monolith', 'mvc']);
  for (const key of Object.keys(TEMPLATES)) {
    const d = templateDiagram(key, ids());
    const known = new Set(d.components.map(c => c.id));
    assert.ok(d.components.length >= 4, key);
    assert.ok(d.dependencies.every(e => known.has(e.source) && known.has(e.target) && e.source !== e.target), key);
  }
});

test('CF-10 suggestions: a box per found component, its shared folder as prefix, arrows with import counts', () => {
  const view = {
    components: [
      { id: 'c1', name: 'billing', role: 'service', label: 'FACT', description: '', memberIds: ['f1', 'f2'] },
      { id: 'c2', name: 'routes', role: 'controller', label: 'FACT', description: '', memberIds: ['f3'] },
    ],
    edges: [{ id: 'c2->c1', source: 'c2', target: 'c1', weight: 3, kinds: {}, evidence: [] }],
    classes: [{ id: 'f1', path: 'src/billing/a.ts' }, { id: 'f2', path: 'src/billing/sub/b.ts' }, { id: 'f3', path: 'src/routes/r.ts' }],
  };
  const d = suggestedDiagram(view, ids());
  assert.deepEqual(d.components.map(c => [c.name, c.kind, c.pathPrefixes]), [['billing', 'Service', ['src/billing']], ['routes', 'UI', ['src/routes']]]);
  assert.deepEqual(d.dependencies.map(e => e.label), ['3 imports']);
  assert.equal(commonFolder(['a/b/c.ts', 'a/d.ts']), 'a');
});

test('CF-10 layout: a dragged box keeps its place, the rest fill the grid, the canvas grows to hold them', () => {
  const p = diagramPositions([{ id: 'a' }, { id: 'b', x: 900, y: 600 }, { id: 'c' }]);
  assert.deepEqual(p.get('a'), { x: 30, y: 40 });
  assert.deepEqual(p.get('b'), { x: 900, y: 600 });
  assert.deepEqual(p.get('c'), { x: 530, y: 40 });
  assert.deepEqual(canvasSize(p), { width: 1120, height: 730 });
});
