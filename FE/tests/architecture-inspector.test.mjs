// What the Inspector says a component's label means. In the Folder view a box is a folder of the repository, so FACT is
// about the box, and the role on it is only a hint from names: it must not claim the label was set by hand.
import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { componentScene } from '../src/features/architecture/scene.ts';
import { THEMES } from '../src/features/architecture/theme.ts';
import { NO_HIGHLIGHT } from '../src/features/architecture/highlight.ts';
const { default: Inspector } = await import('../src/components/architecture/Inspector.tsx');

const A = 'src/routes/a.ts', B = 'src/db/b.ts';
const viewOf = (generator, label) => ({
  schemaVersion: 1, projectId: 'p1', snapshotId: 's1', title: 't', generator, unit: 'file',
  components: [
    { id: 'routes', name: 'src/routes', role: 'controller', label, description: '1 files in the folder src/routes.', memberIds: [A] },
    { id: 'db', name: 'src/db', role: 'repository', label, description: '1 files in the folder src/db.', memberIds: [B] },
  ],
  classes: [{ id: A, name: 'a.ts', componentId: 'routes', path: A }, { id: B, name: 'b.ts', componentId: 'db', path: B }],
  classEdges: [],
  edges: [{ id: 'routes->db', source: 'routes', target: 'db', weight: 1, kinds: { imports: 1 }, evidence: [{ fromClass: A, toClass: B, kind: 'imports', path: A }] }],
});
const inspect = (view, selectedNode) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Inspector, {
  view, scene: componentScene(view), theme: THEMES.dark, highlight: NO_HIGHLIGHT, selectedNode, onSelectNode() {}, onSelectEdge() {}, onOpen() {},
})));

test('a folder box is FACT as a folder, its role only a hint; the text never says it was set by hand', () => {
  const html = inspect(viewOf('folder', 'FACT'), 'routes');
  assert.match(html, /this box is a folder of the repository/);
  assert.match(html, /\(hint\)/);
  assert.doesNotMatch(html, /Set by hand/);
  const summary = inspect(viewOf('folder', 'FACT'));
  assert.match(summary, /In the folder view every box is a folder of the repository/);
  assert.doesNotMatch(summary, /grouping into components is computed/);
});

test('outside the Folder view the label keeps its meaning: how the role was decided', () => {
  const html = inspect(viewOf('cluster-only', 'INFERENCE'), 'routes');
  assert.match(html, /The role was decided from folder names/);
  assert.doesNotMatch(html, /\(hint\)/);
  assert.match(inspect(viewOf('manual', 'FACT'), 'routes'), /Set by hand/);
  assert.match(inspect(viewOf('cluster-only', 'INFERENCE')), /grouping into components is computed/);
});
