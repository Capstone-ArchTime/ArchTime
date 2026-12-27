import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { proposeContainerGroups } from '../src/domain/c4/grouping.ts';

const resources = ['orders','tickets','invoices','payments'];
const files = resources.flatMap(r => ['models','routes','services'].map(dir => dir+'/'+r+'.ts'));
const deps = resources.map(r => ({source:'services/'+r+'.ts',target:'models/'+r+'.ts'}));
const membership = (result, path) => result.components.find(g => g.memberIds.includes(path));
const call = (status = 'unique', endpoint = '/api/v2/tickets/:id') => ({
  kind: 'http-call', source: {file:'pages/action.ts'}, target:{file:'server.ts'}, endpoint, status,
});

test('C3 groups vertical slices across layers without creating dependencies or leaking other owners', () => {
  const owned = [...files,'docs/unknown.ts'];
  const edges = [...deps, {source:'routes/tickets.ts',target:'server.ts'}];
  const a = proposeContainerGroups(owned,edges,[]);
  assert.equal(a.info.generator,'feature-imports');
  assert.equal(a.components.length,4);
  assert.equal(membership(a,'server.ts'),undefined);
  assert.equal(membership(a,'docs/unknown.ts'),undefined);
  for (const r of resources) assert.deepEqual(membership(a,'services/'+r+'.ts').memberIds,files.filter(p => p.endsWith('/'+r+'.ts')));
  assert.deepEqual(a,proposeContainerGroups(owned.reverse(),edges.reverse(),[]));
});

test('C3 uses matched API evidence on both sides and rejects conflicting or multi-resource hints', () => {
  const group = items => proposeContainerGroups([...files,'pages/action.ts'],deps,[items]);
  const result = group([call(),call()]);
  assert.equal(result.info.signals.apiFiles,1);
  assert.equal(membership(result,'pages/action.ts').name,'Ticket');
  const server = proposeContainerGroups([...files,'server.ts'],deps,[[call('specific')]]);
  assert.equal(membership(server,'server.ts').name,'Ticket');
  for (const items of [
    [call('weak')],[call('ambiguous')],[call('external')],[call('conflict')],[call('unresolved')],
    [call(),call('order','/api/orders')],[call('unique','/api/:tickets?ref=orders')],
    [{...call(),targetFit:{agreement:'differs'}}],[{...call(),source:{file:'pages/action.ts',note:'shared code'}}],
    [{...call(),target:{file:'models/tickets.ts'}}],
  ]) {
    assert.equal(group(items).info.signals.apiFiles,0);
    assert.equal(membership(group(items),'pages/action.ts'),undefined);
  }
});

test('C3 keeps a cohesive feature directory, without merging unrelated infrastructure into it', () => {
  const local = ['one','two','three','four','five'].map(f=>'features/inventory/'+f+'.ts');
  const result = proposeContainerGroups([...files,...local],[...deps,...local.slice(1).map(source=>({source,target:local[0]}))],[]);
  assert.equal(result.info.signals.preservedFolders,1);
  assert.equal(membership(result,local[0]).name,'Inventory');
  assert.deepEqual(membership(result,local[0]).memberIds,[...local].sort());
});

test('C3 falls back to container-local Louvain for a dominant term or missing name signals', () => {
  for (const prefix of ['user', '']) {
    const paths = Array.from({length:12},(_,i)=>'dir'+i+'/'+prefix+i+'.ts');
    const edges = paths.slice(1).map((source,i)=>({source,target:paths[i]}));
    const a = proposeContainerGroups(paths,[...edges,...deps],[]);
    assert.equal(a.info.generator,'container-louvain');
    assert.deepEqual(a,proposeContainerGroups([...paths].reverse(),[...edges].reverse(),[]));
    assert.deepEqual(a.components.flatMap(c=>c.memberIds).sort(),[...paths].sort());
  }
  assert.deepEqual(proposeContainerGroups([],deps,[]).components,[]);
});

