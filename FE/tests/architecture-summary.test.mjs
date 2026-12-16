// UX-20261216-01: the metadata strip above the map stays short. Always: the view and whether it is FACT or INFERENCE, the
// snapshot, each part's style with its level and "Why?", the coverage warning. The explanations only on request; in full
// screen one line. Design 07 §2 and council feedback CF-02/CF-03 still hold.
import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const { default: ArchitectureSummary, SummaryUnavailable } = await import('../src/components/architecture/ArchitectureSummary.tsx');

const criterion = (id, required, met) => ({ id, required, met, evidence: {} });
const scope = (name, style, ratio = 0.9) => ({
  scope: name, name, files: 10, coverage: { connected: Math.round(ratio * 10), files: 10, ratio },
  layers: [{ layer: 'domain', files: 3, folders: [`${name}/src/domain`] }, { layer: 'application', files: 2, folders: [`${name}/src/application`] }],
  layerEdges: [{ from: 'application', to: 'domain', count: 4 }],
  styles: [{ style, level: 'strong', criteria: [criterion('domain-present', true, true)] }], primary: style,
});
const overview = (scopes) => ({
  snapshot: { id: 's1', hash: 'abc1234', title: 'x', date: '2026-12-10T10:00:00Z' },
  identification: { coverage: { connected: 9, files: 10, ratio: 0.9 }, scopes, thresholds: { weakBelowCoverage: 0.4, strongCoverage: 0.6 } },
  folder: { depth: 2, view: null, validation: null }, suitability: null,
});
const render = (props) => renderToStaticMarkup(createElement(ArchitectureSummary, { source: 'components', onSource() {}, hasComponents: true, ...props }));

test('each part keeps its style, level and Why on the strip; the explanations wait behind Details', () => {
  const html = render({ overview: overview([scope('BE', 'clean'), scope('FE', 'mvc')]) });
  assert.match(html, />BE</);
  assert.match(html, />FE</);
  assert.equal((html.match(/Why\?/g) ?? []).length, 2, 'one Why per part');
  assert.match(html, /abc1234/, 'the snapshot drawn');
  assert.match(html, /Suggested components/);
  assert.match(html, /INFERENCE/);
  assert.match(html, /aria-expanded="false"[^>]*>.*Details/s);
  assert.doesNotMatch(html, /Layers and dependencies|aria-label="Layers"/, 'the layer flow is not open');
  assert.doesNotMatch(html, />What is this architecture\?</, 'no visible title, only the section name');
  assert.match(html, /aria-label="What is this architecture\?"/);
});

test('the switch puts the suggested components first and keeps the Folder view and the pattern one click away', () => {
  const html = render({ overview: overview([scope('BE', 'clean')]) });
  const order = ['Suggested components', 'Folder view', 'As its pattern'].map(label => html.indexOf(label));
  assert.ok(order.every(i => i > 0));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('a low coverage is said on the strip, not only in the details', () => {
  const html = render({ overview: overview([scope('BE', 'clean', 0.2)]) });
  assert.match(html, /Only 20% of files have a dependency found/);
});

test('full screen keeps one line: the view, FACT or INFERENCE, the snapshot and the styles, without the switch', () => {
  const html = render({ overview: overview([scope('BE', 'clean')]), minimal: true, source: 'folder' });
  assert.match(html, /Folder view/);
  assert.match(html, /FACT/);
  assert.match(html, /abc1234/);
  assert.match(html, /Why\?/);
  assert.doesNotMatch(html, /ant-segmented/, 'no switch');
  assert.doesNotMatch(html, /Details/, 'nothing to unfold');
});

test('when the overview cannot be loaded, the drawing is still named', () => {
  const html = renderToStaticMarkup(createElement(SummaryUnavailable, { source: 'components' }));
  assert.match(html, /Suggested components/);
  assert.match(html, /INFERENCE/);
  assert.match(html, /could not be loaded/);
});
