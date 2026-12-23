// The Hybrid preview (src/hybrid): what its drawings may and may not say. Pure modules only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { barsOf, barAt, changeOf, gapBefore, heightOf, lastChange, ticksOf, unbroken } from '../src/hybrid/lib/line.ts';
import { changesOf, countsOf, pairOf, partsShown, sameGrouping, structural } from '../src/hybrid/lib/changes.ts';
import { arrange, containerColumns, heaviest, narrowColumns, seated } from '../src/hybrid/lib/arrange.ts';
import { drawingOf, pairDrawing, sideOf } from '../src/hybrid/lib/drawing.ts';
import { suggestions, tierOf } from '../src/hybrid/lib/suggest.ts';
import { ART, artOf } from '../src/hybrid/assets/registry.ts';
import { samplePoints, sampleSource } from '../src/hybrid/data/sample.ts';

const commit = (i, over = {}) => ({ id: `s${i}`, hash: `h${i}`, date: `2026-12-${String(1 + i).padStart(2, '0')}T00:00:00.000Z`, title: `c${i}`, timelineIndex: i, baseline: { id: 'x' }, resolvedAdded: i, resolvedRemoved: 0, tags: [], ...over });
const provenance = { source: 'analysis', analysisVersion: '1', snapshot: { hash: 'h' }, generatedAt: '', notes: [] };
const part = (id, name, files) => ({ id, name, responsibility: '', basis: 'INFERENCE', members: files.map(path => ({ path, lines: 1 })) });
const link = (source, target, n = 1) => ({ id: `${source}>${target}`, source, target, label: 'import', type: 'import', detection: 'x', basis: 'INFERENCE', metrics: [], evidenceCount: n });
const root = { id: 'api', name: 'API', kind: 'api', technology: [], outside: false, basis: 'INFERENCE', evidence: [], drillable: true };
const view = (components, relationships = [], over = {}) => ({ container: root, components, neighbors: [], relationships, focus: [], limitations: [], provenance, mapping: { source: 'proposed', generator: 'g', algorithmVersion: '1', stale: false }, ...over });
const say = { files: n => `${n} files`, kind: k => k, outside: n => `${n} outside` };

test('timeline: every commit is in exactly one bar, and an uncounted one is not a zero', () => {
  const line = Array.from({ length: 1999 }, (_, i) => commit(i, { date: new Date(Date.UTC(2002, 5, 1 + i * 4)).toISOString(), ...(i % 7 ? {} : { baseline: null, resolvedAdded: null }) }));
  for (const max of [1, 40, 150, 5000]) {
    const bars = barsOf(line, max);
    assert.equal(bars.reduce((n, b) => n + b.to - b.from + 1, 0), line.length);
    assert.ok(bars.every((b, i) => i === 0 || b.from === bars[i - 1].to + 1));
    assert.ok(bars.length <= Math.max(1, max));
    assert.equal(barAt(bars, 1998), bars.length - 1);
  }
  assert.equal(changeOf(line[0]), null);
  assert.equal(barsOf([line[0]], 5)[0].counted, 0, 'the bar knows it has no count');
  assert.deepEqual(changeOf(commit(0)), { added: 0, removed: 0 }, 'a counted zero stays a zero');
  assert.deepEqual(barsOf([], 10), []);
});

test('timeline: bars grow with the change; ticks keep their distance', () => {
  assert.equal(heightOf({ added: 0, removed: 0 }, 0), 0);
  assert.equal(heightOf({ added: 60, removed: 40 }, 100), 1);
  assert.ok(heightOf({ added: 3, removed: 0 }, 300) > 0.05);
  const line = Array.from({ length: 60 }, (_, i) => commit(i, { date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() }));
  const ticks = ticksOf(line, barsOf(line, 60), 8);
  assert.ok(ticks.every((t, i) => i === 0 || t.bar - ticks[i - 1].bar >= 8));
});

test('timeline: what is not mined is said per month, never placed inside a mined month', () => {
  const rows = [{ month: '2026-09', total: 10, mined: 0 }, { month: '2026-10', total: 5, mined: 0 }, { month: '2026-11', total: 9, mined: 4 }];
  assert.deepEqual(gapBefore(rows, '2026-11-14T00:00:00Z'), { from: '2026-09', to: '2026-10', commits: 15 });
  assert.equal(gapBefore(rows.slice(2), '2026-11-14T00:00:00Z'), null);
  assert.equal(gapBefore(rows, undefined), null);
});

