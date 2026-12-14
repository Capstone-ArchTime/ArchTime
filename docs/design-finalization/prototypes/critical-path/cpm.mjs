// Critical Path Method (CPM) prototype for ArchTime design finalization.
// Standalone, no dependency, NOT part of the product code. Run: node --test test-cpm.mjs
//
// Revision 2.1 (13/12/2026, final review N-11): incoming-edge count in one pass, iterative critical-path enumeration,
//   diffSchedules also reports start (ES) changes.
// Revision 2 (13/12/2026), after the independent Codex review:
//   - Q-12 cancelled-task policy: cancelled tasks leave the ACTIVE scheduling graph together with every incident edge.
//     Predecessors are NOT reconnected to successors. The stored edges are kept (audit, restore on reopen).
//   - Done tasks are satisfied: they leave the active graph as well (they never constrain a live task).
//   - Dependency validation: missing predecessor, missing successor, self, duplicate, cross-project, cycle.
//   - The STORED graph (every non-deleted task, whatever its status) is kept acyclic, so reopening a task can never
//     create a cycle. Reopen still re-validates (defence against imported data).
//   - Graph store simulation with a project-level graphRevision: validation and write are bound to one revision by a
//     compare-and-set; schedules carry inputGraphRevision and a stale schedule never overwrites a newer one.
//
// Model (Finish-to-Start only):
//   task = { id, projectId?, duration?, remaining?, status?: 'todo'|'in-progress'|'done'|'cancelled', assignee?, deps?: [ids] }
//   - duration: planned working days (number >= 0). 0 = milestone.
//   - remaining: for an in-progress task, working days left (defaults to duration).
// All times are offsets in working days from the status date (day 0). Calendars/holidays are out of scope.

const EPS = 1e-9;
const eq = (a, b) => Math.abs(a - b) < EPS;
const STATUSES = new Set(['todo', 'in-progress', 'done', 'cancelled']);
const statusOf = t => t.status ?? 'todo';
export const isLive = t => { const s = statusOf(t); return s === 'todo' || s === 'in-progress'; };

/** Issue codes that make a task list unusable for scheduling (a schedule is never computed from them). */
export const HARD_ISSUES = new Set([
  'INVALID_ID', 'DUPLICATE_ID', 'INVALID_STATUS', 'SELF_DEPENDENCY', 'MISSING_PREDECESSOR', 'DUPLICATE_DEPENDENCY',
  'CROSS_PROJECT_DEPENDENCY', 'INVALID_DURATION', 'MISSING_DURATION',
]);

export class CycleError extends Error {
  constructor(cycle) { super(`Circular dependency: ${cycle.join(' -> ')}`); this.cycle = cycle; }
}

export class ScheduleInputError extends Error {
  constructor(issues) { super(`Invalid schedule input: ${issues.map(i => `${i.code}(${i.task})`).join(', ')}`); this.issues = issues; }
}

/** Validates the stored task list. Returns { issues, byId }. Throws nothing; callers decide. */
export function validate(tasks) {
  const issues = [];
  const byId = new Map();
  for (const t of tasks) {
    if (!t || typeof t.id !== 'string' || !t.id) { issues.push({ code: 'INVALID_ID', task: t?.id ?? null }); continue; }
    if (byId.has(t.id)) issues.push({ code: 'DUPLICATE_ID', task: t.id });
    byId.set(t.id, t);
  }
  for (const t of byId.values()) {
    if (!STATUSES.has(statusOf(t))) issues.push({ code: 'INVALID_STATUS', task: t.id, value: t.status });
    if (isLive(t)) {
      const d = statusOf(t) === 'in-progress' && t.remaining !== undefined ? t.remaining : t.duration;
      if (d === undefined || d === null) issues.push({ code: 'MISSING_DURATION', task: t.id });
      else if (typeof d !== 'number' || !Number.isFinite(d) || d < 0) issues.push({ code: 'INVALID_DURATION', task: t.id, value: d });
    }
    const seen = new Set();
    for (const p of t.deps ?? []) {
      if (seen.has(p)) { issues.push({ code: 'DUPLICATE_DEPENDENCY', task: t.id, dependsOn: p }); continue; }
      seen.add(p);
      if (p === t.id) issues.push({ code: 'SELF_DEPENDENCY', task: t.id });
      else if (!byId.has(p)) issues.push({ code: 'MISSING_PREDECESSOR', task: t.id, dependsOn: p });
      else if ((byId.get(p).projectId ?? null) !== (t.projectId ?? null)) issues.push({ code: 'CROSS_PROJECT_DEPENDENCY', task: t.id, dependsOn: p });
      else if (statusOf(t) === 'done' && isLive(byId.get(p))) issues.push({ code: 'DONE_WITH_LIVE_PREDECESSOR', task: t.id, dependsOn: p }); // warning only
    }
  }
  return { issues, byId };
}

