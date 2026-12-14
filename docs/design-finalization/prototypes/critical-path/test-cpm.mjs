// Tests for the CPM prototype (revision 2). Run from this folder: node --test test-cpm.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSchedule, diffSchedules, deleteTask, canAddDependency, personalViews, createGraphStore, syntheticGraph,
  CycleError, ScheduleInputError, downstream, previewStatusChange, assertStoredGraph,
} from './cpm.mjs';

const base = () => [
  { id: 'T1', name: 'Database Design', duration: 2, deps: [], assignee: 'pm' },
  { id: 'T2', name: 'Authentication API', duration: 3, deps: ['T1'], assignee: 'dev' },
  { id: 'T3', name: 'Login UI', duration: 2, deps: [], assignee: 'newcomer' },
  { id: 'T4', name: 'Integration', duration: 2, deps: ['T2', 'T3'], assignee: 'dev' },
  { id: 'T5', name: 'Testing', duration: 2, deps: ['T4'], assignee: 'newcomer' },
  { id: 'T6', name: 'Documentation', duration: 1, deps: ['T2'], assignee: 'newcomer' },
];
const chainABC = (bStatus = 'cancelled') => [
  { id: 'A', duration: 5, deps: [] },
  { id: 'B', duration: 3, deps: ['A'], status: bStatus },
  { id: 'C', duration: 2, deps: ['B'] },
];
const r = (s, id) => s.tasks.find(t => t.id === id);
const set = (tasks, id, patch) => tasks.map(t => (t.id === id ? { ...t, ...patch } : t));

// ---------- reference behaviour (kept from revision 1) ----------

test('R01 reference case: critical path T1 -> T2 -> T4 -> T5, 9 days', () => {
  const s = computeSchedule(base());
  assert.equal(s.projectDuration, 9);
  assert.deepEqual(s.criticalPaths, [['T1', 'T2', 'T4', 'T5']]);
  const t3 = r(s, 'T3');
  assert.deepEqual([t3.ES, t3.EF, t3.LS, t3.LF, t3.totalFloat, t3.freeFloat, t3.critical], [0, 2, 3, 5, 3, 3, false]);
  const t6 = r(s, 'T6');
  assert.deepEqual([t6.ES, t6.EF, t6.LS, t6.LF, t6.totalFloat, t6.freeFloat], [5, 6, 8, 9, 3, 3]);
});

test('R02 T2 delayed by 2 days: 11 days, delay propagates to T4, T5, T6', () => {
  const before = computeSchedule(base());
  const after = computeSchedule(set(base(), 'T2', { duration: 5 }));
  assert.equal(after.projectDuration, 11);
  const d = diffSchedules(before, after);
  assert.equal(d.delta, 2);
  assert.deepEqual(d.changed.filter(c => c.deltaFinish === 2).map(c => c.id).sort(), ['T2', 'T4', 'T5', 'T6']);
  assert.equal(r(after, 'T3').totalFloat, 5);
});

test('R03 circular dependency is rejected with the cycle', () => {
  assert.throws(() => computeSchedule(set(base(), 'T1', { deps: ['T5'] })), e => e instanceof CycleError && e.cycle.includes('T1') && e.cycle.includes('T5'));
  const c = canAddDependency(base(), 'T5', 'T1');
  assert.equal(c.reason, 'CYCLE');
  assert.deepEqual(c.cycle[0], c.cycle.at(-1));
  assert.equal(canAddDependency(base(), 'T3', 'T6').ok, true);
});

test('R04 multiple critical paths are all listed', () => {
  const s = computeSchedule(set(base(), 'T3', { duration: 5 }));
  assert.equal(s.projectDuration, 9);
  assert.deepEqual(s.criticalPaths.map(p => p.join('>')).sort(), ['T1>T2>T4>T5', 'T3>T4>T5']);
});

test('R05 disconnected components and independent tasks', () => {
  const s = computeSchedule([...base(), { id: 'X1', duration: 4, deps: [] }, { id: 'X2', duration: 7, deps: ['X1'] }, { id: 'Solo', duration: 1 }]);
  assert.equal(s.projectDuration, 11);
  assert.deepEqual(s.criticalPaths, [['X1', 'X2']]);
  assert.equal(r(s, 'Solo').totalFloat, 10);
  assert.equal(r(s, 'T5').totalFloat, 2);
});

