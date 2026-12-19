// D-10 Screen flow of the web client (R3 §5 Figure 3), from FE/src/App.tsx and components/layout/navigation.ts.
// UI-01 … UI-47 keep the numbers of R3 §5; UI-48 … UI-55 are screens that exist in the code but not yet in R3 §5.
const { Page, S, save, png } = require('./dio');
const OUT = 'E:/FPT edu/Capstone/ArchTime/Diagram/03_Screen_Flow/D-10_Screen_Flow';
const p = new Page('D-10 Screen Flow — ArchTime Web Client');

const F = 'fontFamily=Helvetica;fontSize=11;whiteSpace=wrap;html=1;strokeColor=#000000;';
const ST = {
  pub: `rounded=0;fillColor=#FFF2CC;${F}`,
  page: `rounded=0;fillColor=#F2F2F2;${F}`,
  it2: `rounded=0;fillColor=#F2F2F2;dashed=1;${F}`,
  home: `rounded=0;fillColor=#F2F2F2;fontStyle=1;${F}`,
  panel: `rounded=1;arcSize=25;fillColor=#FFFFFF;fontStyle=2;${F}`,
  panel2: `rounded=1;arcSize=25;fillColor=#FFFFFF;fontStyle=2;dashed=1;${F}`,
  ext: `shape=process;size=0.06;fillColor=#D9D9D9;${F}`,
  group: 'rounded=0;fillColor=none;strokeColor=#000000;html=1;verticalAlign=top;align=left;spacingLeft=10;spacingTop=6;fontFamily=Helvetica;fontSize=12;fontStyle=1;',
  guard: 'rounded=1;dashed=1;fillColor=#FFFFFF;fontStyle=2;fontFamily=Helvetica;fontSize=11;whiteSpace=wrap;html=1;strokeColor=#000000;',
};
const edge = (s, t, v = '', extra = '', points = []) => p.edge({ source: s, target: t, value: v, style: S.flow + extra, points });

// ── Public area ──
const BW = 200, BH = 46;
const box = (style, v, x, y, w = BW, h = BH) => p.vertex({ value: v, style, x, y, w, h });
const home = box(ST.pub, 'UI-01 Homepage<br>(/)', 60, 40);
const login = box(ST.pub, 'UI-02 Sign In<br>(/login)', 340, 40);
const gh = box(ST.pub, 'UI-06 GitHub Callback<br>(/auth/github/callback)', 640, 40, 220);
const reset = box(ST.pub, 'UI-05 Forgot / Reset Password<br>(/forgot-password, /reset-password)', 40, 140, 240);
const reg = box(ST.pub, 'UI-03 Register<br>(/register)', 340, 140);
const verify = box(ST.pub, 'UI-04 Verify Email (OTP)<br>(/verify-email)', 640, 140, 220);
const accept = box(ST.pub, 'UI-52 Accept Invitation<br>(/invitations/accept)', 960, 40, 220);
edge(home, login);
edge(login, gh, 'Continue with GitHub');
edge(login, reg);
edge(reg, verify);
edge(login, reset, '', 'exitX=0.25;exitY=1;entryX=0.5;entryY=0;', [[390, 110], [160, 110]]);
edge(accept, login, 'not signed in', 'exitX=0.5;exitY=0;entryX=0.75;entryY=0;', [[1070, 20], [490, 20]]);
const guard = box(ST.guard, 'RouteGuard: checks the session with the server, then opens the home page of the system role; project pages need a project role, organization pages an organization role (BR-04, BR-16)', 300, 250, 1300, 46);
edge(login, guard, 'signed in', 'exitX=1;exitY=0.85;entryX=0.2231;entryY=0;', [[590, 79]]);
edge(verify, guard, '', 'exitX=0.5;exitY=1;entryX=0.3846;entryY=0;');
edge(gh, guard, '', 'exitX=1;exitY=0.5;entryX=0.45;entryY=0;', [[885, 63], [885, 220], [885, 220]]);
edge(accept, guard, 'signed in', 'exitX=0.5;exitY=1;entryX=0.58;entryY=0;', [[1070, 220], [1054, 220]]);

