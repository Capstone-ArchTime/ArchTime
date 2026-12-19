// D-35 (18/12/2026) One use case diagram of the whole system (R3 §4.2 / R7), against Develop @ 5e53ee3: 58 use cases
// in seven groups, two columns. Actors of the left column stand on the left and reach the left end of an ellipse, actors
// of the right column on the right; so no association line runs through a use case. An actor whose use cases are in
// both columns is drawn on both sides (same actor). «include» / «extend» between the columns run in the gap between them.
const { Page, save, png } = require('./dio');
const DIR = 'E:/FPT edu/Capstone/ArchTime/Diagram/02_Use_Case_Diagram/';
const NAME = 'D-35_Use_Case_Diagram_All_2026-12-18';

const F = 'fontFamily=Helvetica;html=1;strokeColor=#000000;';
const ST = {
  actorL: `shape=umlActor;labelPosition=left;verticalLabelPosition=middle;align=right;verticalAlign=middle;spacingRight=6;outlineConnect=0;fillColor=#F2F2F2;${F}fontSize=13;fontStyle=1;`,
  actorR: `shape=umlActor;labelPosition=right;verticalLabelPosition=middle;align=left;verticalAlign=middle;spacingLeft=6;outlineConnect=0;fillColor=#F2F2F2;${F}fontSize=13;fontStyle=1;`,
  uc: `ellipse;whiteSpace=wrap;fillColor=#F2F2F2;${F}fontSize=12;spacing=2;`,
  ucNew: `ellipse;whiteSpace=wrap;fillColor=#F2F2F2;${F}fontSize=12;spacing=2;strokeWidth=2.5;`,
  boundary: `rounded=0;fillColor=none;verticalAlign=top;align=left;spacingLeft=12;spacingTop=6;${F}fontSize=16;fontStyle=1;`,
  group: `rounded=1;arcSize=4;fillColor=none;dashed=1;dashPattern=4 3;strokeColor=#7F7F7F;verticalAlign=top;align=left;spacingLeft=8;spacingTop=2;fontFamily=Helvetica;html=1;fontSize=12;fontStyle=3;fontColor=#404040;`,
  assoc: `endArrow=none;${F}strokeWidth=1;`,
  dep: `endArrow=open;endSize=9;dashed=1;${F}fontSize=11;labelBackgroundColor=#FFFFFF;`,
  note: `shape=note;size=14;whiteSpace=wrap;align=left;verticalAlign=top;spacing=8;fillColor=#FFFFFF;${F}fontSize=12;`,
};

const UC_W = 262, UC_H = 40, GAP = 50, HEAD = 28, GROUP_GAP = 14;
const COL_GAP = 120, PAD = 30;
const PM = 'Project Manager<br>(Maintainer)';

