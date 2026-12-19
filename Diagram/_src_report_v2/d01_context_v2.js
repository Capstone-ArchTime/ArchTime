// D-01 v2 (18/12/2026): context diagram (data-flow diagram, level 0) for R1 Figure 1, R3 Figure 1 and R7 Figures 1, 3.
// v1 put twelve entities on an ellipse around a circle, so every flow ran at its own angle and its label was rotated
// along it in 11-unit type: unreadable at the 16 cm text width. v2 uses the Gane–Sarson notation: ArchTime is one
// process (rounded box, number 0) in the middle, the people and agents who use it on the left, the external systems on
// the right. Every flow is a horizontal arrow attached to both boxes, with a horizontal label: the flow into ArchTime
// above, the flow out of ArchTime below. Entity names follow the use case diagram (D-35).
const { Page, save, png } = require('./dio');
const OUT = 'E:/FPT edu/Capstone/ArchTime/Diagram/01_Context_Diagram/D-01_Context_Diagram_2026-12-18';
const F = 'fontFamily=Helvetica;';

// [entity, data into ArchTime, data out of ArchTime]
const LEFT = [
  ['Guest', 'sign-up details, credentials, e-mail verification code', 'access and refresh tokens'],
  ['Member<br>(Newcomer)', 'questions, step completions, check-question answers, change proposals', 'architecture maps, history, evidence, labelled answers, own learning progress'],
  ['Project Manager<br>(Maintainer)', 'repository URLs and tokens, Jira export files, diagram, rules, ADRs, paths, finding decisions', 'mining progress, findings, learner progress, reports, agent tokens (shown once)'],
  ['Organization<br>Owner / Admin', 'organization, invitations, repository credentials, plan and seat orders', 'onboarding progress, AI cost report, plan and AI credit balance'],
  ['System<br>Administrator', 'user and organization status, settings, AI models, plan prices', 'mining jobs, audit log, AI usage and metrics, payments'],
  ['AI Coding Agent<br>(over MCP)', 'project token, file path or task key', 'component, allowed and forbidden dependencies, ADRs, commit convention (no source code)'],
];
const RIGHT = [
  ['Git Hosting Service<br>(GitHub, GitLab, Bitbucket)', 'commit history, source files', 'repository URL, access token (HTTP header)'],
  ['GitHub OAuth', 'GitHub profile, verified e-mail', 'authorization code, PKCE verifier'],
  ['Issue Tracker<br>(Jira Cloud)', 'issues, sprints, story points', 'account e-mail, API token, JQL query'],
  ['AI Model Provider<br>(Claude, Gemini, OpenAI&#8209;compatible)', 'component names and roles, file moves, labelled answers, finding explanations', 'file paths, import graph, commit summaries, questions, findings (never source code)'],
  ['Payment Gateway<br>(MoMo, VNPay, payOS)', 'signed payment result (IPN, webhook, return page)', 'signed payment order (order id, amount, return URL)'],
  ['E-mail Service<br>(SMTP)', null, 'verification and reset codes, invitations, finding alerts, payment receipts'],
];

const p = new Page('D-01 Context Diagram');
const EW = 210, EH = 72, PITCH = 150, TOP = 40, GAP = 330, PW = 190;
const XL = 20, XP = XL + EW + GAP, XR = XP + PW + GAP;
const H = TOP + (LEFT.length - 1) * PITCH + EH;
const entity = `rounded=0;whiteSpace=wrap;html=1;strokeWidth=1.5;${F}fontSize=14;fontStyle=1;`;
const flow = `endArrow=block;endFill=1;endSize=8;html=1;strokeWidth=1.2;strokeColor=#000000;edgeStyle=none;`;
const lbl = `text;html=1;whiteSpace=wrap;verticalAlign=middle;${F}fontSize=12;`;

// the process (Gane–Sarson: rounded box, its number above a rule)
const PY = 10, PH = H + 20;
const proc = p.vertex({ value: '', style: `rounded=1;arcSize=6;whiteSpace=wrap;html=1;strokeWidth=1.5;fillColor=#FFFFFF;`, x: XP, y: PY, w: PW, h: PH });
p.vertex({ value: '0', style: `text;html=1;align=center;verticalAlign=middle;${F}fontSize=14;`, x: XP, y: PY + 4, w: PW, h: 30 });
p.edge({ style: 'endArrow=none;html=1;strokeWidth=1.5;', sp: [XP, PY + 38], tp: [XP + PW, PY + 38] });
p.vertex({ value: '<b>ArchTime</b><br><br>evidence-first<br>architecture<br>onboarding', style: `text;html=1;align=center;verticalAlign=middle;${F}fontSize=20;`, x: XP, y: PY + 40, w: PW, h: PH - 40 });

function side(list, ex, left) {
  list.forEach(([name, inData, outData], i) => {
    const y = TOP + i * PITCH, cy = y + EH / 2;
    const e = p.vertex({ value: name, style: entity, x: ex, y, w: EW, h: EH });
    const eEdge = left ? ex + EW : ex;              // border of the entity facing ArchTime
    const pEdge = left ? XP : XP + PW;              // border of ArchTime facing the entity
    const lx = Math.min(eEdge, pEdge) + 8, lw = GAP - 16;
    const ey = (yy) => ((yy - y) / EH).toFixed(4), py = (yy) => ((yy - PY) / PH).toFixed(4);
    const ex1 = left ? 1 : 0, px1 = left ? 0 : 1;
    const two = inData && outData;
    if (inData) {
      const yy = two ? cy - 14 : cy;
      p.edge({ source: e, target: proc, style: `${flow}exitX=${ex1};exitY=${ey(yy)};entryX=${px1};entryY=${py(yy)};exitDx=0;exitDy=0;entryDx=0;entryDy=0;` });
      p.vertex({ value: inData, style: lbl + 'align=center;verticalAlign=bottom;', x: lx, y: yy - 50, w: lw, h: 48 });
    }
    if (outData) {
      const yy = two ? cy + 14 : cy;
      p.edge({ source: proc, target: e, style: `${flow}exitX=${px1};exitY=${py(yy)};entryX=${ex1};entryY=${ey(yy)};exitDx=0;exitDy=0;entryDx=0;entryDy=0;` });
      p.vertex({ value: outData, style: lbl + 'align=center;verticalAlign=top;', x: lx, y: yy + 2, w: lw, h: 48 });
    }
  });
}
side(LEFT, XL, true);
side(RIGHT, XR, false);

save(OUT + '.drawio', [p]);
png(OUT + '.drawio', OUT + '.png', 1, 2);
console.log('ok', OUT);
