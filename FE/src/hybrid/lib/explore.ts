// "Explore next", at the end of a journey: the other work the same code does, besides the way just walked. Every branch
// is a call the flow holds. What it is for is said from what it reaches (data, another system) or from the name its
// author gave it, and which of the two is kept, so the page can say how far it is known. Nothing here is guessed about
// what the analysis did not follow: that is counted (small, unknown, more) and said.
import { isHelper, type FeatureFlow, type FlowBasis, type FlowEdge, type FlowNode } from '../../features/c4/flow.ts';
import type { JourneyStep } from '../../features/c4/journey.ts';
import { codeTitle, humanize } from '../../features/c4/story.ts';

export type Doing = 'read' | 'write' | 'use' | 'call' | 'make' | 'check' | 'get' | 'save' | 'remove' | 'send' | 'shape' | 'count' | 'name';
/** One thing a branch leads to, with what says so: nothing about it is borrowed from another target. */
export interface Reach {
  node: FlowNode;
  /** The calls to it, from the branch's own call to the one that reads, writes or calls it. */
  path: FlowEdge[];
  /** Those of them, and of the way before the branch, that the code makes only under a condition. */
  conditions: FlowEdge[];
  /** The least certain of the calls and boxes on `path`. */
  basis: FlowBasis;
}
export interface Branch {
  /** Two branches can leave by one call and end apart: the call and the last calls to what it leads to. */
  id: string;
  edge: FlowEdge;
  node: FlowNode;
  /** The step of the way that makes the call: following it leaves from there. */
  from: number;
  /** What it leads to, each with its own way there. Told together only when equally certain and under the same conditions. */
  targets: Reach[];
  /** The calls after its own up to the first of `targets`. */
  rest: FlowEdge[];
  /** It is the way just walked. */
  walked: boolean;
  doing: Doing;
  /** What it is done to: the data and systems it reaches first (the nodes of `targets` when traced), and the words of its name. */
  reaches: FlowNode[];
  what: string;
  /** What `doing` rests on: calls that were traced, or only the function's name. */
  by: 'trace' | 'name';
  /** How sure the calls are (of its own call alone when it is known by name): not whether a name is told right, see `by`. */
  basis: FlowBasis;
  /** The calls made only under a condition, the ones on the way before the branch first. */
  conditions: FlowEdge[];
}
export interface Explored {
  branches: Branch[];
  /** The step whose code makes these calls: where to look to change how it works. */
  at?: number;
  /** Calls to small or unnamed functions that lead to nothing of their own, counted and not offered. */
  small: number;
  /** Calls the analysis could not follow to one function. */
  unknown: number;
  /** Branches past the ones offered. */
  more: number;
}
type Drawn = Pick<FeatureFlow, 'nodes' | 'edges'>;

const RANK: Record<FlowBasis, number> = { FACT: 0, INFERENCE: 1, AMBIGUOUS: 2, UNKNOWN: 3 };
const worst = (a: FlowBasis, b: FlowBasis) => RANK[b] > RANK[a] ? b : a;
const VERBS: [Doing, RegExp][] = [
  ['make', /^(render|generate|build|create|make|compose|produce|draw|export)$/], ['check', /^(validate|check|assert|verify|ensure|require|authorize)$/],
  ['get', /^(get|find|load|fetch|read|list|resolve|lookup|query|search|select)$/], ['save', /^(save|store|persist|update|set|insert|upsert|add|record|write|register|mark)$/],
  ['remove', /^(delete|remove|clear|revoke|drop|purge)$/], ['send', /^(send|notify|publish|emit|dispatch|enqueue|deliver)$/],
  ['shape', /^(parse|normalize|normalise|format|convert|map|serialize|sanitize|strip|clean|to|as|encode|decode)$/], ['count', /^(compute|calculate|count|measure|score|sum|estimate)$/],
];
/** Names that say only "do it": the class says what. */
const EMPTY = /^(execute|run|handle|call|invoke|process|perform|start|do|apply)$/i;
const CLASS = /(UseCases?|Service|Repository|Store|Handler|Command|Query|Controller|Client)$/;
/** What these say is more to the point than the data they pass on the way. */
const TELLING: readonly Doing[] = ['make', 'check', 'send', 'count'], STORING: readonly Doing[] = ['save', 'remove'];
/** The boxes that are not work of the server. */
const NOT_CODE: readonly FlowNode['kind'][] = ['screen', 'action', 'endpoint', 'middleware', 'model', 'datastore', 'external'];

