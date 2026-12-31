import { auditRefinement } from './llm/verify.js';

// What a proposed grouping would change, for the person who decides about it. It judges nothing: a file without an import that
// links it to its new component may still belong there (a naming convention, a folder), and only a person can say so.

export interface Grouped { id: string; name: string; memberIds: string[] }

export type MoveSupport = 'supported' | 'weaker' | 'unsupported';
export interface FileMove {
  file: string;
  /** Names of the component the file leaves and of the one it goes to. */
  from: string;
  to: string;
  /** Imports, either way, between the file and the files of each. */
  linksFrom: number;
  linksTo: number;
  /** `unsupported`: no import links it to its new component. `weaker`: some do, but fewer than to the one it leaves. */
  support: MoveSupport;
}
export interface GroupingChanges {
  /** Files that both groupings hold. */
  files: number;
  moved: number;
  supported: number;
  weaker: number;
  unsupported: number;
  /** Every move, the ones that rest on the least first. */
  moves: FileMove[];
}

const ORDER: Record<MoveSupport, number> = { unsupported: 0, weaker: 1, supported: 2 };

/**
 * The files that change component from one grouping to another. A component goes on from the one that most of its files come
 * from, as in rule M004, so a new name alone moves nothing.
 */
export function groupingChanges(before: Grouped[], after: Grouped[], edges: { source: string; target: string }[]): GroupingChanges {
  const cluster = new Map(before.flatMap((c, i) => c.memberIds.map(f => [f, i] as const)));
  const files = [...new Set(after.flatMap(c => c.memberIds))].filter(f => cluster.has(f)).sort();
  const index = new Map(files.map((f, i) => [f, i]));
  const audit = auditRefinement({
    initialCluster: files.map(f => cluster.get(f)!),
    components: after.map(c => ({ files: c.memberIds.flatMap(f => index.get(f) ?? []) })),
    edges: edges.flatMap(({ source, target }): [number, number][] => {
      const a = index.get(source), b = index.get(target);
      return a === undefined || b === undefined ? [] : [[a, b]];
    }),
  });
  const moves = audit.moves.map((m): FileMove => ({
    file: files[m.file], from: before[m.from].name, to: after[m.to].name, linksFrom: m.edgesToOrigin, linksTo: m.edgesToTarget,
    support: m.edgesToTarget === 0 ? 'unsupported' : m.edgesToOrigin > m.edgesToTarget ? 'weaker' : 'supported',
  }));
  const count = (s: MoveSupport) => moves.filter(m => m.support === s).length;
  return {
    files: files.length, moved: moves.length, supported: count('supported'), weaker: count('weaker'), unsupported: count('unsupported'),
    moves: moves.sort((a, b) => ORDER[a.support] - ORDER[b.support] || (a.file < b.file ? -1 : 1)),
  };
}

export interface ComponentOrigin {
  id: string;
  name: string;
  role: string;
  files: number;
  /** The components its files are in now, the largest part first. */
  from: { id: string; name: string; files: number }[];
}
export interface GroupingComparison extends GroupingChanges {
  components: ComponentOrigin[];
  /** Components that no proposed one goes on from. */
  dropped: { id: string; name: string; files: number }[];
  renamed: { from: string; to: string }[];
}

/** The stored components against the proposed ones, component by component and file by file. */
export function compareGroupings(current: Grouped[], proposed: (Grouped & { role: string })[], edges: { source: string; target: string }[]): GroupingComparison {
  const owner = new Map(current.flatMap((c, i) => c.memberIds.map(f => [f, i] as const)));
  const origins = proposed.map(c => {
    const parts = new Map<number, number>();
    for (const f of c.memberIds) { const at = owner.get(f); if (at !== undefined) parts.set(at, (parts.get(at) ?? 0) + 1); }
    return [...parts].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  });
  // Where a component is split, the largest part goes on under its name; the others are new.
  const heir = new Map<number, number>();
  origins.forEach((parts, i) => {
    if (!parts.length) return;
    const [at, files] = parts[0], other = heir.get(at);
    if (other === undefined || files > origins[other][0][1]) heir.set(at, i);
  });
  return {
    ...groupingChanges(current, proposed, edges),
    components: proposed.map((c, i) => ({ id: c.id, name: c.name, role: c.role, files: c.memberIds.length, from: origins[i].map(([at, files]) => ({ id: current[at].id, name: current[at].name, files })) })),
    dropped: current.flatMap((c, i) => (heir.has(i) ? [] : [{ id: c.id, name: c.name, files: c.memberIds.length }])),
    renamed: [...heir].sort((a, b) => a[0] - b[0]).flatMap(([at, i]) => (current[at].name === proposed[i].name ? [] : [{ from: current[at].name, to: proposed[i].name }])),
  };
}
