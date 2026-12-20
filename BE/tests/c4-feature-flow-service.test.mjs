// Feature Flow service: files read from git objects at the snapshot's commit (never the working tree, never run), the
// program and flows kept in memory by commit and version, and nothing served for another commit or a missing clone.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { FLOW_LIMITS, FeatureFlowService, commonDir } from "../src/infrastructure/c4/FeatureFlowService.ts";
import { entryIdOf } from "../src/domain/c4/flow.ts";

const git = (dir, ...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } }).trim();

function repo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "archtime-flow-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "-q");
  const write = (p, text) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), text); };
  write("api/tsconfig.json", JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@svc/*": ["src/services/*"] } } }));
  write("api/src/routes.ts", `import { list } from "@svc/items";\nrouter.get("/items", async (req: any, res: any) => res.json(await list()));\n`);
  write("api/src/services/items.ts", `import { Item } from "../models/item";\nexport async function list() { return Item.find(); }\n`);
  write("api/src/models/item.ts", `import mongoose from "mongoose";\nexport const Item = mongoose.model("Item", new mongoose.Schema({}));\n`);
  write("api/.env", "SECRET=never-read\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "one");
  const first = git(dir, "rev-parse", "HEAD");
  // The working tree changes after the commit: the flow is still the commit's.
  write("api/src/services/items.ts", `export async function list() { return []; }\n`);
  return { dir, first };
}

const ROUTE = { method: "GET", path: "/items", file: "api/src/routes.ts", line: 2 };
const sourceOf = (dir, fullHash, extra = {}) => ({
  snapshotId: "s1", fullHash, dir,
  files: ["api/src/routes.ts", "api/src/services/items.ts", "api/src/models/item.ts", "api/.env"],
  routes: [ROUTE], componentOf: new Map([["api/src/services/items.ts", { id: "auto-items", name: "Items" }]]),
  neighbours: [{ id: "store-mongodb", name: "MongoDB", kind: "datastore" }], ...extra,
});

test("Feature Flow service: traced at the snapshot's commit with the tsconfig's path aliases, then served from memory", async (t) => {
  const { dir, first } = repo(t);
  let asked = 0;
  const service = new FeatureFlowService({ flowSource: async () => (asked++, sourceOf(dir, first)) });
  const entries = await service.entrypoints("p1", "api", undefined);
  assert.equal(entries.status, "ready");
  assert.deepEqual(entries.data.entries.map((e) => [e.id, e.method, e.path]), [[entryIdOf(ROUTE), "GET", "/items"]]);
  const one = await service.flow("p1", "api", entryIdOf(ROUTE));
  assert.equal(one.status, "ready");
  const names = one.data.nodes.map((n) => n.name);
  assert.ok(names.includes("list") && names.includes("Item") && names.includes("MongoDB"), "the committed list() reads Item, through the @svc alias");
  assert.equal(one.data.coverage.data, "reached");
  assert.deepEqual([one.data.fullHash, one.data.analysisVersion.startsWith("c4-static"), one.data.flowVersion], [first, true, "flow-v0.4"]);
  assert.equal(one.data.stats.programCached, false);
  assert.ok(one.data.limitations[0].startsWith("static-analysis"));
  assert.equal(one.data.nodes.find((n) => n.name === "list").componentName, "Items");
  const again = await service.flow("p1", "api", entryIdOf(ROUTE));
  assert.equal(again.data.stats.programCached, true, "the second request is served from memory");
  assert.equal(asked, 3, "the source (snapshot, permissions, stored analysis) is still checked on every request");
});

test("Feature Flow service: one program held by default, let go when idle; its flows stay served", async (t) => {
  const { dir, first } = repo(t);
  const service = new FeatureFlowService({ flowSource: async () => sourceOf(dir, first) }, { idleMs: 30 });
  const one = await service.flow("p1", "api", entryIdOf(ROUTE));
  assert.equal(one.status, "ready");
  assert.equal(service.programsHeld, 1);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(service.programsHeld, 0, "released after the idle time");
  const again = await service.flow("p1", "api", entryIdOf(ROUTE));
  assert.deepEqual([again.status, again.data.stats.programCached], ["ready", true], "the flow itself is still in memory");
});

test("Feature Flow service: past the size limits nothing is built, and the reason is given", async (t) => {
  const { dir, first } = repo(t);
  const saved = { ...FLOW_LIMITS };
  t.after(() => Object.assign(FLOW_LIMITS, saved));
  FLOW_LIMITS.files = 1;
  const many = new FeatureFlowService({ flowSource: async () => sourceOf(dir, first) });
  assert.deepEqual(await many.flow("p1", "api", entryIdOf(ROUTE)), { status: "unavailable", reason: "too-many-files" });
  Object.assign(FLOW_LIMITS, saved, { bytes: 10 });
  const big = new FeatureFlowService({ flowSource: async () => sourceOf(dir, first) });
  assert.deepEqual(await big.flow("p1", "api", entryIdOf(ROUTE)), { status: "unavailable", reason: "too-much-code" });
  assert.equal(big.programsHeld, 0);
});

test("Feature Flow service: an unknown entry point, a commit not in the clone, no clone", async (t) => {
  const { dir, first } = repo(t);
  const service = new FeatureFlowService({ flowSource: async () => sourceOf(dir, first) });
  assert.deepEqual(await service.flow("p1", "api", "get-0000000000000000"), { status: "unavailable", reason: "entry-point-not-found" });
  const missing = new FeatureFlowService({ flowSource: async () => sourceOf(dir, "f".repeat(40)) });
  assert.equal((await missing.flow("p1", "api", entryIdOf(ROUTE))).reason, "source-not-available");
  const gone = new FeatureFlowService({ flowSource: async () => sourceOf(path.join(dir, "nowhere"), first) });
  assert.equal((await gone.flow("p1", "api", entryIdOf(ROUTE))).reason, "source-not-available");
  const notReady = new FeatureFlowService({ flowSource: async () => ({ status: "analyzing" }) });
  assert.deepEqual(await notReady.flow("p1", "api", entryIdOf(ROUTE)), { status: "analyzing" });
});

test("Feature Flow service: the folder holding a container's files", () => {
  assert.equal(commonDir(["api/src/a.ts", "api/src/b/c.ts"]), "api/src");
  assert.equal(commonDir(["api/a.ts", "web/b.ts"]), "");
  assert.equal(commonDir([]), null);
});

// ---------- review of PR #130: FLOW-05 and two projects at once (fail on 24b95b0) ----------
test("FLOW-05: a mapping changed at the same commit is shown at once, without building the program again", async (t) => {
  const { dir, first } = repo(t);
  let mapping = { id: "auto-items", name: "Items", updatedAt: "2026-12-18T00:00:00.000Z" };
  let built = 0;
  const service = new FeatureFlowService({ flowSource: async () => sourceOf(dir, first, {
    componentOf: new Map([["api/src/services/items.ts", { id: mapping.id, name: mapping.name }]]),
    mapping: { source: "saved", generator: "manual", algorithmVersion: "v1", updatedAt: mapping.updatedAt, stale: false },
  }) });
  const one = await service.flow("p1", "api", entryIdOf(ROUTE));
  built += one.data.stats.programCached ? 0 : 1;
  assert.equal(one.data.nodes.find((n) => n.name === "list").componentName, "Items");
  mapping = { id: "catalog", name: "Catalog", updatedAt: "2026-12-18T01:00:00.000Z" };
  const two = await service.flow("p1", "api", entryIdOf(ROUTE));
  built += two.data.stats.programCached ? 0 : 1;
  const list = two.data.nodes.find((n) => n.name === "list");
  assert.deepEqual([list.componentId, list.componentName], ["catalog", "Catalog"], "the flow follows the mapping the entry points show");
  assert.equal(two.data.mapping?.updatedAt, "2026-12-18T01:00:00.000Z", "the flow says which mapping its components come from");
  assert.equal(built, 1, "the program is not built again for a mapping change");
});

test("Feature Flow service: two projects asked at once never hold two programs; the second waits its turn", async (t) => {
  const a = repo(t), b = repo(t);
  const service = new FeatureFlowService({ flowSource: async (projectId) => (projectId === "p1" ? sourceOf(a.dir, a.first) : sourceOf(b.dir, b.first)) });
  const [one, two] = await Promise.all([service.flow("p1", "api", entryIdOf(ROUTE)), service.flow("p2", "api", entryIdOf(ROUTE))]);
  assert.deepEqual([one.status, two.status], ["ready", "ready"]);
  assert.equal(service.load.peakPrograms, 1, "at most one program built or held at any time");
  assert.equal(service.programsHeld, 1);
});

test("responsibilities attach reads to the calling file and re-project a changed mapping at the same commit",async t=>{
  const {dir,first}=repo(t);
  let current="items";
  const service=new FeatureFlowService({flowSource:async()=>sourceOf(dir,first,{
    componentOf:new Map([
      ["api/src/routes.ts",{id:"api",name:"Routes"}],
      ["api/src/services/items.ts",{id:current,name:"Store"}],
      ["api/src/models/item.ts",{id:"schema",name:"Models"}],
    ]),
    mapping:{stale:current==="other"},
    context:{signals:[],partial:false,links:[{source:"api",target:current}]},
  })},{idleMs:50});
  for(const id of ["items","other"]){
    current=id;
    const result=await service.responsibilities("p","server","snap");
    assert.equal(result.status,"ready");
    const profiles=result.data.profiles;
    const store=profiles.find(p=>p.id===id);
    assert.deepEqual(store.usedBy,["api"]);
    assert.equal(store.totals.read,1);
    assert.equal(store.signals.find(s=>s.kind==="read").name,"Item");
    assert.equal(store.support,id==="items"?"single":"limited");
    assert.ok(profiles.find(p=>p.id==="api").signals.some(s=>s.kind==="route"&&s.entry));
    assert.ok(profiles.filter(p=>p.id!==id).every(p=>!p.totals.read));
    assert.equal(profiles.find(p=>p.id==="schema").basis,"UNKNOWN");
  }
});

test("a caller follows only its own ClientProxy invocation to the receiver, with isolated mapping and snapshot",async t=>{
  const {dir}=repo(t);
  const caller='class Front { @Post() start(){ this.proxy.send("find", 1); } }';
  const receiver='class Back { @MessagePattern("find") find(){ this.lookup(); } lookup(){} }';
  fs.writeFileSync(path.join(dir,"front.ts"),caller);
  fs.writeFileSync(path.join(dir,"back.ts"),receiver);
  git(dir,"add","front.ts","back.ts");git(dir,"commit","-qm","links");
  const hash=git(dir,"rev-parse","HEAD");
  const front={method:"POST",path:"/go",file:"front.ts",line:1,handler:"Front.start"};
  const back={method:"SEND",path:"find",file:"back.ts",line:1,handler:"find",offset:receiver.indexOf("MessagePattern")};
  const site={id:"msg",container:"back",route:back,file:"front.ts",offset:caller.indexOf("this.proxy")};
  let mismatch=false;
  const service=new FeatureFlowService({flowSource:async (project,c,snapshot)=>{
    if(c==="front")return sourceOf(dir,hash,{files:["front.ts"],routes:[front],outbound:[site]});
    assert.equal(snapshot,"s1");
    return sourceOf(dir,hash,{snapshotId:mismatch?"s2":"s1",files:["back.ts"],routes:[],serviceEntries:[back],
      componentOf:new Map([["back.ts",{id:"store",name:"Store"}]])});
  }});
  const run=()=>service.flow("p","front",entryIdOf(front));
  const {data}=await run();
  const lookup=data.nodes.find(n=>n.name==="Back.lookup");
  assert.equal(lookup?.containerId,"back");
  assert.equal(lookup.componentName,"Store");
  assert.ok(data.edges.some(e=>e.source==="rpc:msg"&&e.basis==="INFERENCE"));
  mismatch=true;
  const limited=(await run()).data;
  assert.equal(limited.coverage.truncated,true);
  assert.ok(!limited.nodes.some(n=>n.containerId==="back"));
  mismatch=false;
  assert.equal((await run()).data.coverage.truncated,false);
});
