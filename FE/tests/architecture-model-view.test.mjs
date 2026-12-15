import test from 'node:test';
import assert from 'node:assert/strict';
import { architectureModels, drawnArrows, hasModel, modelStyle, patternRegions, scopeModel } from '../src/features/architecture/model-view.ts';
import { defaultSource } from '../src/features/architecture/overview.ts';

const L = (layer, files) => ({ layer, files, folders: [`src/${layer}`] });
const scope = (primary, layers, layerEdges, styles = primary ? [{ style: primary, level: 'strong', criteria: [] }] : []) =>
  ({ scope: 'BE', name: 'BE', files: layers.reduce((n, l) => n + l.files, 0), coverage: { connected: 1, files: 1, ratio: 1 }, layers, layerEdges, styles, primary });

test('Clean Architecture is drawn as rings, outside in, and arrows inwards are allowed', () => {
  const m = scopeModel(scope('clean', [L('presentation', 5), L('application', 8), L('domain', 4), L('infrastructure', 6), L('config', 1), L('shared', 3)], [
    { from: 'presentation', to: 'application', count: 10 }, { from: 'infrastructure', to: 'domain', count: 4 }, { from: 'domain', to: 'infrastructure', count: 2 }, { from: 'config', to: 'infrastructure', count: 7 },
  ]));
  assert.equal(m.shape, 'rings');
  assert.deepEqual(m.regions.map(r => [r.id, r.files]), [['frameworks', 7], ['adapters', 5], ['usecases', 8], ['entities', 4]]);
  assert.deepEqual(m.arrows.map(a => [a.from, a.to, a.count, a.status]), [['adapters', 'usecases', 10, 'ok'], ['frameworks', 'entities', 4, 'ok'], ['entities', 'frameworks', 2, 'against']]);
  // config -> infrastructure is inside one ring: not an arrow. Shared code has no ring and is said to be outside.
  assert.deepEqual(m.outside, [{ layer: 'shared', files: 3 }]);
  assert.equal(m.placed, 24);
});

test('each recognised pattern has its own shape; the rules follow the pattern', () => {
  const hex = scopeModel(scope('hexagonal', [L('presentation', 1), L('application', 1), L('domain', 1), L('infrastructure', 1)], [
    { from: 'infrastructure', to: 'application', count: 3 }, { from: 'domain', to: 'infrastructure', count: 1 }, { from: 'presentation', to: 'infrastructure', count: 2 },
  ]));
  assert.equal(hex.shape, 'hexagon');
  assert.deepEqual(hex.arrows.map(a => a.status), ['ok', 'neutral', 'against'], 'adapters inwards are fine, adapter to adapter has no rule, the core reaching out is not');
  const mvc = scopeModel(scope('mvc', [L('presentation', 1), L('ui-page', 1), L('model', 1)], [
    { from: 'presentation', to: 'model', count: 5 }, { from: 'ui-page', to: 'presentation', count: 1 },
  ]));
  assert.equal(mvc.shape, 'triangle');
  assert.deepEqual(mvc.arrows.map(a => [a.from, a.to, a.status]), [['controller', 'model', 'ok'], ['view', 'controller', 'against']]);
  const fe = scopeModel(scope('frontend-components', [L('ui-page', 2), L('ui-component', 5), L('ui-state', 3)], [{ from: 'ui-state', to: 'ui-component', count: 1 }]));
  assert.deepEqual([fe.shape, fe.arrows[0].status], ['stack', 'against']);
  assert.equal(scopeModel(scope('layered', [L('presentation', 1)], [])).shape, 'stack');
});

test('a layered system is drawn as the rule-based checklist judges it: the domain at the bottom, used by every layer', () => {
  // identify.ts: any layer may use the domain, the domain uses none of them, infrastructure serves the application.
  const m = scopeModel(scope('layered', [L('presentation', 2), L('application', 3), L('domain', 4), L('infrastructure', 5)], [
    { from: 'infrastructure', to: 'domain', count: 6 }, { from: 'application', to: 'infrastructure', count: 5 },
    { from: 'domain', to: 'infrastructure', count: 2 }, { from: 'infrastructure', to: 'application', count: 1 },
  ]));
  assert.deepEqual(m.regions.map(r => r.id), ['presentation', 'application', 'infrastructure', 'domain']);
  assert.deepEqual(m.arrows.map(a => [a.from, a.to, a.status]), [
    ['infrastructure', 'domain', 'ok'], ['application', 'infrastructure', 'ok'], ['domain', 'infrastructure', 'against'], ['infrastructure', 'application', 'against'],
  ]);
  // The same parts and ranks draw an AI reading of the pattern; patterns drawn as rows of boxes have none.
  assert.deepEqual(patternRegions('layered'), [{ id: 'presentation', rank: 0 }, { id: 'application', rank: 1 }, { id: 'infrastructure', rank: 2 }, { id: 'domain', rank: 3 }]);
  assert.deepEqual(patternRegions('hexagonal').map(r => r.id), ['driving', 'driven', 'ports', 'core']);
  assert.equal(patternRegions('microservices'), null);
  assert.equal(patternRegions('constructor'), null);
});