// [key, id, name, new?]
const G = {
  a: ['a · Account and Access', [['u01', 'UC-01', 'Register Account &amp; Verify Email'], ['u50', 'UC-50', 'Activate Invited Account', 1], ['u02', 'UC-02', 'Sign In'],
    ['u03', 'UC-03', 'Recover or Change Password'], ['u35', 'UC-35', 'Manage Profile &amp; Account Security'], ['u04', 'UC-04', 'Register Repository Project']]],
  b: ['b · Explore and Learn', [['u10', 'UC-10', 'Browse Architecture History'], ['u11', 'UC-11', 'Compare Two Snapshots'], ['u12', 'UC-12', 'View Change Evidence'],
    ['u13', 'UC-13', 'View Architecture Map'], ['u51', 'UC-51', 'Explore C4 Architecture', 1], ['u16', 'UC-16', 'Ask the AI Architecture Mentor'],
    ['u33', 'UC-33', 'Follow Onboarding Path'], ['u54', 'UC-54', 'View Where to Start', 1], ['u37', 'UC-37', 'View Sprint &amp; Task Progress'],
    ['u39', 'UC-39', 'View Task Architecture Impact'], ['u22', 'UC-22', 'View My AI Usage']]],
  c: ['c · Mining, Team and Tasks', [['u05', 'UC-05', 'Invite Team Member'], ['u06', 'UC-06', 'Manage Project Members'], ['u36', 'UC-36', 'Import Project Tasks'],
    ['u07', 'UC-07', 'Scan Repository History'], ['u08', 'UC-08', 'Mine Commit Range'], ['u09', 'UC-09', 'Monitor or Cancel Mining Job'], ['u38', 'UC-38', 'Link Commits to Tasks']]],
  e: ['e · Onboarding Paths and Agent Context', [['u32', 'UC-32', 'Build &amp; Assign Onboarding Path'], ['u55', 'UC-55', 'Draft Learning Path from Code', 1],
    ['u34', 'UC-34', 'Track Onboarding Progress'], ['u44', 'UC-44', 'Manage Agent Access Tokens'], ['u42', 'UC-42', 'Get Architecture Context'], ['u43', 'UC-43', 'Generate Task Context Pack']]],
  d: ['d · Architecture Governance', [['u14', 'UC-14', 'Refine Architecture Map with AI'], ['u52', 'UC-52', 'Identify Architecture Style with AI', 1],
    ['u15', 'UC-15', 'Define Reference Architecture'], ['u17', 'UC-17', 'Curate Component Diagram'], ['u18', 'UC-18', 'Manage Architecture Rules'],
    ['u19', 'UC-19', 'Record Design Decision'], ['u20', 'UC-20', 'Review Approval Request'], ['u21', 'UC-21', 'Generate Evolution Report'],
    ['u53', 'UC-53', 'Mark Versions &amp; Review Changes', 1], ['u40', 'UC-40', 'Check Architecture Conformance'], ['u41', 'UC-41', 'Review Conformance Findings']]],
  f: ['f · Organizations and Administration', [['u28', 'UC-28', 'Create Organization &amp; Invite Members'], ['u31', 'UC-31', 'Remove Organization Member'],
    ['u56', 'UC-56', 'Manage Departments &amp; Teams', 1], ['u57', 'UC-57', 'Manage Organization Projects', 1], ['u29', 'UC-29', 'Transfer Personal Project'],
    ['u30', 'UC-30', 'View AI Cost Report'], ['u58', 'UC-58', 'Choose Organization AI Models', 1], ['u23', 'UC-23', 'Manage AI Models'], ['u24', 'UC-24', 'Benchmark AI Models'],
    ['u25', 'UC-25', 'Manage Users'], ['u26', 'UC-26', 'Configure System Settings'], ['u27', 'UC-27', 'Monitor Mining Jobs &amp; Audit Log']]],
  g: ['g · Plans and Billing', [['u46', 'UC-46', 'Upgrade or Renew Plan'], ['u48', 'UC-48', 'Confirm Payment'], ['u47', 'UC-47', 'Buy AI Credit'],
    ['u45', 'UC-45', 'View Plan &amp; AI Credit'], ['u49', 'UC-49', 'Manage Plans &amp; Payments']]],
};
const COLS = [['a', 'b', 'c', 'e'], ['d', 'f', 'g']];

// Actors per side, top to bottom in the order they should appear; y follows their use cases.
const LEFT = [
  ['Guest', ['u01', 'u50', 'u02', 'u03']],
  ['GitHub OAuth<br>Provider', ['u02', 'u35']],
  ['E-mail Service', ['u01', 'u50', 'u03', 'u05']],
  ['User', ['u03', 'u35', 'u04']],
  ['Member<br>(Newcomer)', ['u10', 'u11', 'u12', 'u13', 'u51', 'u16', 'u33', 'u54', 'u37', 'u39', 'u22']],
  ['Viewer', ['u13', 'u16']],
  ['AI Model<br>Provider', ['u16']],
  ['Issue Tracker<br>(Jira)', ['u36']],
  [PM, ['u05', 'u06', 'u36', 'u07', 'u08', 'u09', 'u38', 'u32', 'u55', 'u34', 'u44']],
  ['Git Hosting<br>Service', ['u07']],
  ['Organization<br>Owner', ['u34', 'u44']],
  ['AI Coding Agent<br>(over MCP)', ['u42', 'u43']],
];
const RIGHT = [
  [PM, ['u14', 'u52', 'u15', 'u17', 'u18', 'u19', 'u20', 'u21', 'u53', 'u40', 'u41']],
  ['AI Model<br>Provider', ['u14', 'u52', 'u41', 'u23', 'u24']],
  ['E-mail Service', ['u28']],
  ['Organization<br>Admin', ['u28', 'u31', 'u56', 'u57']],
  ['Organization<br>Owner', ['u28', 'u31', 'u56', 'u57', 'u29', 'u30', 'u58', 'u46', 'u47', 'u45']],
  ['System<br>Administrator', ['u23', 'u24', 'u25', 'u26', 'u27', 'u49']],
  ['User', ['u46', 'u47', 'u45']],
  ['Payment Gateway<br>(MoMo, VNPay, payOS)', ['u46', 'u48', 'u47']],
  ['Time', ['u48']],
];
// [from, to, kind, route] route: 'gap' = through the gap between the columns (offset), 'up'/'down' = adjacent.
const DEPS = [
  ['u03', 'u02', 'extend'], ['u11', 'u10', 'include'], ['u12', 'u11', 'extend'], ['u16', 'u51', 'extend'], ['u16', 'u33', 'extend'], ['u39', 'u37', 'extend'],
  ['u08', 'u07', 'include'], ['u09', 'u08', 'extend'], ['u08', 'u38', 'include', 'gapA', 22],
  ['u55', 'u32', 'extend'], ['u43', 'u42', 'include'], ['u46', 'u48', 'include'], ['u47', 'u48', 'include'],
  ['u14', 'u13', 'extend', 'cross', 0.30], ['u53', 'u11', 'extend', 'cross', 0.5], ['u40', 'u08', 'include', 'cross', 0.70],
];

