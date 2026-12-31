// How a finding lives from commit to commit (UC-41). The same problem is found again in every later commit until somebody
// changes the code, so what was decided about it, and whether it was fixed, must follow the history of the code and not
// the calendar: two commits a minute apart may sit on different branches.
//
// The history is each snapshot's base: the nearest mined commit on its first-parent line (domain/mining/baseline.ts).
//   - A decision passes from a commit to the commits built on it, as long as each of them still has the problem. A merge is
//     built on all its parents: which of them Git calls the first depends on who merged (goingOn).
//   - A problem is resolved by the first commit without it whose own changes explain that it is gone (removalExplained).
//     A commit that did not touch the files behind it, or that another extractor version read, proves nothing.
//   - A commit of a feature branch never resolves a problem of the default branch: the merge does.
//
// Pure and deterministic, like conformance.ts.

import type { ImportRef } from "./conformance.js";

export interface LineageStep {
  /** Snapshot id. */
  id: string;
  /** Short hash. */
  hash: string;
  fullHash: string;
  date: Date;
  /** Full hash of the base; null when there is none, or when it is not known. */
  base: string | null;
  /** False when another extractor version read the base: a dependency that is gone may just be read differently. */
  comparable: boolean;
  /** Not comparable, but the base was read again by this commit's extractor (IConformanceSnapshots.baseReading). */
  baseReadAgain?: boolean;
  /** On the default branch's first-parent line; null when mining has not read that line. */
  onDefault: boolean | null;
  branches: string[];
  /** What a merge brought in: full hashes of the nearest mined commits its other parents reach, those the base has left out. */
  merged?: string[];
  /** Snapshots of the same commit before the history was rewritten (amend, rebase): no longer in it. Newest first. */
  rewrote?: string[];
}

export class Lineage {
  private readonly byFull = new Map<string, LineageStep>();
  private readonly byId = new Map<string, LineageStep>();
  private readonly childrenOf = new Map<string, LineageStep[]>();
  private readonly mergesOf = new Map<string, LineageStep[]>();

  constructor(steps: readonly LineageStep[]) {
    for (const step of steps) {
      this.byId.set(step.id, step);
      if (step.fullHash && !this.byFull.has(step.fullHash)) this.byFull.set(step.fullHash, step);
    }
    for (const step of steps) for (const hash of step.merged ?? []) this.mergesOf.set(hash, [...this.mergesOf.get(hash) ?? [], step]);
    for (const step of steps) {
      if (!step.base || step.base === step.fullHash) continue;
      const list = this.childrenOf.get(step.base) ?? [];
      list.push(step);
      this.childrenOf.set(step.base, list);
    }
  }

  step(id: string): LineageStep | null { return this.byId.get(id) ?? null; }
  byHash(fullHash: string): LineageStep | null { return this.byFull.get(fullHash) ?? null; }
  baseOf(step: LineageStep): LineageStep | null { return step.base && step.base !== step.fullHash ? this.byFull.get(step.base) ?? null : null; }
  children(step: LineageStep): LineageStep[] { return this.childrenOf.get(step.fullHash) ?? []; }
  /** The mined commits a merge brought in beside its base. */
  mergedInto(step: LineageStep): LineageStep[] { return (step.merged ?? []).flatMap(hash => this.byFull.get(hash) ?? []); }
  /** The merges that brought this commit in. */
  merges(step: LineageStep): LineageStep[] { return this.mergesOf.get(step.fullHash) ?? []; }
  find(hash: string): LineageStep | null { return this.byFull.get(hash) ?? [...this.byId.values()].find(s => s.hash === hash.slice(0, 7)) ?? null; }

  /** The step and everything it is built on, through every parent (ids). */
  reach(step: LineageStep): Set<string> {
    const seen = new Set<string>(), queue = [step];
    while (queue.length) {
      const next = queue.pop()!;
      if (seen.has(next.id)) continue;
      seen.add(next.id);
      const base = this.baseOf(next);
      queue.push(...(base ? [base] : []), ...this.mergedInto(next));
    }
    return seen;
  }

  /** The step's ancestors, nearest first. */
  *ancestors(step: LineageStep): Generator<LineageStep> {
    const seen = new Set([step.id]);
    for (let current = this.baseOf(step); current && !seen.has(current.id); current = this.baseOf(current)) {
      seen.add(current.id);
      yield current;
    }
  }

  /** Every step built on this one, on any branch. */
  descendants(step: LineageStep): LineageStep[] {
    const out: LineageStep[] = [], seen = new Set([step.id]);
    const queue = [...this.children(step), ...this.merges(step)];
    while (queue.length) {
      const next = queue.pop()!;
      if (seen.has(next.id)) continue;
      seen.add(next.id);
      out.push(next);
      queue.push(...this.children(next), ...this.merges(next));
    }
    return out;
  }

