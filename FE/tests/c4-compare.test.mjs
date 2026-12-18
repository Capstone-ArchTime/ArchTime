import test from 'node:test';
import assert from 'node:assert/strict';
import { compareC4, compareWarnings, readPair } from '../src/features/c4/compare.ts';
import { demoC4Source } from '../src/features/c4/demo/archtime.ts';

const component = (id, paths) => ({ id, name: id, responsibility: '', basis: 'INFERENCE', members: paths.map(path => ({ path })) });
const edge = (source, target, count = 1) => ({ id: source + target, source, target, type: 'import', basis: 'FACT',
  label: 'imports', metrics: [{ key: 'runtimeImports', value: count }], evidenceCount: count });
const c3 = (components, relationships = []) => ({ container: { id: 'api' }, components, relationships, neighbors: [] });

test('identical C2 and C3 snapshots are stable under reordering', async () => {
  for (const { data } of [await demoC4Source.getContainers('demo'), await demoC4Source.getComponents('demo', 'api')]) {
    const after = structuredClone(data);
    after.relationships.reverse();
    after.components?.reverse();
    after.elements?.reverse();
    for (const c of after.components ?? []) c.members.reverse();
    const diff = compareC4(data, after);
    assert.equal(diff.rows.filter(r => r.change !== 'same').length, 0);
    assert.equal(diff.links.length, data.relationships.length);
  }
});

test('C3 matches a renamed group by files and preserves its dependency without treating IDs as changes to the link', () => {
  const common = component('shared', ['s']);
  const a = c3([component('old', ['a','b']), common], [edge('old','shared')]);
  const b = c3([component('new', ['a','b','c']), common], [edge('new','shared')]);
  const { rows } = compareC4(a, b);
  assert.deepEqual(rows.map(r => r.change), ['modified', 'same', 'same']);
  assert.equal(rows[0].overlap, 2 / 3);
  assert.deepEqual(rows[0].fields.find(f => f.key === 'members').after, ['c']);
  assert.throws(() => compareC4(a, { ...b, container: { id: 'web' } }));
});

test('unrelated reuse of the same component ID and ambiguous matches remain separate', () => {
  const a = c3([component('one', ['x'])]);
  const b = c3([component('one', ['y']), component('two', ['x']), component('three', ['x'])]);
  assert.deepEqual(compareC4(a, b).rows.map(r => r.change), ['removed','added','added','added']);
});

test('direction, evidence totals, target status and route changes are observable', () => {
  const a = c3([component('ui',['a']),component('api',['b'])], [edge('ui','api')]);
  const b = structuredClone(a);
  b.components[1].interface = { provides: [{ method:'GET', path:'/new', file:'b', calls:1 }], requires:[], providesTotal:2, requiresTotal:0 };
  b.relationships = [{ ...edge('ui','api', 2), targetCheck: { status:'agrees' } }, edge('api','ui')];
  const { rows } = compareC4(a,b);
  assert.deepEqual(rows.map(r => r.change), ['same','modified','modified','added']);
  assert.ok(rows[1].fields.some(f => f.key === 'provides'));
  assert.ok(rows[2].fields.some(f => f.key === 'targetCheck'));
  assert.deepEqual(compareWarnings(b), ['partial']);
  assert.ok(compareC4(b,a).rows.some(r => r.change === 'removed'));
});

test('API reads only the selected pair and refuses degraded, stale-version and mismatched responses', async () => {
  const read = (override = {}) => readPair({ getContainers: async (project, id) => {
    assert.equal(project, 'p');
    const data = { analysis: { snapshotId: id }, provenance: { source:'analysis', analysisVersion:'v5' }, elements: [], relationships: [] };
    return id === 'a' ? { status:'ready', data } : { status:'ready', data: { ...data, ...override.data }, ...override.status };
  } }, 'p', ['a','b'], new AbortController().signal);
  assert.deepEqual((await read()).diff.rows, []);
  await assert.rejects(read({ status: { status: 'degraded' } }), /degraded/);
  await assert.rejects(read({ data: { provenance: { source:'analysis', analysisVersion:'v1' } } }), /version-mismatch/);
  await assert.rejects(read({ data: { analysis: { snapshotId:'a' } } }), /snapshot-mismatch/);
});
