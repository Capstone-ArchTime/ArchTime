// Phase 3.2.1: what the end of a journey offers to explore next, the way kept while a branch is followed, the keys, and
// the picture shown while a journey is being read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { branchOf, byName, explore } from '../src/hybrid/lib/explore.ts';
import { carried, carriedBy } from '../src/hybrid/lib/carried.ts';
import { journeyPaths, journeySteps, resolveJourney } from '../src/features/c4/journey.ts';
import { backWalk, branchWalk, startWalk } from '../src/features/c4/journey-walk.ts';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const node = (id, kind = 'method', o = {}) => ({ id, kind, name: id, file: `${id.split('.')[0]}.ts`, startLine: 1, basis: 'FACT', ...o });
const edge = (source, target, kind = 'METHOD_CALL', o = {}) => ({ id: `${source}>${target}`, source, target, kind, basis: 'FACT', count: 1, timing: 'sync', at: { file: `${source}.ts`, line: o.line ?? 1 }, ...o });
/** A report asked for as a PDF: the data is read by one call of the handler, the document is made by the next. */
const pdf = (extra = [], more = []) => ({
  nodes: [node('endpoint', 'endpoint'), node('guard', 'middleware'), node('ReportController.download', 'handler', { role: 'controller' }), node('GetReportUseCase.execute', 'method', { role: 'use-case' }), node('ReportRepository.find', 'method', { role: 'repository' }),
    node('ProjectReport', 'model'), node('MongoDB', 'datastore'), node('renderReportPdf', 'function', { role: 'gateway' }), node('heading', 'function', { file: 'renderReportPdf.ts' }), node('languageOf', 'function'), ...extra],
  edges: [edge('endpoint', 'guard', 'MIDDLEWARE'), edge('endpoint', 'ReportController.download', 'ROUTE_HANDLER'), edge('ReportController.download', 'GetReportUseCase.execute', 'METHOD_CALL', { line: 10 }), edge('GetReportUseCase.execute', 'ReportRepository.find', 'METHOD_CALL', { basis: 'INFERENCE' }),
    edge('ReportRepository.find', 'ProjectReport', 'DATABASE_READ', { basis: 'INFERENCE' }), edge('ProjectReport', 'MongoDB', 'DATABASE_ACCESS'), edge('ReportController.download', 'renderReportPdf', 'FUNCTION_CALL', { line: 12 }), edge('renderReportPdf', 'heading', 'FUNCTION_CALL'),
    edge('ReportController.download', 'languageOf', 'FUNCTION_CALL', { line: 12 }), ...more],
});
const walk = flow => journeySteps(flow, journeyPaths(flow, resolveJourney(flow, '@data'))[0]);
const H = 'ReportController.download';

test('the PDF example: the way read the data, and what makes the document is offered beside it, in the order it is written', () => {
  const flow = pdf(), steps = walk(flow), x = explore(flow, steps);
  assert.deepEqual(x.branches.map(b => [b.doing, b.node.id, b.walked, b.by, b.basis]), [['read', 'GetReportUseCase.execute', true, 'trace', 'INFERENCE'], ['make', 'renderReportPdf', false, 'name', 'FACT']]);
  assert.deepEqual(x.branches[0].reaches.map(n => n.id), ['ProjectReport']); assert.equal(x.branches[1].what, 'report PDF');
  assert.equal(steps[x.at].node.id, H, 'where to look to change it'); assert.equal(x.small, 1, 'the small helper is counted, not offered'); assert.equal(x.unknown, 0);
});

test('only calls of the flow are offered, each leaving from a step of the way, and following one leads to what it is named after', () => {
  const flow = pdf([node('OwnerCheck.run'), node('UserRepository.find'), node('User', 'model')], [edge(H, 'OwnerCheck.run', 'METHOD_CALL', { line: 20 }), edge('OwnerCheck.run', 'UserRepository.find'), edge('UserRepository.find', 'User', 'DATABASE_READ', { basis: 'INFERENCE' })]);
  const steps = walk(flow), x = explore(flow, steps), ids = new Set(flow.edges.map(e => e.id));
  for (const b of x.branches) { assert.ok(ids.has(b.edge.id)); assert.equal(steps[b.from].node.id, b.edge.source); }
  const users = x.branches.find(b => b.reaches[0]?.id === 'User'); assert.equal(users.basis, 'INFERENCE', 'as sure as its least sure call');
  const w = branchWalk(startWalk(steps.slice(1).map(s => s.via.id)), users.edge, users.from, users.rest), went = journeySteps(flow, w.path.map(id => flow.edges.find(e => e.id === id)));
  assert.equal(went.at(-1).node.id, 'User'); assert.equal(went[w.at].node.id, 'OwnerCheck.run', 'shown from the call that was chosen'); assert.equal(backWalk(w).focus, users.edge.id);
});

test('what the analysis could not follow is counted as that, never offered as a branch', () => {
  const flow = pdf([node('maybe', 'unresolved', { basis: 'UNKNOWN' }), node('either', 'method', { basis: 'AMBIGUOUS' })], [edge(H, 'maybe', 'UNKNOWN', { basis: 'UNKNOWN' }), edge(H, 'either', 'METHOD_CALL', { basis: 'AMBIGUOUS' })]);
  const x = explore(flow, walk(flow)); assert.equal(x.unknown, 2); assert.ok(!x.branches.some(b => ['maybe', 'either'].includes(b.node.id)));
  const alone = { nodes: pdf().nodes.filter(n => !['renderReportPdf', 'heading', 'languageOf'].includes(n.id)), edges: pdf().edges.filter(e => !/renderReportPdf|languageOf/.test(e.id)) };
  assert.deepEqual(explore(alone, walk(alone)).branches, [], 'no other branch: none made up');
});

