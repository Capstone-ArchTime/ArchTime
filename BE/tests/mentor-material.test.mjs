import test from "node:test";
import assert from "node:assert/strict";
import {allowDocument,assertLocal} from "../src/application/use-cases/llm/ProjectChatUseCase.ts";
import {extract,selectSections,references} from "../src/infrastructure/services/documentExcerpt.ts";
test("only an explicitly permitted local endpoint gets uploaded documents",()=>{
  const m={host:"127.0.0.1:11467",external:false,provider:"openai-compatible"};
  assert.equal(allowDocument(m,"metadata",""),false);
  assert.equal(allowDocument(m,"metadata",m.host),true);
  assert.equal(allowDocument({...m,external:true},"source",m.host),false);
  assert.equal(allowDocument({...m,host:"192.168.0.4"},"source"),false);
});
test("late pages and Vietnamese queries are retrieved with a bounded context",()=>{
  const pages=Array.from({length:80},(_,n)=>({number:n+1,text:"Intro ".repeat(160)}));
  pages[79].text="Đơn hàng Đà Nẵng";
  const excerpt=selectSections(pages,"Da Nang","pdf");
  assert.match(excerpt.text,/Đà Nẵng/);
  assert.ok(excerpt.text.length<3700);
  assert.ok(selectSections(pages,"trang 42","pdf").refs.includes("trang 42"));
});
test("a code in the answer identifies the matching paragraph",()=>{
  const parts=[{ref:"đoạn 1",text:"Billing"},{ref:"đoạn 3",text:"Review BILL-27"}];
  assert.deepEqual(references(parts,"BILL-27"),["đoạn 3"]);
  assert.deepEqual(references(parts,"No code"),["đoạn 1","đoạn 3"]);
});
test("malformed documents fail without invented text",async ()=>{
  for (const type of ["pdf","docx","pptx"]) assert.deepEqual(await extract(Buffer.from("bad"),type),[]);
});

import {readFileSync} from "node:fs";
import {parseChatMessages} from "../src/application/use-cases/llm/ProjectChatContext.ts";
const fixture=name=>readFileSync(new URL("./fixtures/mentor-vision/"+name,import.meta.url));
test("an image-only scan provides local OCR and a bounded visual input",async()=>{
  const [page]=await extract(fixture("scan.pdf"),"pdf","trang 1");
  assert.equal(page.number,1);
  assert.equal(page.origin,"OCR");
  assert.match(page.text,/OrderReadyT47/);
  assert.ok(page.image.startsWith("/9j/"));
});
test("Office follows image relationships and preserves figure and slide numbers",async()=>{
  for(const [file,type] of [["Billing-flow.docx","docx"],["Billing-chart.pptx","pptx"]]){
    const data=await extract(fixture(file),type);
    const image=data.find(s=>s.image);
    assert.equal(image.number,1);
    assert.equal(image.origin,type==="docx"?"hình":"ảnh");
    assert.ok(image.image.length>1000);
  }
});
test("editable chart reads category and numeric series, with no invented image",async()=>{
  const [item]=await extract(fixture("editable.pptx"),"pptx");
  assert.match(item.text,/January = 310; February = 423/);
  assert.equal(item.origin,"biểu đồ");
  assert.equal(item.image,undefined);
});
test("client turns cannot inject images into model requests",()=>{
  const item={role:"user",content:"test",documentImages:["not a trusted attachment"]};
  assert.deepEqual(parseChatMessages([item]),[{role:"user",content:"test"}]);
});

test("Vietnamese intent ranks English evidence over noisy repeated keywords",()=>{
  const pages=Array.from({length:120},(_,i)=>({number:i+1,text:"Project data ".repeat(25)}));
  pages[97].text="Unsupported claims decrease with project data.";
  assert.equal(selectSections(pages,"Khi có dữ liệu dự án, tỷ lệ thiếu căn cứ là gì?","pptx").refs[0],"slide 98");
  pages[116].text="An invitation expires after seven days.";
  assert.equal(selectSections(pages,"Lời mời hết hạn sau bao nhiêu ngày?","docx").refs[0],"đoạn 117");
});
test("scans are searched by content through the last page and the OCR index can be queried again",async()=>{
  for(const q of ["Archive retention","How many days for archive retention?"]){
    const pages=await extract(fixture("long-scan.pdf"),"pdf",q);
    assert.equal(pages.length,6);
    assert.match(pages.find(p=>p.number===6).text,/183/);
    assert.ok(pages.find(p=>p.number===6).image);
    assert.equal(selectSections(pages,q,"pdf").refs[0],"trang 6");
  }
});

test("MENTOR_LOCAL_ONLY refuses every model that is not on this computer, and is off unless asked for",()=>{
  const m={host:"127.0.0.1:11467",external:false,provider:"openai-compatible"};
  for(const host of ["127.0.0.1:11467","localhost:1234","[::1]:80"])assert.doesNotThrow(()=>assertLocal({...m,host},"1"));
  for(const bad of [{...m,external:true},{...m,host:"192.168.0.4"},{...m,host:"api.anthropic.com",external:true,provider:"anthropic"},{...m,provider:"gemini"},{...m,host:"127.0.0.1.example.com"},{...m,host:""}])
    assert.throws(()=>assertLocal(bad,"1"),e=>e.statusCode===403);
  assert.doesNotThrow(()=>assertLocal({...m,external:true},undefined));
});
