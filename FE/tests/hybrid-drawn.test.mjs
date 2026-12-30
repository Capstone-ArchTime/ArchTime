// What someone is looking at is on the drawing. The review of Phase 1.5 found a link that was told and whose evidence was
// open while the drawing had left it out: with 10 parts and 90 links the simple view drew 20 and the expert one 49.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changesOf, pairOf, partsShown, tiesGone } from '../src/hybrid/lib/changes.ts';
import { drawingOf, keysOf, pairDrawing, sideOf } from '../src/hybrid/lib/drawing.ts';
import { playStops } from '../src/hybrid/lib/line.ts';
import { stepsOf, toldAt } from '../src/hybrid/lib/story.ts';

const provenance = { source: 'analysis', analysisVersion: '1', snapshot: { hash: 'h' }, generatedAt: '', notes: [] };
const root = { id: 'api', name: 'API', kind: 'api', technology: [], outside: false, basis: 'INFERENCE', evidence: [], drillable: true };
const service = id => ({ ...root, id, name: id, kind: 'external', outside: true, key: `ext:${id}`, drillable: false });
const part = id => ({ id, name: id.toUpperCase(), responsibility: '', basis: 'INFERENCE', members: [0, 1, 2, 3].map(k => ({ path: `${id}/${k}.ts`, lines: 1 })) });
const link = (source, target, evidenceCount) => ({ id: `${source}>${target}`, source, target, label: 'import', type: 'import', detection: 'x', basis: 'INFERENCE', metrics: [], evidenceCount });
const view = (components, relationships, over = {}) => ({ container: root, components, neighbors: [], relationships, focus: [], limitations: [], provenance, mapping: { source: 'proposed', generator: 'g', algorithmVersion: '1', stale: false }, ...over });
const say = { files: n => `${n}`, kind: k => k, outside: n => `${n}` };
/** Every part tied to every other, both ways: n(n-1) links, each of its own weight. */
const dense = (n, plus = 0) => { let w = 1; const ids = Array.from({ length: n }, (_, i) => `p${i}`); return view(ids.map(part), ids.flatMap(a => ids.filter(b => b !== a).map(b => link(a, b, plus + w++)))); };
const bare = n => view(Array.from({ length: n }, (_, i) => part(`p${i}`)), []);

/** As the Time page asks for it. */
const asked = (pair, { expert, amount, overlay, told, scene }) => pairDrawing(pair, partsShown(pair, changesOf(pair), Math.min(20, expert ? 40 : 12), amount === 'all' ? 'around' : amount === 'parts').ids, say,
  { told, aspect: overlay ? 3 : 1.4, maxWires: amount === 'all' ? Infinity : expert || amount === 'parts' ? 40 : 12, scene });
const MODES = [false, true].flatMap(expert => ['short', 'parts', 'all'].flatMap(amount => [true, false].map(overlay => ({ expert, amount, overlay }))));
const KINDS = { added: (n) => pairOf(bare(n), dense(n)), removed: (n) => pairOf(dense(n), bare(n)), modified: (n) => pairOf(dense(n), dense(n, 500)) };

for (const n of [8, 10]) for (const [change, make] of Object.entries(KINDS)) test(`the link being told is drawn with both its ends: ${n} parts, ${n * (n - 1)} links ${change}, in every mode`, () => {
  const pair = make(n), key = keysOf(pair), links = pair.diff.links;
  assert.equal(links.length, n * (n - 1));
  const light = [...links].sort((a, b) => a.evidenceCount - b.evidenceCount);
  for (const l of [light[0], light[1], light[Math.floor(light.length / 2)], light.at(-1)]) for (const mode of MODES) {
    const d = asked(pair, { ...mode, told: l.id }), said = JSON.stringify({ ...mode, link: l.id }), wire = d.wires.find(w => w.id === key(l.id));
    assert.ok(wire, `drawn: ${said}`);
    assert.equal(wire.change, change);
    assert.ok(d.plan.routes.some(r => r.id === wire.id && r.path), `with a line: ${said}`);
    for (const end of [wire.source, wire.target]) assert.ok(d.cards.some(c => c.id === end) && d.plan.cards.some(c => c.id === end), `with its ends: ${said}`);
    // Beside each other, it stands on the side (or the two sides) that has it.
    if (!mode.overlay) for (const side of ['before', 'after']) assert.equal(sideOf(d, side).wires.some(w => w.id === wire.id), change === 'modified' || (side === 'after') === (change === 'added'), `${side}: ${said}`);
  }
});

