// Puts every page of the D-task diagrams into one .drawio file, one tab per page, in report order.
const fs = require('fs');
const D = 'E:/FPT edu/Capstone/ArchTime/Diagram/';
const sources = [
  '01_Context_Diagram/D-01_Context_Diagram.drawio',
  '12_Activity_Diagrams/D-06_WF-05_Onboard_Newcomer.drawio',
  '03_Screen_Flow/D-10_Screen_Flow.drawio',
  '15_Algorithm_Flowcharts/D-23_Algorithm_Flowcharts.drawio',
  '02_Use_Case_Diagram/D-32_Use_Case_by_Subsystem.drawio',
];
const pages = [];
const ids = new Set();
for (const src of sources) {
  const xml = fs.readFileSync(D + src, 'utf8');
  for (const m of xml.matchAll(/<diagram [\s\S]*?<\/diagram>/g)) {
    // page ids must be unique inside one file
    let page = m[0];
    const id = (page.match(/<diagram [^>]*id="([^"]*)"/) || [])[1] || 'page';
    let unique = id, k = 2;
    while (ids.has(unique)) unique = `${id}-${k++}`;
    ids.add(unique);
    page = page.replace(/(<diagram [^>]*id=")[^"]*(")/, `$1${unique}$2`);
    pages.push(page);
  }
}
const out = D + 'D-tasks_Report_v2_All.drawio';
fs.writeFileSync(out, `<mxfile host="ArchTime" agent="ArchTime diagrams (report v2, D-tasks)" version="24.0.0">${pages.join('')}</mxfile>`);
console.log(pages.length, 'pages ->', out);
for (const p of pages) console.log(' -', p.match(/<diagram name="([^"]*)"/)[1]);
