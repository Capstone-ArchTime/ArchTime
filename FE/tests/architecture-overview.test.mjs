// E4 / CF-02 / CF-03: the "what is this architecture?" summary and the Folder view as the first view when components
// cannot be trusted (design 07 §2/§4, US-ARC-01).
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSource, layerFlow, parseOverview, shownOverview, shownStyles } from '../src/features/architecture/overview.ts';
import { parseHash, serializeHash } from '../src/features/architecture/url-state.ts';

const criterion = (id, required, met) => ({ id, required, met, evidence: {} });
const scope = (styles, extra = {}) => ({
  scope: 'BE', name: 'BE', files: 10, coverage: { connected: 9, files: 10, ratio: 0.9 },
  layers: [
    { layer: 'infrastructure', files: 3, folders: ['BE/src/infrastructure'] }, { layer: 'presentation', files: 2, folders: ['BE/src/presentation'] },
    { layer: 'domain', files: 3, folders: ['BE/src/domain'] }, { layer: 'other', files: 1, folders: ['BE/src'] }, { layer: 'application', files: 1, folders: ['BE/src/application'] },
  ],
  layerEdges: [
    { from: 'application', to: 'domain', count: 9 }, { from: 'other', to: 'application', count: 5 }, { from: 'presentation', to: 'application', count: 4 },
  ],
  styles, primary: null, ...extra,
});

test('defaultSource: Folder view without components or with low coverage; the URL choice always wins', () => {
  assert.equal(defaultSource({ hasComponents: false, coverage: 0.9, threshold: 0.4 }), 'folder');
  assert.equal(defaultSource({ hasComponents: true, coverage: 0.2, threshold: 0.4 }), 'folder');
  assert.equal(defaultSource({ hasComponents: true, coverage: 0.9, threshold: 0.4 }), 'components');
  assert.equal(defaultSource({ hasComponents: true, coverage: null, threshold: 0.4 }), 'components', 'no overview yet: the components stay');
  assert.equal(defaultSource({ chosen: 'components', hasComponents: true, coverage: 0.1, threshold: 0.4 }), 'components');
  assert.equal(defaultSource({ chosen: 'folder', hasComponents: true, coverage: 0.9, threshold: 0.4 }), 'folder');
  // UX-01: low coverage opens the Folder view even when a pattern was recognised; exactly at the threshold it does not.
  assert.equal(defaultSource({ hasComponents: true, coverage: 0.2, threshold: 0.4, experimental: false }), 'folder');
  assert.equal(defaultSource({ hasComponents: true, coverage: 0.4, threshold: 0.4 }), 'components');
  assert.equal(defaultSource({ hasComponents: true, coverage: 0.9, threshold: 0.4, experimental: true }), 'folder');
});

test('shownStyles: confirmed styles best first, Clean before Layered on a tie; Weak only when nothing better', () => {
  const s = scope([
    { style: 'layered', level: 'moderate', criteria: [criterion('layers-present', true, true)] },
    { style: 'clean', level: 'strong', criteria: [criterion('domain-present', true, true)] },
    { style: 'mvc', level: 'weak', criteria: [criterion('mvc-folders', true, true)] },
    { style: 'hexagonal', level: 'none', criteria: [criterion('ports-and-adapters', true, false)] },
  ]);
  const shown = shownStyles(s);
  assert.deepEqual(shown.confirmed.map((x) => x.style), ['clean', 'layered']);
  assert.deepEqual(shown.possible, []);
  const weakOnly = shownStyles(scope([{ style: 'mvc', level: 'weak', criteria: [criterion('mvc-folders', true, true)] }, { style: 'clean', level: 'none', criteria: [] }]));
  assert.deepEqual(weakOnly.confirmed, []);
  assert.deepEqual(weakOnly.possible.map((x) => x.style), ['mvc']);
});

test('layerFlow: layers from the outside in, "other" last and left out of the arrows', () => {
  const flow = layerFlow(scope([]));
  assert.deepEqual(flow.layers.map((l) => l.layer), ['presentation', 'application', 'domain', 'infrastructure', 'other']);
  assert.deepEqual(flow.edges.map((e) => `${e.from}>${e.to}`), ['application>domain', 'presentation>application']);
});

