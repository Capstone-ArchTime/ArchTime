import {retrieve,type Material} from "./hybridMaterials.js";
import {createHash} from "node:crypto";
import {rulesOf,sourcesOf,type CitedPart,type PreviewIndex,type Section,type Word} from "./documentSources.js";
import {rank,terms} from "./documentSearch.js";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MAX_MATERIAL_BYTES, type UploadedMaterialType } from "../../domain/onboarding/materialFile.js";
import type { MongoMaterialStore } from "../repositories/MongoMaterialStore.js";
import { BadRequestError } from "../../shared/errors/AppError.js";

// Reuse only the OCR layer. Each call must still open the authorized GridFS file.
const cache=new Map<string,{text:string;words:Word[];lines:string[]}[]>();
const pending=new Set<string>();
const busy=()=>new BadRequestError("Đang nhận dạng bản scan dài trên máy. Vui lòng hỏi lại sau ít phút.");
let active=0;
export async function extract(bytes:Buffer, type:UploadedMaterialType,question=""):Promise<Section[]> {
  if (bytes.length>MAX_MATERIAL_BYTES || active>=3) throw new BadRequestError("Document too large or reader busy. Please try again.");
  const source = import.meta.url.endsWith(".ts");
  const worker = fileURLToPath(new URL(source ? "./documentWorker.ts":"./documentWorker.js",import.meta.url));
  const key=type==="pdf"?createHash("sha256").update(bytes).digest("hex"):"";
  if(key && pending.has(key))throw busy();
  active++;
  return new Promise<Section[]>((resolve,reject)=>{
      const child=fork(worker,[],{execArgv:["--max-old-space-size=192",...(source?["--import","tsx"]:[])],
        serialization:"advanced",stdio:["ignore","ignore","ignore","ipc"],windowsHide:true,
        env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP,TMP:process.env.TMP}});
      let timer=setTimeout(()=>{child.kill();resolve([]);},30000);
      let notify:NodeJS.Timeout|undefined;
      let indexing=false;
      let finished=false;
      const done=()=>{
        if(finished)return;
        finished=true;
        active--;
        clearTimeout(timer);
        clearTimeout(notify);
        if(indexing)pending.delete(key);
      };
      child.once("error",err=>{if(!child.pid)done();reject(err);});
      child.once("exit",()=>{done();resolve([]);});
      child.on("message",(result:unknown)=>{
        if(key && result && typeof result==="object"){
          if("indexing" in result){
            if(pending.has(key)){child.kill();reject(busy());return;}
            pending.add(key);
            indexing=true;
            clearTimeout(timer);
            timer=setTimeout(()=>child.kill(),300000);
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
        resolve(Array.isArray(result)?result:[]);
      });
      const requested=Number(question.match(/(?:page|trang|slide|hình|ảnh|figure|image)\s*(\d+)/iu)?.[1]) || 0;
      const visual=/(?:hình|ảnh|biểu đồ|sơ đồ|mũi tên|diagram|graph|figure|chart|picture|image|arrow)/iu.test(question);
      child.send({bytes,type,requested,visual,cached:cache.get(key),question:question.slice(0,1500)},err=>{if(err){child.kill();reject(err);}});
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
    return "["+ref+"] "+part;
  }).join("\n");
  return {text,parts,refs:[...new Set(parts.map(p=>p.ref))]};
}

// Prefer exact identifiers and quantities in the reply. When there is no
// distinctive match, report the excerpts provided rather than guess a page.
export function references(parts:{ref:string;text:string}[],answer:string) {
  const keys=new Set(terms(answer).filter(t=>/\d/.test(t)));
  const hits=parts.filter(p=>terms(p.text).some(t=>keys.has(t)));
  return [...new Set((hits.length?hits:parts).map(p=>p.ref))];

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

async function openMaterial(store:Pick<MongoMaterialStore,"open">,projectId:string,fileId:string,question:string,previews?:PreviewLookup):Promise<Material> {
  const opened=await store.open(projectId,fileId);
  if(!opened) throw new BadRequestError("The assigned document is unavailable.");
  const {file,stream}=opened;
  const chunks:Buffer[]=[];
  let size=0;
  for await (const chunk of stream) {
    size+=chunk.length;
    if(size>MAX_MATERIAL_BYTES)throw new BadRequestError("Document too large.");
    chunks.push(chunk);
  }
  const bytes=Buffer.concat(chunks);
  const sections=await extract(bytes,file.type,question);
  if(!sections.length)throw new BadRequestError("Không đọc được nội dung. Kiểm tra tệp, mật khẩu và số trang cần đọc.");
  return {name:file.name.replace(/[^\p{L}\p{N} ._()-]/gu," "),type:file.type,sections,
    fileId:file.fileId,title:file.name,preview:file.type==="pdf" ? null : await previews?.index(createHash("sha256").update(bytes).digest("hex"))};
}

export async function readMaterial(store:Pick<MongoMaterialStore,"open">,projectId:string,fileId:string,question:string,otherIds:string[]=[],previews?:PreviewLookup){
  const files:Material[]=[];
  for(const id of new Set([fileId,...otherIds])){
    files.push(await openMaterial(store,projectId,id,question,previews));
  }
  const file=files[0];
  const sections=file.sections;
  if(files.length>1 || (sections.length>3 && process.env.MENTOR_EMBED_MODEL)){
    const found=await retrieve(files,question,projectId);
    return files.length>1 ? found : {...found,restore:(answer:string)=>restoreNames(answer,found.text,question)};
  }
  const excerpt=selectSections(sections,question,file.type);
  const candidates=sections.filter(s=>s.image);
  const scores=rank(candidates.map(s=>s.text),question);
  const pictures=candidates.map((s,i)=>({s,score:scores[i]})).sort((a,b)=>b.score-a.score).slice(0,2).map(x=>x.s);
  const images=pictures.map(s=>s.image!);
  const refs=pictures.map(s=>(file.type==="pdf"?"trang":file.type==="pptx"?"slide":"hình")+" "+s.number);
  const fileName=file.name.replace(/[^\p{L}\p{N} ._-]/gu," ");
  const sources=(answer:string)=>{
    const named=references(excerpt.parts,answer);
    const cited:CitedPart[]=[
      ...pictures.map((s,i)=>({doc:0,query:"",ref:refs[i],parts:[{number:s.number,text:s.text,section:s}]})),
      ...excerpt.parts.filter(p=>named.includes(p.ref)).map(p=>({doc:0,query:"",ref:p.ref,parts:[{number:p.section!.number,text:p.text,section:p.section}]})),
    ];
    return sourcesOf(cited,files,question,answer);
  };
  return {text:excerpt.text,images,sources,rules:rulesOf([...excerpt.parts,...pictures.map(s=>({text:s.text,section:s}))]),restore:(answer:string)=>restoreNames(answer,excerpt.text,question),source:(answer:string)=>{
    const used=images.length ? [...new Set([...refs,...references(excerpt.parts,answer)])] : references(excerpt.parts,answer);
    return fileName+" · "+used.join(", ")+(images.length?" · OCR":"");
  }};
}
