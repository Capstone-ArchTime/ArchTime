import {rank} from "./documentSearch.js";
import type { Section, Word } from "./documentSources.js";
import { readTables, type OfficeTable, type TablePart } from "./documentTables.js";
// Separate process so a slow or malformed upload cannot occupy the HTTP event loop.
import yauzl from "yauzl";
import { SaxesParser } from "saxes";
import path from "node:path";
import type { UploadedMaterialType } from "../../domain/onboarding/materialFile.js";

import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { imageSize } from "image-size";
import { createRequire } from "node:module";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { createWorker, OEM, type Worker } from "tesseract.js";


const localRequire=createRequire(import.meta.url);
let reader:Worker|undefined;
let question="";
type Read={text:string;words:Word[];lines:string[]};
let index:Read[]|undefined;
let target=0;
let visualQuestion=false;
const images:{number:number;origin:string;caption?:string;near?:string;picture?:Section["picture"];draw:()=>Promise<Canvas>}[]=[];
/** The text of a picture and where each word is. */
async function read(canvas:Canvas):Promise<Read> {
  const {data}=await reader!.recognize(canvas.toBuffer("image/png"),{},{text:true,blocks:true});
  const at=(n:number,of:number)=>Math.round(n/of*1e4)/1e4;
  const rows=(data.blocks??[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines));
  const words=rows.flatMap(l=>l.words).map(({text,bbox:b})=>(
    {text,x:at(b.x0,canvas.width),y:at(b.y0,canvas.height),width:at(b.x1-b.x0,canvas.width),height:at(b.y1-b.y0,canvas.height)}));
  return {text:data.text.replace(/\s+/gu," ").trim(),words,lines:rows.map(l=>l.text.replace(/\s+/gu," ").trim()).filter(Boolean)};
}
/** True while the OCR engine starts: what goes wrong then says nothing about the file. */
let starting=false;
async function recognize() {
  if(!images.length)return;
  const textByPage=new Map<number,string>();
  for(const s of sections)textByPage.set(s.number,s.text);
  const candidates=images.filter(i=>!target || i.number===target);
  const hints=candidates.map(i=>i.caption??textByPage.get(i.number)??"");
  const scores=rank(hints,question);
  const ranked=candidates.map((item,i)=>({item,score:scores[i],hint:hints[i]}))
    .sort((a,b)=>b.score-a.score);
  // Text questions over a searchable report do not need arbitrary illustrations.
  if(!visualQuestion && sections.length>3 && !ranked.some(r=>r.item.origin==="OCR"))return;
  const selected=ranked.filter(r=>visualQuestion || sections.length<=3 || r.item.origin==="OCR");
  if(!selected.length)return;
  // For a long scan we cannot infer page relevance from its position.
  // Read the text layer of every raster page first, then render only the best matches.
  const fullScan=selected.length>2 && selected.every(r=>r.item.origin==="OCR");
  if(fullScan && !index)process.send?.({indexing:true});
  if(!fullScan || !index){
  const dir=mkdtempSync(path.join(tmpdir(),"archtime-ocr-"));
  starting=true;
  try {
    for(const code of ["eng","vie"]){
      const {langPath}=localRequire("@tesseract.js-data/"+code);
      const name=code+".traineddata.gz";
      copyFileSync(path.join(langPath,"../4.0.0_best_int",name),path.join(dir,name));
    }
    reader=await createWorker("eng+vie",OEM.LSTM_ONLY,{langPath:dir,cacheMethod:"none",logger:()=>{}});
    starting=false;
  } finally {rmSync(dir,{recursive:true,force:true});}
  }
  try {
    if(fullScan){
      if(!index){
        index=[];
        for(const {item} of selected){
          try{
            const canvas=await item.draw();
            const {text,words,lines}=await read(canvas);
            index[item.number]={text:text.slice(0,5000),words,lines};
          }catch{index[item.number]={text:"",words:[],lines:[]};}
        }
        process.send?.({index});
      }
      const indexed=index;
      const relevance=rank(selected.map(r=>indexed[r.item.number]?.text??""),question);
      selected.forEach((r,i)=>{r.score=relevance[i];});
      selected.sort((a,b)=>b.score-a.score);
      for(const {item} of selected.slice(2))sections.push({number:item.number,text:indexed[item.number]?.text??"",words:indexed[item.number]?.words,lines:indexed[item.number]?.lines,origin:"OCR"});
    }
    const limit=fullScan || selected[0].score>0?2:6;
    for(const {item,hint} of selected.slice(0,limit)) {

      try {
        const canvas=await item.draw();
        const {text:found,words,lines}=fullScan ? index![item.number]??{text:"",words:[],lines:[]} : await read(canvas);
        const text=found.slice(0,6000);
        const scale=Math.min(1,1024/Math.max(canvas.width,canvas.height));
        const small=createCanvas(Math.max(1,Math.round(canvas.width*scale)),Math.max(1,Math.round(canvas.height*scale)));
        small.getContext("2d").drawImage(canvas,0,0,small.width,small.height);
        sections.push({number:item.number,text:hint ? hint.slice(0,350)+" "+text : text,origin:item.origin,words,lines:[hint.slice(0,350),...lines].filter(Boolean),near:item.near,picture:item.picture,image:small.toBuffer("image/jpeg",90).toString("base64")});
      } catch { /* A broken picture must not suppress accessible document text. */ }
    }
  } finally {await reader?.terminate();}
}

