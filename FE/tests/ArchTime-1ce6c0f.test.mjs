// Chép vào FE/tests của nhánh feat/feature-journey (1ce6c0f).
// Từ FE, chạy node --test tests/ArchTime-1ce6c0f.test.mjs
// Kiểm tra hàm thuần với dữ liệu giả lập. Không cần tài khoản hay DB.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {noteFor, notesIn, sectionFeature, conclusionFor} from '../src/features/c4/journey-notes.ts';
import {plainStory} from '../src/features/c4/journey-plain.ts';
import {buildScenes} from '../src/features/c4/story.ts';

const repository='https://github.com/Capstone-ArchTime/ArchTime.git';
const other='https://github.com/another-team/ArchTime.git';
const commit='7d3619a2bb0577a73d128b73b00e2ab076c7436a';
const file='BE/src/infrastructure/services/OnboardingGuideService.ts';
const entry={id:'guide',method:'GET',path:'/api/projects/:otherId/onboarding/guide'};
const feature={id:'test',from:'screen',screen:{path:'/workspace/:id'},entry};
const fn={id:'caller',kind:'method',name:'OnboardingGuideService.get',file,basis:'FACT'};
function flow({fullHash=commit,src=file,line=185,projectId='one'}={}) {
 const calls=[['componentDependencies',line],['readingOrder',195]];
 return {projectId,entry,fullHash,nodes:[fn,...calls.map(([name])=>({id:name,name,kind:'function',basis:'FACT'}))],
 edges:calls.map(([name,n])=>({id:'call-'+name,source:fn.id,target:name,kind:'FUNCTION_CALL',at:{file:src,line:n},count:1,timing:'sync',basis:'FACT'}))};
}
const scope=repo=>notesIn({repository:repo,commit});
test('1. Trùng endpoint ở repo khác hoặc thiếu ngữ cảnh không nhận nhãn',()=>{
 for(const s of [scope(other),notesIn({commit}),notesIn({repository}),notesIn({})])
  assert.equal(noteFor(entry.method,entry.path,s),undefined);
});
test('2. Trùng màn hình và API ở repo khác không nhận lối tắt',()=>{
 assert.equal(sectionFeature([feature],'reading-order',scope(other)),undefined);
});
test('3. Cách ly repo, snapshot, tệp hàm và tệp lời gọi',()=>{
 assert.equal(conclusionFor(flow(),fn,other),undefined);
 assert.equal(conclusionFor(flow({fullHash:'f'.repeat(40)}),fn,repository),undefined);
 assert.equal(conclusionFor(flow(),{...fn,file:'Different.ts'},repository),undefined);
 assert.equal(conclusionFor(flow({src:'Different.ts'}),fn,repository),undefined);
});
test('4. Đổi dòng gọi làm mất kết luận',()=>assert.equal(conclusionFor(flow({line:187}),fn,repository),undefined));
test('5. Cấu hình rỗng không tạo ghi chú',()=>{
 assert.equal(noteFor(entry.method,entry.path,[]),undefined);
 assert.equal(conclusionFor(flow(),fn,repository,[]),undefined);
});
test('6. Hai workspace cùng repo và commit đều nhận ghi chú hợp lệ',()=>{
 assert.equal(noteFor(entry.method,entry.path,scope(repository))?.label.vi,'Tính thứ tự đọc mã');
 assert.equal(sectionFeature([feature],'reading-order',scope(repository))?.id,'test');
 for(const projectId of ['demo','live'])assert.deepEqual(conclusionFor(flow({projectId}),fn,repository)?.cites.map(e=>e.at.line),[185,195]);
});

// Kiểm tra bổ sung cho cách kể chuyện. Với cấu trúc chuỗi dịch của 1ce6c0f,
// đọc trực tiếp hai bản dịch để phát hiện lời đọc bị gắn nhầm vào thao tác ghi.
const words=readFileSync(new URL('../src/components/c4/journey-plain-words.ts',import.meta.url),'utf8');
function captions(kind){
 const [s]=buildScenes([{node:{id:'model',kind:'model',name:'Order',basis:'FACT'},via:{kind,basis:'FACT'},branches:[]}]);
 const {headline,sentence}=plainStory(s,{first:false,guards:0,storeOf:()=> 'MongoDB'});
 const strings=msg=>[...words.matchAll(new RegExp('\\b'+msg.key+": '([^']+)'",'g'))].map(m=>m[1].replace('{store}','MongoDB').replace('{model}','Order'));
 const titles=strings(headline),lines=strings(sentence);
 assert.equal(titles.length,2);assert.equal(lines.length,2);
 return titles.map((t,i)=>t+' — '+lines[i]);
}
test('7. Đọc có nguồn dữ liệu MongoDB',()=>{
 const lines=captions('DATABASE_READ');console.log(lines);
 assert.ok(lines.every(t=>t.includes('MongoDB')));
});
test('8. Lời dẫn khi ghi không được mô tả thao tác lấy dữ liệu',()=>{
 const lines=captions('DATABASE_WRITE');console.log(lines);
 for(const s of lines)assert.doesNotMatch(s,/lấy từ cơ sở dữ liệu|from the database/i);
});

// Thêm sau 1ce6c0f: chiều không rõ (DATABASE_ACCESS) và không biết kho dữ liệu.
test('9. Không rõ chiều: không nói đọc hay ghi, có nêu kho khi biết', () => {
  const lines = captions('DATABASE_ACCESS'); console.log(lines);
  for (const s of lines) assert.doesNotMatch(s, /lấy .*ra|ghi dữ liệu xuống|takes saved data out|writes data down/i);
  assert.ok(lines.every(t => t.includes('MongoDB')));
  assert.ok(lines.some(t => /đọc hay ghi/.test(t)) && lines.some(t => /reads or writes/.test(t)));
});
test('10. Không có căn cứ về kho dữ liệu thì không đặt tên kho', () => {
  for (const kind of ['DATABASE_READ', 'DATABASE_WRITE', 'DATABASE_ACCESS']) {
    const [s] = buildScenes([{ node: { id: 'model', kind: 'model', name: 'Order', basis: 'FACT' }, via: { kind, basis: 'FACT' }, branches: [] }]);
    const { headline, sentence } = plainStory(s, { first: false, guards: 0, storeOf: () => undefined });
    assert.equal(headline.params.store, undefined, kind);
    assert.ok(!/In$/.test(headline.key), `${kind}: ${headline.key}`);
    assert.equal(sentence.params, undefined);
  }
});
