import { cycles } from './queries.ts';
import type { GraphEdge } from './queries.ts';

/**
 * When a drawing has too many arrows to read at once (UX-20261216-02, Q-25), and which cards depend on each other in a
 * loop (Q-24). The thresholds are an ASSUMPTION about readability, not a measured result: a map with many arrows, or a
 * small map where each box has several, is "dense". On a dense map the viewer fades every arrow until a box is selected
 * or pointed at; nothing is hidden, and "Show all clearly" brings them back at their usual strength.
 */
export const DENSE_EDGES = 40;
/** A smaller map is dense too when its boxes have this many arrows each, on average. */
export const DENSE_SMALL_EDGES = 20;
export const DENSE_RATIO = 3;

export function isDense(nodes: number, edges: number): boolean {
  return edges >= DENSE_EDGES || (edges >= DENSE_SMALL_EDGES && nodes > 0 && edges / nodes >= DENSE_RATIO);
}

/** One group of boxes that depend on each other, directly or through each other: drawn as the label "L1 · 9 components". */
export interface LoopGroup { n: number; members: string[] }

/**
 * The loop groups of a drawing, numbered biggest first (ties by their first id), so the same drawing always gets the same
 * numbers. The arrows inside a group are no longer red (red is kept for the arrows suggested for review while a loop issue
 * is shown); the label on each card says which loop it is in.
 */
export function loopGroups(edges: GraphEdge[]): LoopGroup[] {
  return cycles(edges)
    .sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]))
    .map((members, i) => ({ n: i + 1, members }));
}