async function raster(bytes:Buffer) {
  const {width,height,type}=imageSize(bytes);
  if(!type || !["png","jpg","webp"].includes(type) || !width || !height || width*height>20_000_000) throw Error("unsupported picture");
  const image=await loadImage(bytes);
  const scale=Math.min(2,1700/Math.max(width,height));
  const canvas=createCanvas(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return canvas;
}
const sections: Section[] = [];
let remaining = 1_500_000;
function add(number: number, raw: string, lines?: string[]) {
  const text = raw.replace(/\s+/gu, " ").trim();
  if (!text) return;
  if (text.length > remaining || sections.length >= 24000) throw Error("size");
  sections.push({ number, text, ...(lines ? {lines:lines.map(l=>l.replace(/\s+/gu," ").trim())} : {}) });
  remaining -= text.length;
}
/** The room is counted on what the file says, not on the column names repeated in every row. */
function addRow(part: TablePart, caption: string, head: string) {
  if (part.raw.length > remaining || sections.length >= 24000) throw Error("size");
  const {at,text,raw,cells,places,label,header}=part;
  sections.push({ number:at+1, text, raw, lines:cells.length ? cells.map(c=>c.text) : [raw], table:{caption,head,label,cells,places:places.map(i=>i+1),...(header?{header}:{})} });
  remaining -= raw.length;
}

async function pdf(bytes: Buffer) {
  const { getDocument, OPS } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), maxImageSize: 20000000, useSystemFonts: false, useWorkerFetch: false, disableFontFace: true, verbosity: 0 });
  try {
    const doc = await task.promise;
    if (doc.numPages > 300) throw Error("pages");
    for (let i = 1; i <= doc.numPages; ++i) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      add(i, content.items.map(item => "str" in item ? item.str : "").join(" "));
      if ((!target || i===target)) {
        const scan=!sections.some(s=>s.number===i);
        const hasImage=scan || visualQuestion || doc.numPages<=3 && (await page.getOperatorList()).fnArray.some(op=>op===OPS.paintImageXObject || op===OPS.paintInlineImageXObject);
        if(hasImage) images.push({number:i,origin:scan?"OCR":"PDF",draw:async()=>{
          const box=page.getViewport({scale:1});
          const viewport=page.getViewport({scale:Math.min(4,1700/Math.max(box.width,box.height))});
          const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
          await page.render({canvas:canvas as unknown as Parameters<typeof page.render>[0]["canvas"],viewport}).promise;
          return canvas;
        }});
      }
      page.cleanup();
    }
    await recognize();
  } finally { await task.destroy(); }
}