// ── Role columns ──
const COLW = 330, GAP = 25, TOP = 370, X0 = 20;
function column(i, title, homeLabel, homeStyle, items) {
  const x = X0 + i * (COLW + GAP);
  const rowH = 54;
  const h = 110 + items.length * rowH + 20;
  const box0 = p.vertex({ value: title, style: ST.group, x, y: TOP, w: COLW, h });
  const hId = box(homeStyle, homeLabel, x + 20, TOP + 34, COLW - 40, 46);
  const trunk = x + 40;
  const ids = {};
  items.forEach(([key, label, style, w], k) => {
    const y = TOP + 104 + k * rowH;
    const indent = key.startsWith('>') ? 40 : 0; // a child of the previous item
    const id = box(style, label, x + 60 + indent, y, (w || COLW - 80) - indent, 44);
    ids[key.replace('>', '')] = id;
    if (!indent) edge(hId, id, '', 'exitX=0.1;exitY=1;entryX=0;entryY=0.5;endSize=6;', [[trunk, y + 22]]);
  });
  return { home: hId, box: box0, ids, x, h };
}

const A = column(0, 'Every signed-in user (header and user menu)', 'Header / user menu', ST.home, [
  ['bell', 'UI-51 Notifications ★ (bell panel): finding alerts, invitations; opens the item', ST.panel2],
  ['profile', 'UI-34 Profile ★ (/profile)', ST.it2],
  ['mywork', 'UI-53 My Work ★ (/my-work)', ST.it2],
  ['usage', 'UI-18 AI Usage (/ai-usage)', ST.page],
  ['settings', 'UI-54 Settings ★ (/settings): language, theme', ST.it2],
  ['billing', 'UI-48 Plans & Billing ★ (/billing)', ST.it2],
  ['>gateway', 'Gateway page (MoMo, VNPay, payOS), signed return', ST.ext],
  ['>result', 'UI-49 Payment Result ★ (/billing/result)', ST.it2],
]);
edge(A.ids.billing, A.ids.gateway, 'pay', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;');
edge(A.ids.gateway, A.ids.result, '', 'exitX=0.5;exitY=1;entryX=0.5;entryY=0;');

const B = column(1, 'Member (Newcomer): workspace pages', 'UI-07 Dashboard (/dashboard)', ST.home, [
  ['projects', 'UI-08 Workspaces (/projects)', ST.page],
  ['>mining', 'UI-09 Manage Mining (panel)', ST.panel],
  ['>detail', 'UI-10 Project Detail (/project)', ST.page],
  ['map', 'UI-12 Architecture Map (/architecture)', ST.page],
  ['>ws', 'UI-13 Architecture Workspace (/workspace/:projectId)', ST.page],
  ['compare', 'UI-14 Compare (/compare), with UI-11 Architecture History (/history redirects here)', ST.page],
  ['evidence', 'UI-15 Changes & Evidence (/evidence)', ST.page],
  ['tasks', 'UI-45 Tasks & Sprints ★ (/tasks)', ST.it2],
  ['insights', 'UI-16 AI Insights: AI mentor (/insights)', ST.page],
  ['propose', 'UI-55 Propose a Change (/propose-change)', ST.page],
  ['learning', 'UI-35 My Onboarding ★ (/learning, My learning tab)', ST.it2],
  ['>path', 'UI-35 Learning path ★ (/learning/:projectId/:pathId)', ST.it2],
  ['reports', 'UI-17 / UI-25 Evolution Reports (/reports)', ST.page],
]);
edge(B.ids.projects, B.ids.mining, '', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;');
edge(B.ids.projects, B.ids.detail, '', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;');
edge(B.ids.map, B.ids.ws, '', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;');
edge(B.ids.learning, B.ids.path, '', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;');

const C = column(2, 'Project Maintainer: "Maintain" group', 'UI-19 Maintainer Overview (/project-maintainer)', ST.home, [
  ['approvals', 'UI-20 Approval Queue', ST.page],
  ['team', 'UI-21 Team', ST.page],
  ['diagram', 'UI-22 Component Diagram', ST.page],
  ['rules', 'UI-23 Architecture Rules', ST.page],
  ['decisions', 'UI-24 Design Decisions', ST.page],
  ['conformance', 'UI-46 Conformance Findings ★<br>(Accept opens a change request in UI-20)', ST.it2],
  ['agent', 'UI-47 Agent Tokens ★ (Agent Access)', ST.it2],
  ['paths', 'UI-36 Onboarding Paths ★ (/learning, Manage paths tab)', ST.it2],
  ['>editor', 'UI-36 Path editor ★ (/learning/manage/:projectId/…)', ST.it2],
  ['>progress', 'UI-37 Path Progress ★ (dialog)', ST.panel2],
]);
edge(C.ids.paths, C.ids.editor, '', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;');
edge(C.ids.paths, C.ids.progress, '', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;');

const D = column(3, 'Organizations ★ (organization page tabs)', 'UI-38 Organizations ★ (/organizations)', ST.home, [
  ['org', 'UI-38 Organization page ★ (/organizations/:orgId)', ST.it2],
  ['>members', 'UI-39 Members tab ★', ST.it2],
  ['>projects', 'UI-40 Workspaces tab ★', ST.it2],
  ['>creds', 'UI-41 Credentials tab ★ (owner)', ST.it2],
  ['>cost', 'UI-42 AI Cost tab ★ (owner)', ST.it2],
  ['>onb', 'UI-43 Onboarding Progress tab ★ (owner)', ST.it2],
  ['>plan', 'Plan tab ★: the UI-48 panel for the organization', ST.it2],
]);
for (const k of ['members', 'projects', 'creds', 'cost', 'onb', 'plan']) edge(D.ids.org, D.ids[k], '', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;endSize=6;', [[D.x + 70, 0]].slice(0, 0));

const E = column(4, 'System Administrator', 'UI-26 Admin Overview (/system-administrator)', ST.home, [
  ['users', 'UI-27 User Management', ST.page],
  ['orgs', 'UI-44 Organizations ★', ST.it2],
  ['settings', 'UI-28 System Settings', ST.page],
  ['audit', 'UI-29 Audit Log', ST.page],
  ['jobs', 'UI-30 Mining Jobs Monitor', ST.page],
  ['models', 'UI-31 AI Models', ST.page],
  ['>find', 'UI-32 Find Models (dialog)', ST.panel],
  ['metrics', 'UI-33 AI Usage & Metrics', ST.page],
  ['billing', 'UI-50 Plans & Payments ★ (/system-administrator/billing)', ST.it2],
]);
edge(E.ids.models, E.ids.find, '', 'exitX=0.05;exitY=1;entryX=0;entryY=0.5;');

// guard → columns
const colTop = (c) => ({ x: c.x + COLW / 2 });
edge(guard, A.box, 'any role', 'exitX=0.02;exitY=1;entryX=0.5;entryY=0;');
edge(guard, B.box, 'system role User', 'exitX=0.2;exitY=1;entryX=0.5;entryY=0;');
edge(guard, C.box, 'maintains ≥ 1 workspace', 'exitX=0.45;exitY=1;entryX=0.5;entryY=0;');
edge(guard, D.box, 'organization member', 'exitX=0.72;exitY=1;entryX=0.5;entryY=0;');
edge(guard, E.box, 'System Administrator', 'exitX=0.97;exitY=1;entryX=0.5;entryY=0;');

// legend
const bottom = TOP + Math.max(A.h, B.h, C.h, D.h, E.h) + 30;
const lx = X0, ly = bottom;
box(ST.pub, 'Public page', lx, ly, 120, 32);
box(ST.page, 'Page', lx + 140, ly, 120, 32);
box(ST.it2, 'Iteration 2 page ★', lx + 280, ly, 140, 32);
box(ST.panel, 'Panel or dialog', lx + 440, ly, 140, 32);
box(ST.ext, 'External page', lx + 600, ly, 140, 32);
// The explanation of the UI codes is in the report text (R3 sec. 5); only the legend boxes stay in the figure.

save(OUT + '.drawio', [p]);
png(OUT + '.drawio', OUT + '.png');
console.log('ok');
