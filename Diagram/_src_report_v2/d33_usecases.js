// D-33 (18/12/2026) Use case diagrams redrawn against Develop @ 5e53ee3: overview + pages a–g, same grouping as
// R3 §4.2 / R7 Figures 9–16, plus the use cases added from 14/12 to 18/12/2026 (UC-50 … UC-58) and the project role
// renamed to "Project manager" in the product (#114/#115).
// Layout rule: one column of use cases; an actor on the left reaches the left end of an ellipse, an actor on the
// right its right end, so no association line runs through another use case. Actor names sit outside the lines.
const { Page, save, png } = require('./dio');
const DIR = 'E:/FPT edu/Capstone/ArchTime/Diagram/02_Use_Case_Diagram/';
const NAME = 'D-33_Use_Case_Diagram_2026-12-18';

const F = 'fontFamily=Helvetica;html=1;strokeColor=#000000;';
const ST = {
  actorL: `shape=umlActor;labelPosition=left;verticalLabelPosition=middle;align=right;verticalAlign=middle;spacingRight=8;outlineConnect=0;fillColor=#F2F2F2;${F}fontSize=12;fontStyle=1;`,
  actorR: `shape=umlActor;labelPosition=right;verticalLabelPosition=middle;align=left;verticalAlign=middle;spacingLeft=8;outlineConnect=0;fillColor=#F2F2F2;${F}fontSize=12;fontStyle=1;`,
  uc: `ellipse;whiteSpace=wrap;fillColor=#F2F2F2;${F}fontSize=11;`,
  ucNew: `ellipse;whiteSpace=wrap;fillColor=#F2F2F2;${F}fontSize=11;strokeWidth=2;`,
  ref: `ellipse;whiteSpace=wrap;fillColor=#FFFFFF;dashed=1;${F}fontSize=11;`,
  boundary: `rounded=0;fillColor=none;verticalAlign=top;align=left;spacingLeft=12;spacingTop=8;${F}fontSize=13;fontStyle=1;`,
  pkg: `shape=folder;tabWidth=70;tabHeight=14;tabPosition=left;whiteSpace=wrap;align=left;verticalAlign=top;spacingLeft=10;spacingTop=16;fillColor=#F2F2F2;${F}fontSize=11;`,
  assoc: `endArrow=none;${F}`,
  dep: `endArrow=open;endSize=10;dashed=1;${F}fontSize=10;labelBackgroundColor=#FFFFFF;`,
  note: `shape=note;size=14;whiteSpace=wrap;align=left;verticalAlign=top;spacing=8;fillColor=#FFFFFF;${F}fontSize=11;`,
};

const UC_W = 270, UC_H = 56, GAP = 80;
const PM = 'Project Manager<br>(Maintainer)';

/**
 * spec: { name, ucs: [[key, 'UC-xx', 'Name', flags]] (top to bottom; flags: 'ref' = described on another page,
 *         'new' = added 14–18/12/2026), left / right: [[key, label, [ucKeys]]],
 *         include / extend: [[from, to, route?]] (route 'right' = around the right side), note }
 */
function draw(spec) {
  const p = new Page(spec.name);
  const BX = 330, BY = 30, PAD_X = 70, PAD_TOP = 70;
  const bw = UC_W + 2 * PAD_X, cx = BX + bw / 2;
  const id = {}, y = {};
  spec.ucs.forEach(([k, code, label, flags = ''], i) => {
    y[k] = BY + PAD_TOP + i * GAP + UC_H / 2;
    const style = flags.includes('ref') ? ST.ref : flags.includes('new') ? ST.ucNew : ST.uc;
    id[k] = p.at(style, `<b>${code}</b><br>${label}`, cx, y[k], UC_W, UC_H);
  });
  const bh = PAD_TOP + spec.ucs.length * GAP - GAP + UC_H + 50;
  p.vertex({ value: 'ArchTime', style: ST.boundary, x: BX, y: BY, w: bw, h: bh });
  const place = (list, side) => {
    for (const [k, label, targets, at] of list) {
      const ys = targets.map((t) => y[t]);
      const ay = at !== undefined ? at : (Math.min(...ys) + Math.max(...ys)) / 2;
      const ax = side === 'L' ? BX - 120 : BX + bw + 120;
      const a = p.vertex({ value: label, style: side === 'L' ? ST.actorL : ST.actorR, x: ax - 18, y: ay - 35, w: 36, h: 70 });
      for (const t of targets) p.edge({ source: a, target: id[t], style: ST.assoc + (side === 'L' ? 'exitX=1;exitY=0.4;entryX=0;entryY=0.5;' : 'exitX=0;exitY=0.4;entryX=1;entryY=0.5;') });
    }
  };
  place(spec.left || [], 'L');
  place(spec.right || [], 'R');
  const dep = (label) => ([f, t, route]) => {
    if (route === 'right') {
      const xr = cx + UC_W / 2 + 32;
      p.edge({ source: id[f], target: id[t], value: label, style: ST.dep + 'edgeStyle=orthogonalEdgeStyle;rounded=0;exitX=1;exitY=0.5;entryX=1;entryY=0.5;', points: [[xr, y[f]], [xr, y[t]]] });
    } else {
      const down = y[t] > y[f];
      p.edge({ source: id[f], target: id[t], value: label, style: ST.dep + (down ? 'exitX=0.5;exitY=1;entryX=0.5;entryY=0;' : 'exitX=0.5;exitY=0;entryX=0.5;entryY=1;') });
    }
  };
  (spec.include || []).forEach(dep('«include»'));
  (spec.extend || []).forEach(dep('«extend»'));
  if (spec.note) p.vertex({ value: spec.note, style: ST.note, x: BX, y: BY + bh + 24, w: bw, h: spec.note.length > 75 ? 50 : 36 });
  return p;
}

