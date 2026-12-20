import { componentCycles } from "../architecture/quality.js";
import { componentOf, type ConformanceComponent } from "../architecture/conformance.js";
import { countHotspots } from "../architecture/hotspots.js";
import type { IConformanceFinding } from "../entities/ConformanceFinding.js";
import type { ComponentView } from "./types.js";

export type HealthView = {
  snapshotId: string;
  containerId: string;
  hash: string;
  check: 'current' | 'unchecked' | 'stale';
  skipped: number;
  tasks: string[];
  history: { days: number; sampled: number; partial: boolean };
  findings: {
    id: string; type: string; severity: 'error' | 'warning'; rule: string | null; source: string; target: string;
    nodes: string[]; edges: string[]; imports: { from: string; to: string }[]; total: number; files: string[];
  }[];
  cycles: { nodes: string[]; edges: string[] }[];
  components: {
    id: string; files: string[]; fanIn: number; fanOut: number; errors: number; warnings: number;
    cycle: number; broad: boolean; groups: string[]; minimum: number;
    change: null | { commits: number; level: string; topFiles: { file: string; commits: number }[] };
  }[];
};

// Workspace component IDs and C3 groups belong to different namespaces. Project
// observed imports by path, and absent dependencies only by unambiguous ownership.
export function projectHealth(view: ComponentView, workspace: ConformanceComponent[], open: IConformanceFinding[], changes: string[][]) {
  const members = view.components.map(c => ({ id:c.id, name:c.name, files:c.members.map(m=>m.path) }));
  const owner = new Map<string,string>();
  const projected = new Map<string,Set<string>>();
  for (const c of members) for (const path of c.files) {
    owner.set(path,c.id);
    const key = componentOf(path,workspace);
    if (!key) continue;
    if (!projected.has(key)) projected.set(key,new Set());
    projected.get(key)!.add(c.id);
  }
  const ids = new Set(members.map(c=>c.id));
  const links = view.relationships.filter(r=>r.source!==r.target && ids.has(r.source) && ids.has(r.target));
  const runtime = links.filter(r=>r.metrics.some(m=>m.key==="runtimeImports" && m.value>0));
  const cycles = componentCycles([...ids],runtime).cycles.map(nodes=>({
    nodes, edges:runtime.filter(r=>nodes.includes(r.source) && nodes.includes(r.target)).map(r=>r.id)
  }));
  const findings: HealthView["findings"] = [];
  for (const f of open) {
    if (f.outdated || f.decision) continue;
    const nodes = new Set<string>(), edges = new Set<string>();
    const files = f.files.filter(path=>owner.has(path));
    if (f.type==="missing-required-dependency") {
      const a = projected.get(f.source), b = projected.get(f.target);
      if (a?.size!==1 || b?.size!==1) continue;
      nodes.add([...a][0]); nodes.add([...b][0]);
    } else if (f.type==="convention") {
      for (const path of files) nodes.add(owner.get(path)!);
    } else {
      for (const pair of f.imports) {
        const from = owner.get(pair.from), to = owner.get(pair.to);
        if (from) nodes.add(from);
        if (to) nodes.add(to);
        const edge = links.find(r=>r.source===from && r.target===to);
        if (edge) edges.add(edge.id);
      }
    }
    if (nodes.size) findings.push({id:f.id,type:f.type,severity:f.severity,rule:f.ruleName,source:f.sourceName,
      target:f.targetName,nodes:[...nodes],edges:[...edges],imports:f.imports,total:f.importCount,files});
  }
  const hot = new Map(countHotspots(members,changes).components.map(c=>[c.componentId,c]));
  const sizes = members.map(c=>c.files.length).sort((a,b)=>a-b);
  const minimum = Math.max(20,2*(sizes[Math.floor(sizes.length/2)]??0));
  const components = members.map(({id,files},index)=>{
    const active = findings.filter(f=>f.nodes.includes(id));
    const errors = active.filter(f=>f.severity==="error").length;
    const fanIn = new Set(runtime.filter(r=>r.target===id).map(r=>r.source)).size;
    const fanOut = new Set(runtime.filter(r=>r.source===id).map(r=>r.target)).size;
    const groups = [...new Set((view.components[index].interface?.provides??[]).map(r=>
      r.path.split("/").find(s=>s && !/^(api|v\d+|:.*|\*.*)$/i.test(s))).filter((s):s is string=>!!s))];
    return {id,files,fanIn,fanOut,errors,warnings:active.length-errors,cycle:cycles.findIndex(c=>c.nodes.includes(id)),
      broad:files.length>=minimum && groups.length>=3 && fanOut>=3,groups,minimum,change:changes.length?hot.get(id)??null:null};
  });
  return {components,cycles,findings};
}