test('parseOverview: refuses a malformed answer and drops unknown styles', () => {
  assert.throws(() => parseOverview(null));
  assert.throws(() => parseOverview({ snapshot: {}, identification: { scopes: [{ styles: 'x' }] }, folder: {} }));
  const parsed = parseOverview({
    snapshot: { id: 's', hash: 'abc', title: 't', date: '2026-12-14' },
    identification: { coverage: { connected: 1, files: 1, ratio: 1 }, thresholds: { weakBelowCoverage: 0.4, strongCoverage: 0.6 }, scopes: [scope([{ style: 'serverless', level: 'strong', criteria: [] }, { style: 'mvc', level: 'none', criteria: [] }])] },
    folder: { depth: 2, view: null, validation: null },
  });
  assert.deepEqual(parsed.identification.scopes[0].styles.map((s) => s.style), ['mvc']);
});

test('The chosen view is kept in the shareable URL', () => {
  const state = parseHash('#project=p1&snapshot=s1&source=folder&focus=folder%3ABE%2Fsrc%2Fdomain');
  assert.equal(state.source, 'folder');
  assert.equal(state.focus, 'folder:BE/src/domain');
  assert.equal(serializeHash({ project: 'p1', snapshot: 's1', source: 'components' }), '#project=p1&snapshot=s1&source=components');
  assert.equal(parseHash('#project=p1&source=bogus').source, undefined);
});

// ── CF-04: repository suitability ──
import { isExperimental, parseSuitability, defaultSource as pickSource } from '../src/features/architecture/overview.ts';

test('suitability is read defensively and limited repositories open on the Folder view', () => {
  assert.equal(parseSuitability(null), null);
  assert.equal(parseSuitability({ level: 'great' }), null, 'an unknown level is ignored');
  const s = parseSuitability({ level: 'limited', scanLevel: 'supported', reasons: [{ code: 'no-tags', text: 'x' }, { bad: 1 }], primaryLanguage: 'Java', tsJsShare: 0.2, sourceFiles: 90, languages: [{ language: 'Java', files: 80 }], tags: 0, monorepo: false, frameworks: ['React', 3], checkedAt: '2026-12-14T00:00:00Z' });
  assert.deepEqual(s.reasons, [{ code: 'no-tags', text: 'x' }]);
  assert.deepEqual(s.frameworks, ['React']);
  assert.equal(s.scanLevel, 'supported');
  assert.equal(isExperimental(s), true);
  assert.equal(isExperimental(parseSuitability({ level: 'partial' })), false);
  assert.equal(isExperimental(null), false);
  assert.equal(pickSource({ hasComponents: true, coverage: 0.9, threshold: 0.4, experimental: true }), 'folder');
  assert.equal(pickSource({ hasComponents: true, coverage: 0.9, threshold: 0.4, experimental: false }), 'components');
  assert.equal(pickSource({ chosen: 'components', hasComponents: true, coverage: 0.9, threshold: 0.4, experimental: true }), 'components', 'a choice in the URL wins');
});

test('shownOverview: never the overview of another snapshot than the page data; kept through a refinement of the same one', () => {
  const a = { snapshot: { id: 'A' } };
  const load = { key: 'p:latest', data: a };
  assert.equal(shownOverview(load, 'p:latest', 'A'), a, 'same snapshot: shown (a refinement keeps it)');
  assert.equal(shownOverview(load, 'p:latest', undefined), a, 'page data still loading: shown');
  assert.equal(shownOverview(load, 'p:latest', 'B'), null, 'mined again, the data names B before its overview arrives: hidden');
  assert.equal(shownOverview(load, 'p:B', 'A'), null, 'another snapshot asked for: hidden until it arrives');
  assert.equal(shownOverview({ key: 'p:latest', data: null }, 'p:latest', 'A'), null);
  assert.equal(shownOverview(null, 'p:latest', 'A'), null);
});