/** Kahn topological sort. Throws CycleError with one concrete cycle when the graph is not a DAG. */
export function topoSort(ids, preds) {
  const indeg = new Map(ids.map(id => [id, 0]));
  const succ = new Map(ids.map(id => [id, []]));
  for (const id of ids) for (const p of preds.get(id)) { indeg.set(id, indeg.get(id) + 1); succ.get(p).push(id); }
  const queue = ids.filter(id => indeg.get(id) === 0).sort();
  const order = [];
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    order.push(id);
    for (const s of succ.get(id)) { indeg.set(s, indeg.get(s) - 1); if (indeg.get(s) === 0) queue.push(s); }
  }
  if (order.length !== ids.length) throw new CycleError(findCycle(ids.filter(id => indeg.get(id) > 0), preds));
  return { order, succ };
}

function findCycle(candidates, preds) {
  // Walk predecessors inside the unsorted remainder until a node repeats.
  const inRest = new Set(candidates);
  let cur = candidates[0];
  const seen = new Map();
  const path = [];
  while (!seen.has(cur)) { seen.set(cur, path.length); path.push(cur); cur = preds.get(cur).find(p => inRest.has(p)); }
  return [...path.slice(seen.get(cur)), cur].reverse();
}

/** Throws ScheduleInputError / CycleError when the STORED graph is invalid. Returns { issues, byId }. */
export function assertStoredGraph(tasks, { missing = 'error' } = {}) {
  const { issues, byId } = validate(tasks);
  const hard = issues.filter(i => HARD_ISSUES.has(i.code) && (i.code !== 'MISSING_DURATION' || missing === 'error'));
  if (hard.length) throw new ScheduleInputError(hard);
  const ids = [...byId.keys()];
  topoSort(ids, new Map(ids.map(id => [id, byId.get(id).deps ?? []]))); // stored graph must be a DAG (all statuses)
  return { issues, byId };
}

const maxOf = (values, init) => { let m = init; for (const v of values) if (v > m) m = v; return m; };
const minOf = (values, init) => { let m = init; for (const v of values) if (v < m) m = v; return m; };

/**
 * Computes the remaining-work schedule from the ACTIVE graph (live tasks and edges between live tasks only).
 * options.missing: 'error' (default) -> throws when a live task has no valid duration;
 *                  'zero' -> treat as 0 and mark the result incomplete (UI must show "schedule incomplete").
 * options.maxPaths: cap on enumerated critical paths (default 20) to avoid exponential blow-up.
 * options.inputGraphRevision: the stored graph revision this schedule was computed from (echoed in the result).
 */
