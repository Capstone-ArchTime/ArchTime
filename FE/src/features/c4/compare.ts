import type { C4Component, C4Element, C4Relationship, ComponentView, ContainerView } from './types.ts';

export type Side = ContainerView | ComponentView;
export type Change = 'added' | 'removed' | 'modified' | 'same';
export type Item = C4Element | C4Component | C4Relationship;
export type Row = {
  id: string; name: string; type: 'node' | 'edge'; change: Change;
  before?: Item; after?: Item; overlap?: number;
  fields: { key: string; before: string[]; after: string[] }[];
};
const isComponent = (n: Item): n is C4Component => 'members' in n;
const sorted = (values: string[]) => [...values].sort();

// Compare semantic facts, not generated timestamps, display order or source line offsets.
function facts(n?: Item): Record<string, string[]> {
  if (!n) return {};
  const common = { basis: [n.basis] };
  if ('source' in n) return {
    ...common, type: [n.type], protocol: [n.protocol ?? ''], label: [n.label],
    confidence: [n.confidence ?? ''], targetCheck: [n.targetCheck?.status ?? ''],
    evidence: [String(n.evidenceCount)],
    ...Object.fromEntries(n.metrics.map(m => [m.key, [String(m.value)]])),
  };
  if (!isComponent(n)) return {
    ...common, name: [n.name], kind: [n.kind], technology: sorted(n.technology),
    outside: [String(n.outside)], confidence: [n.confidence ?? ''],
  };
  const api = n.interface;
  return {
    ...common, identity: [n.id], name: [n.name], role: [n.role ?? ''], responsibility: [n.responsibility],
    members: sorted(n.members.map(m => m.path)),
    provides: sorted(api?.provides.map(r => r.method + ' ' + r.path + ' · ' + r.file) ?? []),
    requires: sorted(api?.requires.map(r => r.method + ' ' + r.path + ' → ' + r.target) ?? []),
    providesTotal: [String(api?.providesTotal ?? 0)], requiresTotal: [String(api?.requiresTotal ?? 0)],
    calls: sorted([...(api?.provides.map(r => r.method + ' ' + r.path + ' × ' + r.calls) ?? []),
      ...(api?.requires.map(r => '→ ' + r.target + ' ' + r.method + ' ' + r.path + ' × ' + r.calls) ?? [])]),
  };
}

