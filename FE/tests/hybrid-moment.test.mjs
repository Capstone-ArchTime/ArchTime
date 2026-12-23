// The architecture through time on the map: what is marked between two moments, where a snapshot stands on the line, and
// that a part keeps its place from one moment to the next. Made-up views, on the functions the page runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { askedPair, beside, groupingOf, marked, missedBetween, placeOf, withMarks } from '../src/hybrid/lib/moment.ts';
import { changesOf, countsOf, partsShown, verdictOf } from '../src/hybrid/lib/changes.ts';
import { drawingOf, keysOf, pairDrawing } from '../src/hybrid/lib/drawing.ts';
import { besideLine } from '../src/hybrid/lib/arrange.ts';
import { playStops } from '../src/hybrid/lib/line.ts';

const part = (id, files, name = id) => ({ id, name, basis: 'INFERENCE', responsibility: '', members: files.map(path => ({ path, lines: 1 })) });
const tie = (source, target, id = `${source}>${target}`) => ({ id, source, target, type: 'import', label: '1', basis: 'FACT', evidenceCount: 1, metrics: [] });
const near = id => ({ id, name: id, kind: 'datastore', technology: [], outside: false, basis: 'FACT' });
const view = (components, relationships = [], more = {}) => ({ container: { id: 'api' }, components, neighbors: [], relationships, mapping: { source: 'auto', generator: 'deps', algorithmVersion: '1' }, provenance: { analysisVersion: '3', snapshot: { hash: 'aaaaaaa' } }, ...more });
const say = { files: n => `${n}`, kind: k => k, outside: n => `${n}` };

test('what came, went and changed is marked; what went is put back with its links', () => {
  const a = view([part('A', ['a1', 'a2']), part('B', ['b1', 'b2'])], [tie('A', 'B')]), b = view([part('A', ['a1', 'a2', 'a3']), part('C', ['c1', 'c2'])], [tie('A', 'C')]);
  const x = beside(a, b); assert.equal(x.status, 'ok');
  const { view: v, change } = marked(x.pair);
  assert.deepEqual([...change].sort(), [['A', 'modified'], ['A>B', 'removed'], ['A>C', 'added'], ['B', 'removed'], ['C', 'added']]);
  assert.deepEqual(v.components.map(c => c.id), ['A', 'C', 'B']);
  assert.deepEqual(v.relationships.map(r => r.id), ['A>C', 'A>B']);
  const d = withMarks(drawingOf(v, say, { aspect: 2, maxParts: 12, maxWires: 14, all: false }), change);
  assert.deepEqual(Object.fromEntries(d.cards.map(c => [c.id, c.change])), { A: 'modified', B: 'removed', C: 'added' });
  assert.deepEqual(Object.fromEntries(d.wires.map(w => [w.id, w.change])), { 'A>C': 'added', 'A>B': 'removed' });
});

test('a part that went is not drawn over another one of the same id, and its links go with it', () => {
  // The id stays, the files are all others: compareC4 takes them for two parts.
  const a = view([part('A', ['a1']), part('X', ['x1', 'x2'])], [tie('A', 'X', 'old')]), b = view([part('A', ['a1']), part('X', ['y1', 'y2'])]), x = beside(a, b), { view: v, change } = marked(x.pair);
  assert.equal(countsOf(x.pair).parts.removed, 1); assert.equal(countsOf(x.pair).parts.added, 1);
  assert.deepEqual(v.components.map(c => c.id), ['A', 'X']);
  assert.equal(change.get('X'), 'added'); assert.equal(v.relationships.length, 0);
  // Neither is lost: both are handed on, from the earlier side, and the whole comparison still has the two sides.
  const { left } = marked(x.pair); assert.deepEqual(left.map(r => [r.type, r.change, r.before.id, r.after]), [['node', 'removed', 'X', undefined], ['edge', 'removed', 'old', undefined]]);
  assert.deepEqual(left[0].before.members.map(f => f.path), ['x1', 'x2']);
  const items = changesOf(x.pair), key = keysOf(x.pair), d = pairDrawing(x.pair, partsShown(x.pair, items, 12, false).ids, say, { aspect: 2, maxWires: 12 });
  assert.deepEqual(items.filter(i => i.row.type === 'node').map(i => i.change).sort(), ['added', 'removed']); // the list has X on both sides
  for (const i of items) { const drawn = i.row.type === 'node' ? d.cards.find(c => c.id === key(i.row.id)) : d.wires.find(w => w.id === key(i.row.id)); assert.equal(drawn?.change, i.change, i.row.name); }
  assert.equal(new Set(items.map(i => key(i.row.id))).size, items.length);
});

test('a link that went and shares its id with another link that came is handed on; what is drawn in full leaves nothing', () => {
  const a = view([part('A', ['a1']), part('B', ['b1']), part('C', ['c1'])], [tie('A', 'B', 'one')]), b = view([part('A', ['a1']), part('B', ['b1']), part('C', ['c1'])], [tie('A', 'C', 'one')]), { left, change } = marked(beside(a, b).pair);
  assert.deepEqual(left.map(r => [r.type, r.change, r.before.target]), [['edge', 'removed', 'B']]); assert.equal(change.get('one'), 'added');
  assert.deepEqual(marked(beside(a, view([part('A', ['a1'])])).pair).left, []);
});

