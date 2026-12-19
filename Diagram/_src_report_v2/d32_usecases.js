// D-32 Use case diagrams per subsystem (R3 §4.2): Analysis, Collaboration, Onboarding, Administration & Billing.
// Names, actors and «include» / «extend» follow Diagram/02_Use_Case_Diagram/2_Use_Case_Diagram.drawio and R3 §4.2.
const { Page, save, png } = require('./dio');
const DIR = 'E:/FPT edu/Capstone/ArchTime/Diagram/02_Use_Case_Diagram/';
const OUT = DIR + 'D-32_Use_Case_by_Subsystem';

const F = 'fontFamily=Helvetica;html=1;strokeColor=#000000;';
const ST = {
  actor: `shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;outlineConnect=0;fillColor=#F2F2F2;${F}fontSize=12;fontStyle=1;whiteSpace=wrap;`,
  uc: `ellipse;whiteSpace=wrap;fillColor=#F2F2F2;${F}fontSize=11;`,
  ref: `ellipse;whiteSpace=wrap;fillColor=#FFFFFF;dashed=1;${F}fontSize=11;fontStyle=2;`,
  boundary: `rounded=0;fillColor=none;verticalAlign=top;align=left;spacingLeft=12;spacingTop=8;${F}fontSize=13;fontStyle=1;`,
  assoc: `endArrow=none;${F}`,
  dep: `endArrow=open;endSize=10;dashed=1;${F}fontSize=10;labelBackgroundColor=#FFFFFF;`,
  gen: `endArrow=block;endFill=0;endSize=14;${F}`,
  note: `shape=note;size=14;whiteSpace=wrap;align=left;verticalAlign=top;spacing=8;fillColor=#FFFFFF;${F}fontSize=10;`,
};

/**
 * spec: { name, title, box: [x, y, w, h], ucs: {key: [label, cx, cy, ref?]}, actors: {key: [label, cx, cy]},
 *         assoc: [[actor, uc]], include: [[from, to]], extend: [[from, to]], gen: [[child, parent]], note }
 */
function draw(spec) {
  const p = new Page(spec.name);
  const [bx, by, bw, bh] = spec.box;
  p.vertex({ value: spec.title, style: ST.boundary, x: bx, y: by, w: bw, h: bh });
  const id = {}, pos = {};
  for (const [k, [label, cx, cy, ref]] of Object.entries(spec.ucs)) { id[k] = p.at(ref ? ST.ref : ST.uc, label, cx, cy, 230, 64); pos[k] = [cx, cy]; }
  for (const [k, [label, cx, cy]] of Object.entries(spec.actors)) { id[k] = p.vertex({ value: label, style: ST.actor, x: cx - 18, y: cy - 35, w: 36, h: 70 }); pos[k] = [cx, cy]; }
  // A line ends on the side of the ellipse that faces its actor, so it never runs through a neighbouring use case.
  const side = (a, u) => {
    const [ax, ay] = pos[a], [ux, uy] = pos[u];
    if (ax < ux - 150) return 'exitX=1;exitY=0.5;entryX=0;entryY=0.5;';
    if (ax > ux + 150) return 'exitX=0;exitY=0.5;entryX=1;entryY=0.5;';
    return ay < uy ? 'exitX=0.5;exitY=1;entryX=0.5;entryY=0;' : 'exitX=0.5;exitY=0;entryX=0.5;entryY=1;';
  };
  for (const [a, u] of spec.assoc) p.edge({ source: id[a], target: id[u], style: ST.assoc + side(a, u) });
  for (const [f, t] of spec.include || []) p.edge({ source: id[f], target: id[t], value: '«include»', style: ST.dep });
  for (const [f, t] of spec.extend || []) p.edge({ source: id[f], target: id[t], value: '«extend»', style: ST.dep });
  // Generalization runs down the left margin so it never crosses an actor's name.
  for (const [c, par] of spec.gen || []) p.edge({ source: id[c], target: id[par], style: ST.gen + 'edgeStyle=orthogonalEdgeStyle;rounded=0;exitX=0;exitY=0.5;entryX=0;entryY=0.5;', points: [[pos[c][0] - 70, pos[c][1]], [pos[c][0] - 70, pos[par][1]]] });
  // The notes go into the report text next to the figures (too small to read at page width); kept here as a record.
  if (spec.note && process.env.WITH_NOTES) p.vertex({ value: spec.note, style: ST.note, x: bx, y: by + bh + 40, w: bw, h: Math.max(52, Math.ceil((spec.note.length * 6) / (bw - 20)) * 14 + 20) });
  return p;
}

const NOTE = '★ = Iteration 2. Dashed italic use cases belong to another subsystem and are shown only for the relation. Actor generalization (Figure 2): a Member is a User, a Project Maintainer is a Member, an Organization Owner is a Project Maintainer of the organization\'s projects, so each inherits the use cases of the actor above it.';

