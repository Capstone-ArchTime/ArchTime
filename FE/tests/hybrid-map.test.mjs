// From a step of a journey to the architecture and back (docs/hybrid-redesign/phase-3.3): the application, the part and
// the line of code are the ones the flow and the C4 view of that snapshot name, and where there is none it is said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './register-tsx.mjs';
import { keptWalk, startWalk, branchWalk, stepWalk } from '../src/features/c4/journey-walk.ts';
import { wayColumns } from '../src/hybrid/lib/arrange.ts';
import { drawingOf } from '../src/hybrid/lib/drawing.ts';
import { clashOf, fitOf, readingOf, sameCommit } from '../src/hybrid/lib/match.ts';
import { ROLE_ART, roleOf, wordsApart } from '../src/hybrid/lib/role.ts';
import { parseHash } from '../src/features/architecture/url-state.ts';
import { findIn, homeOf, isAsked, numbersOf, pinned, pointsOf, routeOn, stopOf, tripIn, wayBack } from '../src/hybrid/lib/trip.ts';
const { MAP } = await import('../src/hybrid/pilot/map-words.ts');
const { asksOf, forget, read } = await import('../src/hybrid/data/useAnswer.ts');

const provenance = { source: 'analysis', analysisVersion: '1', snapshot: { hash: 'h' }, generatedAt: '', notes: [] };
const el = (id, kind, over = {}) => ({ id, key: id, name: id, kind, technology: [], outside: false, basis: 'INFERENCE', evidence: [], drillable: kind === 'api' || kind === 'web-app', ...over });
const web = el('web', 'web-app'), api = el('api', 'api'), db = el('store-mongo', 'database', { key: 'store:mongo' }), git = el('ext:git', 'external', { outside: true });
const part = (id, ...files) => ({ id, name: id, responsibility: '', basis: 'INFERENCE', members: files.map(path => ({ path, lines: 1 })) });
const rel = (source, target) => ({ id: `${source}>${target}`, source, target, label: '1', type: 'import', detection: 'x', basis: 'INFERENCE', metrics: [], evidenceCount: 1 });
const c2 = { elements: [web, api, db, git], relationships: [rel('web', 'api'), rel('api', 'store-mongo')], limitations: [], provenance };
const c3 = { container: api, components: [part('entry', 'be/routes.ts', 'be/ctl.ts'), part('work', 'be/work.ts'), part('data', 'be/repo.ts'), part('rest', 'be/x.ts')], neighbors: [web, db], relationships: [rel('web', 'entry'), rel('entry', 'work'), rel('data', 'work'), rel('data', 'store-mongo')], focus: [], limitations: [], provenance, mapping: { source: 'proposed', generator: 'g', algorithmVersion: '1' } };
const c3web = { ...c3, container: web, components: [part('pages', 'fe/Page.tsx'), part('calls', 'fe/api.ts')], neighbors: [api], relationships: [rel('pages', 'calls'), rel('calls', 'api')] };

const node = (id, kind, over) => ({ id, kind, name: id, basis: 'FACT', ...over });
const nodes = [
  node('screen', 'screen', { containerId: 'web', file: 'fe/Page.tsx', startLine: 3 }), node('client', 'function', { containerId: 'web', file: 'fe/api.ts', startLine: 9 }),
  node('ctl', 'handler', { containerId: 'api', componentId: 'entry', file: 'be/ctl.ts', startLine: 20 }), node('svc', 'method', { containerId: 'api', componentId: 'work', file: 'be/work.ts', startLine: 30 }),
  node('repo', 'method', { containerId: 'api', componentId: 'data', file: 'be/repo.ts', startLine: 40 }), node('Doc', 'model', {}), node('store:mongo', 'datastore', {}), node('git', 'external', {}), node('huh', 'unresolved', {}),
];
const edge = (source, target, kind = 'CALLS', at) => ({ id: `${source}-${target}`, source, target, kind, at });
const edges = [edge('screen', 'client'), edge('client', 'ctl'), edge('ctl', 'svc', 'CALLS', { file: 'be/ctl.ts', line: 22, code: 'svc.run()' }), edge('svc', 'repo'), edge('repo', 'Doc', 'DATABASE_READ', { file: 'be/repo.ts', line: 41, code: 'Doc.find()' }), edge('Doc', 'store:mongo', 'STORED_IN'), edge('svc', 'huh', 'CALLS', { file: 'be/work.ts', line: 33 }), edge('svc', 'git', 'EXTERNAL_API', { file: 'be/work.ts', line: 35 })];
const by = new Map(nodes.map(n => [n.id, n]));
const steps = (...ids) => ids.map((id, i) => ({ node: by.get(id), via: i ? edges.find(e => e.target === id && ids[i - 1] === e.source) : undefined }));
const placed = (elements, ...ids) => pointsOf(steps(...ids), { nodes, edges }, elements);
const stops = (elements, ...ids) => placed(elements, ...ids).map(p => ({ title: p.name, art: 'gears', place: 'server', points: [p] }));
const WAY = ['screen', 'client', 'ctl', 'svc', 'repo', 'Doc'];