function parts(bytes: Buffer, word: boolean): Promise<Map<string, string>> {
  return new Promise((resolve,reject) => {
    yauzl.fromBuffer(bytes, {lazyEntries:true}, (error, zip) => {
      if (error || !zip) return reject(error);
      const files = new Map<string,string>();
      let budget = (bytes.length>10_000_000 ? 80 : 36) * 1024 * 1024;
      if (zip.entryCount > 5000) return reject(Error("entries"));
      zip.on("error",reject).on("end",()=>resolve(files));
      zip.on("entry", (entry:yauzl.Entry) => {
        const key = entry.fileName;
        const needed=word ? /^word\/(?:document\.xml|_rels\/document\.xml\.rels)$/ :
          /^ppt\/(?:presentation\.xml|_rels\/presentation\.xml\.rels|slides\/(?:slide\d+\.xml|_rels\/slide\d+\.xml\.rels))$/;
        const picture=/^(?:word|ppt)\/media\/[^/]+\.(?:png|jpe?g|webp)$/i.test(key);
        if (picture && word && bytes.length>10_000_000 && !visualQuestion && !target) return zip.readEntry();
        if (!needed.test(key) && !picture && !/^(?:word|ppt)\/charts\/chart\d+\.xml$/.test(key)) return zip.readEntry();
        if (entry.uncompressedSize > budget || files.has(key) || files.size >= 1200) return reject(Error("size"));
        zip.openReadStream(entry, (err, stream) => {
          if (err || !stream) return reject(err);
          const chunks: Buffer[] = [];
          stream.on("error",reject).on("data",(chunk:Buffer)=>{
            budget -= chunk.length;
            if (budget < 0) { stream.destroy(); reject(Error("size")); return; }
            chunks.push(chunk);
          }).on("end",()=>{ files.set(key,Buffer.concat(chunks).toString(picture?"base64":"utf8")); zip.readEntry(); });
        });
      });
      zip.readEntry();
    });
  });
}

