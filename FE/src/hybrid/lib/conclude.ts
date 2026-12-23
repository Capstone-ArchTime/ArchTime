// The end of a journey, in words, made from what was traced and nothing else. Three things are kept apart: whether a
// call is always made (a condition in the code), how sure the analysis is of it, and whether what it is for was traced
// or only told from a function's name. A real call can still carry a misleading name, so names are never put among the
// things found: they get a sentence of their own that says so.
import type { FlowEdge, FlowNode } from '../../features/c4/flow.ts';
import type { JourneyStep } from '../../features/c4/journey.ts';
import { humanize } from '../../features/c4/story.ts';
import type { Branch, Reach } from './explore.ts';
import { within } from './journey.ts';

/** The words of JOURNEY (pilot/words.ts), in one language. */
export type Say = (key: any, params?: Record<string, string | number>) => string;
/** What a note the team checked calls a part, when it names it. */
export type Named = (n: FlowNode) => { what: string } | undefined;

export const reachName = (n: FlowNode, named: Named) => named(n)?.what ?? humanize(n.name.replace(/Model$/, ''));

/** What a branch is called: from what it reaches, or the words of its name, which are then quoted. */
export function told(j: Say, b: Branch, named: Named): string {
  const names = [...new Set(b.reaches.map(n => reachName(n, named)))];
  // Up to three are all named; of more, two and how many are left.
  const what = b.by === 'name' || !names.length ? `“${b.what}”` : names.length > 3 ? j('nMore', { what: names.slice(0, 2).join(', '), n: names.length - 2 }) : inList(j, names);
  return j(`t_${b.doing}`, { what: named(b.node)?.what ?? what });
}
const inList = (j: Say, xs: readonly string[]) => xs.reduce((all, x, i) => !i ? x : `${all}${i === xs.length - 1 ? j('and') : ', '}${x}`, '');

/** Only the name of a function says what it does. */
export const guessed = (b: Branch, named: Named) => b.by === 'name' && !named(b.node);

/** How a branch is known. `full`: also how the call itself is known when its purpose is told from a name. */
export function known(j: Say, b: Branch, named: Named, full = false): string {
  const parts = b.by === 'trace' ? [j(`b_${b.basis}`)] : [j(guessed(b, named) ? 'b_name' : 'b_note'), full || b.basis !== 'FACT' ? j(`bc_${b.basis}`) : ''];
  return [...parts, b.conditions.length ? j('b_when') : ''].filter(Boolean).join(' · ');
}

/** The calls that prove a branch, in the order they are made: the conditional ones before it, then the way to each target. */
export function proofOf(b: Branch, targets: readonly Reach[] = b.targets): FlowEdge[] {
  const path = targets.flatMap(t => t.path), own = new Set(path.map(e => e.id)), before = targets.flatMap(t => t.conditions).filter(e => !own.has(e.id));
  return [...new Map([...before, ...path].map(e => [e.id, e])).values()];
}

export interface Conclusion {
  /** What was found, in one sentence. */
  says: string;
  /** What only function names suggest, in a sentence that says so. */
  suggests?: string;
  /** Calls the whole of it hangs on, made only under a condition. */
  lead: FlowEdge[];
}

const isRequest = (s: JourneyStep) => s.node.kind === 'endpoint';
const unsure = (b: { basis: string }) => b.basis === 'AMBIGUOUS' || b.basis === 'UNKNOWN';

/**
 * The answer, from the way walked and the branches beside it. `way`: how it starts, the request, how many steps the
 * server takes and how it ends, in the words of the journey's own scenes.
 */
export function conclude(j: Say, { steps, branches, way, named }: { steps: readonly JourneyStep[]; branches: readonly Branch[]; way: { start?: string; request?: string; server: number; end?: string }; named: Named }): Conclusion {
  const asked = steps.findIndex(isRequest), first = Math.min(...branches.map(b => b.from), steps.length - 1);
  // Up to the request, or to where the work splits when that comes later: a condition there holds for all that is said.
  const upTo = branches.length ? Math.max(first, asked) : asked;
  const lead = steps.slice(1, upTo + 1).flatMap(s => s.via?.condition ? [s.via] : []), shared = new Set(lead.map(e => e.id));
  const alone = (b: Branch) => b.conditions.some(e => !shared.has(e.id));
  // Two that read (or both store) are one thing done to more: "reads A and B".
  const list = (bs: readonly Branch[]) => {
    const one: Branch[] = [];
    for (const b of bs) { const i = b.by === 'trace' && !named(b.node) ? one.findIndex(o => o.by === 'trace' && o.doing === b.doing && !named(o.node)) : -1; if (i < 0) one.push(b); else one[i] = { ...one[i], reaches: [...one[i].reaches, ...b.reaches] }; }
    return inList(j, one.map(b => within(told(j, b, named))));
  };
  const found = branches.filter(b => !guessed(b, named) && b.doing !== 'name'), names = branches.filter(b => guessed(b, named) && b.doing !== 'name');
  const sure = found.filter(b => !unsure(b)), always = sure.filter(b => !alone(b)), sometimes = sure.filter(alone), maybe = found.filter(unsure);

  const parts = [way.start, way.request].filter((x): x is string => !!x);
  let tail = '';
  if (found.length) {
    if (always.length) parts.push(j('does', { list: list(always) }));
    if (sometimes.length) { if (always.length) tail += `; ${j('alsoIf', { list: list(sometimes) })}`; else parts.push(j('doesIf', { list: list(sometimes) })); }
    if (maybe.length) { if (sure.length) tail += `; ${j('alsoMaybe', { list: list(maybe) })}`; else parts.push(j('doesMaybe', { list: list(maybe) })); }
  } else {
    // No branch beside it: the way itself is the answer, in the words of its own scenes.
    if (way.server) parts.push(j('through', { count: way.server }));
    const after = steps.slice(upTo + 1), last = steps[steps.length - 1];
    if (way.end) parts.push(j(after.some(s => unsure(s.node) || (s.via && unsure(s.via))) ? 'thenMaybe' : after.some(s => s.via?.condition) ? 'thenIf' : 'then', { what: way.end }));
    else if (last?.via?.condition && !shared.has(last.via.id)) tail += `; ${j('someIf')}`;
  }
  const text = `${parts.join(', ')}${tail}`, whole = lead.length ? j('ifLead', { what: text }) : text;
  return {
    says: `${whole.charAt(0).toLocaleUpperCase()}${whole.slice(1)}.`, lead,
    suggests: names.length ? j(names.some(alone) ? 'suggestsIf' : 'suggests', { count: names.length, list: list(names) }) : undefined,
  };
}

/** The reader has already gone this way: one of the ways they were on makes the call and gets to the same end. */
export const wentTo = (went: readonly (readonly string[])[], b: Branch, t: Reach = b.targets[0]) => went.some(path => path.includes(b.edge.id) && path.includes(t.path[t.path.length - 1].id));