  /** What a commit is built on before the commit itself; otherwise the order given (author dates may disagree with the history). */
  ordered<T extends { id: string }>(items: readonly T[]): T[] {
    const wanted = new Map(items.map(i => [i.id, i]));
    const met = new Set<string>(), done = new Set<string>();
    const out: T[] = [];
    for (const item of items) {
      const stack = [item];
      while (stack.length) {
        const current = stack[stack.length - 1];
        if (!met.has(current.id)) {
          met.add(current.id);
          const step = this.step(current.id), base = step ? this.baseOf(step) : null;
          // The base last, so that it is taken from the stack first.
          for (const parent of step ? [...this.mergedInto(step), ...(base ? [base] : [])] : []) {
            const before = wanted.get(parent.id);
            if (before && !met.has(before.id)) stack.push(before);
          }
          if (stack[stack.length - 1] !== current) continue;
        }
        stack.pop();
        if (done.has(current.id)) continue;
        done.add(current.id);
        out.push(current);
      }
    }
    return out;
  }
}

/** One parent of a commit that has the problem: since when it was on the default branch, if it ever was, and what it is built on. */
export interface ParentWithProblem { base: boolean; onDefaultSince: Date | null; reach: ReadonlySet<string> }
/** A commit that had fixed the problem, in the history of the commit looked at. */
export interface EarlierFix { id: string; hash: string; onDefaultSince: Date | null }

/**
 * Of the parents that have a problem a commit still has, those it goes on from: the one that was on the default branch
 * first comes first, whatever its place in the merge. A parent is left out when the commit also has, from another side, a
 * commit that had fixed the problem: then the merge brings back what was gone (`backAfter`), and that is a new question.
 * A fix made on a branch says nothing about the default branch, which had the problem all along.
 */
export function goingOn<T extends ParentWithProblem>(parents: readonly T[], fixes: readonly EarlierFix[]): { from: T[]; backAfter: string | null } {
  let backAfter: string | null = null;
  const from = parents.filter(p => {
    const fix = fixes.find(f => !p.reach.has(f.id) && (f.onDefaultSince
      ? !p.onDefaultSince || f.onDefaultSince <= p.onDefaultSince
      : !p.base && !p.onDefaultSince));
    if (fix) backAfter = fix.hash;
    return !fix;
  });
  const since = (p: T) => p.onDefaultSince?.getTime() ?? Infinity;
  from.sort((a, b) => (since(a) === since(b) ? Number(b.base) - Number(a.base) : since(a) - since(b)));
  return { from, backAfter: from.length ? null : backAfter };
}

/**
 * Whether `later`, built on `earlier`, may say that a problem of `earlier` is fixed: both are on the default branch, or
 * neither is and mining read them from the same branch. A feature commit says nothing about the branch it left.
 */
export function sameLine(earlier: LineageStep, later: LineageStep): boolean {
  if (earlier.onDefault || later.onDefault) return !!earlier.onDefault && !!later.onDefault;
  return earlier.branches.some(b => later.branches.includes(b));
}

/** What a stored check depends on in the history; when it changes (a gap was mined, a branch was merged) the commit is checked again. */
export const lineageKey = (step: LineageStep | null) =>
  step ? [step.base ?? "", step.comparable ? "" : step.baseReadAgain ? "r" : "x", step.onDefault === null ? "?" : step.onDefault ? "d" : "b", ...[...step.merged ?? []].sort()].join("|") : "";
/** Whether a stored place (lineageKey) was on the default branch. */
export const wasOnDefault = (place: string | undefined) => place?.split("|")[2] === "d";

export interface VanishedFinding { type: string; imports: ImportRef[]; importCount: number; files: string[] }

/**
 * Whether the files changed between two commits explain that a problem of the first is not in the second.
 * `changed` null: not known. A dependency that had to go: every import behind it has a changed end. A dependency that
 * had to come (`added` holds its imports now): one of them has. Anything else (a file the scan missed, an import that
 * stopped resolving) leaves the problem open. Whether the dependency is still there in another way is asked first
 * (indirectReach.ts).
 */
export function removalExplained(finding: VanishedFinding, changed: ReadonlySet<string> | null, added: readonly ImportRef[] = []): boolean {
  if (!changed || !changed.size) return false;
  if (finding.type === "missing-required-dependency") return added.some(i => changed.has(i.from) || changed.has(i.to));
  if (finding.type === "convention") return false; // about one commit's message, which no later commit changes
  if (!finding.files.length) return false;
  if (!finding.imports.every(i => changed.has(i.from) || changed.has(i.to))) return false;
  // Imports beyond the stored ones are known by their importing file only.
  const shown = new Set(finding.importCount > finding.imports.length ? [] : finding.imports.map(i => i.from));
  return finding.files.every(f => changed.has(f) || shown.has(f));
}