test('R06 partial progress uses remaining duration', () => {
  const s = computeSchedule(set(set(base(), 'T1', { status: 'done' }), 'T2', { status: 'in-progress', remaining: 1 }));
  assert.equal(s.projectDuration, 6);
  assert.deepEqual(s.criticalPaths, [['T3', 'T4', 'T5']]);
  assert.equal(r(s, 'T2').totalFloat, 1);
});

test('R07 invalid, missing durations and invalid status', () => {
  assert.throws(() => computeSchedule(set(base(), 'T2', { duration: -1 })), /INVALID_DURATION\(T2\)/);
  assert.throws(() => computeSchedule(set(base(), 'T2', { duration: 'abc' })), /INVALID_DURATION/);
  assert.throws(() => computeSchedule(set(base(), 'T2', { duration: Infinity })), /INVALID_DURATION/);
  const missing = set(base(), 'T6', { duration: undefined });
  assert.throws(() => computeSchedule(missing), /MISSING_DURATION\(T6\)/);
  const s = computeSchedule(missing, { missing: 'zero' });
  assert.equal(s.incomplete, true);
  assert.equal(s.projectDuration, 9);
  assert.throws(() => computeSchedule(set(base(), 'T2', { status: 'blocked' })), /INVALID_STATUS\(T2\)/);
  // a cancelled/done task needs no duration
  assert.equal(computeSchedule(set(base(), 'T6', { duration: undefined, status: 'cancelled' })).projectDuration, 9);
});

test('R08 task deletion removes its edges and recalculates', () => {
  const s = computeSchedule(deleteTask(base(), 'T2'));
  assert.equal(s.projectDuration, 6);
  assert.deepEqual(s.criticalPaths, [['T3', 'T4', 'T5']]);
  assert.equal(r(s, 'T1').totalFloat, 4);
  assert.equal(r(s, 'T6').ES, 0);
});

test('R09 dependency change: adding T6 -> T5 keeps 9 days, T6 float 1', () => {
  const s = computeSchedule(set(base(), 'T5', { deps: ['T4', 'T6'] }));
  assert.equal(s.projectDuration, 9);
  assert.equal(r(s, 'T6').totalFloat, 1);
});

test('R10 personal views come from the one project schedule', () => {
  const s = computeSchedule(base());
  const nc = personalViews(s, 'newcomer');
  assert.deepEqual(nc.myCritical, ['T5']);
  assert.deepEqual(nc.suggestedNext, ['T3']);
  assert.ok(nc.myBlockers.some(b => b.task === 'T5' && b.blockedBy === 'T4' && b.owner === 'dev'));
  const dev = personalViews(s, 'dev');
  assert.ok(dev.waitingForMe.some(w => w.myTask === 'T2' && w.waiting === 'T6' && w.owner === 'newcomer'));
  assert.equal(dev.myDownstream.find(d => d.task === 'T2').downstream, 3);
  assert.deepEqual(downstream(s, 'T1').sort(), ['T2', 'T4', 'T5', 'T6']);
});

// ---------- Q-12 cancelled / done / reopened ----------

test('Q12-1 cancelled intermediate task: A(5) -> B(cancelled) -> C(2) gives two independent tasks, 5 days', () => {
  const tasks = chainABC();
  const s = computeSchedule(tasks);
  assert.equal(s.projectDuration, 5);
  assert.equal(r(s, 'C').ES, 0);
  assert.equal(r(s, 'C').EF, 2);
  assert.equal(r(s, 'C').totalFloat, 3);
  assert.deepEqual(s.criticalPaths, [['A']]);
  assert.equal(r(s, 'B'), undefined);
  assert.deepEqual(s.inactive, [{ id: 'B', status: 'cancelled', droppedEdges: 2 }]);
  assert.deepEqual(tasks.find(t => t.id === 'C').deps, ['B']); // stored edge kept for audit / restore
});

test('Q12-2 cancelled root task: its successor starts at day 0', () => {
  const s = computeSchedule([{ id: 'A', duration: 5 }, { id: 'B', duration: 3, status: 'cancelled' }, { id: 'C', duration: 2, deps: ['B'] }]);
  assert.equal(s.projectDuration, 5);
  assert.equal(r(s, 'C').ES, 0);
  assert.deepEqual(s.criticalPaths, [['A']]);
});

test('Q12-3 cancelled terminal task: the project ends with its predecessor', () => {
  const s = computeSchedule([{ id: 'A', duration: 5 }, { id: 'B', duration: 3, deps: ['A'], status: 'cancelled' }]);
  assert.equal(s.projectDuration, 5);
  assert.deepEqual(s.criticalPaths, [['A']]);
  assert.equal(r(s, 'A').freeFloat, 0);
});