test('timeline: the line is called unbroken only when the places on it prove it', () => {
  const line = [commit(0), commit(1), commit(5), commit(6, { timelineIndex: 6 })];
  assert.equal(unbroken([commit(3), commit(4), commit(5)], 0, 2), true);
  assert.equal(unbroken(line, 1, 2), false);
  assert.equal(unbroken([{}, {}], 0, 1), false, 'unknown places prove nothing');
});

test('latest change: looks back from the commit on view, not from the newest', () => {
  const line = [commit(3), commit(0, { hash: 'none' }), commit(9)];
  assert.equal(lastChange(line, 1), line[0]);
  assert.equal(lastChange([commit(0, { resolvedAdded: null })], 0), undefined);
});

test('comparison: groupings made by different methods are not set beside each other', () => {
  const a = view([]), saved = view([], [], { mapping: { source: 'saved', stale: false } });
  assert.equal(sameGrouping(a, a), true);
  assert.equal(sameGrouping(a, saved), false);
  assert.equal(sameGrouping(a, view([], [], { mapping: { source: 'proposed', generator: 'g', algorithmVersion: '2' } })), false);
  assert.equal(sameGrouping({}, {}), false);
});

test('comparison: the same name with no shared file stays removed and added', () => {
  const pair = pairOf(view([part('a', 'Setting', ['old.ts'])]), view([part('b', 'Setting', ['new.ts'])]));
  assert.deepEqual(pair.diff.rows.map(r => r.change).sort(), ['added', 'removed']);
});

test('comparison: with many parts, the ones that changed are drawn first and the total is known', () => {
  const old = Array.from({ length: 30 }, (_, i) => part(`o${i}`, `Old ${i}`, [`o${i}.ts`]));
  const pair = pairOf(view(old), view([...old, part('new', 'New', ['new.ts'])])), items = changesOf(pair), shown = partsShown(pair, items, 6);
  assert.equal(shown.total, 31); assert.equal(shown.changed, 1); assert.equal(shown.ids.size, 6);
  assert.ok(shown.ids.has(structural(items)[0].row.id));
  assert.equal(partsShown(pair, items, 6, true).ids.size, 31);
});

test('drawing: no card or wire that the view does not hold, and both sides share one arrangement', async () => {
  const at = async i => (await sampleSource.getContainers('sample', samplePoints[i].id)).data;
  const v = await at(19), d = drawingOf(v, say, { aspect: 2.4, maxParts: 20, maxWires: 40, all: false });
  assert.deepEqual(d.cards.map(c => c.id).sort(), v.elements.map(e => e.id).sort());
  assert.deepEqual(d.wires.map(w => w.id).sort(), v.relationships.map(r => r.id).sort());
  const pair = pairOf(await at(4), v), both = pairDrawing(pair, new Set(pair.diff.rows.map(r => r.id)), say, { aspect: 1.2, maxWires: 40 });
  const a = sideOf(both, 'before'), b = sideOf(both, 'after'), place = x => new Map(x.plan.cards.map(c => [c.id, `${c.x},${c.y}`]));
  assert.ok(a.cards.every(c => c.change !== 'added') && b.cards.every(c => c.change !== 'removed'));
  assert.ok(a.cards.some(c => c.name === 'Catalogue cache') && !b.cards.some(c => c.name === 'Catalogue cache'));
  for (const [id, xy] of place(a)) if (place(b).has(id)) assert.equal(place(b).get(id), xy);
});