test('a step of code goes to its application, its part and its own line', () => {
  const [, , , svc] = placed(c2.elements, ...WAY);
  assert.deepEqual([svc.container, svc.component], ['api', 'work']);
  assert.deepEqual(svc.lines, [{ what: 'written', file: 'be/work.ts', line: 30 }, { what: 'called', file: 'be/ctl.ts', line: 22, code: 'svc.run()' }]);
  assert.deepEqual(findIn(c2, svc), { id: 'api', why: undefined });
  assert.deepEqual(findIn(c3, svc), { id: 'work', why: undefined });
});

test('a step of the web application, which names only its file, goes to the part holding that file', () => {
  const [screen, client] = placed(c2.elements, ...WAY);
  assert.equal(screen.component, undefined);
  assert.equal(findIn(c3web, screen).id, 'pages');
  assert.equal(findIn(c3web, client).id, 'calls');
  assert.equal(findIn(c3, screen).id, 'web', 'seen from the server, it is the web application beside it');
});

test('data goes to the store the flow keeps it in, with the line that reads it', () => {
  const doc = placed(c2.elements, ...WAY).at(-1);
  assert.equal(doc.element, 'store-mongo');
  assert.deepEqual(doc.lines, [{ what: 'read', file: 'be/repo.ts', line: 41, code: 'Doc.find()' }]);
  for (const v of [c2, c3]) assert.deepEqual(findIn(v, doc), { id: 'store-mongo' });
});

test('what has no place says why, and only the code that calls it is shown', () => {
  const huh = placed(c2.elements, 'ctl', 'svc', 'huh').at(-1);
  assert.deepEqual(findIn(c3, huh), { id: 'work', why: 'unresolved' });
  assert.deepEqual(huh.lines, [{ what: 'unresolved', file: 'be/work.ts', line: 33 }]);
  assert.deepEqual(findIn(c3, placed([web, api, db], 'ctl', 'svc', 'git').at(-1)), { id: 'work', why: 'outside' }, 'a service the applications read do not hold');
  assert.deepEqual(findIn(c3, placed([web, api, git], ...WAY).at(-1)), { id: 'data', why: 'outside' }, 'a store they do not hold');
  const svc = placed(c2.elements, ...WAY)[3];
  assert.deepEqual(findIn({ ...c3, components: c3.components.filter(c => c.id !== 'work') }, svc), { id: undefined, why: 'not-grouped' });
  assert.deepEqual(findIn({ ...c2, elements: [web, db] }, svc), { id: undefined, why: 'no-container' });
  assert.deepEqual(findIn({ ...c3, neighbors: [db] }, placed(c2.elements, ...WAY)[0]), { why: 'no-container' });
  // Every reason has words of its own, in both languages.
  for (const words of [MAP.en, MAP.vi]) for (const why of ['unresolved', 'outside', 'no-container', 'not-grouped', 'store']) assert.ok(words[`why_${why}`], why);
  for (const kind of ['written', 'called', 'read', 'write', 'use', 'out', 'unresolved']) assert.ok(MAP.en[`ln_${kind}`] && MAP.vi[`ln_${kind}`], kind);
});