/** What a function is for by its own name: `renderReportPdf` makes a report PDF; `GetOrderUseCase.execute` gets an order. */
export function byName(node: Pick<FlowNode, 'name' | 'file'>): { doing: Doing; what: string } {
  const { title, member } = codeTitle(node.name, node.file);
  const own = member && !EMPTY.test(member) ? member : member ? title.replace(CLASS, '') || title : title;
  let words = humanize(own).split(' ').filter(Boolean);
  // `OrgUnitUseCases.remove`: the method says what is done, the class what it is done to.
  if (words.length === 1 && member && own === member && CLASS.test(title)) words = [...words, ...humanize(title.replace(CLASS, '')).split(' ').filter(Boolean)];
  const doing = words.length > 1 ? VERBS.find(([, r]) => r.test(words[0].toLowerCase()))?.[0] : undefined;
  // PDF, API, URL: short names read better in capitals.
  const what = (doing ? words.slice(1) : words).map(w => /^(pdf|api|url|csv|json|html|ai|id|sql|http|otp|svg|png)$/i.test(w) ? w.toUpperCase() : w.toLowerCase()).join(' ');
  return { doing: doing ?? 'name', what };
}

const isReach = (e: FlowEdge) => e.kind.startsWith('DATABASE_') || e.kind === 'EXTERNAL_API';
const doingOf = (e: FlowEdge): Doing => e.kind === 'DATABASE_WRITE' ? 'write' : e.kind === 'DATABASE_READ' ? 'read' : e.kind === 'EXTERNAL_API' ? 'call' : 'use';
const WEIGHT: Partial<Record<Doing, number>> = { write: 0, call: 1, read: 2, use: 3 };

interface Route { node: FlowNode; path: FlowEdge[]; basis: FlowBasis }
const conditional = (path: readonly FlowEdge[]) => path.filter(e => e.condition);
const byText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const ids = (path: readonly FlowEdge[]) => path.map(e => e.id).join('>');
/** Of the ways to one place, the one it is told by: always taken first, then the surest, then by their names, so the order the calls are listed in never matters. */
const better = (a: Pick<Route, 'path' | 'basis'>, b: Pick<Route, 'path' | 'basis'>) =>
  Number(conditional(a.path).length > 0) - Number(conditional(b.path).length > 0) || RANK[a.basis] - RANK[b.basis] || byText(ids(a.path), ids(b.path));
/** Said under the same conditions: the same tests at the same places. */
const under = (conditions: readonly FlowEdge[]) => conditions.map(e => `${e.source}|${e.condition}`).join('&');

const branch = (b: Omit<Branch, 'id' | 'rest'>): Branch => ({ ...b, id: [b.edge.id, ...b.targets.map(t => t.path.at(-1)!.id)].join('|'), rest: b.targets[0].path.slice(1) });

/**
 * What one call does: what it reaches in the fewest calls, or its name when it reaches nothing or its name tells more.
 * Targets equally near are one branch only when equally certain and under the same conditions. `before`: the way up to
 * the call, whose conditions hold for all of it.
 */
