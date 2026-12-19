// D-23 Flowcharts for R4 §3.3, one block per pseudocode line (L1 … Ln), from
// BE/src/domain/architecture/cluster.ts (+ ArchitectureService.prepare) and BE/src/domain/architecture/anchored.ts.
const { Page, S, save, png } = require('./dio');
const DIR = 'E:/FPT edu/Capstone/ArchTime/Diagram/15_Algorithm_Flowcharts/';
const OUT = DIR + 'D-23_Algorithm_Flowcharts';

const F = 'fontFamily=Helvetica;fontSize=11;whiteSpace=wrap;html=1;strokeColor=#000000;';
const ST = {
  term: `rounded=1;arcSize=50;fillColor=#D9D9D9;${F}`,
  err: `rounded=1;arcSize=50;fillColor=#FFFFFF;dashed=1;${F}`,
  proc: `rounded=0;fillColor=#F2F2F2;${F}`,
  dec: `rhombus;fillColor=#FFFFFF;${F}fontSize=10;`,
  io: `shape=parallelogram;perimeter=parallelogramPerimeter;size=0.08;fillColor=#FFFFFF;${F}`,
};
function helpers(p) {
  return {
    t: (v, cx, cy, w = 300, h = 46) => p.at(ST.term, v, cx, cy, w, h),
    x: (v, cx, cy, w = 240, h = 46) => p.at(ST.err, v, cx, cy, w, h),
    b: (v, cx, cy, w = 360, h = 52) => p.at(ST.proc, v, cx, cy, w, h),
    d: (v, cx, cy, w = 300, h = 90) => p.at(ST.dec, v, cx, cy, w, h),
    io: (v, cx, cy, w = 380, h = 56) => p.at(ST.io, v, cx, cy, w, h),
    e: (s, t, v = '', extra = '', points = []) => p.edge({ source: s, target: t, value: v, style: S.flow + extra, points }),
  };
}
const R = 'exitX=1;exitY=0.5;', L = 'exitX=0;exitY=0.5;', B = 'exitX=0.5;exitY=1;';
const iR = 'entryX=1;entryY=0.5;', iL = 'entryX=0;entryY=0.5;', iT = 'entryX=0.5;entryY=0;';

// ── Algorithm 1: deterministic clustering of one snapshot ──
const p1 = new Page('D-23a Algorithm 1 — Cluster a snapshot');
{
  const { t, x, b, d, io, e } = helpers(p1);
  const C1 = 150, C2 = 520, C3 = 950, C4 = 1300;
  // The title line is the figure caption in the report; drawn only on request (too small to read at page width).
  if (process.env.WITH_TITLE) p1.vertex({ value: '<b>Algorithm 1 ClusterSnapshot(S, k<sub>min</sub> = 8, k<sub>max</sub> = 15, s<sub>min</sub> = 2, α = 0.5)</b> — cluster.ts clusterFiles, called by ArchitectureService.prepare. eff(P) = number of groups with at least s<sub>min</sub> files; dist(P) = how far eff(P) is outside [k<sub>min</sub>, k<sub>max</sub>].', style: 'text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontFamily=Helvetica;fontSize=12;', x: 20, y: 0, w: 1400, h: 40 });
  const s0 = t('Start', C2, 70, 160, 40);
  const in0 = io('Input: snapshot graph S = (files F, imports E)', C2, 140);
  const l1 = d('L1  |F| = 0?', C2, 235, 220, 70);
  const e1 = x('Fail: "no source files to group"', C3, 235, 280);
  const l2 = d('L2  |F| > 20,000?', C2, 335, 220, 70);
  const e2 = x('Fail: "grouping is limited to 20,000 files"', C3, 335, 300);
  const l3 = b('L3–4  G ← undirected graph on F, w(u,v) = n(u,v) / √(deg u · deg v); one hub per folder, linked to its files with weight α', C2, 440, 380, 64);
  const l5 = b('L5  P ← Fold(Louvain(G, γ = 1), s<sub>min</sub>)<br>(a group under s<sub>min</sub> joins its most connected neighbour)', C2, 540, 380, 56);
  const l6 = d('L6  eff(P) < k<sub>min</sub>?', C2, 640, 240, 80);
  const l7 = b('L7–9  for γ ∈ (1.4, 2, 3, 5, 8): keep Fold(Louvain(G, γ)) if its dist is smaller; stop at dist 0', C1, 640, 260, 80);
  const l10 = d('L10  eff(P) > k<sub>max</sub>?', C2, 820, 240, 80);
  const l11 = d('L11  smallest group has a<br>connected neighbour?', C2, 940, 260, 90);
  const l12 = b('L12  merge it into the neighbour<br>it is most connected to', C2, 1060, 300, 52);
  const l13 = b('L13  unsplittable ← ∅;<br>giant ← max(2·s<sub>min</sub>, ⌈|F| / 4⌉)', C3, 940, 340, 52);
  const l14 = b('L14  t ← largest group with ≥ 2·s<sub>min</sub> files, not in unsplittable', C3, 1035, 340, 52);
  const l15 = d('L15  t exists, eff(P) < k<sub>max</sub> and<br>(eff(P) < k<sub>min</sub> or |t| > giant)?', C3, 1150, 340, 100);
  const l16 = b('L16  Q ← Split(t): Louvain on the subgraph of t, γ ∈ (1.5, 2, 3, 5, 8); stragglers join the closest part', C3, 1275, 340, 64);
  const l17 = d('L17  |Q| ≥ 2 and<br>eff(P) − 1 + |Q| ≤ k<sub>max</sub>?', C3, 1395, 300, 90);
  const mark = b('L17  add t to unsplittable', C4, 1395, 220, 46);
  const l18 = b('L18  replace t by the parts Q in P', C3, 1505, 300, 46);
  const l19 = b('L19  U ← files of groups smaller than s<sub>min</sub>;<br>P ← the other groups (no hubs), largest first', C3, 1615, 360, 56);
  const l20 = d('L20  P = ∅?', C3, 1720, 200, 70);
  const e3 = x('Fail: "no analyzable source files"', C4, 1720, 260);
  const l21 = t('L21  Return (P, U)', C3, 1820, 220, 44);

  e(s0, in0); e(in0, l1);
  e(l1, e1, 'yes', R + iL); e(l1, l2, 'no', B + iT);
  e(l2, e2, 'yes', R + iL); e(l2, l3, 'no', B + iT);
  e(l3, l5); e(l5, l6);
  e(l6, l7, 'yes', L + iR);
  e(l6, l10, 'no', B + iT);
  e(l7, l10, '', B + iT, [[C1, 740], [C2, 740]]);
  e(l10, l11, 'yes', B + iT);
  e(l10, l13, 'no', R + iT, [[C3, 820]]);
  e(l11, l12, 'yes', B + iT);
  e(l11, l13, 'no', R + iL);
  e(l12, l10, '', L + iL, [[330, 1060], [330, 820]]);
  e(l13, l14);
  e(l14, l15);
  e(l15, l16, 'yes', B + iT);
  e(l15, l19, 'no', L + iL, [[740, 1150], [740, 1615]]);
  e(l16, l17);
  e(l17, l18, 'yes', B + iT);
  e(l17, mark, 'no', R + iL);
  e(mark, l14, '', R + iR, [[1450, 1395], [1450, 1035]]);
  e(l18, l14, '', R + iR, [[1450, 1505], [1450, 1035]]);
  e(l19, l20);
  e(l20, e3, 'yes', R + iL);
  e(l20, l21, 'no', B + iT);
}