test('the way is joined only where the drawing has the relation; the opposite one is said, not used', () => {
  const r = routeOn(c3, stops(c2.elements, ...WAY));
  assert.deepEqual([...r.cards], [['web', [0, 1]], ['entry', [2]], ['work', [3]], ['data', [4]], ['store-mongo', [5]]]);
  assert.deepEqual(r.hops.map(h => [h.from, h.to, h.wire, h.against]), [['web', 'entry', 'web>entry', false], ['entry', 'work', 'entry>work', false], ['work', 'data', undefined, true], ['data', 'store-mongo', 'data>store-mongo', false]]);
  const none = routeOn({ ...c3, relationships: [] }, stops(c2.elements, ...WAY));
  assert.ok(none.hops.every(h => !h.wire && !h.against));
  assert.deepEqual(r.at.map(f => f.id), ['web', 'web', 'entry', 'work', 'data', 'store-mongo']);
  assert.equal(homeOf(stops(c2.elements, ...WAY)[5]), 'api', 'the inside that shows a data step is the one that uses it');
});

test('the numbers at a card', () => {
  assert.equal(numbersOf([0, 1, 2, 5]), '1–3, 6');
  assert.equal(numbersOf([3]), '4');
});

test('a way is laid out from left to right in its own order, every part still drawn', () => {
  const ids = c3.components.map(c => c.id), way = ['web', 'entry', 'work', 'data', 'store-mongo'];
  const d = drawingOf(c3, { files: n => `${n}`, kind: k => k, outside: n => `${n}` }, { aspect: 2, maxParts: 12, maxWires: 14, all: false, around: new Set(['web', 'store-mongo']), size: 'tall', way, keep: way });
  const x = id => d.plan.cards.find(c => c.id === id).x;
  for (let i = 1; i < way.length; i++) assert.ok(x(way[i - 1]) < x(way[i]), `${way[i - 1]} before ${way[i]}`);
  for (const id of ids) assert.ok(d.cards.some(c => c.id === id), id);
  const boxes = d.plan.cards;
  for (const a of boxes) for (const b of boxes) if (a.id < b.id) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.id} covers ${b.id}`);
  assert.equal(wayColumns(ids, ['entry'], 3), undefined);
  assert.equal(wayColumns(['a', 'b', 'c', 'd', 'e', 'f'], ['a', 'b', 'c', 'd', 'e', 'f'], 3), undefined, 'too long to read in one line');
});

test('a relation of the way is drawn whatever the limit on relations', () => {
  const ids = Array.from({ length: 9 }, (_, i) => `p${i}`);
  const dense = { ...c3, components: ids.map(i => part(i, `${i}.ts`)), neighbors: [], relationships: ids.flatMap(a => ids.filter(b => b !== a).map(b => ({ ...rel(a, b), evidenceCount: a === 'p0' && b === 'p8' ? 1 : 50 }))) };
  const o = { aspect: 2, maxParts: 12, maxWires: 14, all: false }, say = { files: n => `${n}`, kind: k => k, outside: n => `${n}` };
  assert.ok(!drawingOf(dense, say, o).wires.some(w => w.id === 'p0>p8'));
  assert.ok(drawingOf(dense, say, { ...o, wires: new Set(['p0>p8']) }).wires.some(w => w.id === 'p0>p8'));
});

const trip = { v: 1, question: 'q', snapshotId: 's1', hash: 'h', stops: stops(c2.elements, ...WAY), at: 2, idx: 4, back: '/w?c4=flows#project=p&snapshot=s1', left: { walk: {} } };
test('what travels in the history entry is read back, and nothing else is', () => {
  assert.deepEqual(tripIn({ trip }), trip);
  assert.equal(tripIn({ trip: { ...trip, at: 99 } }).at, 5);
  assert.equal(tripIn({ trip: { ...trip, at: -1 } }).at, -1, 'the whole way');
  for (const bad of [null, undefined, {}, { trip: null }, { trip: { ...trip, v: 2 } }, { trip: { ...trip, stops: [] } }, { trip: { ...trip, back: undefined } }]) assert.equal(tripIn(bad), undefined);
  assert.deepEqual(tripIn(structuredClone({ trip })), trip, 'it can be stored in the history');
  assert.equal(pinned('#project=p&snapshot=old', 's1', 'p'), '#project=p&snapshot=s1');
  assert.equal(pinned('#project=p', 's1', 'p'), '#project=p&snapshot=s1');
  // Start, the menus and the organization page open the workspace with no hash at all: the moment must still be read there.
  for (const hash of ['', '#', '#focus=a']) assert.deepEqual([parseHash(pinned(hash, 's1', 'p')).project, parseHash(pinned(hash, 's1', 'p')).snapshot], ['p', 's1'], hash);
});

test('the way back is the entry left when it is behind this one, else its address with what it kept', () => {
  assert.equal(wayBack(trip, 5), -1);
  assert.equal(wayBack(trip, 8), -4);
  for (const now of [undefined, null, 4, 0]) assert.deepEqual(wayBack(trip, now), { to: trip.back, state: trip.left });
  assert.deepEqual(wayBack({ ...trip, idx: undefined }, 9), { to: trip.back, state: trip.left });
});

test('a journey left for the map opens where it was: the branch, the step and the way back from the branch', () => {
  const flow = { snapshotId: 's1', entry: { id: 'e' }, edges };
  const walk = branchWalk(stepWalk(startWalk(['client-ctl', 'ctl-svc', 'svc-repo']), 2), edges.find(e => e.id === 'svc-huh'), 2);
  const state = structuredClone({ walk: { walk, snapshotId: 's1', entry: 'e' } }), kept = keptWalk(state, flow);
  assert.deepEqual(kept, walk);
  assert.equal(kept.at, 3);
  assert.equal(kept.back.length, 1);
  for (const other of [{ ...flow, snapshotId: 's2' }, { ...flow, entry: { id: 'f' } }, { ...flow, edges: edges.filter(e => e.id !== 'svc-huh') }, { ...flow, edges: edges.filter(e => e.id !== 'svc-repo') }]) assert.equal(keptWalk(state, other), undefined);
  for (const none of [null, undefined, {}, { walk: {} }]) assert.equal(keptWalk(none, flow), undefined);
});

test('a part with no signal is not given a role', () => {
  const of = (totals, basis = 'INFERENCE') => roleOf({ basis, totals });
  assert.equal(roleOf(undefined), 'unknown');
  assert.equal(of({ route: 9 }, 'UNKNOWN'), 'unknown');
  assert.equal(of({}), 'unknown');
  assert.equal(of({ route: 4, useCase: 2 }), 'entry');
  assert.equal(of({ repository: 3, read: 9 }), 'data');
  assert.equal(of({ useCase: 5, integration: 1 }), 'logic');
  assert.equal(of({ integration: 5, service: 1 }), 'outside');
  assert.equal(of({ screen: 4, action: 9 }), 'screens');
  assert.equal(of({ action: 9 }), 'actions');
  assert.equal(of({ symbol: 9 }), 'code');
  for (const role of Object.keys(ROLE_ART)) assert.ok(MAP.en[`role_${role}`] && MAP.vi[`role_${role}`], role);
});

test('both languages say the same things', () => {
  const plain = o => Object.keys(o).filter(k => !k.endsWith('_one')).sort();
  assert.deepEqual(plain(MAP.vi), plain(MAP.en));
  for (const k of plain(MAP.en)) assert.deepEqual([...MAP.vi[k].matchAll(/\{(\w+)\}/g)].map(x => x[1]).sort(), [...MAP.en[k].matchAll(/\{(\w+)\}/g)].map(x => x[1]).sort(), k);
});

// ---- 3.3.1: nothing is lit over a gap ----
/** Four parts in a line of calls; the drawing also happens to join a to c. */
const abcd = (without = [], extra = []) => ({ ...c3, components: ['a', 'b', 'c', 'd'].filter(id => !without.includes(id)).map(id => part(id, `${id}.ts`)), neighbors: [], relationships: [rel('a', 'b'), rel('b', 'c'), rel('c', 'd'), rel('a', 'c'), ...extra].filter(r => !without.includes(r.source) && !without.includes(r.target)) });
const at = (id, over = {}) => ({ name: id, kind: 'method', basis: 'FACT', node: id, container: 'api', component: id, file: `${id}.ts`, lines: [{ what: 'written', file: `${id}.ts`, line: 1 }], ...over });
const stop = (...points) => ({ title: 't', art: 'gears', place: 'server', points: points.map(p => (typeof p === 'string' ? at(p) : p)) });
const lit = r => r.hops.map(h => h.wire ?? null);

test('a step that is not on the drawing breaks the way: what is before it is not joined to what is after', () => {
  const whole = routeOn(abcd(), [stop('a'), stop('b'), stop('c'), stop('d')]);
  assert.deepEqual(lit(whole), ['a>b', 'b>c', 'c>d']);
  const gap = routeOn(abcd(['b']), [stop('a'), stop('b'), stop('c'), stop('d')]);
  assert.ok(abcd(['b']).relationships.some(r => r.id === 'a>c'), 'the drawing does join a to c');
  assert.deepEqual(lit(gap), ['c>d'], 'and it is not lit');
  assert.deepEqual([...gap.cards.keys()], ['a', 'c', 'd'], 'the steps that have a place keep their numbers');
  assert.deepEqual(gap.gaps, [[], [{ name: 'b', why: 'not-grouped' }], [], []]);
  // A scene without a step of its own is a gap too.
  assert.deepEqual(lit(routeOn(abcd(), [stop('a'), stop(), stop('c'), stop('d')])), ['c>d']);
});

test('in a scene of several steps, the one missing is said and is not passed over by the one that is there', () => {
  const r = routeOn(abcd(['b']), [stop('a'), stop('b', 'c'), stop('d')]);
  assert.deepEqual(lit(r), ['c>d']);
  assert.deepEqual(r.at[1], { id: 'c', why: undefined }, 'the scene is shown at the step that has a place');
  assert.deepEqual(r.gaps[1], [{ name: 'b', why: 'not-grouped' }]);
  // The other order: c is reached from a, and what follows b starts again.
  const other = routeOn(abcd(['b']), [stop('a'), stop('c', 'b'), stop('d')]);
  assert.deepEqual(lit(other), ['a>c']);
  assert.deepEqual(other.gaps[1].map(g => g.name), ['b']);
});

test('a call that goes nobody knows where marks its caller as the caller, and the way ends there', () => {
  const huh = at('a', { name: 'huh', node: 'huh', miss: 'unresolved' });
  const r = routeOn(abcd(), [stop('a'), stop(huh), stop('c'), stop('d')]);
  assert.deepEqual([...r.cards], [['a', [0]], ['c', [2]], ['d', [3]]], 'the caller is not the step');
  assert.deepEqual([...r.calls], [['a', [1]]]);
  assert.deepEqual(lit(r), ['c>d']);
  assert.deepEqual(r.at[1], { id: 'a', why: 'unresolved' });
});

test('only the opposite relation: nothing lit, and the way goes on from there', () => {
  const back = { ...abcd(), relationships: [rel('b', 'a'), rel('b', 'c')] };
  const r = routeOn(back, [stop('a'), stop('b'), stop('c')]);
  assert.deepEqual(r.hops.map(h => [h.wire, h.against]), [[undefined, true], ['b>c', false]]);
});

// ---- the evidence opens its own step ----
test('evidence is told by its own box and call: two steps in one part are two steps', () => {
  const placedStops = stops(c2.elements, ...WAY), two = [stop(at('a', { node: 'x', edge: 'e1' })), stop(at('a', { node: 'y', edge: 'e2' })), stop('b'), stop(at('a', { node: 'z', edge: 'e4' }))];
  assert.equal(stopOf(two, { node: 'y', edge: 'e2' }), 1);
  assert.equal(stopOf(two, { node: 'z', edge: 'e4' }), 3, 'a way that comes back to the same part later');
  assert.equal(stopOf(two, { node: 'y', edge: 'e2', scene: 1 }), 1);
  assert.equal(stopOf(two, { node: 'y', edge: 'e2', scene: 0 }), undefined, 'never the first one of the part');
  assert.equal(stopOf(two, { node: 'y', edge: 'another-call' }), undefined, 'the same function, called from another branch, is not this step');
  assert.equal(stopOf(two, { node: 'elsewhere' }), undefined);
  assert.deepEqual(placedStops.map(s => stopOf(placedStops, s.points[0])), [0, 1, 2, 3, 4, 5], 'every step of a real way finds itself');
  const merged = stop(at('a', { node: 'x' }), at('a', { node: 'y' }));
  assert.equal(merged.points.findIndex(p => isAsked(p, { node: 'y' })), 1);
});

test('a step says which call it goes on by, from the line the flow recorded', () => {
  const [, , ctl, svc] = placed(c2.elements, ...WAY);
  assert.deepEqual(ctl.calls, { name: 'svc', file: 'be/ctl.ts', line: 22, code: 'svc.run()' });
  assert.equal(svc.calls, undefined, 'no line recorded: nothing said');
  const all = steps(...WAY);
  assert.equal(pointsOf([all[2]], { nodes, edges }, c2.elements, all[3])[0].calls.line, 22, 'also when the next step is in the next scene');
  assert.equal(pointsOf([all[2]], { nodes, edges }, c2.elements)[0].calls, undefined);
  assert.equal(placed(c2.elements, 'ctl', 'svc', 'huh')[1].calls, undefined, 'a call that goes nowhere known is not told as one that does');
});

// ---- the answers are of the same code ----
const A = 'a'.repeat(40), B = 'b'.repeat(40);
const readAt = (v, commit, over = {}) => ({ ...v, provenance: { ...provenance, snapshot: { hash: commit.slice(0, 7) }, repository: { url: 'u', commit } }, ...over });
const root = (commit, snapshotId) => readAt(c2, commit, { analysis: { snapshotId, fullHash: commit, computedAt: '', durationMs: 1 } });

test('two commits are the same by what both of them give', () => {
  assert.equal(sameCommit(A, A), true);
  assert.equal(sameCommit(A, A.slice(0, 7)), true, 'older data has the short one');
  assert.equal(sameCommit(A.toUpperCase(), A), true);
  assert.equal(sameCommit(A, B.slice(0, 7)), false);
  assert.equal(sameCommit(A, 'aaa'), false, 'too short to say so');
  for (const none of [undefined, '']) assert.equal(sameCommit(A, none), undefined);
});

test('an answer is refused when it names another snapshot, commit or application than what was asked', () => {
  assert.equal(clashOf(root(A, 's1'), { snapshotId: 's1' }), undefined);
  assert.equal(clashOf(root(A, 's2'), { snapshotId: 's1' }), 'snapshot');
  assert.equal(clashOf(readAt(c3, A), { commit: A, container: 'api' }), undefined);
  assert.equal(clashOf(readAt(c3, B), { commit: A, container: 'api' }), 'commit', 'C2 of A, C3 of B');
  assert.equal(clashOf(readAt(c3web, A), { commit: A, container: 'api' }), 'container', 'the right commit, another application');
  assert.equal(clashOf({ ...root(A, 's1'), provenance: { ...provenance, snapshot: { hash: B.slice(0, 7) } } }, { snapshotId: 's1' }), 'commit', 'an answer that contradicts itself');
  assert.equal(clashOf({ ...c3, provenance: { ...provenance, snapshot: { hash: A.slice(0, 7) } } }, { commit: A, container: 'api' }), undefined, 'older data, by its short commit');
  assert.deepEqual(readingOf(readAt(c2, A)), { snapshotId: undefined, commit: A });
});

test('the steps are placed only on a map read from the code of the journey', () => {
  const t = { snapshotId: 's1', hash: A.slice(0, 7), commit: A };
  assert.equal(fitOf(t, root(A, 's1'), 's1'), 'same');
  assert.equal(fitOf(t, root(A, 's2'), 's2'), 'other');
  assert.equal(fitOf(t, root(B, 's1'), 's1'), 'clash', 'the snapshot asked for, read from other code');
  assert.equal(fitOf({ ...t, commit: undefined }, root(A, 's1'), 's1'), 'same', 'a journey kept before 3.3.1');
  assert.equal(fitOf({ ...t, commit: undefined }, root(B, 's1'), 's1'), 'clash');
  // An answer without its analysis does not name its snapshot: the commit decides, and without one nothing is placed.
  assert.equal(fitOf(t, readAt(c2, A), 's1'), 'same');
  assert.equal(fitOf(t, readAt(c2, B), 's1'), 'clash');
  assert.equal(fitOf(t, readAt(c2, B)), 'other');
  assert.equal(fitOf(t, { ...c2, provenance: { ...provenance, snapshot: { hash: '' } } }, 's1'), 'unknown');
});

test('an answer that does not fit is not kept, and is asked for again', async () => {
  forget();
  const says = [readAt(c3, B), readAt(c3, A)], calls = [];
  const source = { getContainers: async (p, s) => { calls.push(`c2 ${s}`); return { status: 'ready', data: root(A, 's1') }; }, getComponents: async (p, id, s) => { calls.push(`c3 ${id} ${s}`); return { status: 'ready', data: says.shift() ?? readAt(c3, A) }; } };
  const asks = asksOf(source, 'p', 's1', 0), top = await read(asks.system);
  assert.equal(top.status, 'ready');
  const ask = asks.parts(top.data, 'api');
  assert.deepEqual(await read(ask), { status: 'clash', clash: 'commit' });
  assert.equal((await read(ask)).status, 'ready', 'the wrong one was not kept');
  assert.deepEqual(calls, ['c2 s1', 'c3 api s1', 'c3 api s1']);
  assert.notEqual(asksOf(source, 'p', 's1', 1).system.key, asks.system.key, 'asking again is another question');
  assert.notEqual(asks.parts(root(B, 's1'), 'api').key, ask.key, 'the inside of another reading of the system is another answer');
  assert.equal(asks.parts(undefined, 'api').key, '');
  // What the parts do is held to the same.
  const does = { version: '1', fullHash: B, snapshotId: 's1', containerId: 'api', stale: false, partial: false, profiles: [] };
  const work = asksOf({ ...source, getResponsibilities: async () => ({ status: 'ready', data: does }) }, 'p', 's1', 0).work(top.data, 'api');
  assert.deepEqual(['commit', 'container', 'snapshot', undefined], [work.check(does), work.check({ ...does, containerId: 'web' }), work.check({ ...does, snapshotId: 's9', fullHash: A }), work.check({ ...does, fullHash: A })]);
});

test('answers that come late and out of order stay with their own question', async () => {
  forget();
  const waits = {}, source = { getContainers: (p, s) => new Promise(done => { waits[s] = () => done({ status: 'ready', data: root(s === 'a' ? A : B, s) }); }) };
  const a = asksOf(source, 'p', 'a', 0).system, b = asksOf(source, 'p', 'b', 0).system;
  const first = read(a), other = read(b), again = read(a);
  assert.equal(first, again, 'A asked twice while it is on its way is one request');
  waits.b(); assert.equal((await other).data.analysis.snapshotId, 'b');
  waits.a(); assert.equal((await again).data.analysis.snapshotId, 'a');
});

test('parts with one role are told apart by the words of their own names, or not at all', () => {
  const sig = (...names) => names.map(name => ({ kind: 'symbol', name, file: 'f', line: 1 })), p = (id, name, topics, ...names) => ({ id, name, profile: { topics, signals: sig(...names) } });
  const w = wordsApart([
    p('x', 'Domain / Interfaces', ['project', 'member'], 'getProject', 'addProject', 'dropProject', 'memberA', 'memberB'),
    p('y', 'Domain / Tasks', ['task', 'project'], 'task1', 'task2', 'task3', 'projectOfTask'),
    p('z', 'Domain / Onboarding', []), { id: 'n', name: 'No profile' },
  ]);
  assert.deepEqual([...w], [['x', ['project']], ['y', []], ['z', []], ['n', []]], 'said by three names at least, and not what the part is already called');
  const same = wordsApart([p('x', 'X', ['order'], 'order1', 'order2', 'order3'), p('y', 'Y', ['order'], 'orderA', 'orderB', 'orderC')]);
  assert.deepEqual([...same.values()], [[], []], 'a word both have tells neither');
});

test('every new word is in both languages, with the same places to fill', () => {
  const holes = t => [...String(t).matchAll(/\{(\w+)\}/g)].map(x => x[1]).sort().join();
  for (const key of Object.keys(MAP.en).filter(k => !k.endsWith('_one'))) { assert.ok(MAP.vi[key], key); assert.equal(holes(MAP.vi[key]), holes(MAP.en[key]), key); }
});
