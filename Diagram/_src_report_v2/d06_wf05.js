// D-06 Activity diagram WF-05 Onboard a newcomer with a learning path (R3 §4.1), from the code:
// OnboardingPathUseCases (create / update / assign / progress), OnboardingLearningUseCases (view / complete / reopen /
// answer) and domain/onboarding/stepRevision (current / outdated / missing).
const { Page, S, save, png } = require('./dio');
const OUT = 'E:/FPT edu/Capstone/ArchTime/Diagram/12_Activity_Diagrams/D-06_WF-05_Onboard_Newcomer';

const p = new Page('D-06 WF-05 Onboard a newcomer with a learning path');
const W = 1450, H = 2260;
const M = 160, A1 = 480, A2 = 745, AM = 590, N1 = 985, N2 = 1235, NM = 1110;

const pool = p.vertex({ value: '<b>WF-05 Onboard a newcomer with a learning path</b>', style: 'swimlane;html=1;horizontal=1;startSize=30;fillColor=#D9D9D9;swimlaneFillColor=#FFFFFF;strokeColor=#000000;fontStyle=1;fontFamily=Helvetica;fontSize=13;', x: 0, y: 0, w: W, h: H });
const lane = (name, x, w) => p.vertex({ value: name, parent: pool, style: 'swimlane;html=1;startSize=30;horizontal=1;fillColor=#F2F2F2;swimlaneFillColor=#FFFFFF;strokeColor=#000000;fontStyle=1;fontFamily=Helvetica;fontSize=12;', x, y: 30, w, h: H - 30 });
lane('Mentor (Project Maintainer)', 0, 320);
lane('ArchTime', 320, 540);
lane('Newcomer (Member)', 860, W - 860);

const act = (v, cx, cy, w = 250, h = 50) => p.at(S.action, v, cx, cy, w, h);
const dec = (v, cx, cy, w = 250, h = 86) => p.at(S.decision, v, cx, cy, w, h);
const mrg = (cx, cy) => p.at(S.merge, '', cx, cy, 30, 30);
const e = (s, t, value = '', extra = '', points = []) => p.edge({ source: s, target: t, value, style: S.flow + extra, points });
const R = 'exitX=1;exitY=0.5;', L = 'exitX=0;exitY=0.5;', B = 'exitX=0.5;exitY=1;';
const iR = 'entryX=1;entryY=0.5;', iL = 'entryX=0;entryY=0.5;', iT = 'entryX=0.5;entryY=0;';

// ── Mentor builds and publishes the path ──
const start = p.at(S.start, '', M, 95, 30, 30);
const m1 = mrg(M, 150);
const compose = act('Compose the path: ordered component,<br>commit / evidence, ADR and<br>check-question steps', M, 225, 270, 62);
const refs = dec('[BR-19] Every step points to<br>something in this workspace?', A1, 330);
const badRefs = act('Show the steps that point<br>to nothing, field by field', A2, 330, 200, 50);
const pin = act('Pin each step to its anchor commit<br>and fingerprint; save the path as Draft', A1, 435, 250, 52);
const publish = act('Publish the path', M, 520, 270, 40);
const pubOk = dec('[BR-11] Saved from the current revision<br>and [BR-19] at least one step?', A1, 615, 260, 92);
const pubNo = act('Refuse: revision conflict<br>or a path without steps', A2, 615, 200, 50);
const published = act('Path Published<br>(SM-06: draft → published)', A1, 720, 250, 50);
const m2 = mrg(M, 800);
const assign = act('Assign the path to project members', M, 870, 270, 40);
const asgOk = dec('[BR-19] Path published and every<br>assignee an active project member?', A1, 965, 260, 92);
const asgNo = act('Refuse; name the people<br>who are not members', A2, 965, 200, 50);
const created = act('Create one assignment per learner<br>(assigning again changes nothing)', A1, 1065, 270, 50);

