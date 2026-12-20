import type { DiagramLayout } from './layout.ts';
import type { C4LevelKind, NodeMeta } from './palette.ts';
import type { C4Label, SourceRef } from './types.ts';

export interface Capture {
  level: C4LevelKind;
  layout: DiagramLayout;
  nodes: Map<string,NodeMeta>;
  edges: Map<string,{basis:C4Label;dashed?:boolean}>;
  meta: {
    hash:string; version:string; title:string; demo:boolean; partial:boolean;
    mapping?:'stale'|'saved'|'proposed'; hypothesis?:boolean;
    nodeRefs?:Map<string,SourceRef[]>; edgeRefs?:Map<string,SourceRef[]>;
    metrics?:Map<string,string[]>;
  };
}
export type Options = {technical:boolean;paths:boolean;anonymous:boolean};
const sensitive = /(?:secret|password|passwd|credential|bearer|private.?key|api.?key|access.?token|auth.?token|session|token|authorization|auth.?key|private.?key|access.?key|cookie|\.env\b|\.pem\b|:\/\/|@|gh[pousr]_|github_pat_|sk[-_]|AKIA[A-Z0-9]|eyJ[\w-]+\.|[a-z\d_-]{32}|[?&#%=<>{}\u202a-\u202e\u2066-\u2069])/i;
function label(text:string,fallback:string) {
  return !text || sensitive.test(text) || !/^[\p{L}\p{M}\d .,:·()[\]_+\-↔→…/]+$/u.test(text) ? fallback : text.slice(0,120);
}
const numeric = (x:number)=> Number.isFinite(x)?Math.round(x*100)/100:0;
const basis = (s?:string)=>s && ['FACT','INFERENCE','USER_CONFIRMED','UNKNOWN','AMBIGUOUS','DEMO'].includes(s)?s:'UNKNOWN';

// Project only visible geometry and explicitly allowed fields. Never serialize
// a view, metadata map, React state, raw IDs, or repository-derived HTML.
export function capture({layout,level,meta,nodes,edges}:Capture, options:Options) {
  const technical = options.technical && options.paths && !options.anonymous;
  function refs(list?:SourceRef[]) {
    if (!technical) return [];
    return [...new Set((list??[]).flatMap(({file,line})=>{
      if (!file || file.startsWith('/') || file.includes('..') || file.includes(':') || file.length>120 || !label(file,'')) return [];
      return [file+(line && Number.isSafeInteger(line)?':'+line:'')];
    }))];
  }
  const ids = new Map(layout.nodes.map((n,i)=>[n.id,i]));
  const boxes = layout.nodes.map((n,i)=>{
    const kind = label(n.kind,'node');
    const alias = (level==='flows'?'Step':kind)+' '+(i+1);
    const name = n.name || n.text.title;
    const hidden = options.anonymous || (level==='files' && !technical) || /[\\/]/.test(name);
    return {x:numeric(n.x),y:numeric(n.y),w:numeric(n.width),h:numeric(n.height),
      title:hidden?alias:label(name,alias),kind:level==='flows' ? (options.anonymous?'Step':label((n.text.kindLine[0]??'').split(' · ')[0].replaceAll('[','').replaceAll(']',''),'Step')) : kind,
      basis:basis(nodes.get(n.id)?.basis),refs:refs(meta.nodeRefs?.get(n.id))};
  });
  const links = layout.edges.flatMap(e=>{
    const a = ids.get(e.source), b = ids.get(e.target);
    if (a===undefined || b===undefined) return [];
    const m = edges.get(e.id);
    return [{a,b,dash:!!m?.dashed,basis:basis(m?.basis),
      title:level==='files'?(m?.dashed?'Type import':'Import'):options.anonymous?'Dependency':label(e.text,'Dependency'),
      d:/^[MmLlQqTtCcSsHhVvAaZz\d.,\s+\-e]+$/.test(e.path)?e.path:'',
      x:numeric(e.label.x),y:numeric(e.label.y),anchor:['start','end'].includes(e.label.anchor)?e.label.anchor:'middle',
      metrics:(meta.metrics?.get(e.id)??[]).filter(s=>/^[a-zA-Z]+: \d+$/.test(s)),
      refs:refs(meta.edgeRefs?.get(e.id))}];
  });
  const hash = /^[a-f0-9]{7,64}$/i.test(meta.hash)?meta.hash:'—';
  const title = options.anonymous || /[\\/]/.test(meta.title)?level:label(meta.title,level);
  return {level,title,hash,version:label(meta.version,'—'),demo:!!meta.demo,partial:!!meta.partial,
    hypothesis:!!meta.hypothesis,mapping:meta.mapping,w:numeric(layout.width),h:numeric(layout.height),boxes,links};
}
export type Sheet = ReturnType<typeof capture>;
export function packageData(sheets:Sheet[],opts:Options,vi:boolean) {
  if (!sheets.length || sheets.some(s=>s.hash!==sheets[0].hash || s.demo!==sheets[0].demo)) throw Error('Snapshot mismatch');
  return JSON.stringify({vi,mode:opts.technical?'Technical handover':'Presentation',created:new Date().toISOString(),sheets});
}

export function standalone(template:string,json:string) {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
  const safe = json.replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  return template.replaceAll('__NONCE__',nonce).replace('__PAYLOAD__',()=>safe);
}