function row(id: string, name: string, type: Row['type'], before?: Item, after?: Item, overlap?: number): Row {
  const a = facts(before), b = facts(after);
  const fields = [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(key => {
    const left = a[key] ?? [], right = b[key] ?? [];
    if (JSON.stringify(left) === JSON.stringify(right)) return [];
    const l = new Set(left), r = new Set(right);
    const removed = left.filter(x => !r.has(x)), added = right.filter(x => !l.has(x));
    return [{ key, before: removed.length || added.length ? removed : left, after: removed.length || added.length ? added : right }];
  });
  return { id, name, type, before, after, overlap, fields,
    change: !before ? 'added' : !after ? 'removed' : fields.length ? 'modified' : 'same' };
}

function nodes(v: Side) {
  return 'elements' in v ? v.elements : [...v.components, ...v.neighbors];
}

// Identity is local to a container. Never infer a rename on a tie or a split with no dominant successor.
function matchComponents(left: C4Component[], right: C4Component[]) {
  const owners = new Map<string, C4Component[]>();
  for (const b of right) for (const m of b.members) {
    const list = owners.get(m.path) ?? [];
    list.push(b);
    owners.set(m.path, list);
  }
  const pairs = new Map<string, { id: string; overlap?: number }>();
  const taken = new Set<string>();
  const candidates: { a: string; b: string; score: number }[] = [];
  for (const a of left) {
    const counts = new Map<C4Component, number>();
    for (const m of a.members) for (const b of owners.get(m.path) ?? []) counts.set(b, (counts.get(b) ?? 0) + 1);
    for (const [b, count] of counts) {
      const score = count / (a.members.length + b.members.length - count);
      if (a.id === b.id && score >= 0.5) {
        pairs.set(a.id, { id: b.id });
        taken.add(b.id);
      } else if (score >= 0.6) candidates.push({ a: a.id, b: b.id, score });
    }
  }
  const free = candidates.filter(c => !pairs.has(c.a) && !taken.has(c.b));
  for (const c of free) {
    if (!free.some(other => other !== c && (other.a === c.a || other.b === c.b))) {
      pairs.set(c.a, { id: c.b, overlap: c.score });
    }
  }
  return pairs;
}

export function compareC4(before: Side, after: Side) {
  if (('components' in before) !== ('components' in after)) throw new Error('C4 level mismatch');
  const matches = new Map<string, { id: string; overlap?: number }>();
  if ('components' in before && 'components' in after) {
    if (before.container.id !== after.container.id) throw new Error('C4 container mismatch');
    for (const [id, pair] of matchComponents(before.components, after.components)) matches.set(id, pair);
  }
  const target = new Map(nodes(after).map(n => [n.id, n]));
  const left = new Map<string, string>(), right = new Map<string, string>();
  const rows: Row[] = [];
  const addNode = (a?: C4Component | C4Element, b?: C4Component | C4Element, overlap?: number) => {
    const id = 'n' + rows.length;
    if (a) left.set(a.id, id);
    if (b) right.set(b.id, id);
    rows.push(row(id, (b ?? a)!.name, 'node', a, b, overlap));
  };
  for (const a of nodes(before)) {
    const pair = matches.get(a.id);
    const b = target.get(pair?.id ?? a.id);
    const same = b && (isComponent(a) ? pair && isComponent(b) : !isComponent(b));
    addNode(a, same ? b : undefined, pair?.overlap);
  }
  for (const b of target.values()) if (!right.has(b.id)) addNode(undefined, b);

  const names = new Map(rows.map(r => [r.id, r.name]));
  const links: C4Relationship[] = [];
  const buckets = new Map<string, { source: string; target: string; a: C4Relationship[]; b: C4Relationship[] }>();
  for (const [v, lookup, side] of [[before, left, 'a'], [after, right, 'b']] as const) {
    for (const e of v.relationships) {
      const source = lookup.get(e.source), dest = lookup.get(e.target);
      if (!source || !dest) throw new Error('Missing C4 relationship endpoint');
      const key = source + '/' + dest;
      if (!buckets.has(key)) buckets.set(key, { source, target: dest, a: [], b: [] });
      buckets.get(key)![side].push(e);
    }
  }
  for (const { source, target, a, b } of buckets.values()) {
    const add = (x?: C4Relationship, y?: C4Relationship) => {
      const id = 'e' + links.length;
      links.push({ ...(y ?? x)!, id, source, target });
      rows.push(row(id, names.get(source) + ' → ' + names.get(target), 'edge', x, y));
    };
    for (const x of a) {
      const idx = b.findIndex(y => y.id === x.id);
      const i = idx >= 0 ? idx : b.findIndex(y => y.type === x.type);
      if (i >= 0) add(x, b.splice(i, 1)[0]);
      else if (a.length === 1 && b.length === 1) add(x, b.pop());
      else add(x);
    }
    for (const y of b) add(undefined, y);
  }
  return { rows, links };
}
export type Comparison = ReturnType<typeof compareC4>;

export function compareWarnings(v: Side) {
  if (!('components' in v)) return [];
  const issues: string[] = [];
  if (v.mapping?.stale) issues.push('stale');
  if (v.coverage?.unassigned || v.unattributed?.length) issues.push('coverage');
  if (v.components.some(c => c.interface && (c.interface.complete === false ||
    c.interface.providesTotal > c.interface.provides.length || c.interface.requiresTotal > c.interface.requires.length))) issues.push('partial');
  return issues;
}

export async function readPair(source: import('./source.ts').ArchitectureC4DataSource, project: string,
  ids: [string, string], signal: AbortSignal, container?: string) {
  if (ids[0] === ids[1] || !ids[0] || !ids[1]) throw new Error('invalid-pair');
  const read = async (id: string): Promise<Side> => {
    const result = container ? await source.getComponents(project, container, id, signal)
      : await source.getContainers(project, id, signal);
    if (result.status !== 'ready') throw new Error(('reason' in result && result.reason) || result.status);
    const v = result.data;
    if (v.provenance.source !== 'analysis' || ('elements' in v ? v.analysis?.snapshotId !== id : v.container.id !== container)) {
      throw new Error('snapshot-mismatch');
    }
    return v;
  };
  const [a, b] = await Promise.all(ids.map(read));
  if (a.provenance.analysisVersion !== b.provenance.analysisVersion) throw new Error('version-mismatch');
  return { a, b, diff: compareC4(a, b) };
}
export type Pair = Awaited<ReturnType<typeof readPair>>;