export function branchesOf(flow: Drawn, edge: FlowEdge, from: number, passed: ReadonlySet<string> = new Set(), before: readonly FlowEdge[] = []): Branch[] {
  const byId = new Map(flow.nodes.map(n => [n.id, n])), node = byId.get(edge.target);
  if (!node) return [];
  const named = byName(node), lead = conditional(before), base = { edge, node, from, walked: false, what: named.what };
  // A store under a model is where it is kept, not something more that is reached.
  const counts = (e: FlowEdge) => isReach(e) && byId.has(e.target) && !(e.kind === 'DATABASE_ACCESS' && byId.get(e.source)?.kind === 'model');
  const seen = new Set([...passed, node.id]), own: Route = { node, path: [edge], basis: worst(edge.basis, node.basis) };
  let ring: Route[] = [own], hits: Route[] = counts(edge) ? [own] : [];
  const last = (r: Route) => r.path[r.path.length - 1];
  // A function whose name says it stores or removes often reads first: the reading is not what it is for.
  const stores = STORING.includes(named.doing), enough = () => hits.some(h => !stores || last(h).kind === 'DATABASE_WRITE');
  while (!enough() && ring.length) {
    const next = new Map<string, Route>();
    for (const r of ring) for (const e of flow.edges) {
      const to = byId.get(e.target);
      if (e.source !== r.node.id || e.kind === 'MIDDLEWARE' || !to) continue;
      const route = { node: to, path: [...r.path, e], basis: worst(r.basis, worst(e.basis, to.basis)) };
      if (counts(e)) hits.push(route);
      else if (!seen.has(to.id) && !(next.has(to.id) && better(next.get(to.id)!, route) <= 0)) next.set(to.id, route);
    }
    for (const id of next.keys()) seen.add(id);
    ring = [...next.values()];
  }
  // The nearest first, and of the equally near the one that changes something; for what stores, the storing.
  const order = (h: Route) => (stores && last(h).kind === 'DATABASE_WRITE' ? 0 : 10 * h.path.length) + WEIGHT[doingOf(last(h))]!;
  hits = hits.sort((a, b) => order(a) - order(b) || better(a, b));
  const first = hits[0], same = new Map<string, Route>();
  for (const h of hits) if (doingOf(last(h)) === doingOf(last(first)) && h.path.length === first.path.length && !same.has(h.node.id)) same.set(h.node.id, h);
  const reaches = [...same.values()].sort((a, b) => byText(a.node.name, b.node.name) || byText(a.node.id, b.node.id));
  const told = first && (TELLING.includes(named.doing) ? first.path.length > 1 : stores && (first.path.length > 2 || last(first).kind !== 'DATABASE_WRITE'));
  // A bare verb (`save()`) is done to what it reaches, when that is one thing.
  if (told && reaches.length === 1 && /^[a-z]+$/.test(codeTitle(node.name, node.file).member ?? '')) base.what = humanize(reaches[0].node.name.replace(/Model$/, '')).toLowerCase();
  const target = (r: Route): Reach => ({ ...r, conditions: [...lead, ...conditional(r.path)] });
  if (!first || told) { const t = target({ ...own, basis: edge.basis }); return [branch({ ...base, doing: named.doing, by: 'name', basis: t.basis, conditions: t.conditions, reaches: reaches.map(r => r.node), targets: [t] })]; }
  const groups = new Map<string, Reach[]>();
  for (const t of reaches.map(target)) { const k = `${under(t.conditions)}#${t.basis}`; groups.set(k, [...(groups.get(k) ?? []), t]); }
  return [...groups.values()].map(g => branch({ ...base, doing: doingOf(last(first)), by: 'trace', basis: g[0].basis, conditions: g[0].conditions, reaches: g.map(t => t.node), targets: g }));
}
/** The first of `branchesOf`. */
export const branchOf = (flow: Drawn, edge: FlowEdge, from: number, passed?: ReadonlySet<string>): Branch | undefined => branchesOf(flow, edge, from, passed)[0];

/** The branch a way took by the call into step `at`: told by where this way ends, and by nothing it did not pass. */
export function walkedBranch(flow: Drawn, steps: readonly JourneyStep[], at: number): Branch | undefined {
  const via = steps[at]?.via, end = steps[steps.length - 1], before = steps.slice(1, at).flatMap(s => s.via ?? []);
  if (!via) return undefined;
  const own = branchesOf(flow, via, at - 1, new Set(), before)[0];
  if (!own || !isReach(end.via!)) return own && { ...own, walked: true };
  const after = steps.slice(at), path = after.map(s => s.via!), basis = after.reduce<FlowBasis>((b, s) => worst(b, worst(s.via!.basis, s.node.basis)), 'FACT');
  const target = { node: end.node, path, basis, conditions: [...conditional(before), ...conditional(path)] };
  return branch({ ...own, walked: true, doing: doingOf(end.via!), by: 'trace', basis, conditions: target.conditions, reaches: [end.node], targets: [target] });
}

