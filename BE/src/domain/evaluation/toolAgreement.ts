// How far two dependency tools agree on the same files. This is not accuracy: no person labelled the pairs, and both tools
// can miss or invent the same one. The label-based measure is domain/evaluation/extractor.ts. Pure functions;
// scripts/extractor-agreement.ts does the I/O.

export interface FilePair { source: string; target: string }

export interface ToolAgreement {
  both: number;
  onlyA: FilePair[];
  onlyB: FilePair[];
  /** Shared pairs over the pairs of at least one tool; null when neither tool found a pair. */
  agreement: number | null;
}

const key = (p: FilePair) => `${p.source}\u0000${p.target}`;
const byKey = (a: FilePair, b: FilePair) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0);

export function toolAgreement(a: readonly FilePair[], b: readonly FilePair[]): ToolAgreement {
  const inA = new Map(a.map(p => [key(p), p])), inB = new Map(b.map(p => [key(p), p]));
  const onlyA = [...inA].filter(([k]) => !inB.has(k)).map(([, p]) => p).sort(byKey);
  const onlyB = [...inB].filter(([k]) => !inA.has(k)).map(([, p]) => p).sort(byKey);
  const both = inA.size - onlyA.length;
  const all = both + onlyA.length + onlyB.length;
  return { both, onlyA, onlyB, agreement: all ? both / all : null };
}

/** The pairs that go from one folder to another: what a rule "`from` must not depend on `to`" would report. */
export function pairsBetween(pairs: readonly FilePair[], from: string, to: string): FilePair[] {
  const under = (file: string, folder: string) => file.startsWith(`${folder.replace(/\/+$/, "")}/`);
  return pairs.filter(p => under(p.source, from) && under(p.target, to));
}

interface CruiserModule { source: string; dependencies: { module: string; resolved: string; couldNotResolve?: boolean }[] }

/** What dependency-cruiser's JSON report says about `sample`, within the files both tools may name. */
export function cruiserPairs(modules: readonly CruiserModule[], sample: ReadonlySet<string>, known: ReadonlySet<string>): { pairs: FilePair[]; unresolved: { source: string; specifier: string }[]; unread: string[] } {
  const pairs = new Map<string, FilePair>(), read = new Set<string>();
  const unresolved: { source: string; specifier: string }[] = [];
  for (const m of modules) {
    if (!sample.has(m.source)) continue;
    read.add(m.source);
    for (const d of m.dependencies) {
      if (d.couldNotResolve) unresolved.push({ source: m.source, specifier: d.module });
      else if (known.has(d.resolved) && d.resolved !== m.source) pairs.set(key({ source: m.source, target: d.resolved }), { source: m.source, target: d.resolved });
    }
  }
  return { pairs: [...pairs.values()].sort(byKey), unresolved, unread: [...sample].filter(f => !read.has(f)).sort() };
}