test('choosing a link adds it and takes no other away', () => {
  const pair = KINDS.added(10), light = [...pair.diff.links].sort((a, b) => a.evidenceCount - b.evidenceCount)[0], key = keysOf(pair);
  for (const mode of MODES) {
    const plain = asked(pair, mode).wires.map(w => w.id), told = asked(pair, { ...mode, told: light.id }).wires.map(w => w.id);
    assert.deepEqual(told.filter(x => x !== key(light.id)), plain.filter(x => x !== key(light.id)));
    assert.equal(new Set(told).size, told.length);
  }
});

test('switching the mode, the amount and the layout keeps the link told on the drawing, and moves no part of a scene', () => {
  const pair = KINDS.added(10), key = keysOf(pair), items = changesOf(pair), light = [...pair.diff.links].sort((a, b) => a.evidenceCount - b.evidenceCount)[0], sel = key(light.id);
  const seen = new Map();
  for (const mode of [...MODES, ...[...MODES].reverse()]) {
    // The page finds the change again by its name, in the steps of the mode it is in.
    const steps = stepsOf(pair, items, mode.expert, key, sel), item = steps[toldAt(steps, key, sel)];
    assert.equal(item?.row.id, light.id, 'the same change in both modes');
    const scene = `told|${JSON.stringify(mode)}`, d = asked(pair, { ...mode, told: item.row.id, scene });
    assert.ok(d.wires.some(w => w.id === sel));
    const places = JSON.stringify(d.plan.cards.map(c => [c.id, c.x, c.y]).sort());
    assert.equal(seen.get(scene) ?? places, places); seen.set(scene, places);
    const other = asked(pair, { ...mode, scene });
    assert.equal(JSON.stringify(other.plan.cards.map(c => [c.id, c.x, c.y]).sort()), places, 'letting go of it moves nothing');
  }
});

test('all parts is not all links, and the numbers say which', () => {
  const services = ['mail', 'pay'].map(service), tied = v => ({ ...v, neighbors: services, relationships: [...v.relationships, link('p0', 'mail', 3), link('p1', 'pay', 2)] });
  const pair = pairOf(tied(bare(30)), tied(dense(30))), all = pair.diff.links.length;
  assert.equal(all, 30 * 29 + 2);
  const of = (amount, expert = false) => asked(pair, { expert, amount, overlay: true });
  for (const expert of [false, true]) {
    const short = of('short', expert), parts = of('parts', expert), whole = of('all', expert);
    assert.ok(short.parts.shown < 30 && short.links.shown < all);
    assert.equal(parts.parts.shown, 30); assert.ok(parts.links.shown < all, 'links are still left out, and that is what is said');
    assert.equal(parts.links.total, all);
    assert.deepEqual([whole.parts.shown, whole.links.shown, whole.wires.length], [30, all, all], 'everything means everything, ties to services included');
    for (const w of whole.wires) assert.ok(whole.plan.routes.some(r => r.id === w.id));
  }
});

test('Overview: the link opened there is drawn too, and all links is an answer of its own', () => {
  const v = dense(10), light = [...v.relationships].sort((a, b) => a.evidenceCount - b.evidenceCount)[0], o = { aspect: 2, maxParts: 12, all: false };
  for (const maxWires of [14, 40]) { assert.ok(!drawingOf(v, say, { ...o, maxWires }).wires.some(w => w.id === light.id)); assert.ok(drawingOf(v, say, { ...o, maxWires, wire: light.id }).wires.some(w => w.id === light.id)); }
  const parts = drawingOf(dense(20), say, { ...o, maxWires: 40, all: true }), whole = drawingOf(dense(20), say, { ...o, maxWires: 40, all: true, allLinks: true });
  assert.equal(parts.parts.shown, 20); assert.ok(parts.links.shown < 380); assert.equal(whole.links.shown, 380);
});

