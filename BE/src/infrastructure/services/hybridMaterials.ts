import {createHash} from "node:crypto";
import {askedColumns} from "./documentConditions.js";
import {asksOverview,questionOf} from "../../domain/mentor/documentFollowUp.js";
import {INSTRUCTION,overlap,rank,terms} from "./documentSearch.js";
import {isTotalOf,numbersIn,placesIn,same} from "./numberPlaces.js";
import {compact,placeOf,rulesOf,sourcesOf,type CitedPart,type Section,type SourceFile} from "./documentSources.js";

type Part=Section;
export type Material=SourceFile & {sections:Part[]};
/** `text` is what is searched; `lead` the title and column names a part of a table is read under. */
type Passage={doc:number;parts:Part[];text:string;lead?:string;size:number};
type Vector=Float32Array;
const model="qwen3-embedding:0.6b";
const cache=new Map<string,{vector:Vector;until:number}>();
const maxVectors=6000;

export function passages(files:Material[]){
  const out:Passage[]=[];
  files.forEach(({sections,type},doc)=>{
    for(const part of sections){
      const last=out.at(-1), raw=part.raw??part.text;
      if(type==="docx" && !part.origin && !part.image && last?.doc===doc &&
         !last.parts[0].origin && !last.parts[0].history===!part.history && last.size+raw.length<850 && last.parts.length<32){
        last.text+="\n"+raw;
        last.size+=raw.length+1;
        last.parts.push(part);
        continue;
      }
      // Rows cut off from the top of their table are found by its title and column names too.
      const lead=part.table?.caption;
      const above=[lead,part.table?.header ? "" : part.table?.head].filter(Boolean).join("\n");
      const prefix=part.raw && part.text.endsWith(part.raw) ? part.text.slice(0,-part.raw.length) : "";
      const whole=part.raw && part.text.length>1050 ? part.raw : part.text;
      for(let i=0;i<Math.max(1,whole.length);i+=900){
        const text=whole.slice(i,i+1050), split=whole.length>1050;
        const shown=split ? {...part,text:prefix+text,...(part.raw ? {raw:text} : {})} : part;
        const words=split ? text : raw;
        out.push({doc,parts:[shown],text:above ? above+"\n"+words : words,size:words.length,...(lead ? {lead} : {})});
        if(i+1050>=whole.length)break;
      }
    }
  });
  return out;
}

async function embed(host:string,input:string[],signal:AbortSignal){
  // Ollama now and then refuses a batch it accepts a moment later; without a second try every vector would be lost.
  try{return await embedOnce(host,input,signal);}
  catch(error){
    if(signal.aborted)throw error;
    await new Promise(done=>setTimeout(done,300));
    return embedOnce(host,input,signal);
  }
}
async function embedOnce(host:string,input:string[],signal:AbortSignal){
  const r=await fetch("http://"+host+"/api/embed",{
    method:"POST",redirect:"error",signal,headers:{"Content-Type":"application/json"},
    body:JSON.stringify({model,input,truncate:false,keep_alive:"5m"})
  });
  if(!r.ok)throw Error("Local embedding unavailable ("+r.status+")");
  const result=await r.json() as {embeddings:number[][]};
  if(result.embeddings?.length!==input.length)throw Error("Incomplete vector batch");
  return result.embeddings.map(row=>{
    if(!Array.isArray(row)||row.length!==1024||!row.every(Number.isFinite))throw Error("Invalid vector");
    const norm=Math.hypot(...row);
    if(!norm)throw Error("Empty vector");
    return Float32Array.from(row,x=>x/norm);
  });
}

async function vectors(projectId:string,texts:string[],queries:string[],cancelled?:AbortSignal){
  const host=process.env.MENTOR_DOCUMENT_HOST??"";
  if(!/^127\.0\.0\.1:\d{1,5}$/.test(host)||process.env.MENTOR_EMBED_MODEL!==model)return;
  const late=AbortSignal.timeout(115000), signal=cancelled ? AbortSignal.any([cancelled,late]) : late;
  const keys=texts.map(t=>createHash("sha256").update(JSON.stringify([host,model,projectId,t])).digest("hex"));
  const missing=new Map<string,string>();
  const found=new Map<string,Vector>();
  const now=Date.now();
  keys.forEach((k,i)=>{
    const prev=cache.get(k);
    if(prev && prev.until>now)found.set(k,prev.vector);
    else missing.set(k,texts[i]||" ");
  });
  const list=[...missing];
  for(let i=0;i<list.length;i+=24){
    const batch=list.slice(i,i+24);
    const rows=await embed(host,batch.map(x=>x[1]),signal);
    batch.forEach(([key],j)=>{
      if(cache.size>=maxVectors)cache.delete(cache.keys().next().value!);
      cache.set(key,{vector:rows[j],until:Date.now()+900000});
      found.set(key,rows[j]);
    });
  }
  const q=await embed(host,queries.map(x=>"Instruct: Retrieve learning document passages that answer the question.\nQuery: "+x),signal);
  return q.map(v=>keys.map(key=>{
    const row=found.get(key)!;
    let sum=0;
    for(let i=0;i<v.length;i++)sum+=v[i]*row[i];
    return sum;
  }));
}

