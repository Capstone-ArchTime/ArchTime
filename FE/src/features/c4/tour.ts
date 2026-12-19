import type { TourTarget } from '../onboarding-api.ts';
import type { ArchitectureC4DataSource } from './source.ts';
import type { ComponentView, ContainerView, C4Result } from './types.ts';
import type { FlowEntries } from './flow.ts';

export type Option = { type:TourTarget['type']; id?:string; label:string; identity:unknown };
export type Catalog = { root:ContainerView; components?:ComponentView; entries?:FlowEntries; container?:string; options:Option[] };
export function choices(root:ContainerView,components?:ComponentView,entries?:FlowEntries):Option[] {
  if(entries) return entries.entries.map(e=>({type:'entry',id:e.id,label:e.method+' '+e.path,
    identity:[e.method,e.path,e.handler,e.file]}));
  const elements=components?[...components.components,...components.neighbors]:root.elements;
  const identity=new Map(elements.map(n=>[n.id,[n.id,n.name,'members' in n?n.members.map(f=>f.path).sort():n.kind]]));
  const links=components?.relationships??root.relationships;
  const names=new Map(elements.map(n=>[n.id,n.name]));
  return [
    {type:'overview',label:components?.container.name??root.system.name,identity:'overview'},
    ...elements.map(n=>({type:'node' as const,id:n.id,label:n.name,identity:identity.get(n.id)})),
    ...links.map(e=>({type:'edge' as const,id:e.id,label:names.get(e.source)+' → '+names.get(e.target)+' · '+e.label,
      identity:[identity.get(e.source),identity.get(e.target),e.type,e.protocol]})),
  ];
}

function ready<T>(r:C4Result<T>) {
  if (r.status!=='ready') throw Error(r.status);
  return r.data;
}

export async function catalog(api:ArchitectureC4DataSource,project:string,level:TourTarget['level'],container:string|undefined,signal:AbortSignal,existing?:ContainerView,snapshotId?:string):Promise<Catalog> {
  const root=existing??ready(await api.getContainers(project,snapshotId,signal));
  const snapshot=root.analysis?.snapshotId;
  if(!snapshot || (snapshotId && snapshot!==snapshotId)) throw Error('snapshot unavailable');
  if(level==='containers') return {root,options:choices(root)};
  if(!container || !root.elements.some(e=>e.id===container && e.drillable)) return {root,options:[]};
  if(level==='flows'){
    const entries=ready(await api.getEntrypoints!(project,container,snapshot,signal));
    if(entries.snapshotId!==snapshot || entries.entries.some(e=>e.containerId!==container)) throw Error('snapshot mismatch');
    return {root,entries,container,options:choices(root,undefined,entries)};
  }
  const components=ready(await api.getComponents(project,container,snapshot,signal));
  if(components.container.id!==container) throw Error('container mismatch');
  return {root,components,options:choices(root,components)};
}

// Never pick by label alone. A reused ID with different members or endpoints
// requires a maintainer to review the step.
export async function bindTarget(c:Catalog,option:Option):Promise<TourTarget>{
  const level=c.entries?'flows':c.components?'components':'containers';
  const container=c.container??c.components?.container.id;
  const owner=c.root.elements.find(e=>e.id===container);
  const value=JSON.stringify([level,container,owner?.name,option.type,option.id,option.identity]);
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  const signature=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  return {level,container,type:option.type,id:option.id,label:option.label.slice(0,300).trim(),signature,snapshotId:c.root.analysis!.snapshotId};
}

export async function matchesTarget(c:Catalog,target:TourTarget) {
  if(c.components?.mapping?.stale) return false;
  const matches=c.options.filter(o=>o.type===target.type && o.id===target.id);
  return matches.length===1 && (await bindTarget(c,matches[0])).signature===target.signature;
}

export type Resolved =
  | { status:'current'; catalog:Catalog }
  | { status:'changed'; catalog:Catalog }
  | { status:'stale' };

/**
 * Where a learner can see a step's target. The current snapshot is used when the target there is still the one the
 * step was written for. When it has changed (a file joined or left the component, a rename, a reused ID), the target is
 * shown on the snapshot the step was written against, which the maintainer verified, and the step says so. Only when
 * neither snapshot holds the target is there nothing to show. Never substitute another target.
 */
export async function resolveTour(api:ArchitectureC4DataSource,project:string,target:TourTarget,signal:AbortSignal):Promise<Resolved>{
  const current=await catalog(api,project,target.level,target.container,signal);
  if(await matchesTarget(current,target)) return {status:'current',catalog:current};
  if(current.root.analysis?.snapshotId===target.snapshotId) return {status:'stale'};
  try{
    const pinned=await catalog(api,project,target.level,target.container,signal,undefined,target.snapshotId);
    if(await matchesTarget(pinned,target)) return {status:'changed',catalog:pinned};
  }catch(error){
    if(signal.aborted) throw error;
  }
  return {status:'stale'};
}

// Reuse the exact data that passed identity checks when the explorer opens.
export function verifiedSource(api:ArchitectureC4DataSource,project:string,c:Catalog):ArchitectureC4DataSource{
  const snapshot=c.root.analysis!.snapshotId;
  return {...api,
    getContainers:(p,s,a)=>p===project&&s===snapshot?Promise.resolve({status:'ready',data:c.root}):api.getContainers(p,s,a),
    getComponents:(p,id,s,a)=>p===project&&s===snapshot&&c.components?.container.id===id?Promise.resolve({status:'ready',data:c.components}):api.getComponents(p,id,s,a),
    getEntrypoints:(p,id,s,a)=>p===project&&s===snapshot&&c.entries && c.container===id?Promise.resolve({status:'ready',data:c.entries}):api.getEntrypoints!(p,id,s,a),
  };
}

export function tourQuestion(tour:TourTarget,vi:boolean):import('./mentor.ts').Request {
  return {level:tour.level,container:tour.container,snapshotId:tour.snapshotId,
    entry:tour.type==='entry'?tour.id:undefined,
    selection:tour.id&&(tour.type==='edge'||tour.type==='node')?{type:tour.type,id:tour.id}:undefined,
    intent:'question',ai:true,vi,
    question:(vi?'Người mới cần hiểu gì về vai trò và phụ thuộc của ':'What should a new developer know about the role and dependencies of ')+tour.label+'?'};
}
