// What the end of a journey says, made from data and read in both languages: a condition is never left out, one target
// never lends its certainty to another, and what only a name suggests is said to be that.
import './register-tsx.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { journeySteps } from '../src/features/c4/journey.ts';
import { backWalk, branchWalk, startWalk } from '../src/features/c4/journey-walk.ts';
const { explore, walkedBranch } = await import('../src/hybrid/lib/explore.ts');
const { conclude, known, proofOf, told, wentTo } = await import('../src/hybrid/lib/conclude.ts');
const { message } = await import('../src/i18n/define.ts');
const { JOURNEY } = await import('../src/hybrid/pilot/words.ts');

const words = lang => (key, params) => message(JOURNEY, key, params, lang), LANGS = ['vi', 'en'], none = () => undefined;
const node = (id, kind = 'function', o = {}) => ({ id, kind, name: id, file: `${id.split('.')[0]}.ts`, startLine: 1, basis: 'FACT', ...o });
const edge = (source, target, kind = 'FUNCTION_CALL', line = 1, o = {}) => ({ id: `${source}>${target}`, source, target, kind, basis: 'FACT', count: 1, timing: 'sync', at: { file: `${source}.ts`, line }, ...o });
/** A report asked for, with whatever else the handler does. */
const flowOf = ({ nodes = [], edges = [], readIf, callIf, readBasis = 'FACT' } = {}) => ({
  nodes: [node('GET', 'endpoint'), node('download', 'handler', { role: 'controller' }), node('loadReport'), node('ProjectReport', 'model'), node('renderReportPdf'), ...nodes],
  edges: [edge('GET', 'download', 'ROUTE_HANDLER', 1, callIf && { condition: callIf }), edge('download', 'loadReport', 'FUNCTION_CALL', 10), edge('loadReport', 'ProjectReport', 'DATABASE_READ', 5, { basis: readBasis, ...(readIf && { condition: readIf }) }), edge('download', 'renderReportPdf', 'FUNCTION_CALL', 20), ...edges],
});
const WAY = ['GET>download', 'download>loadReport', 'loadReport>ProjectReport'];
const stepsOf = (flow, way = WAY) => journeySteps(flow, way.map(id => flow.edges.find(e => e.id === id)));
const answer = (flow, lang, named = none, way) => { const steps = stepsOf(flow, way), j = words(lang); return conclude(j, { steps, branches: explore(flow, steps).branches, named, way: { request: lang === 'vi' ? 'trang gửi yêu cầu tới máy chủ' : 'the page asks the server', server: 2, end: lang === 'vi' ? 'đọc báo cáo' : 'reads the report' } }); };
const audit = (logIf, detailIf, o = {}) => ({ nodes: [node('Audit.run'), node('Log', 'model'), ...(detailIf ? [node('Details', 'model')] : [])],
  edges: [edge('download', 'Audit.run', 'METHOD_CALL', 30), edge('Audit.run', 'Log', 'DATABASE_WRITE', 7, logIf ? { condition: logIf } : {}), ...(detailIf ? [edge('Audit.run', 'Details', 'DATABASE_WRITE', 9, { basis: 'INFERENCE', condition: detailIf, ...o })] : [])] });
const turned = flow => ({ nodes: flow.nodes, edges: [...flow.edges].reverse() });

test('name: what only a function name suggests is said apart from what was found, and said to be a name', () => {
  const vi = answer(flowOf(), 'vi'), en = answer(flowOf(), 'en');
  assert.equal(vi.says, 'Trang gửi yêu cầu tới máy chủ, máy chủ đọc dữ liệu Project report.'); assert.equal(vi.suggests, 'ArchTime còn tìm thấy 1 hàm có tên gợi ý việc tạo “report PDF”.');
  assert.equal(en.says, 'The page asks the server, the server has to read Project report data.'); assert.equal(en.suggests, 'There is also a function whose name suggests it is there to make “report PDF”.');
  // Words a checked note gives are not a guess from the name.
  const note = n => n.id === 'renderReportPdf' ? { what: 'bản PDF' } : undefined; assert.equal(answer(flowOf(), 'vi', note).suggests, undefined); assert.match(answer(flowOf(), 'vi', note).says, /tạo bản PDF/);
});

