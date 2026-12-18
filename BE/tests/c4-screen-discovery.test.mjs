import test from "node:test";
import assert from "node:assert/strict";
import { buildFlowProgram } from "../src/infrastructure/c4/flowTrace.ts";
import { discoverScreens } from "../src/infrastructure/c4/screenDiscovery.ts";

const fixture = `
const Page = lazy(() => import('./Page'));
const routes = <Route path="/team" element={<Layout/>}>
  <Route path=":id" element={<Guard><Page/></Guard>} />
  <Route path="unknown" element={<Missing/>}/>
</Route>;
`;
const page = `
function Child({ onSave }) { return <button onClick={onSave}>Save</button> }
function get() { fetch("/a"); fetch("/b") }
function submit() { get() }
export default function Page() {
  useEffect(() => { fetch("/initial") }, []);
  return <><Child onSave={submit}/><button onClick={()=>{ const jobs=[];jobs.push(()=>get()); }}>Later</button>
    <button onClick={()=>setOpen(true)}>Show</button><Link to="/other">Next</Link></>
}`;
function analyse(status = "unique", changed = false) {
  const fp = buildFlowProgram(new Map([["app.tsx", fixture], ["Page.tsx", page]]));
  const items = ["a","b","initial"].map((name, i) => ({
    server:"api",evidence:{ id:name, source:{file:"Page.tsx", offset: page.indexOf('fetch("/'+name+'"') + Number(changed)},
    target:{route:{method:"GET",path:"/"+name},file:"routes.js",line:i+1}, method:"GET",status }
  }));
  return discoverScreens(fp,{items,truncated:false},{containerId:"web",snapshotId:"s",fullHash:"h"});
}
test("nested lazy screens, wrapper, prop and two same-line HTTP calls, effects isolated",()=>{
  const result = analyse();
  assert.equal(result.screens.length,2);
  const s = result.screens.find(s=>s.path==="/team/:id");
  assert.deepEqual(s.wrappers,["Layout","Guard"]);
  assert.equal(s.file,"Page.tsx");
  const save = s.actions.find(a=>a.name==="Save");
  assert.deepEqual(save.calls.map(c=>c.endpoint),["/a","/b"]);
  assert.notEqual(save.calls[0].target.entry,save.calls[1].target.entry);
  assert.equal(s.actions.find(a=>a.kind==="effect").calls[0].endpoint,"/initial");
  for (const label of ["Later","Show","/other"]) assert.equal(s.actions.find(a=>a.name===label).calls.length,0);
  assert.equal(result.screens.find(s=>s.path.endsWith("unknown")).confidence,"unresolved");
  assert.deepEqual(result,analyse());
});
test("no invented links for ambiguous, conflicting, external or unmatched source positions",()=>{
  for (const status of ["weak","external","ambiguous","conflict","unresolved","unmatched"]) {
    const calls=analyse(status).screens.flatMap(s=>s.actions.flatMap(a=>a.calls));
    assert.equal(calls.length,3);
    assert.ok(calls.every(c=>!c.target));
  }
  assert.equal(analyse("unique",true).screens.flatMap(s=>s.actions.flatMap(a=>a.calls)).length,0);
});
test("object routes and JSX layouts are not independent screens",()=>{
  const src='function Page(){return <form onSubmit={save}/>} function save(){} const routes=[{path:"/app",element:<Layout/>,children:[{index:true,Component:Page},{path:"settings",element:<Page/>}]}]';
  const result=discoverScreens(buildFlowProgram(new Map([["app.tsx",src]])),{items:[],truncated:false},{containerId:"web",snapshotId:"s",fullHash:"h"});
  assert.deepEqual(result.screens.map(s=>s.path),["/app","/app/settings"]);
  assert.ok(result.screens.every(s=>s.actions[0].name==="save"));
});
