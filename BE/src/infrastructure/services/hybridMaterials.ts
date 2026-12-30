import {createHash} from "node:crypto";
import {overlap,rank,terms} from "./documentSearch.js";
import {rulesOf,sourcesOf,type CitedPart,type Section,type SourceFile} from "./documentSources.js";

type Part=Section;
export type Material=SourceFile & {sections:Part[]};
type Passage={doc:number;parts:Part[];text:string};
type Vector=Float32Array;
const model="qwen3-embedding:0.6b";
const cache=new Map<string,{vector:Vector;until:number}>();
const maxVectors=6000;

export function passages(files:Material[]){
  const out:Passage[]=[];
  files.forEach(({sections,type},doc)=>{
    for(const part of sections){
      const last=out.at(-1);
      if(type==="docx" && !part.origin && !part.image && last?.doc===doc &&
         !last.parts[0].origin && !last.parts[0].history===!part.history && last.text.length+part.text.length<850 && last.parts.length<32){
        last.text+="\n"+part.text;
        last.parts.push(part);
        continue;
      }
      for(let i=0;i<Math.max(1,part.text.length);i+=900){
        const text=part.text.slice(i,i+1050);
        out.push({doc,parts:[{...part,text}],text});
        if(i+1050>=part.text.length)break;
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

async function vectors(projectId:string,texts:string[],queries:string[]){
  const host=process.env.MENTOR_DOCUMENT_HOST??"";
  if(!/^127\.0\.0\.1:\d{1,5}$/.test(host)||process.env.MENTOR_EMBED_MODEL!==model)return;
  const signal=AbortSignal.timeout(115000);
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
  const has=(text:string,keys:Set<string>)=>tokens(text).some(t=>keys.has(t));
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
    if(exact[i])return g.parts.filter(p=>has(p.text,facts)).map(p=>({doc,query,ref:g.label+" "+p.number,parts:[p]}));
    const count=g.parts.map(p=>new Set(tokens(p.text).filter(t=>facts.has(t))).size), most=Math.max(...count);
    const best=g.parts.filter((_,k)=>count[k]===most);
    if(most && best.length<=2 && best.length<g.parts.length)return best.map(p=>({doc,query,ref:g.label+" "+p.number,parts:[p]}));
    return [{doc,query,ref:g.label+" "+g.parts[0].number+(g.parts.length>1?"–"+g.parts.at(-1)!.number:""),parts:g.parts}];
  });
}
/** The labels shown under the answer, by document. */
export function citations(given:Cited[],question:string,answer:string){
  const refs=new Map<number,Set<string>>();
  for(const {doc,ref} of citedParts(given,question,answer))refs.set(doc,(refs.get(doc)??new Set<string>()).add(ref));
  return refs;
}

export async function retrieve(files:Material[],question:string,projectId:string){
  const chunks=passages(files);
  const queries=question.split(/[?？;\n]+/).map(s=>s.trim()).filter(s=>s.length>6 && !/^(chỉ ghi|trả lời|answer in|respond in|ghi nguyên (?:mã|tên|số|văn)[.!]?$)/iu.test(s)).slice(0,4);
  if(!queries.length)queries.push(question);
  const texts=chunks.map(c=>c.text);
  const semantic=await vectors(projectId,texts,queries).catch(error=>{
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
  for(const list of results)if(list.length)selected.set(list[0].c,list[0].q);
  // Then the next best of each question in turn: three passages for one question, four for several. A small model
  // loses the right line among more.
  const most=queries.length>1 ? 4 : 3;
  for(let round=0;round<3;round++)for(const list of results){
    if(selected.size>=most)break;
    const hit=list.slice(1,6).find(h=>!selected.has(h.c));
    if(hit && hit.score>0 && hit.score>=list[0].score*0.6)selected.set(hit.c,hit.q);
  }
  let budget=3500;
  const images:string[]=[];
  const given:Cited[]=[];
  const text=[...selected].flatMap(([c,q])=>{
    if(budget<=0 && !c.parts.some(p=>p.image))return [];
    const file=files[c.doc];
    const label={pdf:"trang",pptx:"slide",docx:"đoạn"}[file.type];
    const block=c.parts;
    const name=file.type==="docx" && block[0].origin || label;
    // Cite only what fits in the prompt.
    const shown:Cited["parts"]=[];
    for(const p of block){
      if(budget<=0 && shown.length)break;
      const text=p.text.slice(0,Math.max(0,budget));
      budget-=text.length+1;
      shown.push({number:p.number,text,section:p});
    }
    given.push({doc:c.doc,query:q,label:name,parts:shown,image:block.some(p=>p.image)});
    const ref=name+" "+shown[0].number+(shown.length>1?"–"+shown.at(-1)!.number:"");
    for(const p of block)if(p.image && images.length<2 && !images.includes(p.image))images.push(p.image);
    return "["+file.name+" · "+ref+"] "+shown.map(p=>p.text).join("\n");
  }).join("\n");
  const mode=semantic?"Hybrid RAG":"BM25";
  const source=(answer:string)=>[...citations(given,question,answer)].map(([i,refs])=>files[i].name+" · "+[...refs].join(", ")).join("\n📄 Tài liệu · ")+" · "+mode+(images.length?" · OCR":"");
  const sources=(answer:string)=>sourcesOf(citedParts(given,question,answer),files,question,answer);
  return {text,images,source,sources,rules:rulesOf(given.flatMap(g=>g.parts))};
}
