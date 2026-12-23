// The Hybrid preview (src/hybrid) says what compareC4 says: the same classes, the same numbers, the same evidence, about
// the two commits on screen. Each test here stands for a mistake the first prototype made or could have made.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareC4 } from '../src/features/c4/compare.ts';
import { changesOf, countsOf, pairOf, partsShown, sameName, unplaced, verdictOf, wordedPair } from '../src/hybrid/lib/changes.ts';
import { drawingOf, gathered, hubOf, keysOf, pairDrawing } from '../src/hybrid/lib/drawing.ts';
import { guideFits, sameCommit } from '../src/hybrid/lib/guide.ts';
import { stepsOf, toldAt } from '../src/hybrid/lib/story.ts';
import { lastAsked } from '../src/hybrid/data/latest.ts';

const provenance = { source: 'analysis', analysisVersion: '1', snapshot: { hash: 'h' }, generatedAt: '', notes: [] };
const files = (n, name, from = 0) => Array.from({ length: n }, (_, i) => `${name}/${i + from}.ts`);
const part = (id, name, paths) => ({ id, name, responsibility: '', basis: 'INFERENCE', members: paths.map(path => ({ path, lines: 1 })) });
const link = (source, target, n = 1, over = {}) => ({ id: `${source}>${target}`, source, target, label: 'import', type: 'import', detection: 'x', basis: 'INFERENCE', metrics: [], evidenceCount: n, ...over });
const root = { id: 'api', name: 'API', kind: 'api', technology: [], outside: false, basis: 'INFERENCE', evidence: [], drillable: true };
const around = (id, kind = 'external') => ({ ...root, id, name: id, kind, outside: kind === 'external', key: `ext:${id}`, drillable: false });
const view = (components, relationships = [], over = {}) => ({ container: root, components, neighbors: [], relationships, focus: [], limitations: [], provenance, mapping: { source: 'proposed', generator: 'g', algorithmVersion: '1', stale: false }, ...over });
const say = { files: n => `${n} files`, kind: k => k, outside: n => `${n} outside` };
const tally = rows => rows.reduce((o, r) => ({ ...o, [`${r.type}:${r.change}`]: (o[`${r.type}:${r.change}`] ?? 0) + 1 }), {});

// Orders: a hundred files on each side, one of them (index.ts) in both.
const orders = () => pairOf(
  view([part('a', 'Orders', ['orders/index.ts', ...files(99, 'old')]), part('p', 'Project', files(3, 'p'))], [link('a', 'p', 3)]),
  view([part('b', 'Orders', ['orders/index.ts', ...files(99, 'new')]), part('p', 'Project', files(3, 'p'))], [link('b', 'p', 300)]));

test('one shared file and a shared name do not make one part: Orders is removed and added, as compareC4 says', () => {
  const pair = orders(), rows = pair.diff.rows.filter(r => r.name === 'Orders');
  assert.deepEqual(rows.map(r => r.change).sort(), ['added', 'removed']);
  assert.deepEqual(countsOf(pair).parts, { added: 1, removed: 1, modified: 0 });
  assert.deepEqual(countsOf(pair).links, { added: 1, removed: 1, modified: 0 }, 'its link went and came with it');
  assert.equal(verdictOf(countsOf(pair)), 'structure');
  // The likeness is said beside the rows, with its numbers; it changes neither.
  for (const row of rows) { const twin = sameName(pair, row); assert.deepEqual([twin.shared, twin.total], [1, 199]); assert.notEqual(twin.row.id, row.id); }
});

test('the numbers and classes on screen are exactly compareC4’s, neighbours and links included', () => {
  const a = view([part('x', 'X', files(4, 'x')), part('y', 'Y', files(4, 'y'))], [link('x', 'db', 2), link('x', 'pay', 1), link('x', 'y', 1)], { neighbors: [around('db', 'datastore'), around('pay')] });
  const b = view([part('x', 'X', files(5, 'x')), part('z', 'Z', files(4, 'z'))], [link('x', 'db', 9), link('x', 'z', 1)], { neighbors: [around('db', 'datastore')] });
  const before = structuredClone([a, b]), pair = pairOf(a, b), want = compareC4(a, b), c = countsOf(pair);
  assert.deepEqual(pair.diff, want); assert.deepEqual([a, b], before, 'the views are read, not changed');
  const t = tally(want.rows);
  for (const k of ['added', 'removed', 'modified']) { assert.equal(c.parts[k] + c.around[k], t[`node:${k}`] ?? 0, k); assert.equal(c.links[k], t[`edge:${k}`] ?? 0, k); }
  assert.equal(changesOf(pair).length, want.rows.filter(r => r.change !== 'same').length, 'none is left out of the list');
  assert.equal(c.around.removed, 1, 'the payment service is no longer tied to this application, and that is counted');
  assert.equal(changesOf(pair).find(i => i.row.name === 'pay').reading, 'far', 'said as a tie not seen, not as a service that is gone');
});