test('Q12-4 completed tasks leave the active graph and never constrain live tasks', () => {
  const s = computeSchedule(set(set(base(), 'T1', { status: 'done' }), 'T6', { status: 'cancelled' }));
  assert.equal(s.projectDuration, 7);
  assert.deepEqual(s.criticalPaths, [['T2', 'T4', 'T5']]);
  assert.deepEqual(s.inactive.map(i => i.id).sort(), ['T1', 'T6']);
  // data anomaly: done task with a live predecessor -> warning, the live predecessor does not delay the successor
  const odd = computeSchedule([{ id: 'X', duration: 4 }, { id: 'Y', status: 'done', deps: ['X'] }, { id: 'Z', duration: 2, deps: ['Y'] }]);
  assert.equal(r(odd, 'Z').ES, 0);
  assert.equal(odd.projectDuration, 4);
  assert.deepEqual(odd.warnings.map(w => w.code), ['DONE_WITH_LIVE_PREDECESSOR']);
});

test('Q12-5 reopened task restores its stored edges; impact preview before cancel and reopen', () => {
  const reopen = previewStatusChange(chainABC(), 'B', 'todo');
  assert.deepEqual([reopen.durationBefore, reopen.durationAfter, reopen.delta], [5, 10, 5]);
  assert.deepEqual(computeSchedule(chainABC('todo')).criticalPaths, [['A', 'B', 'C']]);
  const cancel = previewStatusChange(chainABC('todo'), 'B', 'cancelled');
  assert.equal(cancel.delta, -5);
  assert.ok(cancel.changed.some(c => c.id === 'B' && c.change === 'left'));
});

test('Q12-6 stored graph stays acyclic across statuses: a cycle through a cancelled task is refused', () => {
  const tasks = [{ id: 'A', duration: 5 }, { id: 'B', duration: 3, deps: ['A'], status: 'cancelled' }];
  const c = canAddDependency(tasks, 'B', 'A');
  assert.equal(c.ok, false);
  assert.equal(c.reason, 'CYCLE'); // so reopening B can never create a cycle
});

// ---------- dependency validation ----------

test('V01 missing endpoints are refused', () => {
  assert.equal(canAddDependency(base(), 'X', 'T1').reason, 'MISSING_PREDECESSOR');
  assert.equal(canAddDependency(base(), 'T1', 'X').reason, 'MISSING_SUCCESSOR');
  assert.throws(() => computeSchedule(set(base(), 'T4', { deps: ['T2', 'NOPE'] })), e => e instanceof ScheduleInputError && /MISSING_PREDECESSOR\(T4\)/.test(e.message));
});

test('V02 self and duplicate dependencies are refused', () => {
  assert.equal(canAddDependency(base(), 'T2', 'T2').reason, 'SELF_DEPENDENCY');
  assert.equal(canAddDependency(base(), 'T1', 'T2').reason, 'DUPLICATE_DEPENDENCY');
  assert.throws(() => computeSchedule(set(base(), 'T4', { deps: ['T2', 'T2'] })), /DUPLICATE_DEPENDENCY\(T4\)/);
  assert.throws(() => computeSchedule(set(base(), 'T4', { deps: ['T4'] })), /SELF_DEPENDENCY\(T4\)/);
});

test('V03 cross-project dependencies are refused', () => {
  const tasks = [{ id: 'a', projectId: 'P1', duration: 1 }, { id: 'b', projectId: 'P2', duration: 1 }];
  assert.equal(canAddDependency(tasks, 'a', 'b').reason, 'CROSS_PROJECT_DEPENDENCY');
  assert.throws(() => computeSchedule([tasks[0], { ...tasks[1], deps: ['a'] }]), /CROSS_PROJECT_DEPENDENCY\(b\)/);
});

// ---------- graph shapes ----------

test('G01 diamond graph: equal branches give two critical paths, unequal give one', () => {
  const diamond = (bDur) => [
    { id: 'S', duration: 1 }, { id: 'A', duration: 3, deps: ['S'] }, { id: 'B', duration: bDur, deps: ['S'] }, { id: 'E', duration: 2, deps: ['A', 'B'] },
  ];
  const eqS = computeSchedule(diamond(3));
  assert.equal(eqS.projectDuration, 6);
  assert.deepEqual(eqS.criticalPaths.map(p => p.join('>')).sort(), ['S>A>E', 'S>B>E']);
  const uneq = computeSchedule(diamond(2));
  assert.deepEqual(uneq.criticalPaths, [['S', 'A', 'E']]);
  assert.equal(r(uneq, 'B').totalFloat, 1);
});