test('main-if: a condition at the end of the way walked is in the answer, the branch and its evidence', () => {
  const flow = flowOf({ readIf: 'if (canRead)' });
  assert.equal(answer(flow, 'vi').says, 'Trang gửi yêu cầu tới máy chủ, máy chủ chỉ đọc dữ liệu Project report khi thỏa điều kiện trong mã.');
  assert.equal(answer(flow, 'en').says, 'The page asks the server, the server has to read Project report data only under a condition in the code.');
  const read = explore(flow, stepsOf(flow)).branches.find(b => b.walked); assert.deepEqual(read.conditions.map(e => e.condition), ['if (canRead)']);
  for (const l of LANGS) assert.ok(known(words(l), read, none).endsWith(words(l)('b_when')));
  assert.deepEqual(proofOf(read).map(e => e.id), WAY.slice(1), 'from the call to the line that reads');
});

test('a condition before the work splits holds for all of it, and is shown with the evidence of each branch', () => {
  const flow = flowOf({ callIf: 'if (ready)' });
  assert.equal(answer(flow, 'vi').says, 'Khi thỏa điều kiện trong mã, trang gửi yêu cầu tới máy chủ, máy chủ đọc dữ liệu Project report.'); assert.match(answer(flow, 'en').says, /^When a condition in the code holds, the page asks/);
  for (const b of explore(flow, stepsOf(flow)).branches) { assert.deepEqual(b.conditions.map(e => e.condition), ['if (ready)']); assert.equal(proofOf(b)[0].id, 'GET>download'); }
});

test('nested-if: a condition on the line that writes is kept, though the call to it is always made', () => {
  const flow = flowOf(audit('if (enabled)')), b = explore(flow, stepsOf(flow)).branches.find(x => x.doing === 'write');
  assert.equal(b.edge.condition, undefined); assert.deepEqual(b.conditions.map(e => e.condition), ['if (enabled)']); assert.deepEqual(proofOf(b).map(e => [e.kind, e.at.line]), [['METHOD_CALL', 30], ['DATABASE_WRITE', 7]], 'where it is called and where it writes');
  assert.match(answer(flow, 'vi').says, /máy chủ đọc dữ liệu Project report; tuỳ điều kiện trong mã, máy chủ còn ghi dữ liệu Log\.$/); assert.match(answer(flow, 'en').says, /; depending on a condition in the code, it also has to store Log data\.$/);
});

test('two-targets: each keeps its own certainty, condition, evidence and way, and leads to itself', () => {
  const flow = flowOf(audit(undefined, 'if (includeDetails)')), steps = stepsOf(flow), at = id => explore(flow, steps).branches.find(b => b.reaches[0]?.id === id);
  assert.deepEqual([at('Log').basis, at('Log').conditions.length, at('Details').basis, at('Details').conditions.length], ['FACT', 0, 'INFERENCE', 1]);
  for (const id of ['Log', 'Details']) {
    const b = at(id), w = branchWalk(startWalk(WAY), b.edge, b.from, b.targets[0].path.slice(1)), went = journeySteps(flow, w.path.map(x => flow.edges.find(e => e.id === x)));
    assert.equal(went.at(-1).node.id, id); assert.deepEqual(proofOf(b).map(e => e.id), ['download>Audit.run', `Audit.run>${id}`]);
    assert.equal(told(words('vi'), walkedBranch(flow, went, w.at), none), `Ghi dữ liệu ${id}`, 'said, while it is followed, by where this way ends');
    // Back: the same call was followed to another end, so the focus is given back by the whole way.
    assert.deepEqual([backWalk(w).focus, backWalk(w).way], ['download>Audit.run', `download>Audit.run>Audit.run>${id}`]);
    assert.deepEqual(['Log', 'Details'].map(x => wentTo(backWalk(w).walk.went, at(x))), ['Log', 'Details'].map(x => x === id), 'seen, and the other not');
  }
  assert.equal(explore(flow, steps).branches.length, 4, 'one call told in two takes no other branch away');
});