test('V-12: a drawing with no room for every arrow draws those against the pattern first and lists the rest', () => {
  // Layered, four layers: every downward pair (6 arrows, many imports) plus two upward ones of a single import each.
  const m = scopeModel(scope('layered', [L('presentation', 2), L('application', 3), L('infrastructure', 5), L('domain', 4)], [
    { from: 'presentation', to: 'application', count: 30 }, { from: 'presentation', to: 'infrastructure', count: 25 }, { from: 'presentation', to: 'domain', count: 20 },
    { from: 'application', to: 'infrastructure', count: 15 }, { from: 'application', to: 'domain', count: 10 }, { from: 'infrastructure', to: 'domain', count: 5 },
    { from: 'domain', to: 'infrastructure', count: 1 }, { from: 'infrastructure', to: 'application', count: 1 },
  ]));
  assert.equal(m.shape, 'stack');
  const { shown, hidden } = drawnArrows(m);
  assert.equal(shown.length, 6);
  assert.deepEqual(shown.slice(0, 2).map(a => [a.from, a.to, a.status]), [['domain', 'infrastructure', 'against'], ['infrastructure', 'application', 'against']],
    'the two imports that break the pattern are drawn, not cut for being small');
  assert.deepEqual(hidden.map(a => [a.from, a.to, a.count]), [['application', 'domain', 10], ['infrastructure', 'domain', 5]], 'the least used arrows that follow it are left out');
  // Rings: four each way.
  const clean = { shape: 'rings', regions: [], arrows: [
    ...Array.from({ length: 6 }, (_, k) => ({ from: `in${k}`, to: 'x', count: 10 - k, status: 'ok' })),
    ...Array.from({ length: 5 }, (_, k) => ({ from: `out${k}`, to: 'y', count: 5 - k, status: 'against' })),
  ] };
  const rings = drawnArrows(clean);
  assert.equal(rings.shown.filter(a => a.status === 'against').length, 4);
  assert.deepEqual(rings.hidden.map(a => a.from), ['out4', 'in4', 'in5']);
  // Rows of boxes: imports inside a row are listed apart, never counted as cut.
  const tiers = drawnArrows({ shape: 'tiers', regions: [{ id: 'a', tier: 1 }, { id: 'b', tier: 1 }, { id: 'c', tier: 2 }], arrows: [
    { from: 'a', to: 'c', count: 3, status: 'ok' }, { from: 'a', to: 'b', count: 1, status: 'against' },
  ] });
  assert.deepEqual([tiers.shown.length, tiers.hidden.length, tiers.sameRow.map(a => a.to)], [1, 0, ['b']]);
});

test('without a drawable pattern the layers are stacked in reading order and no arrow is judged', () => {
  const m = scopeModel(scope(null, [L('infrastructure', 2), L('presentation', 3), L('other', 9)], [{ from: 'infrastructure', to: 'presentation', count: 4 }]));
  assert.equal(m.style, null);
  assert.deepEqual(m.regions.map(r => r.id), ['layer:presentation', 'layer:infrastructure']);
  assert.deepEqual(m.arrows.map(a => a.status), ['neutral']);
  assert.deepEqual(m.outside, [{ layer: 'other', files: 9 }]);
  // A modular monolith has no layer shape: the strongest other pattern is drawn, or none.
  assert.equal(modelStyle({ primary: 'modular-monolith', styles: [{ style: 'modular-monolith', level: 'strong' }, { style: 'layered', level: 'weak' }] }), 'layered');
  assert.equal(modelStyle({ primary: 'modular-monolith', styles: [{ style: 'modular-monolith', level: 'strong' }] }), null);
});

test('the model view opens first when a pattern is recognised well enough; a choice always wins', () => {
  const strong = [scope('clean', [L('domain', 1)], [])];
  const weak = [scope(null, [L('domain', 1)], [], [{ style: 'clean', level: 'weak', criteria: [] }])];
  assert.equal(hasModel(strong), true);
  assert.equal(hasModel(weak), false);
  assert.equal(defaultSource({ hasComponents: true, coverage: 0.9, threshold: 0.4, model: true }), 'model');
  assert.equal(defaultSource({ chosen: 'folder', hasComponents: true, coverage: 0.9, threshold: 0.4, model: true }), 'folder');
  assert.equal(defaultSource({ hasComponents: true, coverage: 0.9, threshold: 0.4, model: false }), 'components');
  assert.equal(architectureModels([scope('clean', [L('domain', 0)], []), ...strong]).length, 1, 'a part with no layer files is not drawn');
});
