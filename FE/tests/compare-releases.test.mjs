// CF-07 (design 09 §5): Compare opens on the two newest mined releases, and says first how the architecture changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareModeFor, defaultPairFor, isRelease, releaseTag, revisionsFor } from '../src/features/compare-revisions.ts';
import { compareOverviews, partsChanged } from '../src/features/architecture/overview.ts';

const rev = (id, date, tags) => ({ id, date, ...(tags ? { tags } : {}) });
const newestFirst = [rev('c5', '2026-12-05'), rev('c4', '2026-12-04', ['v1.2.0']), rev('c3', '2026-12-03'), rev('c2', '2026-12-02', ['v1.1.0', 'stable']), rev('c1', '2026-12-01', ['v1.0.0'])];

test('A release is a mined commit with a tag; the first tag names it', () => {
  assert.equal(isRelease(newestFirst[1]), true);
  assert.equal(isRelease(newestFirst[0]), false);
  assert.equal(isRelease(rev('x', '2026-01-01', ['  '])), false, 'a blank tag is not a release');
  assert.equal(releaseTag(newestFirst[3]), 'v1.1.0');
  assert.equal(releaseTag(newestFirst[0]), null);
});

test('With two releases Compare opens on the two newest; otherwise on commits (oldest vs newest, #103)', () => {
  assert.equal(compareModeFor(newestFirst), 'release');
  assert.deepEqual(revisionsFor(newestFirst, 'release').map((r) => r.id), ['c4', 'c2', 'c1']);
  assert.deepEqual(defaultPairFor(newestFirst, 'release'), { baseId: 'c2', targetId: 'c4' });
  assert.deepEqual(defaultPairFor(newestFirst, 'commit'), { baseId: 'c1', targetId: 'c5' });
  const oneRelease = [rev('b', '2026-12-02', ['v1']), rev('a', '2026-12-01')];
  assert.equal(compareModeFor(oneRelease), 'commit');
  assert.deepEqual(defaultPairFor(oneRelease, 'commit'), { baseId: 'a', targetId: 'b' });
});

const overview = (scopes) => ({ snapshot: { id: 's', hash: 'h', title: '', date: '' }, folder: { depth: 1, view: null, validation: null },
  identification: { coverage: { connected: 1, files: 1, ratio: 1 }, thresholds: { weakBelowCoverage: 0.4, strongCoverage: 0.6 }, scopes } });
const scope = (name, files, style, level, layers) => ({ scope: name, name, files, coverage: { connected: files, files, ratio: 1 }, layerEdges: [], primary: null,
  styles: style ? [{ style, level, criteria: [{ id: 'x', required: true, met: true, evidence: {} }] }] : [],
  layers: Object.entries(layers).map(([layer, n]) => ({ layer, files: n, folders: [] })) });

test('compareOverviews: the main style and level per part, and the layers that grew or shrank', () => {
  const before = overview([scope('BE', 10, 'layered', 'moderate', { presentation: 3, application: 4, domain: 3 })]);
  const after = overview([
    scope('BE', 14, 'clean', 'strong', { presentation: 3, application: 6, domain: 3, infrastructure: 2 }),
    scope('FE', 8, 'frontend-components', 'strong', { 'ui-page': 4, 'ui-component': 4 }),
  ]);
  const [be, fe] = compareOverviews(before, after);
  assert.deepEqual(be.before, { style: 'layered', level: 'moderate' });
  assert.deepEqual(be.after, { style: 'clean', level: 'strong' });
  assert.equal(be.styleChanged, true);
  assert.deepEqual(be.files, [10, 14]);
  assert.deepEqual(be.layers, [{ layer: 'application', before: 4, after: 6 }, { layer: 'infrastructure', before: 0, after: 2 }]);
  assert.equal(fe.before, null, 'a part that is new in the later version');
  assert.deepEqual(fe.files, [0, 8]);
  assert.equal(fe.presence, 'after');
  assert.equal(fe.styleChanged, false, 'a part in one version only is not an architecture change');
  assert.equal(be.presence, 'both');
  const same = compareOverviews(before, before)[0];
  assert.equal(same.styleChanged, false);
  assert.deepEqual(same.layers, []);
});

test('V-08: when the parts are split differently, Compare says so instead of reporting an architecture change', () => {
  const whole = overview([scope('', 48, 'clean', 'strong', { presentation: 12, application: 12, domain: 12, infrastructure: 12 })]);
  const split = overview([scope('src/domain', 12, null, null, { other: 12 }), scope('src/application', 12, null, null, { other: 12 })]);
  assert.equal(partsChanged(whole, split), true);
  assert.equal(partsChanged(whole, whole), false);
  const changes = compareOverviews(whole, split);
  assert.ok(changes.every((c) => c.presence !== 'both' && c.styleChanged === false));
});
