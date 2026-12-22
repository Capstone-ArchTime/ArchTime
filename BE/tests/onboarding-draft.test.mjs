import test from 'node:test';
import assert from 'node:assert/strict';
import { draftChanges, draftPath } from '../src/domain/onboarding/draft.ts';

const components = [{ id: 'api', name: 'API', files: 3 }, { id: 'svc', name: 'Services', files: 2 }, { id: 'dom', name: 'Domain', files: 4 }, { id: 'docs', name: 'Docs', files: 0 }];
const order = [
  { order: 1, componentIds: ['dom'], names: ['Domain'], buildsOn: [], usedBy: 3, reason: 'foundation' },
  { order: 2, componentIds: ['docs'], names: ['Docs'], buildsOn: [], usedBy: 0, reason: 'foundation' },
  { order: 3, componentIds: ['api', 'svc'], names: ['API', 'Services'], buildsOn: ['dom'], usedBy: 0, reason: 'cycle' },
];
const hotspots = { window: { from: '', to: '', days: 90 }, commits: 9, components: [
  { componentId: 'api', name: 'API', files: 3, commits: 7, changedFiles: 2, level: 'hot', topFiles: [{ file: 'src/api/a.ts', componentId: 'api', commits: 6 }, { file: 'src/api/b.ts', componentId: 'api', commits: 1 }] },
  { componentId: 'dom', name: 'Domain', files: 4, commits: 0, changedFiles: 0, level: 'stable', topFiles: [] },
], files: [] };
const decisions = [
  { id: 'adr-1', title: 'Keep the domain pure', status: 'Accepted', componentIds: ['dom', 'svc'] },
  { id: 'adr-2', title: 'Maybe GraphQL', status: 'Proposed', componentIds: ['api'] },
  { id: 'adr-3', title: 'One gateway', status: 'Accepted', componentIds: ['api'] },
];

test('a draft follows the reading order, states only facts, and puts each accepted decision after its first component', () => {
  const d = draftPath({ workspaceName: 'acme-api', components, order, hotspots, decisions, language: 'en' });
  assert.equal(d.title, 'Getting started in acme-api');
  assert.deepEqual(d.steps.map(s => [s.kind, s.componentId ?? s.adrId]), [
    ['component', 'dom'], ['adr', 'adr-1'], ['component', 'api'], ['adr', 'adr-3'], ['component', 'svc'],
  ]);
  const [dom, , api] = d.steps;
  assert.equal(dom.title, 'Read Domain');
  assert.match(dom.body, /^4 files\.\nIt uses no other component/);
  assert.match(dom.body, /Other components import it 3 times\./);
  assert.match(dom.body, /hardly changed: no commit in the 90 days/);
  assert.match(api.body, /It imports and is imported by Services: read them together\./);
  assert.match(api.body, /It builds on Domain, read in the earlier steps\./);
  assert.match(api.body, /changed most: 7 commits/);
  assert.match(api.body, /Files changed most: src\/api\/a\.ts \(6 commits\)\./, 'files changed once are left out');
  assert.match(api.body, /not by an AI\.$/);
  assert.deepEqual(d.skippedComponents, ['Docs']);
  assert.equal(d.droppedSteps, 0);
});

test('in Vietnamese, without hotspots, and cut at the step limit', () => {
  const d = draftPath({ workspaceName: 'acme-api', components, order, hotspots: null, decisions: [], language: 'vi', maxSteps: 2 });
  assert.equal(d.title, 'Làm quen với acme-api');
  assert.deepEqual(d.steps.map(s => s.title), ['Đọc Domain', 'Đọc API']);
  assert.doesNotMatch(d.steps[0].body, /commit/, 'no change counts without hotspots');
  assert.equal(d.droppedSteps, 1);
});

// J3: newcomers ask why the code is split as it is; the changes a manager confirmed in the history (a component split,
// merged, reorganised, added or removed) answer part of it. The draft gets a commit step for each, beside the first
// component it touches; unconfirmed, rejected and "Low evidence" changes are left out.
const big = (id, name, files = 12) => ({ id, name, files });
const change = (over = {}) => ({
  kind: "split", status: "confirmed",
  before: [big("c1", "Billing", 40)], after: [big("c2", "Billing", 25), big("c3", "Payments", 15)],
  commit: { hash: "a1b2c3d", fullHash: "a1b2c3d".padEnd(40, "0"), title: "Move payments out of billing", date: "2026-05-01T00:00:00Z" },
  componentIds: ["svc"], confirmedVersion: false,
  ...over,
});