test('targets known alike are told together, each still with its own way', () => {
  const flow = flowOf({ nodes: audit().nodes.concat(node('Details', 'model')), edges: [...audit().edges, edge('Audit.run', 'Details', 'DATABASE_WRITE', 9)] }), b = explore(flow, stepsOf(flow)).branches.find(x => x.doing === 'write');
  assert.deepEqual(b.targets.map(t => t.path.at(-1).id), ['Audit.run>Details', 'Audit.run>Log']); assert.equal(told(words('vi'), b, none), 'Ghi dữ liệu Details và Log'); assert.equal(proofOf(b).length, 3);
});

test('reverse: the order the calls come in changes nothing that is said or opened', () => {
  const twice = { nodes: [node('via'), node('other')], edges: [edge('download', 'via', 'FUNCTION_CALL', 40, { condition: 'if (a)' }), edge('via', 'Log', 'DATABASE_WRITE', 3), edge('download', 'other', 'FUNCTION_CALL', 41), edge('other', 'Log', 'DATABASE_WRITE', 4)] }, a = audit(undefined, 'if (includeDetails)');
  for (const flow of [flowOf(), flowOf(a), flowOf(audit('if (enabled)')), flowOf({ nodes: [...a.nodes, ...twice.nodes], edges: [...a.edges, ...twice.edges] })]) {
    const sig = f => explore(f, stepsOf(f)).branches.map(b => [b.id, b.doing, b.basis, b.conditions.map(e => e.id), b.targets.map(t => t.path.map(e => e.id))]);
    assert.deepEqual(sig(turned(flow)), sig(flow)); for (const l of LANGS) assert.deepEqual({ ...answer(turned(flow), l), lead: 0 }, { ...answer(flow, l), lead: 0 });
  }
});

test('a call that is not sure stays that: never told as inferred, and said to be uncertain in the answer', () => {
  for (const basis of ['AMBIGUOUS', 'UNKNOWN']) {
    const flow = flowOf(audit(undefined, 'if (x)', { basis, condition: undefined })), b = explore(flow, stepsOf(flow)).branches.find(x => x.reaches[0]?.id === 'Details'); assert.equal(b.basis, basis);
    for (const l of LANGS) { const j = words(l); assert.ok(known(j, b, none).startsWith(j(`b_${basis}`))); assert.notEqual(j(`b_${basis}`), j('b_INFERENCE')); }
    assert.match(answer(flow, 'vi').says, /máy chủ đọc dữ liệu Project report và ghi dữ liệu Log; có thể còn ghi dữ liệu Details \(chưa chắc chắn\)\.$/); assert.match(answer(flow, 'en').says, /it may also store Details data \(not certain\)\.$/);
    assert.match(answer(flowOf({ readBasis: basis }), 'vi').says, /máy chủ có thể đọc dữ liệu Project report \(chưa chắc chắn\)/);
  }
});

test('nothing beside the way: the way itself answers, with its condition', () => {
  const only = o => { const f = flowOf(o); return { nodes: f.nodes.filter(n => n.id !== 'renderReportPdf'), edges: f.edges.filter(e => e.target !== 'renderReportPdf') }; };
  assert.equal(answer(only(), 'vi').says, 'Trang gửi yêu cầu tới máy chủ, máy chủ xử lý qua 2 bước, rồi đọc báo cáo.');
  assert.match(answer(only({ readIf: 'if (canRead)' }), 'vi').says, /rồi đọc báo cáo khi thỏa điều kiện trong mã\.$/); assert.match(answer(only({ readBasis: 'UNKNOWN' }), 'en').says, /then possibly \(not certain\) reads the report\.$/);
});

test('every word a conclusion can need is there in both languages', () => {
  for (const l of LANGS) for (const k of ['does', 'doesIf', 'alsoIf', 'doesMaybe', 'alsoMaybe', 'then', 'thenIf', 'thenMaybe', 'someIf', 'ifLead', 'suggests', 'suggestsIf', 'b_FACT', 'b_INFERENCE', 'b_AMBIGUOUS', 'b_UNKNOWN', 'b_name', 'b_note', 'b_when', 'bc_FACT', 'bc_INFERENCE', 'bc_AMBIGUOUS', 'bc_UNKNOWN', ...['read', 'write', 'use', 'call', 'make', 'check', 'get', 'save', 'remove', 'send', 'shape', 'count', 'name'].flatMap(d => [`t_${d}`, `k_${d}`])]) assert.ok(JOURNEY[l][k], `${l} ${k}`);
});