const p = new Page('Use cases — ArchTime');
const BX = 290, BY = 30;
const xA = BX + PAD + UC_W / 2, xB = xA + UC_W + COL_GAP;
const bw = 2 * PAD + 2 * UC_W + COL_GAP;
const id = {}, pos = {};
let bottom = 0;
COLS.forEach((col, ci) => {
  let y = BY + 52;
  const cx = ci === 0 ? xA : xB;
  for (const g of col) {
    const [title, ucs] = G[g];
    const top = y;
    y += HEAD;
    for (const [k, code, label, isNew] of ucs) {
      const cy = y + UC_H / 2;
      id[k] = p.at(isNew ? ST.ucNew : ST.uc, `<b>${code}</b> ${label}`, cx, cy, UC_W, UC_H);
      pos[k] = [cx, cy];
      y += GAP;
    }
    y += UC_H - GAP + 10;
    p.vertex({ value: title, style: ST.group, x: cx - UC_W / 2 - 12, y: top, w: UC_W + 24, h: y - top });
    y += GROUP_GAP;
  }
  bottom = Math.max(bottom, y);
});
const bh = bottom - BY + 10;
p.vertex({ value: 'ArchTime', style: ST.boundary, x: BX, y: BY, w: bw, h: bh });

function actors(list, side) {
  const want = list.map(([, t]) => t.reduce((s, k) => s + pos[k][1], 0) / t.length);
  // Keep the listed order and at least 104 px between two actors.
  const ys = [];
  want.forEach((w, i) => { ys.push(i ? Math.max(w, ys[i - 1] + 104) : Math.max(w, BY + 40)); });
  const over = ys[ys.length - 1] - (BY + bh - 40);
  if (over > 0) for (let i = ys.length - 1; i >= 0; i--) { ys[i] -= over; if (i && ys[i] - ys[i - 1] >= 104) break; if (i) ys[i - 1] = Math.min(ys[i - 1], ys[i] - 104); }
  list.forEach(([label, targets], i) => {
    const ax = side === 'L' ? BX - 70 : BX + bw + 70;
    const a = p.vertex({ value: label, style: side === 'L' ? ST.actorL : ST.actorR, x: ax - 17, y: ys[i] - 33, w: 34, h: 66 });
    for (const t of targets) p.edge({ source: a, target: id[t], style: ST.assoc + (side === 'L' ? 'exitX=1;exitY=0.35;entryX=0;entryY=0.5;' : 'exitX=0;exitY=0.35;entryX=1;entryY=0.5;') });
  });
}
actors(LEFT, 'L');
actors(RIGHT, 'R');

const label = (k) => (k === 'include' ? '«include»' : '«extend»');
for (const [f, t, kind, route, arg] of DEPS) {
  if (route === 'cross') {
    // From the left end of a right-column use case to the right end of a left-column one, through the gap.
    const xg = xA + UC_W / 2 + COL_GAP * arg;
    p.edge({ source: id[f], target: id[t], value: label(kind), style: ST.dep + 'edgeStyle=orthogonalEdgeStyle;rounded=0;exitX=0;exitY=0.5;entryX=1;entryY=0.5;', points: [[xg, pos[f][1]], [xg, pos[t][1]]] });
  } else if (route === 'gapA') {
    const xg = xA + UC_W / 2 + arg;
    p.edge({ source: id[f], target: id[t], value: label(kind), style: ST.dep + 'edgeStyle=orthogonalEdgeStyle;rounded=0;exitX=0.97;exitY=0.35;entryX=1;entryY=0.5;', points: [[xg, pos[f][1] - 8], [xg, pos[t][1]]] });
  } else {
    const down = pos[t][1] > pos[f][1];
    p.edge({ source: id[f], target: id[t], value: label(kind), style: ST.dep + (down ? 'exitX=0.5;exitY=1;entryX=0.5;entryY=0;' : 'exitX=0.5;exitY=0;entryX=0.5;entryY=1;') });
  }
}
p.vertex({ value: 'Thick border: use case added 14–18/12/2026 (Develop @ 5e53ee3). An actor drawn on both sides is one actor, drawn twice to keep its lines short.', style: ST.note, x: BX, y: BY + bh + 20, w: bw, h: 54 });

save(DIR + NAME + '.drawio', [p]);
if (!process.env.NO_PNG) { png(DIR + NAME + '.drawio', DIR + NAME + '.png', 1); console.log('png'); }
