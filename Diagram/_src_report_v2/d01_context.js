// D-01 Context diagram (R1 §3, R3 Figure 1): ArchTime as a black box, every external entity, arrows carry DATA.
const { Page, save, png } = require('./dio');
const OUT = 'E:/FPT edu/Capstone/ArchTime/Diagram/01_Context_Diagram/D-01_Context_Diagram';

// [angle in degrees (0 = right, clockwise), entity, data into ArchTime, data out of ArchTime]
const ENTITIES = [
  [-108, 'Member (Newcomer)', 'questions, step completions,<br>check-question answers, change proposals', 'architecture maps, history, evidence,<br>labelled answers, own learning progress'],
  [-72, 'Project Maintainer<br>(Mentor)', 'repository URLs and tokens, Jira export files,<br>diagram, rules, ADRs, paths, finding decisions', 'mining progress, findings, learner progress,<br>reports, agent tokens (shown once)'],
  [-38, 'Git Hosting Service<br>(GitHub, GitLab, Bitbucket)', 'commit history,<br>source files', 'repository URL,<br>access token (HTTP header)'],
  [-10, 'GitHub OAuth', 'GitHub profile,<br>verified e-mail', 'authorization code,<br>PKCE verifier'],
  [18, 'Issue Tracker<br>(Jira Cloud)', 'issues, sprints,<br>story points', 'account e-mail, API token,<br>JQL query'],
  [46, 'AI Model Provider<br>(Claude, Gemini, OpenAI-compatible)', 'component names and roles, file moves,<br>labelled answers, finding explanations', 'file paths, import graph, commit summaries,<br>questions, findings (never source code)'],
  [76, 'Payment Gateway<br>(MoMo, VNPay, payOS)', 'signed payment result<br>(IPN, webhook, return page)', 'signed payment order<br>(order id, amount, return URL)'],
  [104, 'E-mail Service (SMTP)', null, 'verification and reset codes, invitations,<br>finding alerts, payment receipts'],
  [134, 'AI Coding Agent', 'project token,<br>file path or task key', 'component, allowed and forbidden dependencies,<br>ADRs, commit convention (no source code)'],
  [164, 'System Administrator', 'user and organization status,<br>settings, AI models, plan prices', 'mining jobs, audit log,<br>AI usage and metrics, payments'],
  [194, 'Guest', 'sign-up details, credentials,<br>e-mail verification code', 'access and refresh tokens'],
  [226, 'Organization Owner', 'organization, invitations, repository<br>credentials, plan and seat orders', 'onboarding progress, AI cost report,<br>plan and AI credit balance'],
];

const p = new Page('D-01 Context Diagram');
const CX = 1300, CY = 900, R = 140;          // ArchTime circle
const RX = 930, RY = 660;                     // ring of external entities
const BW = 270, BH = 84;

p.vertex({ value: '<b>ArchTime</b>', style: 'ellipse;whiteSpace=wrap;html=1;aspect=fixed;strokeWidth=1.5;fontFamily=Helvetica;fontSize=20;', x: CX - R, y: CY - R, w: 2 * R, h: 2 * R });

for (const [deg, name, inData, outData] of ENTITIES) {
  const a = (deg * Math.PI) / 180;
  const bx = CX + RX * Math.cos(a), by = CY + RY * Math.sin(a);
  p.vertex({ value: `<b>${name}</b>`, style: 'rounded=0;whiteSpace=wrap;html=1;strokeWidth=1.5;fontFamily=Helvetica;fontSize=14;', x: bx - BW / 2, y: by - BH / 2, w: BW, h: BH });

  // unit vector from the circle to the box and its normal
  const dx = bx - CX, dy = by - CY, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
  // distance from box centre to its border along -u
  const tBox = Math.min(Math.abs(BW / 2 / (ux || 1e-9)), Math.abs(BH / 2 / (uy || 1e-9)));
  const near = R + 8, far = len - tBox - 10;
  const two = inData && outData;
  const lanes = [];
  if (inData) lanes.push({ off: two ? 16 : 0, from: far, to: near, label: inData, side: two ? 1 : 1 });
  if (outData) lanes.push({ off: two ? -16 : 0, from: near, to: far, label: outData, side: two ? -1 : -1 });
  for (const ln of lanes) {
    const ox = nx * ln.off, oy = ny * ln.off;
    const s = [CX + ux * ln.from + ox, CY + uy * ln.from + oy];
    const t = [CX + ux * ln.to + ox, CY + uy * ln.to + oy];
    p.edge({ style: 'endArrow=block;endFill=1;endSize=8;html=1;strokeWidth=1.2;strokeColor=#000000;', sp: s, tp: t });
    // label: rotated along the arrow, kept upright, pushed outwards on the arrow's own side
    let rot = (Math.atan2(uy, ux) * 180) / Math.PI;
    if (rot > 90) rot -= 180;
    if (rot < -90) rot += 180;
    const lines = ln.label.split('<br>').length;
    const push = 14 + lines * 8;
    const mid = (near + far) / 2;
    const lx = CX + ux * mid + nx * (ln.off + ln.side * push), ly = CY + uy * mid + ny * (ln.off + ln.side * push);
    const LW = Math.max(160, Math.min(far - near - 30, 400)), LH = lines * 15 + 6;
    p.vertex({ value: ln.label, style: `text;html=1;align=center;verticalAlign=middle;whiteSpace=wrap;fontFamily=Helvetica;fontSize=11;rotation=${Math.round(rot)};`, x: lx - LW / 2, y: ly - LH / 2, w: LW, h: LH });
  }
}

// The note on what is not drawn lives in the report text next to the figure (too small to read at page width).

save(OUT + '.drawio', [p]);
png(OUT + '.drawio', OUT + '.png');
console.log('ok');
