import {namedRows,retrieve,type Material} from "./hybridMaterials.js";
import {createHash} from "node:crypto";
import {placeOf,rulesOf,sourcesOf,type CitedPart,type PreviewIndex,type Section,type Word} from "./documentSources.js";
import {rank,terms} from "./documentSearch.js";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MAX_MATERIAL_BYTES, type UploadedMaterialType } from "../../domain/onboarding/materialFile.js";
import type { MongoMaterialStore } from "../repositories/MongoMaterialStore.js";
import { asksOverview, questionOf } from "../../domain/mentor/documentFollowUp.js";
import { asksForPicture } from "../../domain/mentor/answerFormat.js";
import { AppError, BadRequestError, BusyError, CancelledError, ReasonedError } from "../../shared/errors/AppError.js";

// Reuse only the OCR layer. Each call must still open the authorized GridFS file.
const cache=new Map<string,{text:string;words:Word[];lines:string[]}[]>();
const pending=new Set<string>();
const busy=()=>new BusyError("Đang nhận dạng bản scan dài trên máy. Vui lòng hỏi lại sau ít phút.",60);

/** Readers at the same time, and how many more may wait for one, and how long. */
export const READERS={active:3,waiting:9,waitMs:20000};
let active=0;
const line:{start:()=>void}[]=[];
const full=()=>new BusyError("Máy chủ đang đọc nhiều tài liệu. Vui lòng hỏi lại sau ít giây.",10);
/** A place among the readers, in the order of asking. Whoever leaves the line gives up the place. */
function place(signal?:AbortSignal):Promise<void> {
  if(signal?.aborted)return Promise.reject(new CancelledError());
  if(active<READERS.active && !line.length){active++;return Promise.resolve();}
  if(line.length>=READERS.waiting)return Promise.reject(full());
  return new Promise<void>((resolve,reject)=>{
    const leave=(error:Error)=>{line.splice(line.indexOf(entry),1);settle();reject(error);};
    const timer=setTimeout(()=>leave(full()),READERS.waitMs);
    const stop=()=>leave(new CancelledError());
    const settle=()=>{clearTimeout(timer);signal?.removeEventListener("abort",stop);};
    const entry={start:()=>{settle();resolve();}};
    signal?.addEventListener("abort",stop,{once:true});
    line.push(entry);
  });
}
/** The place goes straight to the next in line, so nobody who asks later can take it. */
function free(){const next=line.shift();if(next)next.start();else active--;}

/**
 * Memory of a reader, in MB. Run from the sources (development, tests) the process also compiles them, and with 192 MB it was at its
 * limit: one scan in a few ended it. The compiled server keeps what it had. ARCHTIME_READER_HEAP_MB sets another value for both.
 */
export const readerHeapMb=(source:boolean,env:NodeJS.ProcessEnv=process.env)=>{
  const set=env.ARCHTIME_READER_HEAP_MB?.trim() ?? "";
  return /^\d{1,5}$/.test(set) && +set>=16 ? Math.min(+set,4096) : source ? 384 : 192;
};
type Cause="memory"|"timeout"|"ocr"|"start"|"stopped";
/** The reader ended before it was done. That says nothing about the file, which may be read the next time. The cause is for the log. */
function readerFailed(cause:Cause,about:string):ReasonedError {
  console.warn(`[mentor] the document reader ended early (${cause}): ${about}`);
  return new ReasonedError(503,"SERVICE_UNAVAILABLE","Máy chủ chưa đọc xong tài liệu này. Vui lòng hỏi lại sau ít giây; nếu vẫn vậy, hãy báo quản trị viên.","document_reader_failed",10);
}
class UnreadableDocumentError extends ReasonedError {
  constructor(){super(400,"BAD_REQUEST","Không đọc được nội dung. Kiểm tra tệp, mật khẩu và số trang cần đọc.","document_unreadable");}
}

