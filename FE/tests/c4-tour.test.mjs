import test from 'node:test';
import assert from 'node:assert/strict';
import { bindTarget, tourQuestion, matchesTarget, choices, catalog, verifiedSource } from '../src/features/c4/tour.ts';
import { draftFromPath, payloadFromDraft } from '../src/features/onboarding-view.ts';

const root={system:{name:'Demo'},analysis:{snapshotId:'a'.repeat(24)},elements:[{id:'api',name:'API',drillable:true}],relationships:[]};
function make(name='Mining',path='worker.ts',to='b'){
  const components={container:root.elements[0],components:[{id:'a',name,members:[{path}]},{id:'b',name:'DB',members:[]}],
    neighbors:[],relationships:[{id:'edge',source:'a',target:to,label:'import'}]};
  return {root,components,options:choices(root,components)};
}
test('C3 step verifies both endpoints, group identity and mapping before selecting',async()=>{
  const view=make();
  const node=await bindTarget(view,view.options[1]);
  const edge=await bindTarget(view,view.options[3]);
  assert.equal(await matchesTarget(view,node),true);
  assert.equal(await matchesTarget(view,edge),true);
  for(const c of [make('Renamed'),make('Mining','unrelated.ts'),{...view,options:[]},{...view,options:[...view.options,...view.options]}]){
    assert.equal(await matchesTarget(c,node),false);
    assert.equal(await matchesTarget(c,edge),false);
  }
  assert.equal(await matchesTarget(make('Mining','worker.ts','a'),edge),false);
  view.components.mapping={stale:true};
  assert.equal(await matchesTarget(view,node),false);
});
test('Flow follows the verified scoped endpoint, and a path edit preserves the target',async()=>{
  const entry={id:'get-1234567890abcdef',method:'GET',path:'/api',file:'a.ts',containerId:'api'};
  const api={getContainers:async()=>({status:'ready',data:root}),getEntrypoints:async()=>({status:'ready',data:{snapshotId:root.analysis.snapshotId,entries:[entry]}})};
  const c=await catalog(api,'p','flows','api',new AbortController().signal);
  const tour=await bindTarget(c,c.options[0]);
  assert.equal(tour.container,'api');
  const request=tourQuestion(tour,true);
  assert.equal(request.entry,entry.id);
  assert.equal(request.intent,'question');
  assert.ok(request.ai && request.question.includes('/api'));
  assert.equal(await matchesTarget(c,tour),true);
  const pinned=verifiedSource(api,'p',c);
  assert.equal((await pinned.getEntrypoints('p','api',tour.snapshotId)).data,c.entries);
  const draft=draftFromPath({title:'Test',description:'',status:'draft',steps:[{kind:'tour',tour,title:'Test',body:'',adrId:'a'}]},()=>1);
  assert.deepEqual(payloadFromDraft(draft).steps[0].tour,tour);
  assert.equal(payloadFromDraft(draft).steps[0].adrId,'a');
});