// ── 1. Analysis ──
const analysis = draw({
  name: 'D-32a Analysis',
  title: 'ArchTime — Analysis subsystem',
  box: [330, 40, 790, 770],
  ucs: {
    u16: ['UC-16 Ask the AI Architecture Mentor', 520, 140],
    u13: ['UC-13 View Architecture Map', 520, 240],
    u10: ['UC-10 Browse Architecture History', 520, 340],
    u11: ['UC-11 Compare Two Snapshots', 520, 440],
    u12: ['UC-12 View Change Evidence', 520, 540],
    u22: ['UC-22 View My AI Usage', 520, 640],
    u04: ['UC-04 Register Repository Project', 520, 740],
    u14: ['UC-14 Refine Architecture Map with AI', 920, 140],
    u15: ['UC-15 Define Reference Architecture', 920, 260],
    u21: ['UC-21 Generate Evolution Report', 920, 380],
    u07: ['UC-07 Scan Repository History', 920, 500],
    u08: ['UC-08 Mine Commit Range', 920, 620],
    u09: ['UC-09 Monitor or Cancel Mining Job', 920, 740],
  },
  actors: {
    viewer: ['Viewer ★', 150, 140], member: ['Member<br>(Newcomer)', 150, 430], user: ['User', 150, 740],
    ai: ['AI Model Provider', 720, -110], pm: ['Project Maintainer', 1330, 330], git: ['Git Hosting Service', 1330, 690],
  },
  assoc: [['viewer', 'u16'], ['member', 'u16'], ['member', 'u13'], ['member', 'u10'], ['member', 'u11'], ['member', 'u12'], ['member', 'u22'], ['user', 'u04'],
    ['pm', 'u14'], ['pm', 'u15'], ['pm', 'u21'], ['pm', 'u07'], ['pm', 'u08'], ['pm', 'u09'], ['ai', 'u14'], ['ai', 'u16'], ['git', 'u07'], ['git', 'u08']],
  include: [['u11', 'u10'], ['u08', 'u07']],
  extend: [['u12', 'u11'], ['u14', 'u13'], ['u09', 'u08']],
  note: NOTE,
});

// ── 2. Collaboration ──
const collaboration = draw({
  name: 'D-32b Collaboration',
  title: 'ArchTime — Collaboration subsystem (team, governance, tasks, conformance, agents)',
  box: [360, 40, 780, 1110],
  ucs: {
    u20: ['UC-20 Review Approval Request', 540, 115],
    u17: ['UC-17 Curate Component Diagram', 540, 210],
    u18: ['UC-18 Manage Architecture Rules', 540, 305],
    u19: ['UC-19 Record Design Decision', 540, 400],
    u06: ['UC-06 Manage Project Members', 540, 495],
    u05: ['UC-05 Invite Team Member', 540, 590],
    u40: ['UC-40 Check Architecture Conformance ★', 540, 685],
    u36: ['UC-36 Import Project Tasks ★', 540, 780],
    u41: ['UC-41 Review Conformance Findings ★', 540, 875],
    u44: ['UC-44 Manage Agent Access Tokens ★', 540, 970],
    u37: ['UC-37 View Sprint & Task Progress ★', 950, 205],
    u39: ['UC-39 View Task Architecture Impact ★', 950, 305],
    u38: ['UC-38 Link Commits to Tasks ★', 950, 405],
    u08: ['UC-08 Mine Commit Range (Analysis)', 950, 500, true],
    u42: ['UC-42 Get Architecture Context ★', 950, 1000],
    u43: ['UC-43 Generate Task Context Pack ★', 950, 1090],
  },
  actors: {
    pm: ['Project Maintainer', 150, 540], member: ['Member<br>(Newcomer)', 1330, 190],
    mail: ['E-mail Service', 1330, 625], jira: ['Issue Tracker (Jira)', 1330, 760], ai: ['AI Model Provider', 1330, 915], agent: ['AI Coding Agent ★', 1330, 1045],
  },
  assoc: [['pm', 'u20'], ['pm', 'u17'], ['pm', 'u18'], ['pm', 'u19'], ['pm', 'u06'], ['pm', 'u05'], ['pm', 'u40'], ['pm', 'u36'], ['pm', 'u41'], ['pm', 'u44'],
    ['member', 'u37'], ['member', 'u39'], ['member', 'u20'], ['mail', 'u05'], ['mail', 'u40'], ['jira', 'u36'], ['ai', 'u41'], ['agent', 'u42'], ['agent', 'u43']],
  include: [['u08', 'u38'], ['u40', 'u08'], ['u43', 'u42']],
  extend: [['u39', 'u37']],
  note: NOTE + ' UC-38 runs inside every mining batch (UC-08); UC-40 also runs on its own after each fetch. A member\'s approval request in UC-20 is a proposal; only maintainers decide it.',
});

