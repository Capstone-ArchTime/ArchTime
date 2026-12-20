import type { ContainerView, RelationshipEvidence } from './types.ts';

export function connections(view: ContainerView) {
  const names = new Map(view.elements.map(n => [n.id,n.name]));
  return view.relationships.map(r => ({
    value:r.id, label:[names.get(r.source),'→',names.get(r.target),'·',r.type==='service-candidate'?r.label:r.protocol || r.label || r.type].join(' '),
    rank:r.type==='http-request'?0:r.type==='service-candidate'?1:2,
  })).sort((a,b)=>a.rank-b.rank || a.label.localeCompare(b.label));
}

/** Prefer an unambiguous, familiar sign-in route over an arbitrary first file. */
export function firstStep(rows:RelationshipEvidence[]){
  return rows.find(x=>x.status==='unique'&&/\/(login|sign-?in)\/?$/i.test(x.callerRoute?.path??x.target?.route?.path??'')) ??
    rows.find(x=>x.callerRoute) ?? rows.find(x=>x.status==='unique') ?? rows[0];
}

export function matchedSteps(items: RelationshipEvidence[]) {
  return items.filter(x=>['unique','specific','order','observed'].includes(x.status));
}

import type {FeatureFlow,FlowEdge,FlowNode} from './flow.ts';

// A reading path is one connected chain. Never concatenate siblings into a sequence.
export function readingPaths(flow:Pick<FeatureFlow,'nodes'|'edges'>){
  const byId=new Map(flow.nodes.map(n=>[n.id,n]));
  const root=flow.nodes.find(n=>n.kind==='screen')??flow.nodes.find(n=>n.kind==='endpoint');
  if(!root)return [];
  const outgoing=new Map<string,FlowEdge[]>();
  for(const edge of flow.edges)if(byId.has(edge.target)){
    const list=outgoing.get(edge.source)??[];
    list.push(edge);outgoing.set(edge.source,list);
  }
  type Chain={node:FlowNode;edge?:FlowEdge}[];
  const seen=new Set([root.id]);
  const queue:Chain[]=[[{node:root}]];
  const paths:Chain[]=[];
  for(const chain of queue){
    const last=chain.at(-1)!.node;
    const next=outgoing.get(last.id)??[];
    let advanced=false;
    for(const edge of next){
      const node=byId.get(edge.target)!;
      const branch=[...chain,{node,edge}];
      if(seen.has(node.id)){
        if(!chain.some(s=>s.node.id===node.id))paths.push(branch);
        continue;
      }
      seen.add(node.id);queue.push(branch);advanced=true;
    }
    if(!advanced && (!next.length || next.every(e=>chain.some(s=>s.node.id===e.target))))paths.push(chain);
  }
  const score=(p:Chain)=> (p.some(s=>s.node.id.startsWith('rpc:'))?2000:0)+
    (p.at(-1)?.node.kind==='datastore'?500:0)+(p.some(s=>s.edge?.kind.startsWith('DATABASE_'))?250:0)+p.length;
  return paths.sort((a,b)=>score(b)-score(a));
}
