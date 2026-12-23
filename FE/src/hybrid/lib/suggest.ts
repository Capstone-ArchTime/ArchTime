// Which feature to offer a newcomer first. A page's opening request reads the same on every page ("loads X when the page
// opens"), so it comes last; a button people can see comes before it. Nothing is renamed: the words stay those of the
// evidence (journey-words) or of a checked note.
import { noteFor, sectionFeature, type JourneyNote } from '../../features/c4/journey-notes.ts';
import type { Feature } from '@/features/c4/story';

/** 0: a checked note names it. 1: a visible label and a confirmed endpoint. 2: a visible label. 3: an action of this page. 4: the page opening. 5: an endpoint alone. */
export function tierOf(f: Feature, notes: readonly JourneyNote[]): number {
  if (noteFor(f.entry.method, f.entry.path, notes)) return 0;
  if (f.from === 'endpoint') return 5;
  const label = f.trigger === 'action' && f.action?.labelSource === 'text' && !!f.action.name.trim();
  if (label) return f.call?.agreement === 'agrees' ? 1 : 2;
  return f.trigger === 'action' ? 3 : 4;
}

/** How many screens may hold an action before it belongs to the shared layout rather than to a page. */
const OWN = 3;

/** The best `n`, each time preferring a screen, a kind of operation and a subject not offered yet. */
export function suggestions(features: readonly Feature[], notes: readonly JourneyNote[], n = 4): Feature[] {
  const pool = features.filter(f => f.from === 'endpoint' || f.shared <= OWN || tierOf(f, notes) === 0)
    .map(f => ({ f, tier: tierOf(f, notes) })).sort((a, b) => a.tier - b.tier || a.f.id.localeCompare(b.f.id));
  const out: Feature[] = [], endpoints = new Set<string>(), screens = new Set<string>(), verbs = new Map<string, number>(), subjects = new Set<string>();
  while (out.length < n) {
    let best: { f: Feature; cost: number } | undefined;
    for (const { f, tier } of pool) {
      if (endpoints.has(`${f.entry.container}:${f.entry.id}`)) continue;
      // A step down in tier costs more than any repetition above it would.
      const cost = tier * 10 + (screens.has(f.screen?.id ?? '-') ? 4 : 0) + (subjects.has(f.resource) ? 3 : 0) + Math.min(2, verbs.get(f.verb) ?? 0) + (f.verb === 'load' ? 0.5 : 0);
      if (!best || cost < best.cost) best = { f, cost };
    }
    if (!best) break;
    const { f } = best;
    out.push(f); endpoints.add(`${f.entry.container}:${f.entry.id}`); subjects.add(f.resource);
    if (f.screen) screens.add(f.screen.id);
    verbs.set(f.verb, (verbs.get(f.verb) ?? 0) + 1);
  }
  return out;
}

/** A part named by its folder (no map yet: "src/main/java/org/apache/commons/cli") is said by the last of it. */
export const shortName = (name: string) => { const at = name.split('/'); return at.length > 2 && !name.includes(' / ') ? at.pop() || name : name; };

/** What "Start here" asks, in turn: the question whose answer the team has checked, when this commit has one, then the rest. */
export function offered(features: readonly Feature[], notes: readonly JourneyNote[], n = 5): Feature[] {
  const checked = sectionFeature(features, 'reading-order', notes), rest = suggestions(features, notes, n);
  return checked ? [checked, ...rest.filter(f => f.entry.id !== checked.entry.id)] : rest;
}
