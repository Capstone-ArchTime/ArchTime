import type { DiagramLayout } from './layout.ts';
import type { C4LevelKind } from './palette.ts';

type Picked = {type:'node'|'edge'; id:string};
export type Intent = 'explain'|'dependencies'|'impact'|'changes'|'question';
export interface MentorScope {
  project:string; snapshotId:string; baseId?:string; container?:string; component?:string; entry?:string;
  // Filtered file edges and union diagrams use display IDs, never send those as evidence IDs.
  refs?: { local:string; type:Picked['type']; target?:string; base?:string }[];
  sourceLink?: (file:string, line?:number, snapshot?:string) => string | null | undefined;
}
export type Request = Pick<MentorScope,'snapshotId'|'baseId'|'container'|'component'|'entry'> & {
  level:C4LevelKind; selection?:Picked & {side?:'base'|'target'}; ai:boolean; vi:boolean; question?:string; intent:Intent;
};
export type Citation = Picked & {
  snapshotId:string; hash:string; basis:string; text:string; source?:string; target?:string;
  file?:string; line?:number; container?:string; component?:string; route?:string; flowId?:string;
};
export type Answer = {
  answer:string; citations:Citation[]; limitations:string[]; model?:string; snapshotId:string; baseId?:string;
  diagramAction?:{action:'FOCUS'|'HIGHLIGHT'|'SHOW_DEPENDENCIES'; snapshotId:string; nodeIds:string[]; edgeIds:string[]};
};
export function selectionFor(scope:MentorScope, selected:Picked|null): Request['selection'] {
  if (!selected) return;
  if (!scope.refs) return selected;
  const ref = scope.refs.find(r=>r.local===selected.id && r.type===selected.type);
  if (!ref) return;
  const id = ref.target ?? ref.base;
  return id ? {type:selected.type,id,side:ref.target?'target':'base'} : undefined;
}

export function localSelection(scope:MentorScope, layout:DiagramLayout, c:Citation): Picked | undefined {
  const side = c.snapshotId === scope.snapshotId ? 'target' : c.snapshotId && c.snapshotId === scope.baseId ? 'base' : null;
  if (!side) return;
  const local = (type:Picked['type'], id?:string) => scope.refs
    ? scope.refs.find(r=>r.type===type && r[side]===id && id)?.local : id;
  const id = local(c.type,c.id);
  if (!id) return;
  if (c.type==='node' && layout.nodes.some(n=>n.id===id)) return {type:'node',id};
  if (c.type==='edge' && layout.edges.some(e=>e.id===id && e.source===local('node',c.source) && e.target===local('node',c.target))) return {type:'edge',id};
}

export function litAnswer(scope:MentorScope, layout:DiagramLayout, answer:Answer) {
  const a = answer.diagramAction;
  if (!a || answer.snapshotId!==scope.snapshotId || answer.baseId!==scope.baseId || a.snapshotId!==scope.snapshotId ||
    !['FOCUS','HIGHLIGHT','SHOW_DEPENDENCIES'].includes(a.action)) return;
  const nodes = new Set<string>(), edges = new Set<string>();
  for (const c of answer.citations) {
    const hit = localSelection(scope,layout,c);
    if (hit?.type==='node' && a.nodeIds.includes(c.id)) nodes.add(hit.id);
    if (hit?.type==='edge' && a.edgeIds.includes(c.id)) {
      const edge = layout.edges.find(e=>e.id===hit.id)!;
      edges.add(edge.id); nodes.add(edge.source); nodes.add(edge.target);
    }
  }
  return nodes.size ? { nodes, edges } : undefined;
}

// Only fixed read-only application routes. Never interpret a URL or handler supplied by the model.
export function openDiagram(scope:MentorScope, citation:Citation, action:'OPEN_FLOW'|'OPEN_COMPONENT') {
  if (!citation.snapshotId || (citation.snapshotId!==scope.snapshotId && citation.snapshotId!==scope.baseId) ||
      citation.type!=='node' || !citation.container) return;
  const params = new URLSearchParams({container:citation.container});
  if (action==='OPEN_FLOW' && citation.flowId && citation.component===citation.id) {
    params.set('c4','flows'); params.set('entry',citation.flowId);
  } else if (action==='OPEN_COMPONENT' && (citation.component ?? citation.container)===citation.id) {
    params.set('c4',citation.component?'files':'components');
    if (citation.component) params.set('component',citation.component);
  } else return;
  return '/workspace/'+encodeURIComponent(scope.project)+'?'+params+'#'+new URLSearchParams({project:scope.project,snapshot:citation.snapshotId});
}