test('a tie no longer recorded is not a service taken out: the places that still use it are counted', () => {
  const a = view([part('x'), part('y')], [link('x', 'pay', 2)], { neighbors: [service('pay')] });
  const left = unattributed => pairOf(a, view([part('x'), part('y')], [], { unattributed }));
  assert.deepEqual(tiesGone(left([{ relationship: 'r', neighbor: 'pay', direction: 'out', items: 2, reason: 'unassigned-files' }])), { ties: 1, used: 2 });
  assert.deepEqual(tiesGone(left([{ relationship: 'r', neighbor: 'mail', direction: 'out', items: 9, reason: 'no-file' }])), { ties: 1, used: 0 }, 'another service’s uses are not counted for it');
  assert.deepEqual(tiesGone(pairOf(a, a)), { ties: 0, used: 0 });
});

test('a replay stops at every commit of a short way, and at 40 of a long one: the large changes, spread out, and the last', () => {
  const line = (n, size = () => 1) => Array.from({ length: n }, (_, i) => ({ id: `${i}`, baseline: { id: 'b' }, resolvedAdded: size(i), resolvedRemoved: 0 }));
  assert.deepEqual(playStops(line(5), 0, 4, 40), [1, 2, 3, 4]);
  assert.deepEqual(playStops(line(42), 1, 41, 40), Array.from({ length: 40 }, (_, i) => i + 2));
  assert.deepEqual(playStops(line(5), 4, 4, 40), []);
  for (const n of [42, 43, 60, 121, 400, 1000]) {
    const large = new Set([7, Math.floor(n / 2), n - 5]), l = line(n, i => (large.has(i) ? 900 : i % 5)), stops = playStops(l, 0, n - 1, 40);
    assert.equal(stops.length, 40, `${n}`); assert.equal(stops.at(-1), n - 1);
    assert.deepEqual([...new Set(stops)].sort((a, b) => a - b), stops, 'in order, none twice'); assert.ok(stops[0] > 0);
    for (const i of large) if (n > 80) assert.ok(stops.includes(i), `the large change at ${i} of ${n}`);
    assert.ok(Math.max(...stops.map((s, i) => s - (stops[i - 1] ?? 0))) <= Math.ceil(2 * n / 39) + 1, 'no long stretch is stepped over');
  }
  const unknown = line(200); unknown[50] = { id: '50', baseline: null }; assert.ok(playStops(unknown, 0, 199, 40).includes(50), 'a commit whose size is not known is not passed over');
});

test('each side says what its own commit has: files before and after, and how much a link carried', () => {
  const sized = (id, n) => ({ ...part(id), members: Array.from({ length: n }, (_, k) => ({ path: `${id}/${k}.ts`, lines: 1 })) });
  const pair = pairOf(view([sized('a', 14), part('b')], [link('a', 'b', 2)]), view([sized('a', 15), part('b'), part('c')], [link('a', 'b', 3), link('a', 'c', 1)]));
  const ids = new Set(pair.diff.rows.filter(r => r.type === 'node').map(r => r.id)), told = pair.diff.links.find(l => l.evidenceCount === 1).id;
  for (const column of [false, true]) {
    const d = pairDrawing(pair, ids, say, { aspect: 1.2, maxWires: 12, told, column }), was = sideOf(d, 'before'), now = sideOf(d, 'after');
    const card = (x, name) => x.cards.find(c => c.name === name), wire = x => x.wires.find(w => w.target.endsWith('b'));
    assert.deepEqual([card(was, 'A').sub, card(now, 'A').sub, card(was, 'B').sub, card(now, 'B').sub], ['14', '15', '4', '4']);
    assert.deepEqual([card(was, 'A').node.members.length, card(now, 'A').node.members.length], [14, 15]);
    assert.deepEqual([wire(was).weight, wire(now).weight, wire(was).from, wire(now).from], [2, 3, 'before', 'after']);
    assert.equal(card(was, 'A').id, card(now, 'A').id);
    assert.equal(card(was, 'A').change, 'modified');
    assert.ok(!card(was, 'C') && card(now, 'C'), 'a part that is new is not drawn before');
  }
});

test('in a narrow pane the two ends of the link stand one under the other, first', () => {
  const pair = KINDS.added(8), key = keysOf(pair), l = pair.diff.links.at(-1);
  const d = pairDrawing(pair, new Set(pair.diff.rows.filter(r => r.type === 'node').map(r => r.id)), say, { aspect: 1, maxWires: 12, told: l.id, column: true });
  assert.equal(new Set(d.plan.cards.map(c => c.x)).size, 1);
  assert.deepEqual([...d.plan.cards].sort((a, b) => a.y - b.y).slice(0, 2).map(c => c.id), [key(l.source), key(l.target)]);
});