/** What the code of a way does: at most `limit` branches, the way walked among them, the ones that reach something first. */
export function explore(flow: Drawn, steps: readonly JourneyStep[], limit = 3): Explored {
  const byId = new Map(flow.nodes.map(n => [n.id, n])), onWay = new Set(steps.map(s => s.node.id)), taken = new Set<string>(), found: Branch[] = [];
  const works = (s: JourneyStep) => !s.node.id.startsWith('ui-') && !NOT_CODE.includes(s.node.kind);
  let small = 0, unknown = 0;
  steps.forEach((s, i) => {
    if (!works(s)) return;
    const before = steps.slice(1, i + 1).flatMap(x => x.via ?? []), passed = new Set(steps.slice(0, i + 1).map(x => x.node.id));
    // Of two calls to one function, the one always made speaks for it.
    for (const e of [...s.branches].sort((a, b) => better({ path: [a], basis: a.basis }, { path: [b], basis: b.basis }))) {
      const node = byId.get(e.target);
      if (!node || onWay.has(e.target) || taken.has(e.target) || node.kind === 'datastore') continue;
      taken.add(e.target);
      if (node.kind === 'unresolved' || node.basis === 'AMBIGUOUS' || node.basis === 'UNKNOWN' || e.basis === 'AMBIGUOUS' || e.basis === 'UNKNOWN') { unknown++; continue; }
      const all = branchesOf(flow, e, i, passed, before), b = all[0];
      if (!b) continue;
      if (b.by === 'name' && !b.reaches.length && (node.name.startsWith('(') || (isHelper(node, flow) && b.doing !== 'make') || (['name', 'shape'].includes(b.doing) && node.file === s.node.file))) { small++; continue; }
      found.push(...all);
    }
  });
  // Where the work is split: the code that makes the most of these calls. Its call on the way is part of the picture,
  // so the whole of the work is seen and not only what was missed.
  const from = (i: number) => found.filter(b => b.from === i).length;
  const split = found.length ? steps.reduce((best, _, i) => from(i) && from(i) >= (best < 0 ? 0 : from(best)) ? i : best, -1) : -1, via = steps[split + 1]?.via;
  const leads = steps.findLastIndex(s => works(s) && (s.node.kind === 'handler' || ['controller', 'use-case', 'service'].includes(s.node.role ?? '')));
  const at = split >= 0 ? split : leads >= 0 ? leads : steps.findLastIndex(works);
  const walked = split >= 0 && via ? walkedBranch(flow, steps, split + 1) : undefined;
  if (walked) found.push(walked);
  const line = (b: Branch) => b.edge.at?.line ?? Number.POSITIVE_INFINITY;
  const calls = (b: Branch) => flow.edges.filter(e => e.source === b.node.id).length;
  const weight = (b: Branch) => (b.walked ? 1e4 : 0) + (b.reaches.length ? 1e3 : 0) + (b.doing === 'name' ? 0 : 500) + Math.min(calls(b), 99);
  // Two that would read the same are one card; the other is counted. One call told in two (its targets differ in how they
  // are known) counts once, as long as there is room for one more card.
  const key = (b: Branch) => `${b.doing}|${b.by === 'trace' ? b.reaches.map(n => n.id).sort().join() : b.what}`, kept = new Map<string, Branch>();
  const offered = new Set<string>();
  for (const b of [...found].sort((x, y) => weight(y) - weight(x) || line(x) - line(y) || byText(x.id, y.id))) {
    if (kept.has(key(b)) || kept.size > limit || (!offered.has(b.edge.id) && offered.size >= limit)) continue;
    kept.set(key(b), b); offered.add(b.edge.id);
  }
  // Only the way itself: there is nothing further to go to.
  const branches = [...kept.values()].sort((a, b) => a.from - b.from || line(a) - line(b) || byText(a.id, b.id)), others = branches.some(b => !b.walked);
  return { branches: others ? branches : [], at: at >= 0 ? at : undefined, small, unknown, more: others ? found.length - branches.length : 0 };
}
