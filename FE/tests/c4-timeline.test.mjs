import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLine, createReader, readStep, evolution, traceComponent } from '../src/features/c4/timeline.ts';

const point = (id, timelineIndex, baseHash) => ({ id, timelineIndex, baseHash, hash:id, fullHash:id.repeat(40) });
const a = point('a', 0), b = point('b', 1, a.fullHash), c = point('c', 3, a.fullHash);
const group = (id, paths, name=id) => ({ id, name, members: paths.split('').map(path => ({ path })) });
const view = (...components) => ({ container:{id:'api'}, components, neighbors:[], relationships:[] });

test('timeline uses first parent and exact baseline even when marked steps skip snapshots', () => {
  const steps = buildLine([c, { ...b, date:'2010-01-01' }, point('other',null), {...point('gone',2),missingSince:'yesterday'}, a], [{snapshotId:c.id,label:'v2'}]);
  assert.deepEqual(steps.map(s => s.id), ['a','b','c']);
  assert.equal(steps[2].baseline.id, 'a');
  assert.equal(steps[2].milestone.label,'v2');
  assert.equal(buildLine([a,{...b,baselineStatus:'incompatible'}],[])[1].baseline, undefined);
  assert.equal(buildLine([b,c],[])[1].baseline, undefined);
});

test('split, merge and rename need shared exclusive files within the same container', () => {
  const x = view(group('all','abcdef')), y = view(group('one','abc'),group('two','def'));
  assert.deepEqual(evolution(x,y).map(e=>e.type), ['split']);
  assert.deepEqual(evolution(y,x).map(e=>e.type), ['merge']);
  assert.deepEqual(evolution(x,view(group('all','abcdef','renamed'))).map(e=>e.type), ['rename']);
  assert.deepEqual(evolution(x,{...y,container:{id:'other'}}), []);
  assert.deepEqual(evolution(x,view(group('one','abc'),group('two','abc'))), []);
});

test('reader reuses snapshots and trace follows renamed group instead of name matching', async () => {
  const calls=[];
  const reader = createReader('project', { getComponents: async (project,container,id) => {
    calls.push([project,container,id]);
    return {status:'ready',data:{...view(group(id,'abc')),provenance:{source:'analysis',snapshot:{hash:id},analysisVersion:'v1'}}};
  }});
  const signal = new AbortController().signal;
  const line = buildLine([a,b,c],[]);
  const frame = await readStep(reader,line[1],'api',signal);
  assert.equal(traceComponent(frame.pair,'b').previous.id,'a');
  assert.ok(frame.bytes > 0);
  await readStep(reader,line[2],'api',signal);
  assert.deepEqual(calls.map(c=>c[2]), ['b','a','c']);
  await assert.rejects(reader(a,'api',AbortSignal.abort()), { name:'AbortError' });
});

test('missing clone, partial and mismatched views cannot generate phantom removals', async () => {
  for (const result of [{status:'unavailable',reason:'source-not-available'},{status:'degraded'},
    {status:'ready',data:{...view(),provenance:{source:'analysis',snapshot:{hash:'wrong'}}}}]) {
    const read = createReader('project',{getComponents:async()=>result});
    await assert.rejects(readStep(read,a,'api',new AbortController().signal));
  }
});