export function computeSchedule(tasks, options = {}) {
  const { missing = 'error', maxPaths = 20, inputGraphRevision = null } = options;
  const { issues, byId } = assertStoredGraph(tasks, { missing });

  const allIds = [...byId.keys()];
  const ids = allIds.filter(id => isLive(byId.get(id)));
  const live = new Set(ids);
  const preds = new Map(ids.map(id => [id, (byId.get(id).deps ?? []).filter(p => live.has(p))]));
  const { order, succ } = topoSort(ids, preds);

  // Incoming edge counts in one pass (O(V+E)), so many inactive tasks do not cost O(V^2).
  const incoming = new Map();
  for (const id of allIds) for (const p of byId.get(id).deps ?? []) incoming.set(p, (incoming.get(p) ?? 0) + 1);
  const inactive = allIds.filter(id => !live.has(id)).map(id => {
    const t = byId.get(id);
    const droppedEdges = (t.deps ?? []).length + (incoming.get(id) ?? 0);
    return { id, status: statusOf(t), droppedEdges };
  });

  const dur = new Map();
  for (const id of ids) {
    const t = byId.get(id);
    const d = statusOf(t) === 'in-progress' && t.remaining !== undefined ? t.remaining : t.duration;
    dur.set(id, typeof d === 'number' && Number.isFinite(d) && d >= 0 ? d : 0);
  }

  // Forward pass.
  const ES = new Map(), EF = new Map();
  for (const id of order) {
    const es = maxOf(preds.get(id).map(p => EF.get(p)), 0);
    ES.set(id, es); EF.set(id, es + dur.get(id));
  }
  const projectDuration = maxOf(ids.map(id => EF.get(id)), 0);

  // Backward pass.
  const LS = new Map(), LF = new Map();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const lf = minOf(succ.get(id).map(x => LS.get(x)), projectDuration);
    LF.set(id, lf); LS.set(id, lf - dur.get(id));
  }

  const rows = order.map(id => {
    const totalFloat = LS.get(id) - ES.get(id);
    const freeFloat = minOf(succ.get(id).map(x => ES.get(x)), projectDuration) - EF.get(id);
    const t = byId.get(id);
    return {
      id, status: statusOf(t), assignee: t.assignee ?? null, duration: dur.get(id),
      ES: ES.get(id), EF: EF.get(id), LS: LS.get(id), LF: LF.get(id),
      totalFloat: clean(totalFloat), freeFloat: clean(freeFloat), critical: eq(totalFloat, 0),
    };
  });
  const row = new Map(rows.map(r => [r.id, r]));

  // Critical paths: chains of critical tasks linked by "tight" edges (EF(pred) == ES(succ)).
  const isTight = (p, s) => row.get(p).critical && row.get(s).critical && eq(EF.get(p), ES.get(s));
  const starts = rows.filter(r => r.critical && !preds.get(r.id).some(p => isTight(p, r.id))).map(r => r.id);
  const paths = [];
  let truncated = false;
  // Iterative DFS with one shared path buffer: no recursion (deep chains cannot overflow the call stack) and no
  // per-step copy of the partial path (a 10,000-task chain would otherwise copy O(n^2) elements).
  const path = [];
  outer: for (const start of starts) {
    const stack = [[start, 0]];
    while (stack.length) {
      if (paths.length >= maxPaths) { truncated = true; break outer; }
      const [id, depth] = stack.pop();
      path.length = depth;
      path.push(id);
      const next = succ.get(id).filter(x => isTight(id, x));
      if (!next.length) { if (eq(EF.get(id), projectDuration)) paths.push(path.slice()); continue; }
      for (let i = next.length - 1; i >= 0; i--) stack.push([next[i], depth + 1]); // keep successor order
    }
  }

  return {
    inputGraphRevision, projectDuration: clean(projectDuration), order, tasks: rows, inactive, criticalPaths: paths, truncated,
    incomplete: issues.some(i => i.code === 'MISSING_DURATION'),
    warnings: issues.filter(i => !HARD_ISSUES.has(i.code)),
    issues, succ, preds,
  };
}

const clean = x => (Math.abs(x) < EPS ? 0 : Math.round(x * 1e6) / 1e6);

/** Tasks whose ES/EF moved between two schedules, and by how much (delay propagation report). */
export function diffSchedules(before, after) {
  const b = new Map(before.tasks.map(r => [r.id, r]));
  const a = new Set(after.tasks.map(r => r.id));
  const changed = [];
  for (const r of after.tasks) {
    const o = b.get(r.id);
    if (!o) { changed.push({ id: r.id, change: 'entered' }); continue; }
    const dEF = clean(r.EF - o.EF);
    const dES = clean(r.ES - o.ES);
    if (dES !== 0 || dEF !== 0 || o.critical !== r.critical || clean(r.totalFloat - o.totalFloat) !== 0) {
      changed.push({ id: r.id, deltaStart: dES, deltaFinish: dEF, becameCritical: !o.critical && r.critical, leftCritical: o.critical && !r.critical, floatBefore: o.totalFloat, floatAfter: r.totalFloat });
    }
  }
  for (const id of b.keys()) if (!a.has(id)) changed.push({ id, change: 'left' });
  return { durationBefore: before.projectDuration, durationAfter: after.projectDuration, delta: clean(after.projectDuration - before.projectDuration), changed };
}

/** Removes a task and its incident edges (a successor simply loses that predecessor). */
export function deleteTask(tasks, id) {
  return tasks.filter(t => t.id !== id).map(t => ({ ...t, deps: (t.deps ?? []).filter(d => d !== id) }));
}

/**
 * Validates a new FS edge pred -> succ against the STORED graph before it is saved.
 * Returns { ok: true } or { ok: false, reason, cycle? }.
 */