/** The sections of a document; none when it is damaged or holds nothing that can be read. Throws when the reader itself failed. */
export async function extract(bytes:Buffer, type:UploadedMaterialType,question="",signal?:AbortSignal):Promise<Section[]> {
  if (bytes.length>MAX_MATERIAL_BYTES) throw new BadRequestError("Document too large.");
  const source = import.meta.url.endsWith(".ts");
  const worker = fileURLToPath(new URL(source ? "./documentWorker.ts":"./documentWorker.js",import.meta.url));
  const key=type==="pdf"?createHash("sha256").update(bytes).digest("hex"):"";
  if(key && pending.has(key))throw busy();
  await place(signal);
  if(signal?.aborted){free();throw new CancelledError();}
  return new Promise<Section[]>((resolve,reject)=>{
      const child=fork(worker,[],{execArgv:[`--max-old-space-size=${readerHeapMb(source)}`,...(source?["--import","tsx"]:[])],
        serialization:"advanced",stdio:["ignore","ignore","pipe","ipc"],windowsHide:true,
        env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP}});
      const began=Date.now();
      let late=false, last="";
      // Only its last words are kept, to tell want of memory from the rest; they can name folders of the server, so they are not logged.
      child.stderr?.setEncoding("utf8").on("data",(text:string)=>{last=(last+text).slice(-4000);});
      const expire=()=>{late=true;child.kill();};
      let timer=setTimeout(expire,30000);
      let notify:NodeJS.Timeout|undefined;
      let indexing=false;
      let finished=false;
      const done=()=>{
        if(finished)return;
        finished=true;
        free();
        signal?.removeEventListener("abort",stop);
        clearTimeout(timer);
        clearTimeout(notify);
        if(indexing)pending.delete(key);
      };
      const stop=()=>{child.kill();done();reject(new CancelledError());};
      signal?.addEventListener("abort",stop,{once:true});
      const fail=(cause:Cause,how="")=>reject(readerFailed(cause,`${type}, ${Math.ceil(bytes.length/1024)} KB, after ${Date.now()-began} ms${how}`));
      child.once("error",()=>{if(!child.pid){done();fail("start");}});
      // "close" comes after its last words; 134 and SIGABRT are how Node ends when its heap is full.
      child.once("close",(code,signalled)=>{
        if(finished)return;
        done();
        fail(late ? "timeout" : code===134 || signalled==="SIGABRT" || /heap out of memory|allocation failed/iu.test(last) ? "memory" : "stopped",`, exit code ${code ?? "none"}${signalled ? `, ${signalled}` : ""}`);
      });
      child.on("message",(result:unknown)=>{
        if(key && result && typeof result==="object"){
          if("indexing" in result){
            if(pending.has(key)){child.kill();reject(busy());return;}
            pending.add(key);
            indexing=true;
            clearTimeout(timer);
            timer=setTimeout(expire,300000);
            notify=setTimeout(()=>reject(busy()),20000);
            return;
          }
          if("index" in result && Array.isArray(result.index)){
            if(cache.size>=4)cache.delete(cache.keys().next().value!);
            cache.set(key,result.index);
            const entry=result.index;
            setTimeout(()=>{if(cache.get(key)===entry)cache.delete(key);},900000).unref();
            return;
          }
        }
        child.kill();
        done();
        if(result && typeof result==="object" && "failed" in result){fail(result.failed==="memory" ? "memory" : "ocr");return;}
        resolve(Array.isArray(result)?result:[]);
      });
      const requested=Number(question.match(/(?<!\p{L})(?:page|trang|slide|(?<!mô\s+)hình|ảnh|figure|image)\s*(\d+)/iu)?.[1]) || 0;
      const visual=asksForPicture(question);
      child.send({bytes,type,requested,visual,cached:cache.get(key),question:question.slice(0,1500)},err=>{if(err)child.kill();});
    });
}

export function selectSections(sections:Section[],question:string,type:UploadedMaterialType) {
  const label={pdf:"trang",docx:"đoạn",pptx:"slide"}[type];
  const requested=Number(question.match(/(?:page|trang|slide|đoạn|paragraph)\s*(\d+)/iu)?.[1]);
  const chunks=sections.flatMap(({text,number},index)=>{
    const result=[];
    for(let offset=0;offset<text.length;offset+=950){
      const value=text.slice(offset,offset+1100);
      const score=number===requested?10000:0;
      result.push({value,number,score,index,offset,origin:sections[index].origin});
      if(offset+1100>=text.length)break;
    }
    return result;
  });
  const scores=rank(chunks.map(c=>c.value),question);
  chunks.forEach((c,i)=>{c.score+=scores[i];});
  const ranked=chunks.sort((a,b)=>b.score-a.score || a.index-b.index);
  const chosen=ranked.slice(0,3).filter(c=>ranked.length<=3 || c.score>=ranked[0].score*0.52);
  if(type==="docx" && ranked.length>3 && chosen[0]){
    const first=chosen[0].index;
    for(const c of ranked) if(Math.abs(c.index-first)<=2 && !chosen.includes(c)) chosen.push(c);
  }
  const ordered=chosen.sort((a,b)=>b.score-a.score||a.index-b.index);
  let budget=3500;
  const parts:{ref:string;text:string;section?:Section}[]=[];
  const text=ordered.map(c=>{
    if (budget<=0) return "";
    const ref=(type==="docx" && c.origin ? c.origin : label)+" "+c.number;
    const part=c.value.slice(0,budget);
    parts.push({ref,text:part,section:sections[c.index]});
    budget-=part.length;
    const table=sections[c.index].table;
    return "["+ref+"] "+(table?.caption && !table.header ? table.caption+"\n" : "")+part;
  }).join("\n");
  return {text,parts,refs:[...new Set(parts.map(p=>p.ref))]};
}