const NOTE_REF = 'Dashed: described on another page, shown for the relationship. Thick border: added 14–18/12/2026.';
const NOTE_NEW = 'Thick border: use case added 14–18/12/2026 (Develop @ 5e53ee3).';

// ── overview ──
function overview() {
  const p = new Page('Overview');
  const pk = [
    ['a', 'Account and Access', 'UC-01, UC-02, UC-03, UC-04, UC-35, UC-50'],
    ['b', 'Explore and Learn', 'UC-10, UC-11, UC-12, UC-13, UC-16, UC-22, UC-33,<br>UC-37, UC-39, UC-51, UC-54'],
    ['c', 'Mining, Team and Tasks', 'UC-05, UC-06, UC-07, UC-08, UC-09, UC-36, UC-38'],
    ['d', 'Architecture Governance', 'UC-14, UC-15, UC-17, UC-18, UC-19, UC-20, UC-21,<br>UC-40, UC-41, UC-52, UC-53'],
    ['e', 'Onboarding Paths and Agent Context', 'UC-32, UC-34, UC-42, UC-43, UC-44, UC-55'],
    ['f', 'Organizations and Administration', 'UC-23, UC-24, UC-25, UC-26, UC-27, UC-28, UC-29,<br>UC-30, UC-31, UC-56, UC-57, UC-58'],
    ['g', 'Plans and Billing', 'UC-45, UC-46, UC-47, UC-48, UC-49'],
  ];
  const BX = 380, BY = 30, PW = 400, PH = 74, G = 108, bw = PW + 100;
  const id = {}, y = {};
  pk.forEach(([k, t, list], i) => {
    y[k] = BY + 70 + i * G + PH / 2;
    id[k] = p.vertex({ value: `<b>${k} · ${t}</b><br>${list}`, style: ST.pkg, x: BX + 50, y: y[k] - PH / 2, w: PW, h: PH });
  });
  const bh = 70 + pk.length * G - G + PH + 50;
  p.vertex({ value: 'ArchTime', style: ST.boundary, x: BX, y: BY, w: bw, h: bh });
  const actors = (list, side) => list.forEach(([label, targets], i) => {
    const ay = BY + 40 + i * ((bh - 60) / (list.length - 1));
    const ax = side === 'L' ? BX - 150 : BX + bw + 150;
    const a = p.vertex({ value: label, style: side === 'L' ? ST.actorL : ST.actorR, x: ax - 18, y: ay - 35, w: 36, h: 70 });
    for (const t of targets) p.edge({ source: a, target: id[t], style: ST.assoc + (side === 'L' ? 'exitX=1;exitY=0.4;entryX=0;entryY=0.5;' : 'exitX=0;exitY=0.4;entryX=1;entryY=0.5;') });
  });
  actors([
    ['Guest', ['a']], ['User', ['a', 'g']], ['Member<br>(Newcomer)', ['b']], ['Viewer', ['b']],
    [PM, ['c', 'd', 'e']], ['Organization<br>Owner', ['e', 'f', 'g']], ['Organization<br>Admin', ['f']], ['System<br>Administrator', ['f', 'g']],
  ], 'L');
  actors([
    ['GitHub OAuth<br>Provider', ['a']], ['E-mail Service', ['a', 'c', 'f']], ['Git Hosting<br>Service', ['c']], ['Issue Tracker<br>(Jira)', ['c']],
    ['AI Model<br>Provider', ['b', 'd', 'f']], ['AI Coding Agent', ['e']], ['Payment Gateway<br>(MoMo, VNPay, payOS)', ['g']], ['Time', ['g']],
  ], 'R');
  p.vertex({ value: 'Each package is one subsystem, detailed on pages a – g with its use cases and «include» / «extend» relationships.', style: ST.note, x: BX, y: BY + bh + 24, w: bw, h: 50 });
  return p;
}

