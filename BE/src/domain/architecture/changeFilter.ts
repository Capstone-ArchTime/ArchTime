// Change reporting v2 (2026-12-03, docs/v2-protocol-draft.md §5). In the C11 evaluation most false change reports were
// additions and removals of components with fewer than five files (RQ2 precision 0.20 for those, 0.76 from five files up),
// and part of the rest were components that appeared and vanished again one milestone later. This filter turns such
// reports into "kept" with a reason, so they stay visible but are not counted as architectural changes. The threshold
// was read off the test-set labels and must be chosen again on the v2 development set; DEFAULT_CHANGE_FILTER is the
// starting value, not a tuned one. Pure; v1 (matchComponents/trackLineages) is unchanged.

import type { ChangeKind, ComponentChange, ComponentMatching, MatchComponent } from './matching.js';

export interface ChangeFilterOptions {
  /** Added/removed components smaller than this are reported as kept with reason "minor". 0 turns this off. */
  minFiles: number;
  /** An addition undone by a removal of the same component at the next step is reported as kept with reason "transient". */
  suppressFlicker: boolean;
}

export const DEFAULT_CHANGE_FILTER: ChangeFilterOptions = { minFiles: 5, suppressFlicker: true };

export interface FilterStep { before: MatchComponent[]; after: MatchComponent[]; matching: ComponentMatching }

const KINDS: ChangeKind[] = ['kept', 'renamed', 'split', 'merged', 'restructured', 'removed', 'added'];

function summaryOf(changes: ComponentChange[]): Record<ChangeKind, number> {
  const summary = Object.fromEntries(KINDS.map(k => [k, 0])) as Record<ChangeKind, number>;
  for (const c of changes) summary[c.kind]++;
  return summary;
}

/** Applies the filter to consecutive matchings (steps[i].after is steps[i+1].before). Returns new matchings. */
export function filterChangeSteps(steps: FilterStep[], options: Partial<ChangeFilterOptions> = {}): ComponentMatching[] {
  const o = { ...DEFAULT_CHANGE_FILTER, ...options };
  const sized = (components: MatchComponent[]) => new Map(components.map(c => [c.id, new Set(c.memberIds).size]));
  const filtered = steps.map(step => {
    const before = sized(step.before), after = sized(step.after);
    return step.matching.changes.map((c): ComponentChange => {
      if (o.minFiles <= 0) return c;
      const size = c.kind === 'added' ? after.get(c.after[0]) : c.kind === 'removed' ? before.get(c.before[0]) : undefined;
      return size !== undefined && size < o.minFiles ? { kind: 'kept', before: c.before, after: c.after, reason: 'minor' } : c;
    });
  });
  if (o.suppressFlicker) {
    for (let i = 0; i + 1 < filtered.length; i++) {
      const removedNext = new Set(filtered[i + 1].filter(c => c.kind === 'removed').map(c => c.before[0]));
      const flicker = new Set(filtered[i].filter(c => c.kind === 'added' && removedNext.has(c.after[0])).map(c => c.after[0]));
      if (!flicker.size) continue;
      filtered[i] = filtered[i].map(c => (c.kind === 'added' && flicker.has(c.after[0]) ? { kind: 'kept', before: c.before, after: c.after, reason: 'transient' } : c));
      filtered[i + 1] = filtered[i + 1].map(c => (c.kind === 'removed' && flicker.has(c.before[0]) ? { kind: 'kept', before: c.before, after: c.after, reason: 'transient' } : c));
    }
  }
  return steps.map((step, i) => ({ ...step.matching, changes: filtered[i], summary: summaryOf(filtered[i]) }));
}
