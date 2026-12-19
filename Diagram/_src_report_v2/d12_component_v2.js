// D-12 v2 (18/12/2026): UML component diagram of ArchTime (Report 4 §1.1, Report 7). Redrawn from BE/src at 5e53ee3:
// - the agent API is an MCP server (presentation/mcp, POST /api/agent/mcp) besides the /api/agent REST routes;
// - application imports no infrastructure module any more: adapters implement the domain interfaces and the
//   application ports (realization arrows), and only some routers call infrastructure services directly;
// - the job runner (MiningService) runs scan, mine, abstract, conformance and watch jobs; C4 analysis runs in a worker
//   thread of the same process.
// Layout: a grid, every arrow orthogonal and attached to its boxes (the .drawio stays editable), no arrow crosses
// another, the frame title is horizontal. About 1010 units wide so that the 14-unit text stays readable at 16 cm.
const path = require('path');
const { Page, save, png } = require('./dio');

const F = 'fontFamily=Helvetica;';
const ST = {
  comp: `rounded=0;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;align=left;verticalAlign=top;spacingLeft=8;spacingTop=2;spacingRight=24;${F}fontSize=13;`,
  icon: 'shape=module;jettyWidth=6;jettyHeight=3;html=1;fillColor=#FFFFFF;strokeColor=#000000;',
  frame: `rounded=0;whiteSpace=wrap;html=1;fillColor=#F5F5F5;strokeColor=#000000;align=left;verticalAlign=top;spacingLeft=10;spacingTop=4;${F}fontSize=14;`,
  ext: `rounded=0;dashed=1;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#000000;align=center;verticalAlign=middle;spacing=3;${F}fontSize=12;`,
  db: `shape=cylinder3;whiteSpace=wrap;html=1;boundedLbl=1;backgroundOutline=1;size=8;fillColor=#FFFFFF;strokeColor=#000000;spacing=3;${F}fontSize=12;`,
  note: `shape=note;size=14;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=6;fillColor=#FFFFFF;strokeColor=#000000;${F}fontSize=12;`,
  dep: `edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=open;endSize=10;dashed=1;strokeColor=#000000;${F}fontSize=12;`,
  real: `edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=block;endFill=0;endSize=12;dashed=1;strokeColor=#000000;${F}fontSize=12;`,
  label: `text;html=1;whiteSpace=wrap;verticalAlign=middle;${F}fontSize=12;`,
};

const p = new Page('D-12 Component Diagram');
const B = {};
/** A UML 2 component: a box with the component icon in its top right corner. */
function comp(key, x, y, w, h, html, style = ST.comp, icon = true) {
  B[key] = { id: p.vertex({ value: html, style, x, y, w, h }), x, y, w, h };
  if (icon) p.vertex({ value: '', style: ST.icon, x: x + w - 22, y: y + 6, w: 14, h: 18 });
  return B[key];
}
/** An arrow attached to two boxes: pts are absolute, first on the source border, last on the target border. */
function arrow(from, to, pts, style = ST.dep) {
  const a = B[from], b = B[to], s = pts[0], t = pts[pts.length - 1];
  const fx = (s[0] - a.x) / a.w, fy = (s[1] - a.y) / a.h, tx = (t[0] - b.x) / b.w, ty = (t[1] - b.y) / b.h;
  const st = `${style}exitX=${fx.toFixed(4)};exitY=${fy.toFixed(4)};exitDx=0;exitDy=0;entryX=${tx.toFixed(4)};entryY=${ty.toFixed(4)};entryDx=0;entryDy=0;`;
  return p.edge({ source: a.id, target: b.id, points: pts.slice(1, -1), style: st });
}
const label = (html, x, y, w, h, align = 'left') => p.vertex({ value: html, style: ST.label + `align=${align};`, x, y, w, h });

// ── Clients and legend (outside the process) ──
p.vertex({
  value: '<b>Notation</b><br>dashed arrow, open head: dependency<br>(sync = the caller waits; async = it does not)<br>dashed arrow, hollow head: realization (implements)<br>grey frame: one Node.js process; MongoDB is the only shared state',
  style: ST.note, x: 20, y: 20, w: 330, h: 112,
});
comp('agent', 380, 20, 250, 112, '«external client»<br><b>AI Coding Agent</b><br>Claude Code, Cursor, VS Code … with a read-only project token (FE&#8209;16)');
comp('web', 660, 20, 330, 112, '«component»<br><b>Web Client</b><br>React 19 SPA, TypeScript, Vite (FE/); runs in the browser');