test('two that would read the same are one, and the rest are counted', () => {
  const names = ['A.load', 'B.load', 'C.load', 'D.load'], flow = pdf([...names.map(n => node(n)), node('User', 'model'), node('Team', 'model')], names.flatMap((n, i) => [edge(H, n, 'METHOD_CALL', { line: 20 + i }), edge(n, i < 2 ? 'User' : 'Team', 'DATABASE_READ')]));
  const x = explore(flow, walk(flow)); assert.equal(x.branches.length, 3); assert.equal(new Set(x.branches.map(b => `${b.doing}${b.reaches.map(n => n.id)}${b.by === 'name' ? b.what : ''}`)).size, 3); assert.equal(x.more, 3);
});

test('a name says what it says and no more', () => {
  const of = name => byName({ name, file: 'x.ts' });
  assert.deepEqual(of('renderReportPdf'), { doing: 'make', what: 'report PDF' }); assert.deepEqual(of('GetOrderUseCase.execute'), { doing: 'get', what: 'order' }); assert.deepEqual(of('OrgUnitUseCases.remove'), { doing: 'remove', what: 'org unit' });
  assert.deepEqual(of('sprintProgress'), { doing: 'name', what: 'sprint progress' }, 'no verb: none is supplied'); assert.equal(of('probe').doing, 'name');
});

test('what only reads on the way to saving is not called reading; what is stored under a model is not another branch', () => {
  const flow = { nodes: [node('WorkspaceRepository.save'), node('Workspace', 'model'), node('MongoDB', 'datastore'), node('up')], edges: [edge('up', 'WorkspaceRepository.save'), edge('WorkspaceRepository.save', 'Workspace', 'DATABASE_READ'), edge('Workspace', 'MongoDB', 'DATABASE_ACCESS')] };
  const b = branchOf(flow, flow.edges[0], 0); assert.deepEqual([b.doing, b.by, b.reaches.map(n => n.id), b.what], ['save', 'name', ['Workspace'], 'workspace']);
  flow.edges.push(edge('WorkspaceRepository.save', 'Workspace', 'DATABASE_WRITE', { id: 'w' })); assert.deepEqual([branchOf(flow, flow.edges[0], 0).doing, branchOf(flow, flow.edges[0], 0).by], ['write', 'trace']);
});

const stage = read('../src/components/c4/JourneyStage.tsx'), pilot = read('../src/hybrid/pilot/JourneyPilot.tsx'), flowPage = read('../src/components/c4/C4FeatureFlow.tsx'), words = read('../src/hybrid/pilot/words.ts');

test('a branch being followed is said, with the way back, on every step and at the answer', () => {
  assert.match(pilot, /const trail = v\.onBack && <Trail/); assert.equal(pilot.match(/\{trail\}/g).length, 3, 'the caption, handed to the answer, and drawn there');
  const answer = pilot.slice(pilot.indexOf('function Answer(')); assert.match(answer.slice(0, answer.indexOf('function Explore(')), /\{trail\}/); assert.match(pilot, /onClick=\{v\.onBack\} data-back/);
});

test('on a button or a link the space bar is its own; the arrows are kept only from what is typed in', () => {
  const keys = stage.slice(stage.indexOf('const onKey ='), stage.indexOf('const onRootKey ='));
  assert.match(keys, /e\.key === ' ' && on\.closest\('button, a\[href\], summary, \[role="button"\]'\)/); assert.match(keys, /on\.closest\('input, select, textarea, \[contenteditable="true"\]'\)/);
  assert.ok(keys.indexOf('return;') < keys.indexOf("'ArrowRight'"), 'before any key is taken');
});

test('a journey being read shows its question and picture; the list of endpoints only when asked for or without the trial', () => {
  assert.match(flowPage, /if \(place\.journey && place\.entry && story && !journey\) \{/); assert.match(flowPage, /if \(waiting\) return waiting;\s*\}\s*return usual;/);
  assert.match(read('../src/components/c4/C4Explorer.tsx'), /place\.journey && place\.entry\s*&& journeyWaiting\(/, 'while the containers are read too');
  assert.match(read('../src/components/c4/journey-waiting.tsx'), /if \(!loadJourneyPilot \|\| lookNow\(\) === 'old'\) return undefined;/);
  assert.match(pilot, /role=\{trouble \? 'alert' : 'status'\}/, 'what fails is said there'); assert.match(pilot, /data-technical/);
  assert.match(read('../src/hybrid/parts/StartParts.tsx'), /state=\{carried\(title, m\.language\)\}/);
});

test('the question taken along is kept for its own language, and nothing else in the history is taken for one', () => {
  assert.equal(carriedBy(carried('Vì sao?', 'vi'), 'vi'), 'Vì sao?'); assert.equal(carriedBy(carried('Vì sao?', 'vi'), 'en'), undefined);
  for (const s of [null, undefined, {}, { asked: null }, { asked: { text: 1, language: 'vi' } }, { from: '/x' }]) assert.equal(carriedBy(s, 'vi'), undefined);
});

test('what is not known is said in both languages, and what is told from a name is called that', () => {
  for (const s of ["notKnown: 'Not determined'", "notKnown: 'Chưa xác định được'", "nk_return: 'kết quả được trả về trang thế nào'", "b_name: 'hiểu theo tên hàm'", "exploreNone: 'Phân tích không tìm thấy nhánh nào khác trên đường này.'"]) assert.ok(words.includes(s), s);
});