/** For a question about a document as a whole: how it begins, then places spread over the rest, in the order of the document. */
export function overview(sections:Section[],type:UploadedMaterialType) {
  const label={pdf:"trang",docx:"đoạn",pptx:"slide"}[type];
  let budget=3500;
  const parts:{ref:string;text:string;section?:Section;index:number}[]=[];
  const take=(index:number,most:number)=>{
    const section=sections[index], text=section?.text.slice(0,Math.min(most,budget));
    if(!text?.trim() || parts.some(p=>p.index===index))return;
    parts.push({ref:(type==="docx" && section.origin || label)+" "+section.number,text,section,index});
    budget-=text.length;
  };
  // The body before its footnotes, headers and older wordings, which are read after it.
  const body=sections.flatMap((s,i)=>s.history || (type==="docx" && s.origin) ? [] : [i]), order=body.length ? body : sections.map((_,i)=>i);
  let first=0;
  while(first<order.length && budget>1900)take(order[first++],1100);
  const rest=order.slice(first), places=Math.min(rest.length,8);
  for(let i=0;i<places && budget>80;i++)take(rest[Math.floor(i*rest.length/places)],Math.max(200,Math.floor(1900/places)));
  parts.sort((a,b)=>a.index-b.index);
  return {text:parts.map(p=>"["+p.ref+"] "+p.text).join("\n"),parts,refs:parts.map(p=>p.ref)};
}

const factsIn=(answer:string)=>new Set(terms(answer).filter(t=>/\d/.test(t)));
/** The reference of an extract; of a table row, the cell that holds the facts of the answer. */
function refIn(p:{ref:string;section?:Section},keys:Set<string>) {
  if(!p.section?.table)return p.ref;
  const at=placeOf({number:p.section.number,section:p.section},text=>new Set(terms(text).filter(t=>keys.has(t))).size);
  return p.ref.replace(/\d+$/,String(at));
}

// Prefer exact identifiers and quantities in the reply. When there is no
// distinctive match, report the excerpts provided rather than guess a page.
export function references(parts:{ref:string;text:string;section?:Section}[],answer:string) {
  const keys=factsIn(answer);
  const hits=parts.filter(p=>terms(p.text).some(t=>keys.has(t)));
  return [...new Set((hits.length?hits:parts).map(p=>refIn(p,keys)))];

}

/**
 * Small models sometimes drop the digits that end a name ("RoomBooked" for "RoomBookedV2"). Completes a camel-case name
 * the extract does not contain, only when exactly one name there continues it, and by a suffix that ends in digits.
 * Anything else, a name the person used included, is left as the model wrote it.
 */
export function restoreNames(answer:string,extract:string,question:string) {
  const words=(s:string)=>new Set(s.match(/[\p{L}\p{N}_-]+/gu));
  const known=words(extract), asked=words(question), said=words(answer);
  return answer.replace(/(?<![\p{L}\p{N}_\-./])\p{L}[\p{L}\p{N}]*(?![\p{L}\p{N}_-]|[./]\p{L})/gu,name=>{
    if(!/\p{Ll}\p{Lu}/u.test(name) || known.has(name) || asked.has(name))return name;
    const longer=[...known].filter(w=>w.startsWith(name));
    return longer.length===1 && !said.has(longer[0]) && /^\p{Lu}*\d+$/u.test(longer[0].slice(name.length)) ? longer[0] : name;
  });
}

/** Looks up previews made before; it never makes one, because an answer is waiting. */
export interface PreviewLookup { index(key:string):Promise<PreviewIndex|null> }