test('a link whose evidence changed is modified and says which field, before and after', () => {
  const of = n => view([part('x', 'X', files(3, 'x')), part('y', 'Y', files(3, 'y'))], [link('x', 'y', n)]);
  const pair = pairOf(of(3), of(300)), edge = pair.diff.rows.find(r => r.type === 'edge');
  assert.equal(edge.change, 'modified');
  assert.ok(edge.fields.length, 'a modified row always says what is different');
  assert.deepEqual([edge.fields[0].before.join(), edge.fields[0].after.join()], ['3', '300']);
  for (const p of [pair, orders()]) for (const r of p.diff.rows) if (r.change === 'modified') assert.ok(r.fields.length, r.name);
});

test('three findings are kept apart: structure, only the inside, nothing found', () => {
  const x = part('x', 'X', files(6, 'x')), y = part('y', 'Y', files(4, 'y'));
  const base = view([x, y], [link('x', 'y')]);
  assert.equal(verdictOf(countsOf(pairOf(base, structuredClone(base)))), 'none');
  const grown = countsOf(pairOf(base, view([part('x', 'X', files(7, 'x')), y], [link('x', 'y')])));
  assert.equal(verdictOf(grown), 'inside', 'one more file in a part is a change, though nothing came or went');
  assert.equal(grown.parts.modified, 1);
  assert.equal(verdictOf(countsOf(pairOf(base, view([x, y], [link('x', 'y', 5)])))), 'inside', 'so is a link that rests on other code');
  assert.equal(verdictOf(countsOf(pairOf(base, view([x, y], [])))), 'structure', 'a link that went is structure');
  assert.equal(verdictOf(countsOf(pairOf(base, view([x, y], [link('x', 'y')], { neighbors: [around('mail')] })))), 'structure');
});

test('wording a comparison changes no class, no count and no evidence', () => {
  const pair = orders(), worded = wordedPair(pair, v => ({ ...v, components: v.components.map(c => ({ ...c, name: `Tên ${c.name}`, responsibility: Math.random().toString() })), relationships: v.relationships.map(r => ({ ...r, label: 'gọi' })) }));
  assert.deepEqual(worded.diff.rows.map(r => [r.id, r.change, r.fields]), pair.diff.rows.map(r => [r.id, r.change, r.fields]));
  assert.deepEqual(countsOf(worded), countsOf(pair));
  assert.ok(worded.diff.rows.filter(r => r.type === 'node').every(r => r.name.startsWith('Tên ')));
  assert.ok(worded.diff.links.every(l => l.label === 'gọi'));
});

test('drawing fewer parts changes what is drawn, not what is counted', () => {
  const many = Array.from({ length: 30 }, (_, i) => part(`o${i}`, `O${i}`, files(2, `o${i}`)));
  const pair = pairOf(view(many), view([...many, part('n', 'N', files(9, 'n'))])), items = changesOf(pair), count = structuredClone(countsOf(pair));
  const { ids, total } = partsShown(pair, items, 6), d = pairDrawing(pair, ids, say, { aspect: 2, maxWires: 5 });
  assert.equal(total, 31); assert.equal(d.parts.total, 31); assert.equal(d.parts.shown, 6);
  assert.deepEqual(countsOf(pair), count);
  for (const c of d.cards) assert.equal(c.change, pair.diff.rows.find(r => keysOf(pair)(r.id) === c.id).change);
});

test('the change being told stays the same one when the view switches between simple and expert', () => {
  const a = view([part('x', 'X', files(6, 'x')), part('y', 'Y', files(4, 'y')), part('w', 'W', files(4, 'w'))], [link('x', 'y'), link('w', 'y')]);
  const b = view([part('x', 'X', files(7, 'x')), part('y', 'Y', files(4, 'y')), part('w', 'W', files(4, 'w')), part('n', 'N', files(9, 'n')), part('q', 'Q', files(5, 'q'))], [link('x', 'y', 4), link('n', 'y'), link('q', 'n')]);
  const pair = pairOf(a, b), items = changesOf(pair), keyOf = keysOf(pair);
  let differ = 0;
  for (const i of items) {
    const told = keyOf(i.row.id), simple = stepsOf(pair, items, false, keyOf, told), expert = stepsOf(pair, items, true, keyOf, told);
    const s = toldAt(simple, keyOf, told), e = toldAt(expert, keyOf, told);
    assert.equal(simple[s], i); assert.equal(expert[e], i);
    if (s !== e) differ++;
  }
  assert.ok(differ > 0, 'the places do differ, which is why a place is not what is remembered');
  assert.equal(new Set(items.map(i => keyOf(i.row.id))).size, items.length, 'no two changes share a name');
  assert.equal(toldAt(items, keyOf, 'not-in-this-pair'), -1, 'a change this pair does not have selects nothing, never another one');
});