export function canAddDependency(tasks, pred, succ) {
  const byId = new Map(tasks.map(t => [t.id, t]));
  if (pred === succ) return { ok: false, reason: 'SELF_DEPENDENCY' };
  if (!byId.has(pred)) return { ok: false, reason: 'MISSING_PREDECESSOR' };
  if (!byId.has(succ)) return { ok: false, reason: 'MISSING_SUCCESSOR' };
  if ((byId.get(pred).projectId ?? null) !== (byId.get(succ).projectId ?? null)) return { ok: false, reason: 'CROSS_PROJECT_DEPENDENCY' };
  if ((byId.get(succ).deps ?? []).includes(pred)) return { ok: false, reason: 'DUPLICATE_DEPENDENCY' };
  const next = tasks.map(t => (t.id === succ ? { ...t, deps: [...(t.deps ?? []), pred] } : t));
  try { assertStoredGraph(next, { missing: 'zero' }); return { ok: true }; }
  catch (e) {
    if (e instanceof CycleError) return { ok: false, reason: 'CYCLE', cycle: e.cycle };
    if (e instanceof ScheduleInputError) return { ok: false, reason: 'INVALID_GRAPH', issues: e.issues };
    throw e;
  }
}

/** Schedule impact of a status change (e.g. cancel or reopen) without saving it: the "impact preview". */
export function previewStatusChange(tasks, id, status, options = {}) {
  const before = computeSchedule(tasks, { missing: 'zero', ...options });
  const next = tasks.map(t => (t.id === id ? { ...t, status } : t));
  const after = computeSchedule(next, { missing: 'zero', ...options });
  return diffSchedules(before, after);
}

/** Every live task reachable downstream of `id` in the active graph (transitive successors). */
export function downstream(schedule, id) {
  const out = new Set(); const stack = [...(schedule.succ.get(id) ?? [])];
  while (stack.length) { const x = stack.pop(); if (!out.has(x)) { out.add(x); stack.push(...schedule.succ.get(x)); } }
  return [...out];
}

/**
 * Personal views derived from ONE project schedule (there is no per-person critical path):
 *   myCritical      my live tasks on the project critical path
 *   myBlockers      unfinished predecessors of my live tasks (who/what I wait for)
 *   waitingForMe    other people's live tasks that wait on my unfinished tasks
 *   myDownstream    for each of my live tasks, how many live tasks are transitively behind it
 *   suggestedNext   my tasks that are ready (no live predecessor), least float first, then longest
 */
export function personalViews(schedule, user) {
  const row = new Map(schedule.tasks.map(r => [r.id, r]));
  const mine = schedule.tasks.filter(r => r.assignee === user);
  const myIds = new Set(mine.map(r => r.id));
  const myBlockers = [];
  for (const r of mine) for (const p of schedule.preds.get(r.id)) myBlockers.push({ task: r.id, blockedBy: p, owner: row.get(p).assignee });
  const waitingForMe = [];
  for (const r of mine) for (const s of schedule.succ.get(r.id)) if (!myIds.has(s)) waitingForMe.push({ myTask: r.id, waiting: s, owner: row.get(s).assignee });
  return {
    myCritical: mine.filter(r => r.critical).map(r => r.id),
    myBlockers, waitingForMe,
    myDownstream: mine.map(r => ({ task: r.id, downstream: downstream(schedule, r.id).length })),
    suggestedNext: mine.filter(r => schedule.preds.get(r.id).length === 0)
      .sort((a, b) => a.totalFloat - b.totalFloat || b.duration - a.duration || a.id.localeCompare(b.id)).map(r => r.id),
  };
}

/**
 * In-memory simulation of the product consistency boundary (doc 13 §4.3).
 *
 * The stored graph of a project has ONE revision counter, graphRevision. Every schedule-affecting mutation
 * (create/delete task, duration, remaining, status incl. cancel/reopen, dependency add/remove) runs:
 *   prepare(ops): read graph at revision r, apply ops to a copy, validate the whole stored graph (DAG, endpoints,
 *                 durations), check per-task expectedVersion  -> { baseRevision: r, next, ... } or a rejection
 *   commit(p):    compare-and-set: succeeds only if graphRevision is still p.baseRevision; then writes the tasks,
 *                 graphRevision = r + 1, eventSeq + 1. In MongoDB this is ONE transaction:
 *                 projects.updateOne({_id, graphRevision: r}, {$inc:{graphRevision:1, eventSeq:1}}) + task/edge writes
 *                 + project_events insert; matchedCount 0 -> abort -> REVISION_CONFLICT.
 *   mutate(ops):  prepare + commit with a bounded server-side retry (re-validates against the newer graph).
 * Schedules carry inputGraphRevision; saveSchedule() only replaces a schedule computed from an OLDER revision.
 */