// Weighted reciprocal rank fusion. Ignore ties at zero rather than favouring early pages.
export function fuse(bm:number[],similarity?:number[],lexical=1){
  const result=bm.map(()=>0);
  function add(values:number[],weight:number){
    const order=values.map((v,i)=>({v,i})).filter(x=>x.v>0).sort((a,b)=>b.v-a.v);
    let position=0;
    order.forEach(({v,i},j)=>{
      if(j && order[j-1].v!==v)position=j;
      result[i]+=weight/(12+position);
    });
  }
  add(bm,lexical);
  if(similarity)add(similarity,1);
  return result;
}

interface Cited {doc:number;query:string;label:string;parts:CitedPart["parts"];image:boolean}
const tokens=(s:string)=>terms(s.replace(/[\u2010-\u2015\u2212]/gu,"-"));
const isCode=(t:string)=>t.includes("_") || (/\p{L}/u.test(t) && /\d/.test(t));
const verdict=new Set(["khong","co","duoc","yes","no","not"]);

/** The rows of tables the answer calls by name and takes all its numbers from: then nothing else is its source, however alike the digits. */
export function namedRows(given:Cited[],question:string,answer:string):CitedPart[]{
  const all=numbersIn(answer), known=numbersIn(question), text=answer.normalize("NFC"), name=compact(text);
  const claims=all.filter(c=>!isTotalOf(text,all,c) && !known.some(k=>same(k.values,c.values)));
  if(!claims.length)return [];
  const held=(s:string)=>claims.filter(c=>placesIn(s).some(p=>same(p.values,c.values)));
  const rows=given.flatMap(g=>g.parts.flatMap(p=>{
    const t=p.section?.table, label=t && !t.header ? t.label.replace(/\([^)]*\)/gu," ") : "";
    const cells=t && label && compact(label).length>7 && name.includes(compact(label)) ? t.cells.map((c,i)=>({column:c.column,at:t.places?.[i]??p.number,claims:i ? held(c.text) : []})).filter(c=>c.claims.length) : [];
    if(!cells.length)return [];
    // The same value under two conditions: the one that was asked about.
    const wanted=new Set(askedColumns(question,t!.cells.slice(1).map(c=>c.column)).wanted.flat()), cell=cells.find(c=>wanted.has(c.column))??cells[0];
    return [{claims:cells.flatMap(c=>c.claims),part:{doc:g.doc,query:g.query,ref:g.label+" "+cell.at,parts:[p]}}];
  }));
  return claims.every(c=>rows.some(r=>r.claims.includes(c))) ? rows.map(r=>r.part) : [];
}

/**
 * Where the answer came from, among the passages the model was given. A code the question did not already contain
 * points at the paragraphs that hold it. Otherwise a passage of several paragraphs is narrowed to the one or two that
 * hold the most of the answer's new numbers; without any, or with more, the whole passage stands rather than a guess.
 */