test('drawing: moving along the timeline neither moves a part nor resizes the drawing', async () => {
  const get = { '': i => sampleSource.getContainers('sample', samplePoints[i].id), api: i => sampleSource.getComponents('sample', 'api', samplePoints[i].id) };
  for (const [level, of] of Object.entries(get)) for (const aspect of [1.2, 2.6]) {
    const from = (await of(0)).data, seen = new Map(), sizes = new Set();
    for (const i of [19, 1, 3, 5, 9, 12, 15, 19]) {
      const pair = pairOf(from, (await of(i)).data), ids = new Set(pair.diff.rows.filter(r => r.type === 'node').map(r => r.id));
      const d = pairDrawing(pair, ids, say, { aspect, maxWires: 40, scene: `test${level}${aspect}` });
      assert.equal(d.cards.length, ids.size, 'a part this commit does not have is not drawn, only its room is kept');
      assert.equal(d.plan.cards.length, ids.size);
      for (const c of d.plan.cards) { const xy = `${c.x},${c.y}`; if (seen.has(c.id)) assert.equal(xy, seen.get(c.id), `${c.id} at ${i}`); seen.set(c.id, xy); }
      sizes.add(d.plan.width);
    }
    assert.equal(sizes.size, 1);
  }
});

test('arrangement: cards never overlap, and every link has a route', () => {
  const ids = Array.from({ length: 17 }, (_, i) => `n${i}`), links = ids.slice(1).map((id, i) => ({ id: `l${i}`, source: ids[i % 5], target: id, weight: i }));
  const seats = seated(ids, new Map(ids.map((id, i) => [id, i % 4])), undefined, 5);
  const plan = arrange(ids.map(id => ({ id, w: 200, h: 70, col: seats.get(id).col })), links);
  for (const a of plan.cards) for (const b of plan.cards) if (a !== b) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  assert.equal(plan.routes.length, links.length);
  assert.ok(plan.cards.every(c => c.x >= 0 && c.y >= 0 && c.x + c.w <= plan.width && c.y + c.h <= plan.height));
  const few = heaviest(links, 6); assert.ok(few.length < links.length && ids.every(id => few.some(l => l.source === id || l.target === id)));
  const kinds = [['w', 'web-app'], ['a', 'api'], ['d', 'datastore'], ['x', 'external'], ['y', 'external']].map(([id, kind]) => ({ id, kind }));
  assert.equal(containerColumns(kinds).size, 5); assert.ok([...narrowColumns(kinds).values()].every(c => c < 2));
});

test('pictures: every name has a file, and an unknown thing stays generic', () => {
  for (const name of ART) assert.ok(existsSync(new URL(`../src/hybrid/assets/img/${name}.webp`, import.meta.url)), name);
  assert.equal(artOf({ kind: 'datastore', key: 'store:mongodb' }), 'database');
  assert.equal(artOf({ kind: 'datastore', key: 'store:redis' }), 'cache');
  assert.equal(artOf({ kind: 'external', key: 'ext:something-new' }), 'external-api');
  assert.equal(artOf({ kind: 'external' }), 'external-api');
});

const feature = (id, over) => ({ id, from: 'screen', trigger: 'action', shared: 1, verb: 'create', resource: id, screen: { id: `s-${id}` }, action: { id, name: id, labelSource: 'text' }, call: { agreement: 'agrees' }, entry: { container: 'api', id, method: 'POST', path: `/${id}` }, ...over });
test('suggestions: a button people see comes before a page opening, whatever the order of the list', () => {
  const load = feature('load', { trigger: 'load', verb: 'load' }), button = feature('save'), unclear = feature('guess', { call: { agreement: 'unknown' } }), endpoint = feature('job', { from: 'endpoint' });
  assert.deepEqual([load, endpoint, unclear, button].map(f => tierOf(f, [])), [4, 5, 2, 1]);
  assert.deepEqual(suggestions([load, endpoint, unclear, button], []).map(f => f.id), ['save', 'guess', 'load', 'job']);
  assert.equal(new Set(suggestions([button, { ...button, id: 'again' }], []).map(f => f.entry.id)).size, 1, 'one endpoint once');
  assert.deepEqual(suggestions([], []), []);
});

test('the preview is behind its flag, and never ships by default', () => {
  const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../vite.config.ts'), /__HYBRID_PREVIEW__/);
// The bundler drops the pages only when the constant itself guards the import (npm run build, then look for hy- in dist).
  assert.match(read('../src/hybrid/load.ts'), /&& __HYBRID_PREVIEW__ \? \(\) => import\(/);
  assert.doesNotMatch(read('../src/App.tsx'), /import\([^)]*hybrid/);
});