test("confirmed changes get a commit step beside the first component they touch; unconfirmed ones do not", () => {
  const changes = [
    change(),
    change({ status: "detected", commit: { hash: "eeee111", fullHash: "e".repeat(40), title: "Not reviewed", date: "2026-06-01" } }),
    change({ status: "rejected", commit: { hash: "ffff222", fullHash: "f".repeat(40), title: "Rejected", date: "2026-06-02" } }),
    change({ kind: "renamed", commit: { hash: "abab333", fullHash: "ab".repeat(20), title: "Renamed only", date: "2026-06-03" } }),
    change({ kind: "merged", before: [big("d1", "Orders"), big("d2", "Carts")], after: [big("d3", "Sales", 30)], componentIds: ["dom", "api"],
      commit: { hash: "0d0d444", fullHash: "0d".repeat(20), title: "One sales module", date: "2026-04-01" } }),
  ];
  const d = draftPath({ workspaceName: "acme-api", components, order, hotspots, decisions, changes, language: "en" });
  assert.deepEqual(d.steps.map(s => [s.kind, s.componentId ?? s.adrId ?? s.commit?.slice(0, 7)]), [
    ["component", "dom"], ["adr", "adr-1"], ["commit", "0d0d0d0"], ["component", "api"], ["adr", "adr-3"], ["component", "svc"], ["commit", "a1b2c3d"],
  ], "the merge sits after Domain (its first component in reading order), not again after API");
  const merge = d.steps[2];
  assert.equal(merge.title, "Change in 0d0d444: Orders, Carts merged into Sales");
  assert.equal(merge.commit, "0d".repeat(20), "the full hash, so saving the path pins the step to it");
  assert.match(merge.body, /^Commit 0d0d444 "One sales module" \(2026-04-01\)\.\nA manager confirmed this as a real change in the architecture\./);
  assert.match(merge.body, /why the code is organised/);
  assert.match(merge.body, /not by an AI\.$/);
  assert.equal(d.steps[6].title, "Change in a1b2c3d: Billing split into Billing, Payments");
});

test("Low evidence changes and changes touching no diagram component are left out; at most 5, confirmed versions first", () => {
  const tiny = change({ after: [big("c2", "Billing", 30), big("c3", "Payments", 3)] });
  assert.deepEqual(draftChanges([tiny]), [], "a split into a 3-file component is Low evidence, as Compare labels it");
  assert.deepEqual(draftChanges([change({ kind: "restructured", after: [big("c2", "Billing", 3)] })]).length, 1, "Low evidence is only about add, remove, split and merge");
  assert.deepEqual(draftChanges([change({ componentIds: [] })]), [], "nothing in the diagram to sit beside");

  const dated = (day, over = {}) => change({ commit: { hash: day, fullHash: day.padEnd(40, "0"), title: day, date: `2026-${day}` }, ...over });
  const picked = draftChanges([dated("01-01"), dated("02-01"), dated("03-01"), dated("04-01"), dated("05-01"), dated("06-01"), dated("01-15", { confirmedVersion: true })]);
  assert.deepEqual(picked.map(c => c.commit.hash), ["01-15", "06-01", "05-01", "04-01", "03-01"], "the confirmed version first, then the most recent");
});

test("a change step in Vietnamese", () => {
  const d = draftPath({ workspaceName: "acme-api", components, order, hotspots: null, decisions: [],
    changes: [change({ kind: "removed", before: [big("x", "Legacy")], after: [], confirmedVersion: true })], language: "vi" });
  const step = d.steps.find(s => s.kind === "commit");
  assert.equal(step.title, "Thay đổi ở a1b2c3d: bỏ Legacy");
  assert.match(step.body, /Người quản lý đã xác nhận đây là thay đổi kiến trúc thật, và đã xác nhận phiên bản chứa nó\./);
});