export function citedParts(given:Cited[],question:string,answer:string):CitedPart[]{
  const asked=new Set(tokens(question));
  const said=tokens(answer);
  const fresh=said.filter(t=>/\d/.test(t) && !asked.has(t));
  const codes=new Set(fresh.filter(isCode));
  const facts=new Set(fresh);
  const rows=namedRows(given,question,answer);
  if(rows.length)return rows;
  const has=(text:string,keys:Set<string>)=>tokens(text).some(t=>keys.has(t));
  const at=(p:CitedPart["parts"][number])=>placeOf(p,text=>new Set(tokens(text).filter(t=>facts.has(t))).size);
  const exact=given.map(g=>g.parts.some(p=>has(p.text,codes)));
  // A reply that is only the code needs no other passage for the same question. Any further fact keeps them all,
  // as do a separate question and a picture the model may have read directly.
  const only=!said.some(t=>!codes.has(t) && (verdict.has(t) || !asked.has(t)));
  // Several passages are given for one question. Those without any number of the answer were not what it was read from,
  // unless it also says yes or no: that can come from a passage without numbers.
  const held=given.map(g=>g.parts.some(p=>has(p.text,facts)));
  const plain=!said.some(t=>verdict.has(t));
  return given.flatMap((g,i):CitedPart[]=>{
    const {doc,query}=g;
    if(plain && !held[i] && !g.image && given.some((o,j)=>held[j] && o.query===g.query))return [];
    if(only && !exact[i] && !g.image && given.some((o,j)=>exact[j] && o.query===g.query))return [];
    if(exact[i])return g.parts.filter(p=>has(p.text,facts)).map(p=>({doc,query,ref:g.label+" "+at(p),parts:[p]}));
    const count=g.parts.map(p=>new Set(tokens(p.text).filter(t=>facts.has(t))).size), most=Math.max(...count);
    const best=g.parts.filter((_,k)=>count[k]===most);
    if(most && best.length<=2 && best.length<g.parts.length)return best.map(p=>({doc,query,ref:g.label+" "+at(p),parts:[p]}));
    return [{doc,query,ref:g.label+" "+(g.parts.length>1 ? g.parts[0].number+"–"+g.parts.at(-1)!.number : at(g.parts[0])),parts:g.parts}];
  });
}
/** The labels shown under the answer, by document. */
export function citations(given:Cited[],question:string,answer:string){
  const refs=new Map<number,Set<string>>();
  for(const {doc,ref} of citedParts(given,question,answer))refs.set(doc,(refs.get(doc)??new Set<string>()).add(ref));
  return refs;
}