test('when snapshots are changed faster than they are read, only the last one asked for is put on screen', async () => {
  const seen = [], gate = {}, line = lastAsked(v => seen.push(v));
  for (const k of ['a', 'b', 'c']) line.ask(() => new Promise(r => { gate[k] = () => r(k); }));
  gate.c(); await new Promise(r => setTimeout(r)); gate.a(); gate.b(); await new Promise(r => setTimeout(r));
  assert.deepEqual(seen, ['c'], 'late answers to earlier questions are dropped, whatever the order they come in');
  line.ask(() => new Promise(r => { gate.d = () => r('d'); })); line.stop(); gate.d(); await new Promise(r => setTimeout(r));
  assert.deepEqual(seen, ['c'], 'nothing is put on a page that was left');
});

test('Time: everything beside the drawing is read from the frame drawn, not from the commits asked for', () => {
  const src = readFileSync(new URL('../src/hybrid/screens/Time.tsx', import.meta.url), 'utf8');
  const evidence = readFileSync(new URL('../src/hybrid/parts/Evidence.tsx', import.meta.url), 'utf8');
  assert.match(src, /const fa = frame\?\.a \?\? from, fb = frame\?\.b \?\? to/);
  assert.match(src, /const aside = panelOpen && !pending && frame/, 'no evidence is open while another pair is read');
  assert.match(evidence, /const \{ a, b, pair, level \} = frame/);
  assert.doesNotMatch(evidence, /\b(from|to)\.(id|hash|fullHash)/);
});

test('a reading order is shown only for the snapshot and commit it was made for', () => {
  const full = '5efb9b8aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', step = { id: 's1', hash: '5efb9b8', fullHash: full };
  assert.equal(guideFits({ snapshot: { id: 's1', hash: '5efb9b8' } }, step), true);
  assert.equal(guideFits({ snapshot: { id: 's0', hash: '5efb9b8' } }, step), false, 'another snapshot of the same commit');
  assert.equal(guideFits({ snapshot: { id: 's1', hash: '5efb9b9' } }, step), false);
  assert.equal(guideFits({ snapshot: undefined }, step), false);
  assert.equal(sameCommit(full, `${full.slice(0, 12)}${'b'.repeat(28)}`), false, 'full hashes are compared whole');
  assert.equal(sameCommit('5ef', full), false, 'too short to name one commit');
  assert.equal(sameCommit(undefined, full), false);
});

const system = () => ({ elements: [{ ...root, id: 'web', kind: 'web-app' }, { ...root }, { ...around('db', 'datastore'), outside: false }, ...['mail', 'git', 'jira', 'pay'].map(id => around(id))],
  relationships: [link('web', 'api', 4), link('api', 'db', 9), link('api', 'mail', 2), link('api', 'git', 5), link('api', 'jira', 1), link('api', 'pay', 1), link('web', 'git', 1)], focus: [], limitations: [], provenance });

test('gathering the services outside loses nothing, adds nothing, and can be undone', () => {
  const v = system(), o = { aspect: 2, maxParts: 20, maxWires: 40, all: false };
  const apart = drawingOf(v, say, o), one = drawingOf(v, say, { ...o, gather: true }), group = one.cards.find(c => c.group);
  assert.deepEqual([...one.cards.filter(c => !c.group), ...group.group].map(c => c.id).sort(), v.elements.map(e => e.id).sort());
  assert.deepEqual(one.wires.flatMap(w => w.group ?? [w]).map(w => w.id).sort(), v.relationships.map(r => r.id).sort());
  assert.equal(one.wires.filter(w => w.group).reduce((n, w) => n + w.weight, 0), 10, 'the evidence of its lines is added up');
  assert.deepEqual(apart.cards.map(c => c.id).sort(), v.elements.map(e => e.id).sort());
  assert.ok(!drawingOf(v, say, { ...o, gather: true, keep: 'jira' }).cards.some(c => c.group), 'a service being looked at is not put away');
  assert.ok(!drawingOf(v, say, { ...o, gather: true, wire: 'api>pay' }).cards.some(c => c.group), 'nor is one whose link is');
  const inward = { ...v, relationships: [...v.relationships, link('jira', 'api')] };
  assert.ok(!drawingOf(inward, say, { ...o, gather: true }).cards.some(c => c.group), 'a service that calls in is not drawn as one only called');
  assert.equal(gathered(apart.cards.slice(0, 5), [], say).cards.length, 5, 'a few stay apart');
});

test('the middle of the map is the part with the most links, and there is none when two have as many', () => {
  const cards = system().elements.map(e => ({ id: e.id })), wires = system().relationships;
  assert.deepEqual(hubOf(cards, wires), { id: 'api', links: 6 });
  const even = ['a', 'b', 'c', 'd'].map(id => ({ id })), ring = [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'a'], ['a', 'c'], ['b', 'd']].map(([source, target]) => ({ source, target }));
  assert.equal(hubOf(even, ring), undefined);
});

test('uses that belong to no part are counted, so a missing tie is not told as a service that is gone', () => {
  const v = view([], [], { unattributed: [{ neighbor: 'pay', items: 2, reason: 'unassigned-files' }, { neighbor: 'db', items: 5, reason: 'unassigned-files' }] });
  assert.equal(unplaced(v, 'pay'), 2); assert.equal(unplaced(v, 'mail'), 0); assert.equal(unplaced(view([]), 'pay'), 0);
});