test('C3 component ids survive files being added or removed: a key word, else the most imported member', () => {
  const ids = r => Object.fromEntries(r.components.map(c => [c.name, c.id]));
  const before = proposeContainerGroups(files, deps, []);
  assert.deepEqual(ids(before), { Invoice: 'auto-invoice', Order: 'auto-order', Payment: 'auto-payment', Ticket: 'auto-ticket' });
  // The name is an inference shown with its basis: the key word and the member paths that contain it.
  const order = before.components.find(c => c.id === 'auto-order');
  assert.deepEqual(order.naming, { method: 'path-term', term: 'order', filesWithTerm: order.memberIds.length, files: order.memberIds.length });
  const controllers = resources.map(r => 'controllers/' + r + '.ts');
  const grown = proposeContainerGroups([...files, ...controllers], [...deps, ...resources.map(r => ({ source: 'controllers/' + r + '.ts', target: 'services/' + r + '.ts' }))], []);
  assert.equal(membership(grown, 'controllers/tickets.ts').memberIds.length, membership(before, 'services/tickets.ts').memberIds.length + 1);
  assert.deepEqual(ids(grown), ids(before), 'one more file in every group: no id changes');
  const shrunk = proposeContainerGroups([...files, ...controllers].filter(p => p !== 'routes/orders.ts'), [...deps, ...resources.map(r => ({ source: 'controllers/' + r + '.ts', target: 'services/' + r + '.ts' }))], []);
  assert.equal(membership(shrunk, 'models/orders.ts').memberIds.length, 3);
  assert.deepEqual(ids(shrunk), ids(before), 'one file less in Order: no id changes');

  // Without key words the anchor is the member most imported within the container.
  const paths = Array.from({ length: 12 }, (_, i) => 'dir' + i + '/' + i + '.ts');
  const edges = paths.slice(1).map((source, i) => ({ source, target: paths[i] }));
  const louvain = proposeContainerGroups(paths, edges, []);
  assert.equal(louvain.info.generator, 'container-louvain');
  assert.ok(louvain.components.every(c => /^auto-f-[a-z0-9-]+-[0-9a-f]{8}$/.test(c.id)), JSON.stringify(louvain.components.map(c => c.id)));
  assert.equal(new Set(louvain.components.map(c => c.id)).size, louvain.components.length, 'ids are unique');
  assert.ok(louvain.components.every(c => c.naming.method === 'folder' && c.naming.basis === c.description && c.naming.files === c.memberIds.length));
  const plus = proposeContainerGroups([...paths, 'dir11/extra.ts'], [...edges, { source: 'dir11/extra.ts', target: paths[11] }], []);
  const anchored = louvain.components.find(c => c.memberIds.includes(paths[0]));
  assert.equal(plus.components.find(c => c.memberIds.includes(paths[0])).id, anchored.id, 'the group holding the anchor keeps its id');
});
test('C3 under ARCHTIME_METHOD=v1 proposes exactly what the published version did, with its name', () => {
  const rng = seed => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; };
  const words = ['order','cart','ticket','mod'], generators = new Set(), names = new Set(), h = createHash('sha1');
  for (let seed = 1; seed <= 60; seed++) {
    const r = rng(seed * 7919), n = 20 + Math.floor(r() * 160), dirs = 3 + Math.floor(r() * 45);
    const paths = Array.from({length:n},(_,i) => seed % 5 ? `src/d${i % dirs}/f${i}.ts` : `src/${words[i % 4]}${i % dirs}/${words[(i >> 2) % 4]}File${i}.ts`), edges = [];
    for (let i = dirs; i < n; i++) if (r() < 0.8) edges.push({source:paths[i],target:paths[seed % 2 ? i % dirs : Math.floor(r() * n)]});
    const p = proposeContainerGroups(paths,edges,[],'cluster-louvain-1');
    generators.add(p.info.generator); names.add(p.info.algorithmVersion);
    h.update(JSON.stringify(p));
  }
  assert.deepEqual([...generators].sort(),['container-louvain','feature-imports'],'both ways of grouping are covered');
  assert.deepEqual([...names],['adaptive-v2']);
  // Computed with grouping.ts and cluster.ts as of 97b61f2, before cluster-louvain-2 existed.
  assert.equal(h.digest('hex'),'a85565190cb2357bb8070bc66a7ecb3d5e0a1075');
  assert.equal(proposeContainerGroups(files,deps,[]).info.algorithmVersion,'adaptive-v3');
});
