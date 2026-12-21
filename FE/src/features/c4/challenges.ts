// Light challenges on a component diagram: questions answered by clicking the drawing itself, each answer read from the
// same snapshot the drawing shows (a route declared in the code, the lines into a component, a pair of lines both ways).
// Nothing here is scored for anyone else; it lets a newcomer check they can read the map. Pure, so it is unit-testable.

import type { ComponentView, C4Relationship } from './types.ts';

export type Route = { method: string; path: string; file: string; line: number; handler?: string; calls: number };
export type Challenge =
  | { kind: 'owner'; route: Route; answer: string }
  | { kind: 'impact'; target: string; answers: string[] }
  | { kind: 'cycle'; answers: string[] };
export type Pick = { type: 'node' | 'edge'; id: string };
export type Outcome =
  | { status: 'right'; found: string[]; done: true }
  | { status: 'found'; found: string[]; done: boolean }
  | { status: 'again'; found: string[]; done: false }
  | { status: 'wrong'; reason: 'not-owner' | 'not-user' | 'itself' | 'one-way' | 'want-box' | 'want-line'; found: string[]; done: false };
export type Shown = { nodes: ReadonlySet<string>; edges: ReadonlySet<string> };

const routeKey = (r: { method: string; path: string }) => `${r.method} ${r.path}`;
const segments = (path: string) => path.split('/').filter(Boolean).length;
const pick = <T>(list: T[], round: number) => list.length ? list[((round % list.length) + list.length) % list.length] : undefined;

/** Lines that have a line back between the same two boxes, both drawn. */
export function twoWay(relationships: C4Relationship[], shown: Shown) {
  const drawn = relationships.filter(r => shown.edges.has(r.id) && r.source !== r.target);
  return drawn.filter(r => drawn.some(b => b.source === r.target && b.target === r.source));
}

/**
 * Up to three challenges on what is drawn now; `round` picks another question of each kind. A kind with no fair
 * question on this drawing (no route only one component declares, no component used by two or more, no line both
 * ways) is left out.
 */
export function makeChallenges(view: ComponentView, shown: Shown, round = 0): Challenge[] {
  const out: Challenge[] = [];
  const own = view.components.filter(c => shown.nodes.has(c.id));
  // Who declares each route, across the whole container: a route two components declare has no single answer.
  const declared = new Map<string, number>();
  for (const c of view.components) for (const r of c.interface?.provides ?? []) declared.set(routeKey(r), (declared.get(routeKey(r)) ?? 0) + 1);
  const routes = own.flatMap(c => (c.interface?.provides ?? []).filter(r => declared.get(routeKey(r)) === 1).map(r => ({ route: r, answer: c.id })))
    // Routes the other side really calls first (the ones a newcomer meets in the app), then short ones: easy to read.
    .sort((a, b) => b.route.calls - a.route.calls || segments(a.route.path) - segments(b.route.path) || routeKey(a.route).localeCompare(routeKey(b.route)));
  // Never two questions in a row about the same component.
  const owners: typeof routes = [];
  for (const r of routes) if (!owners.some(o => o.answer === r.answer)) owners.push(r);
  const owner = pick(owners, round);
  if (owner) out.push({ kind: 'owner', ...owner });

  const lines = view.relationships.filter(r => shown.edges.has(r.id) && r.source !== r.target && shown.nodes.has(r.source));
  const usersOf = (id: string) => [...new Set(lines.filter(r => r.target === id).map(r => r.source))].sort();
  const targets = own.map(c => ({ id: c.id, users: usersOf(c.id) })).filter(t => t.users.length >= 2 && t.users.length <= 5)
    .sort((a, b) => Math.abs(a.users.length - 3) - Math.abs(b.users.length - 3) || a.id.localeCompare(b.id));
  const target = pick(targets, round);
  if (target) out.push({ kind: 'impact', target: target.id, answers: target.users });

  const both = twoWay(view.relationships, shown);
  if (both.length) out.push({ kind: 'cycle', answers: both.map(r => r.id).sort() });
  return out;
}

/** What a click on the drawing means for the challenge, given the answers found so far. */
export function judge(challenge: Challenge, choice: Pick, found: readonly string[]): Outcome {
  const kept = [...found];
  if (challenge.kind === 'owner') {
    if (choice.type !== 'node') return { status: 'wrong', reason: 'want-box', found: kept, done: false };
    return choice.id === challenge.answer ? { status: 'right', found: [choice.id], done: true } : { status: 'wrong', reason: 'not-owner', found: kept, done: false };
  }
  if (challenge.kind === 'impact') {
    if (choice.type !== 'node') return { status: 'wrong', reason: 'want-box', found: kept, done: false };
    if (choice.id === challenge.target) return { status: 'wrong', reason: 'itself', found: kept, done: false };
    if (!challenge.answers.includes(choice.id)) return { status: 'wrong', reason: 'not-user', found: kept, done: false };
    if (kept.includes(choice.id)) return { status: 'again', found: kept, done: false };
    const next = [...kept, choice.id];
    return { status: 'found', found: next, done: challenge.answers.every(a => next.includes(a)) };
  }
  if (choice.type !== 'edge') return { status: 'wrong', reason: 'want-line', found: kept, done: false };
  return challenge.answers.includes(choice.id) ? { status: 'right', found: [choice.id], done: true } : { status: 'wrong', reason: 'one-way', found: kept, done: false };
}

/** The folder of a file, for a first hint that narrows the search without naming the answer. */
export const folderOf = (file: string) => file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : file;