// ── Newcomer learns ──
const open = act('Open My learning', NM, 1150, 260, 40);
const list = act('List only the learner\'s own published paths and own progress [BR-19];<br>flag steps whose anchor commit or reference changed or is gone (MSG19)', AM, 1240, 500, 56);
const m3 = mrg(NM, 1330);
const next = act('Open the next step', NM, 1400, 260, 40);
const kind = dec('Step kind?', NM, 1490, 190, 70);
const answer = act('Answer the check question', N1, 1590, 220, 44);
const read = act('Read the component, commit /<br>evidence or ADR; ask the AI<br>mentor if needed (UC-16)', N2, 1590, 230, 64);
const done = act('Mark the step as done', N2, 1690, 230, 40);
const right = dec('Answer right?', A2, 1590, 190, 70);
const wrong = act('Record the attempt; keep the step<br>open and the answer hidden', A1, 1590, 240, 52);
const record = act('Record the step as done (for a question,<br>show the right answer and explanation)', A2, 1795, 290, 52);
const what = dec('What next?', NM, 1895, 190, 76);
const relearn = act('Mark a done step as not done<br>(learn it again; attempts are kept)', N2, 2000, 230, 52);
const review = act('Review each learner\'s progress<br>and the flagged steps (UC-34)', M, 2090, 270, 52);
const end = p.at(S.end, '', M, 2175, 30, 30);
p.at('text;html=1;align=center;fontFamily=Helvetica;fontSize=12;fontStyle=1;', 'Newcomer onboarded', M, 2208, 200, 20);

e(start, m1);
e(m1, compose);
e(compose, refs, '', R + iT, [[A1, 225]]);
e(refs, badRefs, '[no]', R + iL);
e(badRefs, m1, '', 'exitX=0.5;exitY=0;' + iR, [[A2, 150]]);
e(refs, pin, '[yes]', B + iT);
e(pin, publish, '', L + iT, [[M, 435]]);
e(publish, pubOk, '', R + iT, [[A1, 520]]);
e(pubOk, pubNo, '[no]', R + iL);
e(pubNo, m1, '', R + iR, [[854, 615], [854, 150]]);
e(pubOk, published, '[yes]', B + iT);
e(published, m2, '', B + iR, [[A1, 800]]);
e(m2, assign);
e(assign, asgOk, '', R + iT, [[A1, 870]]);
e(asgOk, asgNo, '[no]', R + iL);
e(asgNo, m2, '', 'exitX=0.5;exitY=0;' + iR, [[A2, 800]]);
e(asgOk, created, '[yes]', B + iT);
e(created, open, '', R + iT, [[NM, 1065]]);
e(open, list, '', L + iT, [[AM, 1150]]);
e(list, m3, '', R + iT, [[NM, 1240]]);
e(m3, next);
e(next, kind);
e(kind, answer, '[question]', L + iT, [[N1, 1490]]);
e(kind, read, '[component, commit<br>or ADR]', R + iT, [[N2, 1490]]);
e(read, done);
e(answer, right, '', L + iR);
e(right, wrong, '[no]', L + iR);
e(wrong, m3, '', 'exitX=0.5;exitY=0;' + iL, [[A1, 1330]]);
e(right, record, '[yes]', B + iT);
e(done, record, '', B + iT, [[N2, 1740], [A2, 1740]]);
e(record, what, '', R + iT, [[NM, 1795]]);
e(what, m3, '[steps left]', R + iR, [[1410, 1895], [1410, 1330]]);
e(what, relearn, '[relearn a done step]', B + iL, [[NM, 2000]]);
e(relearn, m3, '', R + iR, [[1410, 2000], [1410, 1330]]);
e(what, review, '[all steps done]', L + iT, [[M, 1895]]);
e(review, end);

// The notes (BR on guards, missing / outdated steps, who sees progress) are in the report text under the figure:
// at page width a note inside the image is too small to read.

save(OUT + '.drawio', [p]);
png(OUT + '.drawio', OUT + '.png');
console.log('ok');