function parse(xml: string | undefined, open: (tag:string, attrs:Record<string,string>)=>void,
  text?: (s:string)=>void, close?: (tag:string)=>void) {
  if (!xml) throw Error("missing part");
  const p = new SaxesParser();
  p.on("doctype",()=>{throw Error("doctype");});
  p.on("opentag",t=>open(t.name,t.attributes));
  if (text) { p.on("text",text); p.on("cdata",text); }
  if (close) p.on("closetag",t=>close(t.name));
  p.write(xml).close();
}
const HISTORY=/^(?:[\divx]+[.)]?\s+)?(?:record of changes|(?:revision|version|change|document) (?:history|log)|lịch sử (?:thay đổi|sửa đổi|phiên bản|cập nhật)|(?:bảng )?theo dõi thay đổi)\s*:?$/iu;
/** `history` receives the numbers of the lines in the table under a heading such as "Record of changes"; `tables` where each table and cell is. */
function paragraphs(xml: string | undefined, prefix: string, pictures?: number[], history?: Set<number>, tables: OfficeTable[] = []) {
  let table = 0, listed = false;
  const open: OfficeTable[] = [];
  const on = (value?: string) => value !== undefined && !/^(?:0|false|off)$/i.test(value);
  let inText = false, current = "";
  const lines: string[] = [];
  parse(xml,(tag,a)=>{
    const inside=open.at(-1), row=inside?.rows.at(-1), cell=row?.cells.at(-1);
    if (tag===prefix+":tbl") open.push({from:lines.length,to:lines.length,rows:[]});
    else if (tag===prefix+":tr") inside?.rows.push({cells:[]});
    else if (tag===prefix+":tc") row?.cells.push({lines:[],span:Math.min(60,Number(a.gridSpan)||1),...(on(a.vMerge)?{merged:true}:{})});
    else if (tag==="a:tblPr" && inside) inside.firstRow=on(a.firstRow);
    else if (tag==="w:tblLook" && inside) inside.firstRow=false; // Word sets it on nearly every table, whatever its first row holds
    else if (tag==="w:tblHeader" && row && !cell) row.header=on(a["w:val"] ?? "1");
    else if (tag==="w:gridBefore" && row) row.skip=Math.min(60,Number(a["w:val"])||0);
    else if (tag==="w:gridSpan" && cell) cell.span=Math.min(60,Number(a["w:val"])||1);
    else if (tag==="w:vMerge" && cell && a["w:val"]!=="restart") cell.merged=true;
    if (tag===prefix+":tbl" && !table++) listed=lines.slice(-2).some(s=>HISTORY.test(s.normalize("NFC").trim()));
    if (tag===prefix+":t") inText=true;
    if (tag==="a:blip" || tag==="c:chart") pictures?.push(lines.length+(current.trim()?1:0));
    if (tag===prefix+":tab" || tag===prefix+":br") current+=" ";
  },s=>{ if (inText) current+=s; },tag=>{
    if (tag===prefix+":t") inText=false;
    if (tag===prefix+":p") { if (current.trim()) { if (table && listed) history?.add(lines.length); for (const t of open) t.rows.at(-1)?.cells.at(-1)?.lines.push(lines.length); lines.push(current); } current=""; }
    if (tag===prefix+":tbl") { table--; const done=open.pop(); if (done) { done.to=lines.length; tables.push(done); } }
  });
  return lines;
}
// Editable DrawingML connectors refer to non-visual shape IDs, not the text
// order. Retain only explicit connections, without guessing missing endpoints.
function drawing(xml:string|undefined,slide:number) {
  const labels=new Map<string,string>();
  const edges:{from:string;to:string;head:boolean;tail:boolean}[]=[];
  let shape="",label="",inText=false;
  let edge:typeof edges[number]|undefined;
  parse(xml,(tag,a)=>{
    if(tag==="p:cxnSp")edge={from:"",to:"",head:false,tail:false};
    if(tag==="p:cNvPr" && !edge)shape=a.id;
    if(tag==="a:t")inText=true;
    if(edge){
      if(tag==="a:stCxn")edge.from=a.id;
      if(tag==="a:endCxn")edge.to=a.id;
      if(tag==="a:headEnd" && a.type!=="none")edge.head=true;
      if(tag==="a:tailEnd" && a.type!=="none")edge.tail=true;
    }
  },v=>{if(inText)label+=v;},tag=>{
    if(tag==="a:t")inText=false;
    if(tag==="p:sp"){if(shape && label)labels.set(shape,label.slice(0,160));shape=label="";}
    if(tag==="p:cxnSp" && edge){edges.push(edge);edge=undefined;label="";}
  });
  for(const e of edges){
    const a=labels.get(e.from),b=labels.get(e.to);
    if(a && b)add(slide,a+(e.head?(e.tail?" <-> ":" <- "):(e.tail?" -> ":" -- "))+b,[a,b]);
  }
}
// Read only relationships referenced by the current document/slide. Never follow external links.
function visuals(files:Map<string,string>,file:string,slide?:number,near:(string|undefined)[]=[]) {
  const dir=path.posix.dirname(file);
  const rels=files.get(dir+"/_rels/"+path.posix.basename(file)+".rels");
  if(!rels)return;
  const targets=new Map<string,string>();
  parse(rels,(tag,a)=>{
    if(tag!=="Relationship" || a.TargetMode==="External" || !a.Target || !/\/(image|chart)$/.test(a.Type))return;
    const target=path.posix.resolve("/"+dir,a.Target).slice(1);
    if(target.startsWith(file.split("/")[0]+"/"))targets.set(a.Id,target);
  });
  let figure=0,tagNumber=-1;
  const sizes=new Map<string,NonNullable<Section["picture"]>[]>();
  let caption="";
  parse(files.get(file),(tag,a)=>{
    if(tag==="wp:docPr") caption=[a.name,a.title,a.descr].filter(Boolean).join(" ").slice(0,450);
    if(tag!=="a:blip" && tag!=="c:chart")return;
    tagNumber++;
    const key=targets.get(a["r:embed"] ?? a["r:id"]);
    const data=key && files.get(key);
    if(!data || !key)return;
    const number=slide ?? ++figure;
    if(tag==="a:blip" && key.includes("/media/")) {
      let picture:Section["picture"];
      try {
        const {width:w,height:h}=imageSize(Buffer.from(data,"base64"));
        const same=sizes.get(w+"x"+h)??[];
        sizes.set(w+"x"+h,same);
        same.push(picture={w,h,nth:same.length,of:0});
        for(const p of same)p.of=same.length;
      } catch { /* its place stays unknown */ }
      images.push({number,picture,near:near[tagNumber],caption:slide?undefined:caption,origin:slide?"ảnh":"hình",draw:()=>raster(Buffer.from(data,"base64"))});
    } else if(tag==="c:chart" && key.includes("/charts/")) {
      let series:string[][]=[],field=0,inValue=false,idx=0;
      parse(data,(n,attr)=>{
        if(n==="c:ser")series=[[],[],[]];
        if(n==="c:tx")field=0;
        if(n==="c:cat" || n==="c:xVal")field=1;
        if(n==="c:val" || n==="c:yVal")field=2;
        if(n==="c:pt")idx=Number(attr.idx);
        if(n==="c:v")inValue=true;
      },v=>{
        if(inValue && series[field] && Number.isInteger(idx) && idx>=0 && idx<1500)series[field][idx]=v;
      },n=>{
        if(n==="c:v")inValue=false;
        if(n==="c:ser" && series[2]?.length) {
          const text=series[0].join(" ")+" "+series[2].map((v,i)=>(series[1][i]??i+1)+" = "+v).join("; ");
          add(number,text,[series[0].join(" "),...series[1],...series[2]].filter(Boolean));
          sections[sections.length-1].near=near[tagNumber];
          sections[sections.length-1].origin="biểu đồ";
        }
      });
    }
  });
}
async function office(bytes:Buffer,word:boolean) {
  const files=await parts(bytes,word);
  if (word) {
    const positions:number[]=[];
    const history=new Set<number>();
    const tables:OfficeTable[]=[];
    const lines=paragraphs(files.get("word/document.xml"),"w",positions,history,tables);
    // A caption is usually just under its picture, sometimes just above; otherwise the text before it leads to the picture.
    const isCaption=(s?:string)=>!!s && /^\s*(?:hình|ảnh|sơ đồ|biểu đồ|figure|fig\.|picture|diagram|chart)\s/iu.test(s);
    const near=positions.map(at=>[lines[at],lines[at-1]].find(isCaption) ?? lines[at-1] ?? lines[at]).map(s=>s?.replace(/\s+/gu," ").trim().slice(0,200));
    visuals(files,"word/document.xml",undefined,near);
    const rows=readTables(tables,lines);
    for(let i=0;i<lines.length;){
      const before=sections.length, found=rows.get(i);
      if(found){
        // The title of a table is just above it; without one, the paragraph that leads to it says what it is about.
        const caption=(lines[i-1]??"").replace(/\s+/gu," ").trim().slice(0,200);
        const head=found.parts.filter(p=>p.header).map(p=>p.raw).join(" ").slice(0,300);
        for(const part of found.parts)addRow(part,caption,head);
      } else add(i+1,lines[i]);
      if(history.has(i))for(const s of sections.slice(before))s.history=true;
      i=found?.to ?? i+1;
    }
    return;
  }
  const slides = new Map<string,string>();
  parse(files.get("ppt/_rels/presentation.xml.rels"),(tag,a)=>{
    if (tag!=="Relationship" || a.TargetMode==="External" || !a.Type?.endsWith("/slide")) return;
    const file=path.posix.resolve("/ppt",a.Target).slice(1);
    if (/^ppt\/slides\/slide\d+\.xml$/.test(file)) slides.set(a.Id,file);
  });
  let i=0;
  parse(files.get("ppt/presentation.xml"),(tag,a)=>{
    if (tag!=="p:sldId") return;
    const file=slides.get(a["r:id"]);
    if (!file || ++i>300) throw Error("slides");
    visuals(files,file,i);
    drawing(files.get(file),i);
    const tables:OfficeTable[]=[];
    const lines=paragraphs(files.get(file),"a",undefined,undefined,tables);
    const rows=readTables(tables,lines),shown:string[]=[];
    for(let j=0;j<lines.length;){
      const found=rows.get(j);
      shown.push(...(found ? found.parts.map(p=>p.text+".") : [lines[j]]));
      j=found?.to ?? j+1;
    }
    add(i,shown.join(" "),lines);
  });
}

process.once("message",async ({bytes,type,requested,visual,question:q,cached}:{cached?:Read[];question:string;bytes:Buffer;type:UploadedMaterialType;requested:number;visual:boolean})=>{
  try {
    index=cached;question=q;target=requested;visualQuestion=visual;
    if(type==="pdf") await pdf(bytes);
    else {await office(bytes,type==="docx");await recognize();}
    process.send?.(sections);
  } catch(error) {
    // A file that cannot be read gives nothing. Want of memory or an OCR engine that does not start is no fault of the file.
    const cause=starting ? "ocr" : /out of memory|allocation failed|ENOMEM/iu.test(error instanceof Error ? error.message : "") ? "memory" : undefined;
    process.send?.(cause ? {failed:cause} : []);
  }
});