// ── 3. Onboarding ──
const onboarding = draw({
  name: 'D-32c Onboarding',
  title: 'ArchTime — Onboarding subsystem',
  box: [330, 40, 640, 430],
  ucs: {
    u32: ['UC-32 Build & Assign Onboarding Path ★', 500, 150],
    u34: ['UC-34 Track Onboarding Progress ★', 500, 360],
    u33: ['UC-33 Follow Onboarding Path ★', 810, 150],
    u16: ['UC-16 Ask the AI Architecture Mentor (Analysis)', 810, 360, true],
  },
  actors: {
    pm: ['Project Maintainer<br>(Mentor)', 150, 150], owner: ['Organization Owner ★', 150, 390],
    member: ['Member<br>(Newcomer)', 1150, 150], ai: ['AI Model Provider', 1150, 390],
  },
  assoc: [['pm', 'u32'], ['pm', 'u34'], ['owner', 'u34'], ['member', 'u33'], ['ai', 'u16']],
  extend: [['u16', 'u33']],
  gen: [['owner', 'pm']],
  note: NOTE + ' Only active project members can be assigned a published path; a learner sees only their own progress (BR-19).',
});

// ── 4. Administration & Billing ──
const admin = draw({
  name: 'D-32d Administration & Billing',
  title: 'ArchTime — Administration & Billing subsystem (accounts, organizations, platform, plans)',
  box: [330, 20, 1060, 1290],
  ucs: {
    u01: ['UC-01 Register Account & Verify Email', 560, 90],
    u02: ['UC-02 Sign In', 560, 180],
    u03: ['UC-03 Recover or Change Password', 560, 270],
    u35: ['UC-35 Manage Profile & Account Security ★', 960, 290],
    u45: ['UC-45 View Plan & AI Credit ★', 960, 420],
    u47: ['UC-47 Buy AI Credit ★', 960, 510],
    u46: ['UC-46 Upgrade or Renew Plan ★', 960, 600],
    u48: ['UC-48 Confirm Payment ★', 1240, 555],
    u28: ['UC-28 Create Organization & Invite Members ★', 560, 820],
    u29: ['UC-29 Transfer Personal Project ★', 560, 910],
    u30: ['UC-30 View AI Cost Report ★', 560, 1000],
    u31: ['UC-31 Remove Organization Member ★', 560, 1090],
    u25: ['UC-25 Manage Users', 960, 790],
    u26: ['UC-26 Configure System Settings', 960, 880],
    u27: ['UC-27 Monitor Mining Jobs & Audit Log', 960, 970],
    u49: ['UC-49 Manage Plans & Payments ★', 960, 1060],
    u23: ['UC-23 Manage AI Models', 960, 1150],
    u24: ['UC-24 Benchmark AI Models', 960, 1240],
  },
  actors: {
    guest: ['Guest', 150, 180], mail: ['E-mail Service', 150, 340], user: ['User', 150, 470], owner: ['Organization Owner ★', 150, 820],
    github: ['GitHub OAuth', 1560, 230], gateway: ['Payment Gateway<br>(MoMo, VNPay, payOS)', 1560, 555],
    admin: ['System Administrator', 1560, 960], ai: ['AI Model Provider', 1560, 1200],
  },
  assoc: [['guest', 'u01'], ['guest', 'u02'], ['guest', 'u03'], ['mail', 'u01'], ['mail', 'u03'], ['user', 'u35'], ['user', 'u45'], ['user', 'u47'],
    ['github', 'u02'], ['github', 'u35'], ['gateway', 'u48'], ['owner', 'u46'], ['owner', 'u28'], ['owner', 'u29'], ['owner', 'u30'], ['owner', 'u31'],
    ['admin', 'u25'], ['admin', 'u26'], ['admin', 'u27'], ['admin', 'u49'], ['admin', 'u23'], ['admin', 'u24'], ['ai', 'u23'], ['ai', 'u24']],
  include: [['u47', 'u48'], ['u46', 'u48']],
  extend: [['u03', 'u02']],
  note: NOTE + ' UC-48 is where the gateway\'s signed result (IPN, webhook or return page) is checked and the order applied exactly once; the payment reconciliation job runs it too.',
});

const pages = [analysis, collaboration, onboarding, admin];
save(OUT + '.drawio', pages);
['a_Analysis', 'b_Collaboration', 'c_Onboarding', 'd_Administration_and_Billing'].forEach((n, i) => png(OUT + '.drawio', `${DIR}D-32${n}.png`.replace('D-32a', 'D-32_a').replace('D-32b', 'D-32_b').replace('D-32c', 'D-32_c').replace('D-32d', 'D-32_d'), i + 1));
console.log('ok');
