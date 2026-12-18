import test from 'node:test';
import assert from 'node:assert/strict';
import { compareReport, compareReportHtml } from '../src/features/compare-report.ts';

// BIZ-03B: the comparison report says what the Compare page says: file dependencies and raw imports apart, a cut list
// said so, and no dependency diff between revisions read by different extractor versions.

const snap = (hash, title, nodes = []) => ({ hash, title, version: '', nodes });
const pair = (i) => ({ source: `src/m${i}.ts`, target: 'src/hub.ts' });
const answer = (extra = {}) => ({
  baseSnapshot: snap('aaaaaaa1', 'base'), targetSnapshot: snap('bbbbbbb2', 'target', [{ id: 'src/new.ts', name: 'new.ts' }, { id: 'react', name: 'react' }]),
  diff: { nodesAdded: [{ id: 'src/new.ts', name: 'new.ts' }], nodesRemoved: [], edgesAdded: [{ source: 'src/new.ts', target: 'react' }, { source: 'src/a.ts', target: 'src/b.js' }], edgesRemoved: [{ source: 'src/a.ts', target: 'src/b.ts' }] },
  resolved: { comparable: true, totals: { pairsAdded: 600, pairsRemoved: 0, filesAdded: 1, filesRemoved: 0 }, pairsAdded: Array.from({ length: 500 }, (_, i) => pair(i)), pairsRemoved: [], cap: 500 },
  extraction: { comparable: true, base: 'current', target: 'current' },
  ...extra,
});

test('the report gives the file dependencies the page shows, says the list is cut, and keeps raw imports apart', () => {
  const r = compareReport('Shop', answer(), '2026-12-16T00:00:00Z');
  assert.deepEqual([r.from, r.to, r.comparable], ['aaaaaaa · base', 'bbbbbbb · target', true]);
  assert.deepEqual([r.fileDeps.added.items.length, r.fileDeps.added.total, r.fileDeps.added.items[0]], [500, 600, 'src/m0.ts → src/hub.ts']);
  assert.deepEqual([r.raw.added.total, r.raw.removed.total, r.raw.added.items[0]], [2, 1, 'new.ts → react']);
  const html = compareReportHtml(r);
  assert.match(html, /File dependencies added \(600\)<\/h2><p class="cut">Showing the first 500 of 600\.<\/p>/);
  assert.match(html, /Raw import edges<\/h2><p>\+2 added \/ −1 removed \(packages, unresolved imports and tests included\)\.<\/p>/);
  assert.doesNotMatch(html, /new\.ts → react/, 'raw edges are counted, not listed as dependencies');
});

test('revisions read by different extractor versions: file changes and the reason, no dependency diff', () => {
  const r = compareReport('Shop', answer({
    resolved: { comparable: false, reason: 'extractor-version', totals: { pairsAdded: null, pairsRemoved: null, filesAdded: 1, filesRemoved: 0 }, pairsAdded: [], pairsRemoved: [], cap: 500 },
    extraction: { comparable: false, base: 'v1', target: 'current' },
  }));
  assert.deepEqual([r.comparable, r.fileDeps, r.raw], [false, null, null]);
  const html = compareReportHtml(r);
  assert.match(html, /<p class="warn">Dependencies are not compared: the two revisions were read by different versions of the dependency extractor \(v1 and current\)/);
  assert.match(html, /Modules added \(1\)/);
  assert.doesNotMatch(html, /File dependencies added|Raw import edges/);
});

test('an older server without file dependencies: raw import edges, said so', () => {
  const r = compareReport('Shop', answer({ resolved: undefined, extraction: undefined }));
  assert.equal(r.fileDeps, null);
  const html = compareReportHtml(r);
  assert.match(html, /This server does not send file dependencies/);
  assert.match(html, /Raw import edges added \(2\)/);
});

test('names are escaped, and an answer that is not a comparison gives no report', () => {
  const html = compareReportHtml(compareReport('<b>Shop</b>', answer({ diff: { nodesAdded: [{ id: 'x', name: '<script>' }], nodesRemoved: [], edgesAdded: [], edgesRemoved: [] } })));
  assert.ok(!html.includes('<script>') && html.includes('&lt;script&gt;') && html.includes('&lt;b&gt;Shop'));
  for (const bad of [null, undefined, {}, { diff: {} }, 'x']) assert.equal(compareReport('Shop', bad), null);
});
