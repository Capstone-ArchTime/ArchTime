import type { ArchitectureVersion } from '../change-review.ts';
import type { ArchitectureC4DataSource } from './source.ts';
import type { C4Component, ComponentView, ContainerView } from './types.ts';
import { compareC4, type Pair, type Side } from './compare.ts';

export type Point = {
  id: string; hash: string; fullHash?: string; date: string; author: string; title: string;
  timelineIndex?: number | null; missingSince?: string | null; tags?: string[];
  baseHash?: string; baselineStatus?: string; rangeCommits?: number; scope?: string;
  resolvedAdded?: number | null; resolvedRemoved?: number | null; files: number; extractor?: string;
};
export type Step = Point & { baseline?: Point; milestone?: ArchitectureVersion };
export type Context = {
  branch: string; head: string | null; snapshotId: string; hash: string; baseHash: string | null; timelineIndex: number;
  files: string[]; truncated: boolean; fileScope: 'baseline' | 'target';
  tasks: { taskKey: string; source: string }[];
  decisions: { id: string; number: number; title: string; status: string; decision: string }[];
  evidence: { id: string; commit: string }[];
};

export function buildLine(snapshots: Point[], versions: ArchitectureVersion[]): Step[] {
  const line = snapshots.filter(p => !p.missingSince && Number.isInteger(p.timelineIndex) && p.timelineIndex! >= 0)
    .sort((a, b) => a.timelineIndex! - b.timelineIndex!);
  const byHash = new Map(line.filter(p => p.fullHash).map(p => [p.fullHash, p]));
  const marks = new Map(versions.map(v => [v.snapshotId, v]));
  return line.map(point => {
    const base = point.baseHash && byHash.get(point.baseHash);
    const baseline = base && base.timelineIndex! < point.timelineIndex! &&
      (!point.baselineStatus || point.baselineStatus === 'compared') ? base : undefined;
    return { ...point, baseline, milestone: marks.get(point.id) };
  });
}

type Overlap = { a: C4Component; b: C4Component; count: number };
export type Evolution = { type: 'split' | 'merge' | 'rename'; before: C4Component[]; after: C4Component[]; count: number; total: number };

// Conservative file-flow candidates, never a claim about the developer's intent.
// A file with multiple owners on either side is not evidence for a split or merge.
function owners(nodes: C4Component[]) {
  const byFile = new Map<string, C4Component | null>();
  for (const c of nodes) for (const { path } of c.members) byFile.set(path, byFile.has(path) ? null : c);
  return byFile;
}
export function evolution(a: ComponentView, b: ComponentView): Evolution[] {
  if (a.container.id !== b.container.id) return [];
  const left = owners(a.components), right = owners(b.components);
  const overlaps = new Map<string, Overlap>();
  for (const [path, x] of left) {
    const y = right.get(path);
    if (!x || !y) continue;
    const key = JSON.stringify([x.id, y.id]);
    const link = overlaps.get(key) ?? { a: x, b: y, count: 0 };
    link.count++;
    overlaps.set(key, link);
  }
  const result: Evolution[] = [];
  const links = [...overlaps.values()];
  for (const side of ['a','b'] as const) {
    const other = side === 'a' ? 'b' : 'a';
    for (const node of (side === 'a' ? a : b).components) {
      const total = node.members.length;
      const parts = links.filter(l => l[side] === node && l.count >= 2 && l.count >= 0.2 * total &&
        l.count >= 0.5 * l[other].members.length);
      const count = parts.reduce((sum, p) => sum + p.count, 0);
      if (parts.length >= 2 && count >= 0.7 * total) {
        result.push({ type: side === 'a' ? 'split' : 'merge', before: side === 'a' ? [node] : parts.map(l => l.a),
          after: side === 'b' ? [node] : parts.map(l => l.b), count, total });
      }
    }
  }
  for (const { a: x, b: y, count } of links) {
    const total = x.members.length + y.members.length - count;
    if (x.name !== y.name && count >= 0.75 * total && !result.some(e => e.before.includes(x) || e.after.includes(y)))
      result.push({ type: 'rename', before: [x], after: [y], count, total });
  }
  return result;
}

// Cache only complete responses for this mounted project. Bound retained serialized data as well as entry count.
export function createReader(project: string, api: ArchitectureC4DataSource) {
  const cache = new Map<string, { value: Side; bytes: number; expires: number }>();
  let bytes = 0;
  const drop = (key: string) => { bytes -= cache.get(key)?.bytes ?? 0; cache.delete(key); };
  return async function read(p: Point, container: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const key = JSON.stringify([p.id, container]);
    const cached = cache.get(key);
    if (cached) {
      drop(key);
      if (cached.expires > Date.now()) {
        cache.set(key, cached);
        bytes += cached.bytes;
        return cached;
      }
    }
    const result = container ? await api.getComponents(project, container, p.id, signal)
      : await api.getContainers(project, p.id, signal);
    signal.throwIfAborted();
    if (result.status !== 'ready') throw new Error(('reason' in result && result.reason) || result.status);
    const v = result.data;
    if (v.provenance.source !== 'analysis' || v.provenance.snapshot.hash !== p.hash.slice(0, 7) ||
      ('elements' in v ? v.analysis?.snapshotId !== p.id || (p.fullHash && v.analysis.fullHash !== p.fullHash)
        : v.container.id !== container || (p.fullHash && v.provenance.repository && v.provenance.repository.commit !== p.fullHash)))
      throw new Error('snapshot-mismatch');
    const entry = { value: v, bytes: new TextEncoder().encode(JSON.stringify(v)).byteLength, expires: Date.now() + 120000 };
    drop(key);
    cache.set(key, entry);
    bytes += entry.bytes;
    while (cache.size > 16 || bytes > 8 * 1024 * 1024) drop(cache.keys().next().value!);
    return entry;
  };
}
export type Reader = ReturnType<typeof createReader>;
export async function readStep(read: Reader, step: Step, container: string, signal: AbortSignal) {
  const after = await read(step, container, signal);
  const before = step.baseline ? await read(step.baseline, container, signal) : after;
  const a = before.value, b = after.value;
  if (a.provenance.analysisVersion !== b.provenance.analysisVersion) throw new Error('version-mismatch');
  const pair: Pair = { a, b, diff: compareC4(a, b) };
  const events = 'components' in a && 'components' in b ? evolution(a,b) : [];
  return { pair, events, bytes: after.bytes };
}

export function sharedApps(pair: Pair) {
  return (pair.b as ContainerView).elements.filter(n => n.drillable &&
    (pair.a as ContainerView).elements.some(a => a.id === n.id && a.drillable));
}

export function traceComponent(pair: Pair, id: string) {
  const row = pair.diff.rows.find(r => r.after && 'members' in r.after && r.after.id === id);
  if (!row?.after || !('members' in row.after)) return;
  const previous = row.before && 'members' in row.before ? row.before : undefined;
  return { component: row.after, previous, change: row.change, overlap: row.overlap };
}