test('a part known by another id is followed there: the link that went is drawn from where the part is now', () => {
  const a = view([part('old', ['a1', 'a2', 'a3']), part('B', ['b1'])], [tie('old', 'B')]), b = view([part('new', ['a1', 'a2', 'a3']), part('B', ['b1'])]), { view: v, change } = marked(beside(a, b).pair);
  assert.deepEqual(v.components.map(c => c.id), ['new', 'B']);
  assert.deepEqual(v.relationships.map(r => [r.source, r.target]), [['new', 'B']]); assert.equal(change.get('old>B'), 'removed');
});

test('two moments read or grouped in different ways are not compared', () => {
  const a = view([part('A', ['a'])]);
  assert.equal(beside(a, view([part('A', ['a'])], [], { provenance: { analysisVersion: '4', snapshot: { hash: 'b' } } })).status, 'version');
  const other = view([part('A', ['a'])], [], { mapping: { source: 'manual', generator: 'pm', algorithmVersion: '1' } });
  assert.equal(beside(a, other).status, 'mixed'); assert.notEqual(groupingOf(a), groupingOf(other));
  assert.equal(verdictOf(countsOf(beside(a, a).pair)), 'none');
});

test('a snapshot off the line has no place on it; the nearest one before it is offered', () => {
  const line = [1, 5, 9].map(d => ({ id: `s${d}`, hash: `h${d}`, date: `2026-12-0${d}T00:00:00Z`, title: '' })), off = { id: 'x', hash: 'hx', date: '2026-12-06T00:00:00Z', title: '' };
  assert.equal(placeOf(line, [...line, off], 's5').at, 1);
  assert.deepEqual([placeOf(line, [...line, off], 'x').at, placeOf(line, [...line, off], 'x').near, placeOf(line, [...line, off], 'x').point.id], [-1, 1, 'x']);
  assert.deepEqual([placeOf([], [], 'x').at, placeOf([], [], 'x').near], [-1, undefined]);
  assert.equal(missedBetween({ timelineIndex: 3 }, { timelineIndex: 7 }), 3); assert.equal(missedBetween({ timelineIndex: 3 }, { timelineIndex: 4 }), 0); assert.equal(missedBetween(undefined, { timelineIndex: 4 }), 0);
});

test('through one hundred and twenty moments no part moves, not even one that is there only in the middle', () => {
  const line = Array.from({ length: 120 }, (_, i) => ({ id: `s${i}`, hash: `h${i}`, date: new Date(Date.UTC(2026, 0, i + 1)).toISOString(), title: '', baseline: i ? {} : undefined, resolvedAdded: i % 7, resolvedRemoved: i % 3 }));
  const ids = Array.from({ length: 33 }, (_, i) => `p${i}`), at = i => { const own = [...ids.slice(0, 20 + (i % 14)), ...(i > 50 && i < 60 ? ['middle'] : [])]; return view(own.map(id => part(id, [`${id}.ts`])), own.slice(1).map((id, k) => tie(own[k], id))); };
  const stops = [0, ...playStops(line, 0, 119, 40)], o = { aspect: 2, maxParts: 24, maxWires: 40, all: true, scene: 'test-120' };
  assert.equal(stops.length, 41); assert.equal(stops.at(-1), 119);
  for (const i of [...stops, 55]) drawingOf(at(i), say, o); // prepared, as the page does before it plays
  const where = new Map(), size = new Set();
  for (const i of [...stops, 55]) { const d = drawingOf(at(i), say, o); size.add(`${d.plan.width}x${d.plan.height}`); assert.equal(d.cards.length, at(i).components.length); for (const c of d.plan.cards) { const p = `${c.x},${c.y}`; assert.equal(where.get(c.id) ?? p, p, `${c.id} at ${i}`); where.set(c.id, p); } }
  assert.equal(size.size, 1); assert.ok(where.has('middle'));
});

test('the number of a line with no room beside a flat stretch stands by its middle, not at the corner of the page', () => {
  const at = besideLine([{ x: 400, y: 300 }, { x: 400, y: 380 }]);
  assert.ok(Math.abs(at.x - 400) <= 60 && at.y >= 300 && at.y <= 380, JSON.stringify(at));
  const flat = besideLine([{ x: 100, y: 200 }, { x: 140, y: 200 }]); assert.ok(flat.x >= 100 && flat.x <= 140 && Math.abs(flat.y - 200) <= 30, JSON.stringify(flat));
});

test('the two moments of an address: in the order they happened, never another one put in place of one named', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => ({ id, hash: id })), line = [a, b, c, { ...d, baseline: b }], ids = r => [r.a?.id, r.b?.id];
  assert.deepEqual(ids(askedPair(line, 'a', 'c')), ['a', 'c']); assert.equal(askedPair(line, 'a', 'c').turned, undefined);
  assert.deepEqual([ids(askedPair(line, 'c', 'a')), askedPair(line, 'c', 'a').turned], [['a', 'c'], true]);
  assert.deepEqual(ids(askedPair(line, null, 'c')), ['b', 'c']); assert.deepEqual(ids(askedPair(line, null, 'd')), ['b', 'd']); // mined against b
  assert.equal(askedPair(line, null, 'a').first, true); assert.deepEqual(askedPair(line, null, null), {});
  assert.deepEqual(ids(askedPair(line, 'b', null)), ['b', 'd']); assert.deepEqual(ids(askedPair(line, 'd', null)), ['c', 'd']);
});