// ── The API process ──
p.vertex({ value: '«component» <b>ArchTime API</b> — one Node.js process (Express, TypeScript; BE/)', style: ST.frame, x: 20, y: 228, w: 970, h: 730 });
comp('timers', 50, 278, 260, 118, '«component»<br><b>Timers</b><br>RepositoryWatcher: automatic check every 30 min; payment reconciliation every 5 min');
comp('agentapi', 340, 278, 290, 118, '«component»<br><b>Agent API</b> (presentation/mcp)<br>/api/agent REST and the MCP server POST /api/agent/mcp (JSON-RPC 2.0); agentAuth checks the hashed token');
comp('http', 660, 278, 290, 118, '«component»<br><b>HTTP API</b> (presentation)<br>Express routers, Swagger; authenticate, authorize, projectRole; SSE stream; payment IPN and webhooks');
comp('jobs', 50, 476, 260, 136, '«component»<br><b>Job runner</b> (in-process)<br>MiningService queue: scan · mine · abstract · conformance · watch; one job per project, at most 2 at a time');
comp('uc', 400, 476, 550, 136, '«component»<br><b>Use cases</b> (application)<br>accounts · projects and mining · architecture, evolution and C4 views · AI mentor and models · governance (diagram, rules, ADRs, approvals) · onboarding paths · organizations · tasks and Jira · conformance · agent context · billing · notifications · administration; ProjectAccessPolicy');
comp('domain', 400, 672, 450, 96, '«component»<br><b>Domain logic</b> (domain)<br>entities and interfaces; mining plan, clustering and anchoring, component matching, C4 assembly, answer verification, billing rules; depends on no other part');
comp('adapters', 50, 828, 900, 100, '«component»<br><b>Adapters</b> (infrastructure)<br>Mongoose repositories · Git client (simple-git) and clone cache · LLM clients (ClaudeClient, OpenAiCompatibleClient) · Nodemailer · GitHubIdentityService · JiraCloudClient · payment gateways (MoMo, VNPay, payOS) · C4 analysis in a worker thread · NotificationHub, which feeds the SSE stream');

// ── External systems, each with its protocol ──
const EXT = [
  ['mongo', '«database»<br><b>MongoDB 8</b><br>Mongoose (sync)', 'db'],
  ['git', '«external»<br><b>Git hosting</b><br>GitHub, GitLab, Bitbucket; Git over HTTPS (sync)'],
  ['llm', '«external»<br><b>AI model providers</b><br>Claude, Gemini, OpenAI-compatible; HTTPS (sync)'],
  ['smtp', '«external»<br><b>SMTP server</b><br>SMTP via Nodemailer (sync)'],
  ['oauth', '«external»<br><b>GitHub OAuth</b><br>OAuth 2.0 + PKCE (sync)'],
  ['jira', '«external»<br><b>Jira Cloud</b><br>REST API v3, Basic auth (sync)'],
  ['pay', '«external»<br><b>Payment gateways</b><br>MoMo, VNPay, payOS; HTTPS, HMAC-signed (sync)'],
];
const EW = 126, EG = 8, EY = 1018, EH = 116;
EXT.forEach(([key, html, kind], i) => {
  const x = 20 + i * (EW + EG);
  comp(key, x, EY, EW, EH, html, kind === 'db' ? ST.db : ST.ext, false);
  const cx = x + EW / 2;
  arrow('adapters', key, [[cx, 928], [cx, EY]]);
});

// ── Calls from the clients ──
arrow('agent', 'agentapi', [[590, 132], [590, 278]]);
label('MCP over HTTPS, Bearer project token (sync)', 436, 150, 148, 50, 'right');
arrow('web', 'http', [[825, 132], [825, 278]]);
label('REST /api, HTTPS, JSON, JWT (sync); SSE notifications (async)', 832, 150, 160, 66);

// ── Inside the process ──
arrow('http', 'uc', [[805, 396], [805, 476]]);
label('calls (sync)', 712, 420, 88, 30, 'right');
arrow('agentapi', 'uc', [[485, 396], [485, 476]]);
label('calls (sync)', 492, 420, 90, 30);
arrow('timers', 'jobs', [[130, 396], [130, 476]]);
label('enqueue the watch job (async)', 136, 412, 110, 50);
arrow('timers', 'uc', [[270, 396], [270, 446], [430, 446], [430, 476]]);
label('reconcile (async)', 300, 418, 120, 26);
arrow('uc', 'jobs', [[400, 544], [310, 544]]);
label('enqueue (async)', 314, 510, 84, 34, 'center');
arrow('uc', 'domain', [[625, 612], [625, 672]]);
label('uses (sync)', 632, 628, 90, 30);
arrow('jobs', 'domain', [[230, 612], [230, 720], [400, 720]]);
label('uses (sync)', 250, 690, 90, 26);
arrow('jobs', 'adapters', [[100, 612], [100, 828]]);
label('uses (sync)', 106, 760, 90, 30);
// adapters implement the interfaces of the domain and the ports of the use cases
arrow('adapters', 'domain', [[625, 828], [625, 768]], ST.real);
label('implements the interfaces', 632, 784, 170, 30);
arrow('adapters', 'uc', [[900, 828], [900, 612]], ST.real);
label('implements the ports', 904, 650, 62, 60);
// some routers call infrastructure services directly
arrow('http', 'adapters', [[950, 360], [970, 360], [970, 900], [950, 900]]);
label('some routers call services directly (sync)', 868, 410, 100, 50, 'right');
// a gateway reports the result of a payment (signed IPN or webhook), outside the frame on the right
arrow('pay', 'http', [[20 + 6 * (EW + EG) + EW, 1076], [1010, 1076], [1010, 300], [950, 300]]);
label('payment result: signed IPN or webhook (async)', 1016, 640, 70, 120);

const out = path.join(__dirname, '..', '05_System_Architecture', 'D-12_Component_Diagram_2026-12-18.drawio');
save(out, [p]);
png(out, out.replace(/\.drawio$/, '.png'), 1, 2);
console.log('written', out);
