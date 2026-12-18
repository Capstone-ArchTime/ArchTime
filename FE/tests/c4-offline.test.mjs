import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capture, packageData, standalone } from '../src/features/c4/offline.ts';
import { layoutSteps } from '../src/features/c4/layout.ts';

const html=readFileSync(new URL('../src/features/c4/viewer.html',import.meta.url),'utf8');
const items=['Web','API','MongoDB'].map((title,i)=>({id:'internal/'+i,kind:'component',title,kindLine:'[Function · SecretProject]',body:'raw source'}));
const links=[{id:'private',source:items[0].id,target:items[1].id,text:'HTTP'}];
const layout=layoutSteps(items,links);
const meta={hash:'a123456',demo:false,title:'ArchTime',partial:false,version:'c4-static-v5',
  nodeRefs:new Map([['internal/0',[{file:'src/app.ts',line:1,code:'raw source'},{file:'.env.local'},{file:'src/credentials.ts'}]],
  ['internal/10',[{file:'hidden.ts'}]]]),edgeRefs:new Map([['private',[{file:'app/api.js',line:32}]]])};
const input={layout,nodes:new Map(),edges:new Map(),level:'components',meta};
const opts={technical:false,paths:true,anonymous:false};
test('Presentation projects only visible geometry, names and provenance, never source or paths',()=>{
  for(const level of ['components','containers','files','flows']){
    const s=capture({...input,level},opts);
    assert.equal(s.boxes.length,3);
    assert.deepEqual([s.links[0].a,s.links[0].b],[0,1]);
    assert.ok(s.links[0].d);
    assert.doesNotMatch(packageData([s],opts,true),/raw source|internal\/|private|\.env|app\.ts|api\.js|hidden\.ts|SecretProject/);
  }
});
test('Handover requires opt-in, excludes sensitive files and code, masking removes identifiers',()=>{
  for(const [paths,anonymous] of [[true,false],[false,false],[true,true]]){
    const mode={technical:true,paths,anonymous};
    const s=capture(input,mode);
    const json=packageData([s],mode,false);
    assert.equal(json.includes('src/app.ts:1'),paths&&!anonymous);
    assert.equal(json.includes('app/api.js:32'),paths&&!anonymous);
    assert.doesNotMatch(json,/raw source|credentials|\.env|hidden\.ts/);
    if(anonymous)assert.doesNotMatch(json,/Web|MongoDB|HTTP|ArchTime/);
  }
});
test('Hostile text stays data, scripts and connections are restricted, snapshot scopes cannot mix',()=>{
  const attack='</script><script>alert(1)</script> & "\u2028$&';
  const s=capture(input,opts);
  assert.throws(()=>packageData([s,{...s,hash:'f123456'}],opts,true));
  const doc=standalone(html,JSON.stringify({attack}));
  assert.deepEqual(JSON.parse(doc.match(/id="payload">([^<]*)<\/script>/)[1]),{attack});
  assert.equal(doc.match(/<script/g).length,2);
  assert.match(doc,/connect-src 'none'/);
  assert.doesNotMatch(doc,/innerHTML|__NONCE__|__PAYLOAD__|\beval\(|\bfetch\(/);
  for(const title of [attack,'Bearer abc','token: test','sk-proj-xxxx','https://user:pass@example.org','API_KEY=foo']){
    assert.notEqual(capture({...input,meta:{...meta,title}},opts).title,title);
  }
});