async function openMaterial(store:Pick<MongoMaterialStore,"open">,projectId:string,fileId:string,question:string,previews?:PreviewLookup,signal?:AbortSignal):Promise<Material> {
  const opened=await store.open(projectId,fileId);
  if(!opened) throw new BadRequestError("The assigned document is unavailable.");
  const {file,stream}=opened;
  const chunks:Buffer[]=[];
  let size=0;
  for await (const chunk of stream) {
    if(signal?.aborted)throw new CancelledError();
    size+=chunk.length;
    if(size>MAX_MATERIAL_BYTES)throw new BadRequestError("Document too large.");
    chunks.push(chunk);
  }
  const bytes=Buffer.concat(chunks);
  const sections=await extract(bytes,file.type,question,signal);
  if(!sections.length)throw new UnreadableDocumentError();
  return {name:file.name.replace(/[^\p{L}\p{N} ._()-]/gu," "),type:file.type,sections,
    fileId:file.fileId,title:file.name,preview:file.type==="pdf" ? null : await previews?.index(createHash("sha256").update(bytes).digest("hex"))};
}

export async function readMaterial(store:Pick<MongoMaterialStore,"open">,projectId:string,fileId:string,question:string,others:readonly (string|{id:string;name?:string})[]=[],previews?:PreviewLookup,signal?:AbortSignal){
  const files=[await openMaterial(store,projectId,fileId,question,previews,signal)];
  // The document that is open must be read. Another one of the path that cannot be read is left out and named,
  // because an answer without it would otherwise pass for one that looked everywhere.
  const unread:string[]=[], seen=new Set([fileId]);
  for(const other of others){
    const {id,name}=typeof other==="string" ? {id:other,name:undefined} : other;
    if(seen.has(id))continue;
    seen.add(id);
    try { files.push(await openMaterial(store,projectId,id,question,previews,signal)); }
    catch(error){
      if(signal?.aborted)throw new CancelledError();
      if(!(error instanceof AppError))console.warn("[mentor] a document of the path could not be opened:",error instanceof Error ? error.message : "error");
      unread.push(name?.trim() || "");
    }
  }
  const file=files[0];
  const sections=file.sections;
  // A follow-up is searched with the questions before it; the last line is the question itself.
  const whole=asksOverview(questionOf(question));
  if(files.length>1 || (sections.length>3 && process.env.MENTOR_EMBED_MODEL && !whole)){
    const found={...await retrieve(files,question,projectId,signal),unread};
    return files.length>1 ? found : {...found,restore:(answer:string)=>restoreNames(answer,found.text,question)};
  }
  const excerpt=whole ? overview(sections,file.type) : selectSections(sections,question,file.type);
  const candidates=sections.filter(s=>s.image);
  const scores=rank(candidates.map(s=>s.text),question);
  const pictures=candidates.map((s,i)=>({s,score:scores[i]})).sort((a,b)=>b.score-a.score).slice(0,2).map(x=>x.s);
  const images=pictures.map(s=>s.image!);
  const refs=pictures.map(s=>(file.type==="pdf"?"trang":file.type==="pptx"?"slide":"hình")+" "+s.number);
  const fileName=file.name.replace(/[^\p{L}\p{N} ._-]/gu," ");
  // The row the answer names, as for a long document.
  const rows=(answer:string)=>images.length ? [] : namedRows([{doc:0,query:"",label:file.type==="docx" ? "đoạn" : "slide",image:false,parts:excerpt.parts.filter(p=>p.section).map(p=>({number:p.section!.number,text:p.text,section:p.section}))}],question,answer);
  const sources=(answer:string)=>{
    const read=rows(answer);
    if(read.length)return sourcesOf(read,files,question,answer);
    const named=references(excerpt.parts,answer),keys=factsIn(answer);
    const cited:CitedPart[]=[
      ...pictures.map((s,i)=>({doc:0,query:"",ref:refs[i],parts:[{number:s.number,text:s.text,section:s}]})),
      ...excerpt.parts.filter(p=>named.includes(refIn(p,keys))).map(p=>({doc:0,query:"",ref:refIn(p,keys),parts:[{number:p.section!.number,text:p.text,section:p.section}]})),
    ];
    return sourcesOf(cited,files,question,answer);
  };
  const evidence=[...excerpt.parts,...pictures.map(s=>({text:s.text,section:s}))];
  return {text:excerpt.text,images,sources,unread,evidence,rules:rulesOf(evidence),restore:(answer:string)=>restoreNames(answer,excerpt.text,question),source:(answer:string)=>{
    const used=images.length ? [...new Set([...refs,...references(excerpt.parts,answer)])] : [...new Set(rows(answer).map(r=>r.ref))];
    if(!used.length)used.push(...references(excerpt.parts,answer));
    return fileName+" · "+used.join(", ")+(images.length?" · OCR":"");
  }};
}