test('G02 zero-duration milestones at the start and the end are on the critical path', () => {
  const tasks = [{ id: 'K', duration: 0 }, ...set(base(), 'T1', { deps: ['K'] }), { id: 'M', duration: 0, deps: ['T5'] }];
  const s = computeSchedule(tasks);
  assert.equal(s.projectDuration, 9);
  assert.deepEqual(s.criticalPaths, [['K', 'T1', 'T2', 'T4', 'T5', 'M']]);
  assert.deepEqual([r(s, 'M').ES, r(s, 'M').EF, r(s, 'M').critical], [9, 9, true]);
});

test('G03 empty graph and graph with no live task', () => {
  const e = computeSchedule([]);
  assert.deepEqual([e.projectDuration, e.tasks.length, e.criticalPaths.length, e.truncated], [0, 0, 0, false]);
  const allDone = computeSchedule([{ id: 'A', status: 'done' }, { id: 'B', status: 'cancelled', deps: ['A'] }]);
  assert.equal(allDone.projectDuration, 0);
  assert.equal(allDone.inactive.length, 2);
});

test('G04 critical path enumeration is capped and flagged', () => {
  const tasks = [{ id: 'J0', duration: 1 }];
  for (let i = 0; i < 6; i++) {
    tasks.push({ id: `A${i}`, duration: 1, deps: [`J${i}`] }, { id: `B${i}`, duration: 1, deps: [`J${i}`] }, { id: `J${i + 1}`, duration: 1, deps: [`A${i}`, `B${i}`] });
  }
  const s = computeSchedule(tasks, { maxPaths: 20 });
  assert.equal(s.criticalPaths.length, 20); // 2^6 = 64 exist
  assert.equal(s.truncated, true);
});

// ---------- consistency boundary (graphRevision) ----------

test('C01 naive concurrent edges A->B and B->A both pass their own check and produce a cycle', () => {
  const tasks = [{ id: 'A', duration: 1 }, { id: 'B', duration: 1 }];
  assert.equal(canAddDependency(tasks, 'A', 'B').ok, true);
  assert.equal(canAddDependency(tasks, 'B', 'A').ok, true);
  const merged = [{ id: 'A', duration: 1, deps: ['B'] }, { id: 'B', duration: 1, deps: ['A'] }];
  assert.throws(() => assertStoredGraph(merged), CycleError); // what per-task OCC alone would let through
});

test('C02 graphRevision compare-and-set: the second of two interleaved edges is re-validated and refused', () => {
  const store = createGraphStore([{ id: 'A', duration: 1 }, { id: 'B', duration: 1 }]);
  const pA = store.prepare([{ kind: 'addDependency', pred: 'A', succ: 'B' }]);
  const pB = store.prepare([{ kind: 'addDependency', pred: 'B', succ: 'A' }]);
  assert.equal(pA.ok && pB.ok, true);
  assert.equal(store.commit(pA).ok, true);
  const second = store.commit(pB);
  assert.deepEqual([second.ok, second.code], [false, 'REVISION_CONFLICT']);
  const retry = store.mutate([{ kind: 'addDependency', pred: 'B', succ: 'A' }]);
  assert.deepEqual([retry.ok, retry.code], [false, 'CYCLE']);
  assert.deepEqual([store.get('A').deps ?? [], store.get('B').deps], [[], ['A']]);
  assert.equal(store.graphRevision, 2);
  assert.doesNotThrow(() => assertStoredGraph(store.list()));
});

test('C03 unrelated concurrent edits: the loser retries server-side and both apply', () => {
  const store = createGraphStore(base());
  const p1 = store.prepare([{ kind: 'update', taskId: 'T3', patch: { duration: 4 } }]);
  const p2ops = [{ kind: 'update', taskId: 'T6', patch: { duration: 2 } }];
  const p2 = store.prepare(p2ops);
  assert.equal(store.commit(p1).ok, true);
  assert.equal(store.commit(p2).code, 'REVISION_CONFLICT');
  const again = store.mutate(p2ops);
  assert.deepEqual([again.ok, again.attempts], [true, 1]);
  assert.deepEqual([store.get('T3').duration, store.get('T6').duration, store.graphRevision], [4, 2, 3]);
  assert.deepEqual(store.events.map(e => e.projectSeq), [1, 2]);
});

