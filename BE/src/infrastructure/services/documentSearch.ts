// In-memory BM25 over one authorized document. No global index or remote embeddings.
const normalize=(s:string)=>s.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/đ/g,"d");
export const terms=(s:string):string[]=>normalize(s).match(/[\p{L}\d]+(?:[-_][\p{L}\d]+)*/gu)??[];
const stop=new Set("la gi the nao o dau mot trong ve co cho toi nay duoc bao nhieu hay theo tu khi cua va voi den tren sau chi ghi tra loi bang tieng viet ngan gon the a an to what which how many are is of on in for and from do does".split(" "));
const glossary:Record<string,string>={
  "loi moi":"invitation invite","het han":"expires expiry expired expiration","xac thuc":"authentication verification",
  "ma xac nhan":"verification code","mat khau":"password","thanh toan":"payment billing","don hang":"order",
  "du an":"project","du lieu":"data","khong co can cu":"unsupported","thieu can cu":"unsupported",
  "kiem thu":"testing tests","kich ban":"scenarios","muc tieu":"target","kiem thu tu dong":"automated",
  "phat hien thay doi":"change detection","do chinh xac":"precision accuracy","kien truc":"architecture",
  "quyen":"permissions role","thanh vien":"member","vi pham":"violation","phu thuoc":"dependency",
  "so do":"diagram","bieu do":"chart","thoi gian":"time","ngay":"days","phut":"minutes",
  "loi moi tham gia":"invitation","nguoi moi":"newcomer","hoc tap":"learning","khai pha":"mining"
};
/** Words of studies and tables whose spelling without marks would be another word ("nhãn" and "nhận"). */
const marked:Record<string,string>={
  "nhãn":"label","trích dẫn":"citation","lọc":"filter filtering","đầy đủ":"full complete","mâu thuẫn":"contradicted",
  "khoảng tin cậy":"confidence interval","dữ liệu":"data","dự án":"project","bao phủ":"coverage","từ chối":"refusal",
  "trung vị":"median","trung bình":"mean average","độ lệch chuẩn":"deviation","chi phí":"cost","tổng":"total","cả hai":"both",
  "phát biểu":"claim statement","câu trả lời":"answer","câu hỏi":"question","được chấm":"judged scored graded","trễ":"late delayed",
  "hỗ trợ":"supported","bị mâu thuẫn":"contradicted","mỗi":"per","trên mỗi":"per","thay đổi":"change","thành phần":"component",
  "phân cụm":"clustering","thư mục":"directory folder","kho mã":"repository","bỏ sót":"missed","tìm thấy":"found","gán nhãn":"labelled",
  "hợp lệ":"valid validity","sự thật":"fact","ổn định":"stability","số lượng":"count","thời gian":"time","phản hồi":"response",
  "mùa xuân":"spring","mùa hè":"summer","mùa hạ":"summer","mùa thu":"autumn fall","mùa đông":"winter","quý":"quarter",
  "gọi điện":"phone call","gửi thư":"letter","điện thoại":"phone","khách hàng":"customer","bệnh nhân":"patient","sinh viên":"student","đơn hàng":"order",
  "trả lời được":"answerable","không·trả lời được":"unanswerable",
  "thiếu căn cứ":"unsupported","không có căn cứ":"unsupported","mức chênh":"difference","chênh lệch":"difference","cũ":"old","mới":"new"
};
const translated=(s:string)=>{
  // "Thay đổi từ mức nào" asks how a value moved; "thay đổi thành phần" names what is counted.
  const text=" "+s.normalize("NFC").toLowerCase().replace(/[^\p{L}\d]+/gu," ").replace(/thay đổi(?= (?:từ|thế nào|ra sao|như thế nào|bao nhiêu|so với)(?: |$))/gu," ")
    // "Mới nhất" is the latest, not the new one of two.
    .replace(/mới(?= (?:nhất|đây|có|được|bắt đầu)(?: |$))/gu," ")
    // "Câu trả lời được" is a question that can be answered, and "không trả lời được" is not also "trả lời được".
    .replace(/câu (?=(?:(?:không|chưa) (?:thể )?)?trả lời được)/gu," ").replace(/(?:không|chưa)(?: thể)? trả lời được/gu,"không·trả lời được")+" ";
  return Object.entries(marked).filter(([vi])=>text.includes(" "+vi+" ")).flatMap(([,en])=>en.split(" "));
};
// For matching only: "commits" finds "commit", and WATCH_INTERVAL_MINUTES is also found by its words.
const stem=(t:string)=>/^[a-z]{3,}[^su]s$/.test(t) && !t.endsWith("is") ? t.slice(0,-1) : t;
const searchTerms=(s:string)=>terms(s).flatMap(t=>/[-_]/.test(t) ? [t,...t.split(/[-_]+/).filter(p=>p.length>2).map(stem)] : [stem(t)]);
/** The words of a short text as they are written, with the English of the ones known here: to tell whether two names mean the same. */
export const meanings=(s:string)=>new Set([
  ...(s.normalize("NFC").toLowerCase().match(/[\p{L}\d]+/gu)??[]).filter(t=>!stop.has(terms(t)[0]??t)).map(stem),
  ...translated(s).map(stem),
]);
/** "Do not use the interval", "answer in English": how to answer, which no passage is about. */
export const INSTRUCTION=/^(?:(?:hãy|vui lòng|please)\s+)?(?:chỉ (?:cần )?(?:ghi|nêu|trả lời|viết|dùng|lấy)|trả lời|answer|respond|reply|ghi nguyên (?:mã|tên|số|văn)[.!]?$|(?:không|đừng)\s+(?:cần\s+)?(?:lấy|dùng|tính|kèm|nêu|ghi|thêm|giải thích|đưa|viết|suy đoán|đoán)|(?:do not|don['’]t|only|just)\s+(?:use|give|write|include|add|explain|take|guess|answer))(?!\p{L})/iu;
/** Words of a question that name no measure: "rate" is in the name of many. */
export const FILLER=new Set("hãy cho biết tôi mình em bạn hiện đang vậy thế nhỉ ạ xin hỏi mấy nào sao ra rồi please tell me show does did was were current currently share rate percentage percent number confidence tỷ tỉ lệ số mức".split(" "));
/** How much of the question's own wording occurs in the texts, 0 to 1: low when they are in another language. */
export function overlap(texts:string[],question:string){
  const asked=new Set(searchTerms(question).filter(t=>!stop.has(t)));
  if(!asked.size)return 0;
  const known=new Set(texts.flatMap(searchTerms));
  return [...asked].filter(t=>known.has(t)).length/asked.size;
}
export function rank(texts:string[],question:string) {
  const q=normalize(question);
  const weights=new Map(searchTerms(q).filter(t=>!stop.has(t)).map(t=>[t,1]));
  for(const [phrase,en] of Object.entries(glossary)){
    if((" "+q.replace(/[^\p{L}\d]+/gu," ")+" ").includes(" "+phrase+" "))
      for(const word of en.split(" ").map(stem)) if(!weights.has(word))weights.set(word,0.85);
  }
  for(const word of translated(question).map(stem))if(!weights.has(word))weights.set(word,0.85);
  const df=new Map<string,number>();
  let total=0;
  const docs=texts.map(text=>{
    const tokens=searchTerms(text);
    total+=tokens.length;
    const hits=new Map<string,number>();
    for(const t of tokens) if(weights.has(t))hits.set(t,(hits.get(t)??0)+1);
    for(const t of hits.keys())df.set(t,(df.get(t)??0)+1);
    return {hits,n:tokens.length};
  });
  const avg=total/docs.length||1;
  return docs.map(({hits,n})=>{
    let score=0;
    for(const [word,tf] of hits) {
      const idf=Math.log(1+(docs.length-df.get(word)!+0.5)/(df.get(word)!+0.5));
      score+=weights.get(word)!*idf*tf*2.2/(tf+1.2*(0.4+0.6*n/avg));
    }
    return score*(1+Math.min(hits.size,6)*0.22);
  });
}