export async function retrieve(files:Material[],question:string,projectId:string,signal?:AbortSignal){
  const chunks=passages(files);
  const queries=question.split(/[?？;\n]+|(?<=[.!])\s+/).map(s=>s.trim()).filter(s=>s.length>6 && !INSTRUCTION.test(s)).slice(0,4);
  if(!queries.length)queries.push(question);
  const texts=chunks.map(c=>c.text);
  const semantic=await vectors(projectId,texts,queries,signal).catch(error=>{
    if(signal?.aborted)throw error;
    console.warn("[mentor] documents searched by words only:",error instanceof Error?error.message:"no vectors");
    return undefined;
  });
  const results=queries.map((q,j)=>{
    const bm=rank(texts,q);
    // Matching words say less when the question and the documents are in different languages, but the best match stays in.
    const score=fuse(bm,semantic?.[j],semantic ? 0.6+0.4*overlap(texts,q) : 1);
    if(!/thay đổi|sửa đổi|phiên bản|cập nhật|lịch sử|chang|version|revis|histor|updat/iu.test(q))
      chunks.forEach((c,i)=>{if(c.parts[0].history)score[i]*=0.6;});
    const target=Number(q.match(/(?:page|trang|slide|đoạn|paragraph)\s*(\d+)/iu)?.[1]);
    const order=chunks.map((c,i)=>({c,i,score:score[i]+(c.parts.some(p=>p.number===target)?1:0)}))
      .sort((a,b)=>b.score-a.score);
    return order.map(({c,score})=>({c,score,q}));
  });
  const selected=new Map<Passage,string>();
  // files[0] is the document the person has open. A question about documents as wholes reads how each begins, the open one first.
  const whole=asksOverview(questionOf(question));
  if(whole)for(let doc=0;doc<Math.min(files.length,4);doc++){const first=chunks.find(c=>c.doc===doc);if(first)selected.set(first,queries.at(-1)!);}
  // Otherwise the open one has a place when it says anything about the question, before the others take them all.
  const open=files.length>1 && !whole ? results.flatMap(list=>list.filter(h=>h.c.doc===0 && h.score>0).slice(0,1)).sort((a,b)=>b.score-a.score)[0] : undefined;
  if(open)selected.set(open.c,open.q);
  if(!whole)for(const list of results)if(list.length)selected.set(list[0].c,list[0].q);
  // Then the next best of each question in turn: three passages for one question, four for several. A small model
  // loses the right line among more.
  const most=whole ? 0 : queries.length>1 ? 4 : 3;
  for(let round=0;round<3;round++)for(const list of results){
    if(selected.size>=most)break;
    const next=list.slice(1,6).filter(h=>!selected.has(h.c) && h.score>0 && h.score>=list[0].score*0.6);
    // The last place goes to another file that says something about it too, so that one long document does not hide the others.
    const other=selected.size===most-1 ? next.find(h=>![...selected.keys()].some(c=>c.doc===h.c.doc)) : undefined;
    const hit=other ?? next[0];
    if(hit)selected.set(hit.c,hit.q);
  }
  // A table longer than a passage is often found by its title, in the part without the row that was asked about: that row comes along.
  const chosen=[...selected].flatMap(([c,q]):[Passage,string][]=>{
    const caption=c.parts.find(p=>p.table)?.table;
    if(!caption)return [[c,q]];
    const rows=files[c.doc].sections.filter(s=>s.table && !s.table.header && s.table.caption===caption.caption && s.table.head===caption.head);
    const scores=rank(rows.map(r=>r.table!.label),q), top=Math.max(0,...scores), row=rows[scores.indexOf(top)];
    if(!top || [...selected.keys()].some(o=>o.doc===c.doc && o.parts.some(p=>p.number===row.number)))return [[c,q]];
    return [[{doc:c.doc,parts:[row],text:row.text,size:0,lead:caption.caption},q],[c,q]];
  });
  // "With the lining but no fan": the row that has such a column comes along when no part that was found does.
  const conditions=(q:string,s:Section)=>askedColumns(q,s.table!.cells.slice(1).map(c=>c.column)).wanted.length>0;
  const last=queries.at(-1)!, tabled=files.flatMap((f,doc)=>f.sections.flatMap(s=>s.table && !s.table.header && s.table.cells.length>2 ? [{doc,s}] : []));
  if(tabled.length){
    // The row is found by its own name and its table's title together: "clustering only" is a row of more than one table.
    const scores=rank(tabled.map(({s})=>s.table!.label+"\n"+s.table!.caption),last), top=Math.max(0,...scores);
    const fits=tabled.map((t,i)=>({...t,score:scores[i]})).filter(t=>t.score>0 && conditions(last,t.s));
    const there=(t:{doc:number;s:Section})=>chosen.some(([c])=>c.doc===t.doc && c.parts.some(p=>p.number===t.s.number));
    const best=fits.filter(t=>t.score>=top*0.6).sort((a,b)=>b.score-a.score)[0];
    if(best && !there(best) && !fits.some(t=>t.score>=best.score && there(t)))chosen.unshift([{doc:best.doc,parts:[best.s],text:best.s.text,size:0,lead:best.s.table!.caption},last]);
  }
  // The room is for what the document says. The column names repeated in table rows come on top, up to a limit of their own.
  let budget=3500, names=3000;
  const images:string[]=[];
  const given:Cited[]=[];
  const text=chosen.flatMap(([c,q])=>{
    if(budget<=0 && !c.parts.some(p=>p.image))return [];
    const file=files[c.doc];
    const label={pdf:"trang",pptx:"slide",docx:"đoạn"}[file.type];
    const block=c.parts;
    const name=file.type==="docx" && block[0].origin || label;
    // Cite only what fits in the prompt.
    const shown:Cited["parts"]=[];
    for(const p of block){
      if(budget<=0 && shown.length)break;
      const raw=p.raw && names>0 ? p.raw : undefined;
      if(raw && raw.length>budget && shown.length)break;
      const text=raw ? p.text : (p.raw??p.text).slice(0,Math.max(0,budget));
      budget-=(raw??text).length+1;
      if(raw)names-=text.length-raw.length;
      shown.push({number:p.number,text,section:p});
    }
    given.push({doc:c.doc,query:q,label:name,parts:shown,image:block.some(p=>p.image)});
    const ref=name+" "+shown[0].number+(shown.length>1?"–"+shown.at(-1)!.number:"");
    for(const p of block)if(p.image && images.length<2 && !images.includes(p.image))images.push(p.image);
    return "["+file.name+" · "+ref+"] "+(c.lead ? c.lead+"\n" : "")+shown.map(p=>p.text).join("\n");
  }).join("\n");
  const mode=semantic?"Hybrid RAG":"BM25";
  const source=(answer:string)=>[...citations(given,question,answer)].map(([i,refs])=>files[i].name+" · "+[...refs].join(", ")).join("\n📄 Tài liệu · ")+" · "+mode+(images.length?" · OCR":"");
  const sources=(answer:string)=>sourcesOf(citedParts(given,question,answer),files,question,answer);
  const evidence=given.flatMap(g=>g.parts);
  return {text,images,source,sources,rules:rulesOf(evidence),evidence};
}