export function createGraphStore(tasks) {
  const state = { tasks: new Map(tasks.map(t => [t.id, { ...t, version: 1 }])), graphRevision: 1, eventSeq: 0, schedule: null };
  const events = [];
  const snapshot = () => [...state.tasks.values()].map(t => ({ ...t }));
  const plain = list => list.map(({ version, ...t }) => t);

  function apply(list, op) {
    const byId = new Map(list.map(t => [t.id, t]));
    const at = id => { const t = byId.get(id); if (!t) throw Object.assign(new Error(`NOT_FOUND(${id})`), { code: 'NOT_FOUND' }); return t; };
    if (op.expectedVersion !== undefined && op.taskId && at(op.taskId).version !== op.expectedVersion) {
      throw Object.assign(new Error('VERSION_CONFLICT'), { code: 'VERSION_CONFLICT', current: { ...at(op.taskId) } });
    }
    switch (op.kind) {
      case 'addDependency': {
        const check = canAddDependency(plain(list), op.pred, op.succ);
        if (!check.ok) throw Object.assign(new Error(check.reason), { code: check.reason, cycle: check.cycle });
        return list.map(t => (t.id === op.succ ? { ...t, deps: [...(t.deps ?? []), op.pred], version: t.version + 1 } : t));
      }
      case 'removeDependency':
        at(op.succ);
        return list.map(t => (t.id === op.succ ? { ...t, deps: (t.deps ?? []).filter(d => d !== op.pred), version: t.version + 1 } : t));
      case 'update': // duration, remaining, status (cancel / reopen), assignee ...
        at(op.taskId);
        return list.map(t => (t.id === op.taskId ? { ...t, ...op.patch, version: t.version + 1 } : t));
      case 'create':
        if (byId.has(op.task.id)) throw Object.assign(new Error('DUPLICATE_ID'), { code: 'DUPLICATE_ID' });
        return [...list, { deps: [], ...op.task, version: 1 }];
      case 'delete':
        at(op.taskId);
        return deleteTask(list, op.taskId);
      default: throw new Error(`unknown op ${op.kind}`);
    }
  }

  const store = {
    get graphRevision() { return state.graphRevision; },
    get: id => state.tasks.get(id),
    list: () => plain(snapshot()),
    events,
    prepare(ops) {
      const baseRevision = state.graphRevision;
      try {
        let next = snapshot();
        for (const op of ops) next = apply(next, op);
        assertStoredGraph(plain(next), { missing: 'zero' }); // whole stored graph, every status
        return { ok: true, baseRevision, next, ops };
      } catch (e) {
        const code = e.code ?? (e instanceof CycleError ? 'CYCLE' : e instanceof ScheduleInputError ? 'INVALID_GRAPH' : 'INVALID');
        return { ok: false, code, cycle: e.cycle, current: e.current, error: e.message };
      }
    },
    commit(prepared) {
      if (!prepared.ok) return prepared;
      if (state.graphRevision !== prepared.baseRevision) return { ok: false, code: 'REVISION_CONFLICT', baseRevision: prepared.baseRevision, current: state.graphRevision };
      state.tasks = new Map(prepared.next.map(t => [t.id, t]));
      state.graphRevision += 1;
      const event = { projectSeq: ++state.eventSeq, type: 'GRAPH_CHANGED', graphRevision: state.graphRevision, ops: prepared.ops.map(o => o.kind) };
      events.push(event);
      return { ok: true, graphRevision: state.graphRevision, event };
    },
    mutate(ops, { maxAttempts = 3 } = {}) {
      let last;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        last = store.commit(store.prepare(ops));
        if (last.ok || last.code !== 'REVISION_CONFLICT') return { ...last, attempts: attempt };
      }
      return { ...last, attempts: maxAttempts };
    },
    computeSchedule(options = {}) {
      return computeSchedule(store.list(), { missing: 'zero', ...options, inputGraphRevision: state.graphRevision });
    },
    saveSchedule(schedule) {
      // Conditional replace: project_schedules.updateOne({projectId, inputGraphRevision: {$lt: s.inputGraphRevision}}, s, {upsert})
      if (state.schedule && state.schedule.inputGraphRevision >= schedule.inputGraphRevision) {
        return { ok: false, code: 'STALE_SCHEDULE', stored: state.schedule.inputGraphRevision, offered: schedule.inputGraphRevision };
      }
      state.schedule = schedule;
      return { ok: true };
    },
    get savedSchedule() { return state.schedule; },
  };
  return store;
}

/** Deterministic synthetic layered DAG for performance runs. */
export function syntheticGraph(n, edgesPerNode = 3, seed = 42) {
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  const tasks = [];
  for (let i = 0; i < n; i++) {
    const deps = new Set();
    if (i > 0) for (let k = 0; k < edgesPerNode; k++) deps.add(`T${Math.floor(rnd() * i)}`);
    tasks.push({ id: `T${i}`, duration: 1 + Math.floor(rnd() * 5), deps: [...deps], assignee: `U${i % 25}` });
  }
  return tasks;
}
