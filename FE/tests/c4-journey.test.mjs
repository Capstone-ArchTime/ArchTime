import test from 'node:test';
import assert from 'node:assert/strict';
import { connections, matchedSteps } from '../src/features/c4/journey.ts';
import { containerGraph } from '../src/features/c4/paths.ts';

test('guided connections surface service candidates, never use them as verified path steps',()=>{
 const view={elements:[{id:'a',name:'Gateway',kind:'api'},{id:'b',name:'Users',kind:'api'}],
   relationships:[{id:'grpc',source:'a',target:'b',type:'service-candidate',protocol:'gRPC',label:'gRPC ?'},
     {id:'web',source:'a',target:'b',type:'http-request',metrics:[]}]};
 assert.deepEqual(connections(view).map(x=>x.value),['web','grpc']);
 assert.match(connections(view)[1].label,/gRPC \?/);
 assert.deepEqual(containerGraph(view).edges.map(x=>x.id),['web']);
});
test('skip unresolved calls when choosing a guided step',()=>{
 const items=['unmatched','weak','unique','ambiguous','specific','order','observed'].map(status=>({status}));
 assert.deepEqual(matchedSteps(items).map(x=>x.status),['unique','specific','order','observed']);
});

import {readingPaths} from '../src/features/c4/journey.ts';
test('reading view keeps branches separate, shows service calls and terminates on a cycle',()=>{
 const nodes=['start','rpc:x','receiver','db','other'].map(id=>({id,kind:id==='start'?'endpoint':id==='db'?'datastore':'method'}));
 const edges=[['start','other'],['start','rpc:x'],['rpc:x','receiver'],['receiver','db'],['db','receiver']].map(([source,target])=>({source,target,kind:'METHOD_CALL'}));
 assert.deepEqual(readingPaths({nodes,edges}).map(p=>p.map(x=>x.node.id)),[['start','rpc:x','receiver','db'],['start','other']]);
});
