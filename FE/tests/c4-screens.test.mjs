import test from 'node:test';
import assert from 'node:assert/strict';
import { fromScreen, initialFolds } from '../src/features/c4/screens.ts';
import { visibleFlow } from '../src/features/c4/flow.ts';

const flow={entry:{id:'e',containerId:'api'},snapshotId:'s',fullHash:'h',nodes:[{id:'entry',kind:'endpoint'},{id:'handler',kind:'handler'}],edges:[{source:'entry',target:'handler'}]};
const view={snapshotId:'s',fullHash:'h',containerId:'web'};
const at={name:'Save',file:'app.tsx',line:1};
const screen={path:'/app',declaration:at};
const call={status:'unique',steps:[at],target:{entry:'e',container:'api'}};
test('only an evidenced call at the same snapshot can prefix the backend flow',()=>{
  const result=fromScreen(flow,view,screen,at,call);
  assert.equal(result.nodes[0].kind,'screen');
  assert.equal(result.edges.at(-2).kind,'HTTP_MATCH');
  assert.equal(visibleFlow(result,{helpers:true,middleware:true}).nodes.length,5);
  assert.equal(flow.nodes.length,2);
  for(const bad of [{fullHash:'x'},{snapshotId:'x'}])assert.equal(fromScreen(flow,{...view,...bad},screen,at,call),undefined);
  for(const bad of [{target:undefined},{status:'weak'},{target:{entry:'e',container:'other'}}])assert.equal(fromScreen(flow,view,screen,at,{...call,...bad}),undefined);
});
test('a large server graph starts folded with original edges intact',()=>{
  const large=structuredClone(flow);
  for(let i=0;i<40;i++){large.nodes.push({id:String(i),kind:'method'});large.edges.push({source:'handler',target:String(i)});}
  const collapsed=initialFolds(large);
  assert.ok(collapsed.has('handler'));
  assert.equal(visibleFlow(large,{helpers:true,middleware:true,collapsed}).nodes.length,2);
});
