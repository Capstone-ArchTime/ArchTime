import test from "node:test";
import assert from "node:assert/strict";
import { projectHealth } from "../src/domain/c4/health.ts";

const group = (id,...paths)=>({id,name:id,members:paths.map(path=>({path}))});
const edge = (source,target,value=1)=>({id:source+target,source,target,metrics:[{key:"runtimeImports",value}]});
const view = {components:[group("a","x/a.ts"),group("b","y/b.ts"),group("c","z/c.ts")],
  relationships:[edge("a","b"),edge("b","a"),edge("c","a",0),edge("a","db")]};
const diagram = ["x","y","z"].map(id=>({id,name:id,pathPrefixes:[id]}));
const issue = {id:"f",type:"forbidden-dependency",severity:"error",source:"x",target:"y",
  files:["x/a.ts"],imports:[{from:"x/a.ts",to:"y/b.ts"}],importCount:1};

test("C3 projects open findings by evidence and excludes context and type-only imports from coupling",()=>{
  const h = projectHealth(view,diagram,[issue,{...issue,outdated:true},{...issue,decision:{kind:"dismiss"}}],
    [["x/a.ts","x/a.ts"],["x/a.ts"],["x/a.ts"]]);
  assert.deepEqual(h.findings.map(f=>f.edges),[["ab"]]);
  assert.deepEqual(h.components.map(c=>[c.fanIn,c.fanOut,c.errors]),[[1,1,1],[1,1,1],[0,0,0]]);
  assert.deepEqual(h.cycles.map(c=>c.edges),[["ab","ba"]]);
  assert.equal(h.components[0].change.level,"hot");
  assert.equal(h.components[0].change.commits,3);
});

test("Absent dependencies never invent edges or pick one of several matching groups",()=>{
  const missing = {...issue,type:"missing-required-dependency",target:"z",files:[],imports:[],importCount:0};
  const h = projectHealth(view,diagram,[missing],[]);
  assert.deepEqual(h.findings[0].nodes,["a","c"]);
  assert.deepEqual(h.findings[0].edges,[]);
  assert.equal(h.components[0].change,null);
  const split = {...view,components:[...view.components,group("extra","x/extra.ts")]};
  assert.equal(projectHealth(split,diagram,[missing],[]).findings.length,0);
});

test("A large component needs both interface and coupling evidence to suggest broad scope",()=>{
  const big = group("a",...Array.from({length:25},(_,i)=>"x/"+i));
  const v = {components:[big,group("b","b"),group("c","c"),group("d","d")],
    relationships:["b","c","d"].map(t=>edge("a",t))};
  assert.equal(projectHealth(v,[],[],[]).components[0].broad,false);
  big.interface = {provides:["auth","orders","billing"].map(s=>({path:"/api/v1/"+s}))};
  assert.equal(projectHealth(v,[],[],[]).components[0].broad,true);
});