const pages = [
  overview(),
  draw({
    name: 'a Account and Access',
    ucs: [['u01', 'UC-01', 'Register Account &amp; Verify Email'], ['u50', 'UC-50', 'Activate Invited Account', 'new'], ['u02', 'UC-02', 'Sign In'],
      ['u03', 'UC-03', 'Recover or Change Password'], ['u35', 'UC-35', 'Manage Profile &amp; Account Security'], ['u04', 'UC-04', 'Register Repository Project']],
    left: [['guest', 'Guest', ['u01', 'u50', 'u02', 'u03']], ['user', 'User', ['u03', 'u35', 'u04']]],
    right: [['mail', 'E-mail Service', ['u01', 'u50', 'u03']], ['gh', 'GitHub OAuth<br>Provider', ['u02', 'u35']]],
    extend: [['u03', 'u02']],
    note: NOTE_NEW,
  }),
  draw({
    name: 'b Explore and Learn',
    ucs: [['u10', 'UC-10', 'Browse Architecture History'], ['u11', 'UC-11', 'Compare Two Snapshots'], ['u12', 'UC-12', 'View Change Evidence'],
      ['u13', 'UC-13', 'View Architecture Map'], ['u51', 'UC-51', 'Explore C4 Architecture', 'new'], ['u16', 'UC-16', 'Ask the AI Architecture Mentor'],
      ['u33', 'UC-33', 'Follow Onboarding Path'], ['u54', 'UC-54', 'View Where to Start', 'new'], ['u37', 'UC-37', 'View Sprint &amp; Task Progress'],
      ['u39', 'UC-39', 'View Task Architecture Impact'], ['u22', 'UC-22', 'View My AI Usage']],
    left: [['member', 'Member<br>(Newcomer)', ['u10', 'u11', 'u12', 'u13', 'u51', 'u16', 'u33', 'u54', 'u37', 'u39', 'u22']]],
    right: [['viewer', 'Viewer', ['u13', 'u16']], ['ai', 'AI Model<br>Provider', ['u16'], undefined]],
    include: [['u11', 'u10']],
    extend: [['u12', 'u11'], ['u16', 'u51'], ['u16', 'u33'], ['u39', 'u37']],
    note: NOTE_NEW,
  }),
  draw({
    name: 'c Mining, Team and Tasks',
    ucs: [['u05', 'UC-05', 'Invite Team Member'], ['u06', 'UC-06', 'Manage Project Members'], ['u36', 'UC-36', 'Import Project Tasks'],
      ['u07', 'UC-07', 'Scan Repository History'], ['u08', 'UC-08', 'Mine Commit Range'], ['u09', 'UC-09', 'Monitor or Cancel Mining Job'],
      ['u38', 'UC-38', 'Link Commits to Tasks']],
    left: [['pm', PM, ['u05', 'u06', 'u36', 'u07', 'u08', 'u09', 'u38']]],
    right: [['mail', 'E-mail Service', ['u05']], ['jira', 'Issue Tracker<br>(Jira)', ['u36']], ['git', 'Git Hosting<br>Service', ['u07']]],
    include: [['u08', 'u07'], ['u08', 'u38', 'right']],
    extend: [['u09', 'u08']],
  }),
  draw({
    name: 'd Architecture Governance',
    ucs: [['u13', 'UC-13', 'View Architecture Map', 'ref'], ['u14', 'UC-14', 'Refine Architecture Map with AI'], ['u52', 'UC-52', 'Identify Architecture Style with AI', 'new'],
      ['u15', 'UC-15', 'Define Reference Architecture'], ['u17', 'UC-17', 'Curate Component Diagram'], ['u18', 'UC-18', 'Manage Architecture Rules'],
      ['u19', 'UC-19', 'Record Design Decision'], ['u20', 'UC-20', 'Review Approval Request'], ['u21', 'UC-21', 'Generate Evolution Report'],
      ['u11', 'UC-11', 'Compare Two Snapshots', 'ref'], ['u53', 'UC-53', 'Mark Versions &amp; Review Changes', 'new'],
      ['u08', 'UC-08', 'Mine Commit Range', 'ref'], ['u40', 'UC-40', 'Check Architecture Conformance'], ['u41', 'UC-41', 'Review Conformance Findings']],
    left: [['pm', PM, ['u14', 'u52', 'u15', 'u17', 'u18', 'u19', 'u20', 'u21', 'u53', 'u40', 'u41']]],
    right: [['ai', 'AI Model<br>Provider', ['u14', 'u52', 'u41']]],
    include: [['u40', 'u08']],
    extend: [['u14', 'u13'], ['u53', 'u11']],
    note: NOTE_REF,
  }),
  draw({
    name: 'e Onboarding Paths and Agent Context',
    ucs: [['u32', 'UC-32', 'Build &amp; Assign Onboarding Path'], ['u55', 'UC-55', 'Draft Learning Path from Code', 'new'], ['u34', 'UC-34', 'Track Onboarding Progress'],
      ['u44', 'UC-44', 'Manage Agent Access Tokens'], ['u42', 'UC-42', 'Get Architecture Context'], ['u43', 'UC-43', 'Generate Task Context Pack']],
    left: [['pm', PM, ['u32', 'u55', 'u34', 'u44']]],
    right: [['oo', 'Organization<br>Owner', ['u34', 'u44']], ['agent', 'AI Coding Agent<br>(over MCP)', ['u42', 'u43']]],
    include: [['u43', 'u42']],
    extend: [['u55', 'u32']],
    note: NOTE_NEW,
  }),
  draw({
    name: 'f Organizations and Administration',
    ucs: [['u28', 'UC-28', 'Create Organization &amp; Invite Members'], ['u31', 'UC-31', 'Remove Organization Member'], ['u56', 'UC-56', 'Manage Departments &amp; Teams', 'new'],
      ['u57', 'UC-57', 'Manage Organization Projects', 'new'], ['u29', 'UC-29', 'Transfer Personal Project'], ['u30', 'UC-30', 'View AI Cost Report'],
      ['u58', 'UC-58', 'Choose Organization AI Models', 'new'],
      ['u25', 'UC-25', 'Manage Users'], ['u26', 'UC-26', 'Configure System Settings'], ['u27', 'UC-27', 'Monitor Mining Jobs &amp; Audit Log'],
      ['u23', 'UC-23', 'Manage AI Models'], ['u24', 'UC-24', 'Benchmark AI Models']],
    left: [['oo', 'Organization<br>Owner', ['u28', 'u31', 'u56', 'u57', 'u29', 'u30', 'u58']], ['sa', 'System<br>Administrator', ['u25', 'u26', 'u27', 'u23', 'u24']]],
    right: [['mail', 'E-mail Service', ['u28'], 101], ['oa', 'Organization<br>Admin', ['u28', 'u31', 'u56', 'u57']], ['ai', 'AI Model<br>Provider', ['u23', 'u24']]],
    note: NOTE_NEW,
  }),
  draw({
    name: 'g Plans and Billing',
    ucs: [['u46', 'UC-46', 'Upgrade or Renew Plan'], ['u48', 'UC-48', 'Confirm Payment'], ['u47', 'UC-47', 'Buy AI Credit'],
      ['u45', 'UC-45', 'View Plan &amp; AI Credit'], ['u49', 'UC-49', 'Manage Plans &amp; Payments']],
    left: [['oo', 'Organization<br>Owner', ['u46', 'u47', 'u45'], 101], ['user', 'User', ['u46', 'u47', 'u45'], 330], ['sa', 'System<br>Administrator', ['u49']]],
    right: [['pay', 'Payment Gateway<br>(MoMo, VNPay, payOS)', ['u46', 'u48', 'u47']], ['time', 'Time', ['u48'], 420]],
    include: [['u46', 'u48'], ['u47', 'u48']],
  }),
];

// Fix the right-hand actors that share a use case with another actor on the same side: place them apart.
save(DIR + NAME + '.drawio', pages);
const files = ['Overview', 'a_Account_and_Access', 'b_Explore_and_Learn', 'c_Mining_Team_and_Tasks', 'd_Architecture_Governance',
  'e_Onboarding_Paths_and_Agent_Context', 'f_Organizations_and_Administration', 'g_Plans_and_Billing'];
if (!process.env.NO_PNG) files.forEach((f, i) => { png(DIR + NAME + '.drawio', `${DIR}${NAME}_${f}.png`, i + 1); console.log('png', f); });
