// D-12: UML component diagram of ArchTime (Report 4 §1.1). Every block is a part that runs on its own or a module of
// the one API process; every arrow says whether the call is synchronous, and every external system names its protocol.
// External systems match the context diagram (D-01) and Report 3 §6. Facts from BE/src (container.ts,
// presentation/routes, infrastructure/*). Portrait layout, about 1000 units wide, so that the text stays readable at
// the text width of the report.
const path = require('path');
const { Page, save, png } = require('./dio');

const F = 'fontFamily=Helvetica;';
const ST = {
  comp: `rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;align=left;verticalAlign=top;spacingLeft=8;spacingTop=4;spacingRight=26;${F}fontSize=14;`,
  icon: 'shape=module;jettyWidth=6;jettyHeight=3;html=1;fillColor=#FFFFFF;strokeColor=#000000;',
  container: `rounded=0;whiteSpace=wrap;html=1;fillColor=#F5F5F5;strokeColor=#000000;horizontal=0;align=center;verticalAlign=top;spacingTop=4;${F}fontSize=14;`,
  ext: `rounded=0;dashed=1;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;align=center;verticalAlign=middle;spacing=4;${F}fontSize=13;`,
  db: `shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=8;fillColor=#FFFFFF;strokeColor=#000000;spacing=4;${F}fontSize=13;`,
  note: `shape=note;size=14;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=8;fillColor=#FFFFFF;strokeColor=#000000;${F}fontSize=13;`,
  dep: `edgeStyle=none;rounded=0;html=1;endArrow=open;endSize=10;dashed=1;strokeColor=#000000;${F}fontSize=13;labelBackgroundColor=#FFFFFF;`,
  label: `text;html=1;whiteSpace=wrap;verticalAlign=middle;${F}fontSize=13;`,
};

const p = new Page('D-12 Component Diagram');
/** A UML 2 component: a box with the component icon in its top right corner. */
function comp(x, y, w, h, html) {
  const id = p.vertex({ value: html, style: ST.comp, x, y, w, h });
  p.vertex({ value: '', style: ST.icon, x: x + w - 22, y: y + 6, w: 14, h: 18 });
  return id;
}
/** A dependency drawn through fixed points (absolute): first point on the source border, last on the target border.
 *  Free edges (no source/target) so that draw.io keeps the points exactly. */
function dep(value, pts) {
  return p.edge({ value, points: pts.slice(1, -1), sp: pts[0], tp: pts[pts.length - 1], style: ST.dep });
}
/** A label placed by hand next to a long arrow. */
const label = (html, x, y, w, h, align = 'left') => p.vertex({ value: html, style: ST.label + `align=${align};`, x, y, w, h });

// Clients and legend
comp(20, 20, 290, 115, '«component»<br><b>Web Client</b><br>React 19 SPA, TypeScript, Vite (FE/); runs in the browser');
comp(350, 20, 270, 115, '«external client»<br><b>AI Coding Agent</b><br>coding assistant with a read-only project token (FE-16)');
p.vertex({ value: 'Dashed arrow: dependency; sync = the caller waits for the answer, async = it does not. Everything in the grey box runs in one Node.js process; MongoDB is the only shared state.', style: ST.note, x: 660, y: 20, w: 290, h: 125 });

// The API process
p.vertex({ value: '«component» <b>ArchTime API</b>: one Node.js process (Express, TypeScript, BE/)', style: ST.container, x: 20, y: 215, w: 930, h: 790 });
comp(80, 275, 500, 110, '«component»<br><b>HTTP API (presentation)</b><br>Express routers, Swagger /api-docs; authenticate (JWT), roles, orgScope, agentAuth; SSE stream of notifications');
comp(650, 275, 270, 110, '«component»<br><b>Timers</b><br>RepositoryWatcher: fetch, mine and check every 30 min; payment reconciliation every 5 min');
comp(80, 445, 500, 150, '«component»<br><b>Use cases (application)</b><br>accounts · projects and mining · architecture and evolution · AI mentor and models · governance (diagram, rules, ADRs, approvals) · onboarding paths · organizations · tasks and Jira · conformance · agent context · billing · administration');
comp(650, 445, 270, 150, '«component»<br><b>Job runner (in-process)</b><br>mining queue and worker, architecture and conformance jobs; one job per project');
comp(80, 655, 340, 110, '«component»<br><b>Domain logic</b><br>mining plan, clustering and anchoring, component matching, answer verification, billing rules; depends on no other part');
comp(80, 825, 840, 150, '«component»<br><b>Adapters (infrastructure)</b><br>Mongoose repositories · Git client (simple-git) with the clone cache mining-cache/ · LLM clients (ClaudeClient, OpenAiCompatibleClient) · NodemailerEmailService · GitHubIdentityService · JiraCloudClient · payment gateways (MoMo, VNPay, payOS) · NotificationHub, which feeds the SSE stream');

// External systems, each with its protocol
const ext = [
  ['«database»<br><b>MongoDB 8</b><br>Mongoose (sync)', 'db'],
  ['«external»<br><b>Git hosting</b><br>GitHub, GitLab, Bitbucket<br>Git over HTTPS (sync)'],
  ['«external»<br><b>AI model providers</b><br>Claude, Gemini, OpenAI-compatible<br>HTTPS REST (sync)'],
  ['«external»<br><b>SMTP server</b><br>SMTP'],
  ['«external»<br><b>GitHub OAuth</b><br>OAuth 2.0 + PKCE (sync)'],
  ['«external»<br><b>Jira Cloud</b><br>REST API v3, Basic auth (sync)'],
  ['«external»<br><b>Payment gateways</b><br>MoMo, VNPay, payOS<br>HTTPS, HMAC-signed (sync)'],
];
ext.forEach(([html, kind], i) => {
  const x = 20 + i * 134, w = 126, cx = x + w / 2;
  p.vertex({ value: html, style: kind === 'db' ? ST.db : ST.ext, x, y: 1075, w, h: 120 });
  dep('', [[cx, 975], [cx, 1075]]);
});

// Calls from the clients (labels placed by hand beside the arrows)
dep('', [[170, 135], [170, 275]]);
label('REST /api, HTTPS, JSON, JWT (sync)', 24, 142, 140, 66, 'right');
dep('', [[260, 275], [260, 135]]);
label('SSE (async)', 266, 160, 80, 34);
dep('', [[480, 135], [480, 275]]);
label('/api/agent, Bearer project token (sync)', 486, 142, 150, 66);
// Calls inside the process
dep('calls (sync)', [[330, 385], [330, 445]]);
dep('timer<br>(async)', [[650, 330], [615, 330], [615, 495], [580, 495]]);
dep('enqueue<br>(async)', [[580, 550], [650, 550]]);
dep('calls (sync)', [[250, 595], [250, 655]]);
dep('via interfaces (sync)', [[500, 595], [500, 825]]);
dep('uses (sync)', [[785, 595], [785, 825]]);
// A gateway reports the payment result back to the API (signed IPN or webhook), after the buyer has paid.
dep('', [[950, 1135], [985, 1135], [985, 247], [540, 247], [540, 275]]);
label('payment result: signed IPN or webhook (async)', 550, 221, 400, 24, 'right');

const out = path.join(__dirname, '..', '05_System_Architecture', 'D-12_Component_Diagram.drawio');
save(out, [p]);
png(out, out.replace(/\.drawio$/, '.png'), 1);
console.log('written', out);