test('C04 per-task expectedVersion conflict is reported to the client (not retried)', () => {
  const store = createGraphStore(base());
  assert.equal(store.mutate([{ kind: 'update', taskId: 'T2', expectedVersion: 1, patch: { duration: 5 } }]).ok, true);
  const stale = store.mutate([{ kind: 'update', taskId: 'T2', expectedVersion: 1, patch: { assignee: 'pm' } }]);
  assert.deepEqual([stale.ok, stale.code, stale.current.version, stale.attempts], [false, 'VERSION_CONFLICT', 2, 1]);
});

test('C05 a schedule computed from an older graphRevision never overwrites a newer one', () => {
  const store = createGraphStore(base());
  const s1 = store.computeSchedule();                           // revision 1, 9 days (slow worker)
  store.mutate([{ kind: 'update', taskId: 'T2', patch: { duration: 5 } }]);
  const s2 = store.computeSchedule();                           // revision 2, 11 days
  assert.deepEqual([s1.inputGraphRevision, s2.inputGraphRevision], [1, 2]);
  assert.equal(store.saveSchedule(s2).ok, true);
  assert.equal(store.saveSchedule(s1).code, 'STALE_SCHEDULE');  // late writer refused
  assert.equal(store.saveSchedule(s2).code, 'STALE_SCHEDULE');  // duplicate save is a no-op
  assert.equal(store.savedSchedule.projectDuration, 11);
});

test('C06 cancel, reopen and delete through the store keep stored edges consistent', () => {
  const store = createGraphStore(base());
  assert.equal(store.mutate([{ kind: 'update', taskId: 'T2', patch: { status: 'cancelled' } }]).ok, true);
  const s = store.computeSchedule();
  assert.equal(s.projectDuration, 6); // T3 -> T4 -> T5; T1 and T6 free
  assert.deepEqual(store.get('T4').deps, ['T2', 'T3']); // history kept
  assert.equal(store.mutate([{ kind: 'update', taskId: 'T2', patch: { status: 'todo' } }]).ok, true);
  assert.equal(store.computeSchedule().projectDuration, 9);
  assert.equal(store.mutate([{ kind: 'delete', taskId: 'T2' }]).ok, true);
  assert.deepEqual(store.get('T4').deps, ['T3']);
  assert.equal(store.mutate([{ kind: 'addDependency', pred: 'NOPE', succ: 'T4' }]).code, 'MISSING_PREDECESSOR');
  assert.equal(store.graphRevision, 4);
});

// ---------- performance (order of magnitude, dev machine) ----------

test('P01 large synthetic graph: 10,000 tasks / ~30,000 edges computes quickly', () => {
  const tasks = syntheticGraph(10_000, 3);
  const t0 = performance.now();
  const s = computeSchedule(tasks, { maxPaths: 5 });
  const ms = performance.now() - t0;
  const edges = tasks.reduce((n, t) => n + t.deps.length, 0);
  console.log(`# synthetic: ${tasks.length} tasks, ${edges} edges, duration ${s.projectDuration}, ${s.criticalPaths.length} critical path(s), ${ms.toFixed(1)} ms`);
  assert.ok(s.criticalPaths.length >= 1);
  assert.ok(ms < 2000, `took ${ms} ms`);
});

test('P02 demo-sized graph: 200 tasks recomputes under 10 ms on average', () => {
  const tasks = syntheticGraph(200, 2, 7);
  const t0 = performance.now();
  for (let i = 0; i < 100; i++) computeSchedule(tasks);
  const avg = (performance.now() - t0) / 100;
  console.log(`# demo-sized: 200 tasks, avg ${avg.toFixed(2)} ms per full recompute`);
  assert.ok(avg < 10);
});

// ---------- revision 2.1: gaps found by the final review (N-11) ----------

test('R11 diffSchedules reports a start-only change (ES moves, EF and float do not)', () => {
  // Rows built directly: ES moves by 1 while EF and float stay (e.g. remaining work shrank by 1 and start slipped by 1).
  const before = { projectDuration: 5, tasks: [{ id: 'X', ES: 1, EF: 3, totalFloat: 2, critical: false }] };
  const after = { projectDuration: 5, tasks: [{ id: 'X', ES: 2, EF: 3, totalFloat: 2, critical: false }] };
  const d = diffSchedules(before, after);
  assert.equal(d.changed.length, 1);
  assert.equal(d.changed[0].deltaStart, 1);
  assert.equal(d.changed[0].deltaFinish, 0);
});