// ── Algorithm 2: anchoring a milestone on the previous one ──
const p2 = new Page('D-23b Algorithm 2 — Anchor a milestone');
{
  const { t, b, d, io, e } = helpers(p2);
  const C = 460, CR = 900;
  if (process.env.WITH_TITLE) p2.vertex({ value: '<b>Algorithm 2 Anchor(A<sub>prev</sub>, C, E, τ = 0.02)</b> — anchored.ts anchorOn. AnchorSequence keeps the grouping of the first milestone and runs Anchor on each later milestone with the result of the one before.', style: 'text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontFamily=Helvetica;fontSize=12;', x: 20, y: 0, w: 1100, h: 40 });
  const s0 = t('Start', C, 70, 160, 40);
  const in0 = io('Input: previous components A<sub>prev</sub>, fresh components C<br>(the milestone clustered on its own), import edges E', C, 145, 460, 60);
  const l1 = b('L1  owner[f] ← component of f in A<sub>prev</sub>, for every file f of C that already existed', C, 245, 420, 52);
  const l2 = b('L2  N ← neighbours of each file of C (undirected, self-loops ignored)', C, 335, 420, 46);
  const l3 = b('L3  pending ← files of C without an owner; round ← 0', C, 420, 420, 46);
  const l4 = d('L4  pending ≠ ∅ and round < 10?', C, 520, 300, 84);
  const l5 = b('L5  each pending file votes for the owner most of its placed neighbours have (ties: smallest id)', CR, 520, 320, 64);
  const l6 = d('L6  any file got a vote?', CR, 630, 240, 76);
  const l7 = b('L7  give the voted files their owner; remove them from pending; round ← round + 1', CR, 740, 320, 60);
  const l8 = b('L8  every file still pending keeps its fresh component, as a new component', C, 650, 420, 52);
  const l9 = b('L9  A ← components built from owner<br>(names kept from A<sub>prev</sub>, new ones from C)', C, 740, 420, 52);
  const l10 = b('L10  Q<sub>A</sub> ← modularity(E, A); Q<sub>C</sub> ← modularity(E, C)', C, 830, 420, 46);
  const l11 = d('L11  Q<sub>C</sub> > Q<sub>A</sub> + τ?', C, 930, 240, 80);
  const l12 = t('L12  Return C ("fresh": the architecture really changed)', CR, 930, 340, 50);
  const l13 = t('L13  Return A ("anchored")', C, 1040, 280, 46);

  e(s0, in0); e(in0, l1); e(l1, l2); e(l2, l3); e(l3, l4);
  e(l4, l5, 'yes', R + iL);
  e(l4, l8, 'no', B + iT);
  e(l5, l6);
  e(l6, l7, 'yes', B + iT);
  e(l6, l8, 'no', L + iR, [[700, 630], [700, 650]]);
  e(l7, l4, '', R + iT, [[1110, 740], [1110, 455], [C, 455]]);
  e(l8, l9); e(l9, l10); e(l10, l11);
  e(l11, l12, 'yes', R + iL);
  e(l11, l13, 'no', B + iT);
}

save(OUT + '.drawio', [p1, p2]);
png(OUT + '.drawio', DIR + 'D-23_Flowchart_1_Clustering.png', 1);
png(OUT + '.drawio', DIR + 'D-23_Flowchart_2_Anchoring.png', 2);
console.log('ok');
