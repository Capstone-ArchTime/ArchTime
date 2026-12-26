import test from 'node:test';
import assert from 'node:assert/strict';
import { detectMoves, matchComponents, trackLineages } from '../src/domain/architecture/matching.ts';

const files = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}/F${i}.java`);
const comp = (id, memberIds, name = id) => ({ id, name, memberIds });
const kinds = m => m.changes.map(c => `${c.kind}:${c.before.join('+')}>${c.after.join('+')}`);

test('a component that keeps its files is kept, and a new name makes it renamed', () => {
  const order = files('order', 5), pay = files('pay', 4);
  const m = matchComponents([comp('order', order, 'Orders'), comp('pay', pay, 'Payments')],
    [comp('orders-x', order, 'orders'), comp('billing', pay, 'Billing')]);
  assert.deepEqual(kinds(m), ['kept:order>orders-x', 'renamed:pay>billing']);
  assert.deepEqual(m.successor, { order: 'orders-x', pay: 'billing' });
  assert.equal(m.links[0].forward, 1);
  assert.equal(m.links[0].backward, 1);
  assert.deepEqual(m.links[0].shared, [...order].sort());
});

test('ids are not trusted: the same id over different files is not a match', () => {
  const m = matchComponents([comp('core', ['a/Alpha.java', 'a/Beta.java'])], [comp('core', ['b/Gamma.java', 'b/Delta.java'])]);
  assert.deepEqual(kinds(m), ['removed:core>', 'added:>core']);
  assert.equal(m.changes[0].reason, 'deleted');
  assert.equal(m.changes[1].reason, 'new-files');
});

test('one component spread over several is a split; the biggest part continues it', () => {
  const all = files('shop', 10);
  const m = matchComponents([comp('shop', all)], [comp('cart', all.slice(0, 3)), comp('catalog', all.slice(3, 10))]);
  assert.deepEqual(kinds(m), ['split:shop>cart+catalog']);
  assert.deepEqual(m.successor, { shop: 'catalog' });
});

test('several components gathered into one is a merge, including a small one absorbed by a big one', () => {
  const big = files('svc', 20), small = files('helper', 2);
  const m = matchComponents([comp('svc', big), comp('helper', small)], [comp('services', [...big, ...small])]);
  assert.deepEqual(kinds(m), ['merged:helper+svc>services']);
  assert.equal(m.links.find(l => l.before === 'helper').backward, 0.0909);
  assert.deepEqual(m.successor, { helper: null, svc: 'services' });
});

test('a few files changing component is not a structural change', () => {
  const a = files('a', 10), b = files('b', 30);
  const m = matchComponents([comp('a', a, 'A'), comp('b', b, 'B')], [comp('a2', a.slice(2), 'A'), comp('b2', [...b, ...a.slice(0, 2)], 'B')]);
  assert.deepEqual(kinds(m), ['kept:a>a2', 'kept:b>b2']);
  assert.ok(!m.links.some(l => l.before === 'a' && l.after === 'b2'));
});

test('a component whose files scatter with no clear destination is dissolved, and one assembled from scraps is added', () => {
  const a = files('a', 10), b = files('b', 10), c = files('c', 4);
  const m = matchComponents([comp('a', a), comp('b', b), comp('c', c)],
    [comp('a', [...a, c[0], c[1]]), comp('b', [...b, c[2]]), comp('mix', [c[3], ...files('new', 1)])]);
  const removed = m.changes.find(x => x.kind === 'removed');
  assert.deepEqual(removed, { kind: 'removed', before: ['c'], after: [], reason: 'dissolved' });
  assert.ok(m.changes.some(x => x.kind === 'kept' && x.before[0] === 'a'));
  assert.deepEqual(m.changes.find(x => x.after[0] === 'mix'), { kind: 'added', before: [], after: ['mix'], reason: 'assembled' });
});

test('a component split exactly in half has no majority successor', () => {
  const c = files('c', 4), a = files('a', 6), b = files('b', 6);
  const m = matchComponents([comp('c', c), comp('a', a), comp('b', b)], [comp('a', [...a, ...c.slice(0, 2)]), comp('b', [...b, ...c.slice(2)])]);
  assert.deepEqual(m.changes.find(x => x.before[0] === 'c'), { kind: 'removed', before: ['c'], after: [], reason: 'dissolved' });
});

test('many-to-many regrouping is reported as one restructuring', () => {
  // x splits into p and q, and y is folded into q as well.
  const x = files('x', 6), y = files('y', 2);
  const m = matchComponents([comp('x', x), comp('y', y)], [comp('p', x.slice(0, 3)), comp('q', [...x.slice(3), ...y])]);
  assert.deepEqual(kinds(m), ['restructured:x+y>p+q']);
});

test('a component that mostly gained new files still continues the one it grew from', () => {
  const core = files('core', 4);
  const m = matchComponents([comp('core', core, 'Core')], [comp('core', [...core, ...files('fresh', 12)], 'Core')]);
  assert.deepEqual(kinds(m), ['kept:core>core']);
  assert.equal(m.links[0].backward, 0.25);
});

test('a file that moved to another folder keeps linking its component', () => {
  const before = ['src/old/OrderService.java', 'src/old/OrderRepository.java', 'src/old/OrderController.java'];
  const after = ['src/orders/OrderService.java', 'src/orders/OrderRepository.java', 'src/orders/OrderController.java'];
  const m = matchComponents([comp('old', before)], [comp('orders', after)]);
  assert.deepEqual(kinds(m), ['renamed:old>orders']);
  assert.equal(m.files.moved, 3);
  assert.deepEqual(m.files, { common: 0, added: 0, removed: 0, moved: 3 });
  const off = matchComponents([comp('old', before)], [comp('orders', after)], { detectMoves: false });
  assert.deepEqual(kinds(off), ['removed:old>', 'added:>orders']);
});

test('moves are only inferred from unique, specific file names', () => {
  assert.deepEqual(detectMoves(['a/index.ts', 'a/Order.java'], ['b/index.ts', 'b/Order.java']), [{ from: 'a/Order.java', to: 'b/Order.java' }]);
  assert.deepEqual(detectMoves(['a/Order.java', 'c/Order.java'], ['b/Order.java']), []);
});

test('a given list of moves replaces the search by names: files with a new or a common name count as moved', () => {
  const before = ['old/OrderService.ts', 'old/index.ts', 'old/Price.ts'];
  const after = ['sales/SaleService.ts', 'sales/index.ts', 'sales/Price.ts'];
  const moves = before.map((from, i) => ({ from, to: after[i] })).slice(0, 2);
  const m = matchComponents([comp('old', before)], [comp('sales', after)], { moves });
  assert.deepEqual(kinds(m), ['renamed:old>sales']);
  assert.deepEqual(m.moves, [{ from: 'old/OrderService.ts', to: 'sales/SaleService.ts' }, { from: 'old/index.ts', to: 'sales/index.ts' }]
    .sort((a, b) => (a.from < b.from ? -1 : 1)), 'Price.ts has the same unique name, but the list does not have it');
  assert.deepEqual(m.files, { common: 0, added: 1, removed: 1, moved: 2 });
  assert.equal('moveSource' in m, false, 'who made the list is for the caller to say');
  // The list counts whatever detectMoves says; an empty one says that nothing moved, and none at all leaves it to the names.
  assert.deepEqual(matchComponents([comp('old', before)], [comp('sales', after)], { moves, detectMoves: false }), m);
  assert.deepEqual(kinds(matchComponents([comp('old', before)], [comp('sales', after)], { moves: [] })), ['removed:old>', 'added:>sales']);
  const byNames = matchComponents([comp('old', before)], [comp('sales', after)]);
  assert.deepEqual(byNames.moves, [{ from: 'old/Price.ts', to: 'sales/Price.ts' }]);
  assert.deepEqual(matchComponents([comp('old', before)], [comp('sales', after)], { moves: null }), byNames);
});

test('given moves that do not fit the two snapshots are left out, whatever order they come in', () => {
  const before = [comp('a', ['a/One.ts', 'a/Two.ts', 'a/Three.ts', 'a/Stay.ts'])];
  const after = [comp('b', ['b/One.ts', 'b/Two.ts', 'b/Three.ts', 'b/Four.ts', 'a/Stay.ts'])];
  const good = { from: 'a/One.ts', to: 'b/One.ts' };
  const moves = [
    good, { ...good }, // the same pair twice is one move
    { from: 'a/One.ts', to: 'b/NotRead.ts' }, { from: 'a/NotRead.ts', to: 'b/One.ts' }, // files the snapshots do not have
    { from: 'a/Stay.ts', to: 'b/Four.ts' }, // the old file still exists
    { from: 'a/Two.ts', to: 'a/Stay.ts' }, // the new file was there before
    { from: 'a/Two.ts', to: 'b/Two.ts' }, { from: 'a/Two.ts', to: 'b/Four.ts' }, // one file, two places
    { from: 'a/Three.ts', to: 'b/Four.ts' }, // and b/Four.ts from two files
  ];
  const m = matchComponents(before, after, { moves });
  assert.deepEqual(m.moves, [good]);
  assert.deepEqual(m.files, { common: 1, added: 3, removed: 2, moved: 1 });
  assert.deepEqual(matchComponents(before, after, { moves: [...moves].reverse() }), m);
});

test('a few moved files, all that survived of a component, do not make the component they went to its continuation', () => {
  const pair = n => ({ from: `billing/F${n}.java`, to: `search/M${n}.java` });
  const search = moved => [...moved.map(m => m.to), ...files('search', 5)];
  const step = moves => matchComponents([comp('billing', files('billing', 4)), comp('web', files('web', 5))], [comp('search', search(moves)), comp('web', files('web', 5))], { moves });
  // One of its four files was paired with a file of another component, the other three were deleted.
  assert.deepEqual(kinds(step([pair(0)])), ['removed:billing>', 'kept:web>web', 'added:>search']);
  assert.equal(step([pair(0)]).successor.billing, null);
  assert.deepEqual(kinds(step([pair(0), pair(1)])), ['removed:billing>', 'kept:web>web', 'added:>search'], 'half of it is no majority');
  assert.deepEqual(kinds(step([pair(0), pair(1), pair(2)])), ['renamed:billing>search', 'kept:web>web']);
  // A package of two files: the licence-only __init__.py is half of it, and half of the unrelated one it was paired with.
  const init = [{ from: 'billing/__init__.py', to: 'search/__init__.py' }];
  assert.deepEqual(kinds(matchComponents([comp('billing', ['billing/__init__.py', 'billing/pay.py'])], [comp('search', ['search/__init__.py', 'search/query.py'])], { moves: init })), ['removed:billing>', 'added:>search']);
  // A part that moved out makes the new component, however large the rest is.
  const shop = files('shop', 12), out = shop.slice(0, 3).map((from, i) => ({ from, to: `cart/C${i}.java` }));
  assert.deepEqual(kinds(matchComponents([comp('shop', shop)], [comp('shop', shop.slice(3)), comp('cart', out.map(m => m.to))], { moves: out })), ['split:shop>cart+shop']);
  // Files that kept their place are the component itself, and a search by names keeps its rule.
  assert.deepEqual(kinds(matchComponents([comp('shop', shop)], [comp('store', [...shop.slice(0, 3), ...files('new', 9)])], { moves: [] })), ['renamed:shop>store']);
  assert.deepEqual(kinds(matchComponents([comp('b', ['b/Tax.java', ...files('b', 3)])], [comp('s', ['s/Tax.java', ...files('s', 3).map(f => f.replace('F', 'N'))])])), ['renamed:b>s']);
});

test('the result does not depend on input order', () => {
  const all = files('shop', 10), extra = files('x', 3);
  const before = [comp('shop', all), comp('x', extra)];
  const after = [comp('cart', all.slice(0, 4)), comp('catalog', all.slice(4)), comp('xx', extra)];
  const a = matchComponents(before, after);
  const b = matchComponents([...before].reverse().map(c => ({ ...c, memberIds: [...c.memberIds].reverse() })), [...after].reverse());
  assert.deepEqual(a, b);
  assert.deepEqual(a.summary, { kept: 0, renamed: 1, split: 1, merged: 0, restructured: 0, removed: 0, added: 0 });
});

test('lineages follow a component through renames and splits across snapshots', () => {
  const core = files('core', 8), web = files('web', 4);
  const { lineages, byComponent, steps } = trackLineages([
    { snapshotId: 's1', components: [comp('core', core, 'Core'), comp('web', web, 'Web')] },
    { snapshotId: 's2', components: [comp('domain', core, 'Domain'), comp('web', web, 'Web')] },
    { snapshotId: 's3', components: [comp('domain', core.slice(0, 6), 'Domain'), comp('infra', core.slice(6), 'Infra'), comp('web', web, 'Web')] },
  ]);
  assert.equal(steps.length, 2);
  assert.equal(byComponent.s3.domain, 's1:core');
  assert.equal(byComponent.s3.web, 's1:web');
  assert.equal(byComponent.s3.infra, 's3:infra');
  assert.deepEqual(lineages.find(l => l.id === 's1:core').members.map(m => m.name), ['Core', 'Domain', 'Domain']);
});

test('a lineage uses the moves known for a step, and searches by names in the steps without a list', () => {
  const at = (folder, names) => names.map(n => `${folder}/${n}.ts`);
  const a = at('a', ['Cart', 'Line', 'Vat']), b = at('b', ['Basket', 'Row', 'Tax']), c = at('c', ['Basket', 'Row', 'Tax']);
  const snapshots = [a, b, c].map((memberIds, i) => ({ snapshotId: `s${i}`, components: [comp(`c${i}`, memberIds, 'Shop')] }));
  const moves = a.map((from, i) => ({ from, to: b[i] }));
  const followed = trackLineages([snapshots[0], { ...snapshots[1], moves }, { ...snapshots[2], moves: null }]);
  assert.equal(followed.byComponent.s2.c2, 's0:c0');
  assert.deepEqual(followed.steps.map(s => s.matching.files.moved), [3, 3]);
  assert.equal(trackLineages(snapshots).byComponent.s2.c2, 's1:c1', 'names alone lose the component in the first step');
});

test('evidence rule: a split needs files added, deleted or moved and parts of at least minPartFiles files', () => {
  const files = n => Array.from({ length: n }, (_, i) => `src/a/F${i}.ts`);
  const a6 = files(6);
  const before = [{ id: 'a', name: 'A', memberIds: a6 }];
  const regrouped = matchComponents(before, [{ id: 'x', name: 'X', memberIds: a6.slice(0, 3) }, { id: 'y', name: 'Y', memberIds: a6.slice(3) }], { evidence: { minPartFiles: 3 } });
  assert.deepEqual(regrouped.changes.map(c => `${c.kind}/${c.reason}`), ['kept/regrouped']);
  assert.equal(regrouped.summary.split, 0);

  const split = matchComponents(before, [
    { id: 'x', name: 'X', memberIds: [...a6.slice(0, 3), 'src/a/New1.ts'] },
    { id: 'y', name: 'Y', memberIds: [...a6.slice(3), 'src/a/New2.ts', 'src/a/New3.ts'] },
  ], { evidence: { minPartFiles: 3 } });
  assert.equal(split.summary.split, 1);

  const tiny = matchComponents(before, [{ id: 'x', name: 'X', memberIds: [...a6.slice(0, 5), 'src/a/New.ts'] }, { id: 'y', name: 'Y', memberIds: a6.slice(5) }], { evidence: { minPartFiles: 3 } });
  assert.equal(tiny.summary.split, 0);

  const without = matchComponents(before, [{ id: 'x', name: 'X', memberIds: a6.slice(0, 3) }, { id: 'y', name: 'Y', memberIds: a6.slice(3) }]);
  assert.equal(without.summary.split, 1);
});