test('R12 parallel zero-duration milestones only: duration 0, every task critical', () => {
  const tasks = [
    { id: 'M1', duration: 0, deps: [] }, { id: 'M2', duration: 0, deps: [] },
    { id: 'M3', duration: 0, deps: ['M1', 'M2'] },
  ];
  const s = computeSchedule(tasks);
  assert.equal(s.projectDuration, 0);
  assert.ok(s.tasks.every(r => r.critical));
  assert.equal(s.criticalPaths.length, 2);
});

test('R13 reopening a done task whose predecessor is still live: predecessor constrains it again', () => {
  const done = [{ id: 'P', duration: 4, deps: [] }, { id: 'D', duration: 1, deps: ['P'], status: 'done' }];
  const s1 = computeSchedule(done);
  assert.ok(s1.warnings.some(w => w.code === 'DONE_WITH_LIVE_PREDECESSOR'));
  assert.equal(s1.projectDuration, 4);
  const reopened = done.map(t => (t.id === 'D' ? { ...t, status: 'todo' } : t));
  const s2 = computeSchedule(reopened);
  assert.equal(s2.tasks.find(r => r.id === 'D').ES, 4);
  assert.equal(s2.projectDuration, 5);
});

test('V04 null, NaN, Infinity and very large estimates', () => {
  const mk = d => [{ id: 'A', duration: d, deps: [] }];
  assert.throws(() => computeSchedule(mk(null)), e => e instanceof ScheduleInputError && e.issues[0].code === 'MISSING_DURATION');
  assert.throws(() => computeSchedule(mk(Number.NaN)), e => e instanceof ScheduleInputError && e.issues[0].code === 'INVALID_DURATION');
  assert.throws(() => computeSchedule(mk(Infinity)), e => e instanceof ScheduleInputError && e.issues[0].code === 'INVALID_DURATION');
  assert.throws(() => computeSchedule(mk(-1)), e => e instanceof ScheduleInputError && e.issues[0].code === 'INVALID_DURATION');
  assert.equal(computeSchedule(mk(1e9)).projectDuration, 1e9);
  assert.equal(computeSchedule(mk(null), { missing: 'zero' }).incomplete, true);
  assert.equal(computeSchedule(mk(2.5)).projectDuration, 2.5);
});

test('P03 deep chain of 10,000 tasks: one critical path of full length, no stack overflow', () => {
  const tasks = Array.from({ length: 10_000 }, (_, i) => ({ id: `C${i}`, duration: 1, deps: i ? [`C${i - 1}`] : [] }));
  const t0 = performance.now();
  const s = computeSchedule(tasks);
  const ms = performance.now() - t0;
  console.log(`# deep chain: 10000 tasks, duration ${s.projectDuration}, path length ${s.criticalPaths[0].length}, ${ms.toFixed(1)} ms`);
  assert.equal(s.projectDuration, 10_000);
  assert.equal(s.criticalPaths.length, 1);
  assert.equal(s.criticalPaths[0].length, 10_000);
  assert.ok(ms < 2000, `took ${ms} ms`);
});

test('P04 10,000 tasks with 90 % done/cancelled: inactive edges counted in one pass', () => {
  const tasks = syntheticGraph(10_000, 3).map((t, i) => (i % 10 === 0 ? t : { ...t, status: i % 2 ? 'done' : 'cancelled' }));
  const t0 = performance.now();
  const s = computeSchedule(tasks, { maxPaths: 5 });
  const ms = performance.now() - t0;
  console.log(`# 90% inactive: ${s.tasks.length} live, ${s.inactive.length} inactive, ${ms.toFixed(1)} ms`);
  assert.equal(s.inactive.length, 9_000);
  assert.equal(s.tasks.length, 1_000);
  const edges = tasks.reduce((n, t) => n + t.deps.length, 0);
  const liveEdges = s.tasks.reduce((n, r) => n + s.preds.get(r.id).length, 0);
  // every stored edge touches an inactive task or joins two live tasks; inactive tasks report each such edge
  const dropped = new Set();
  for (const t of tasks) for (const p of t.deps) if (!s.preds.has(t.id) || !s.preds.has(p)) dropped.add(`${p}>${t.id}`);
  assert.equal(liveEdges + dropped.size, edges);
  assert.ok(ms < 2000, `took ${ms} ms`);
});
