import type { C4Component, C4Element } from './types';
import type { NodeMeta } from './palette';
import type { EdgeMeta } from '@/components/c4/C4Diagram';
import type { Pair } from './compare';
import { layoutComponents, layoutContainers } from './layout';

const marks = { added: '+', removed: '−', modified: 'Δ', same: '=' };

function draw(pair: Pair, vi: boolean, all: boolean, focus?: string) {
  const { rows, links } = pair.diff;
  const selected = rows.find(r => r.id === focus);
  const keep = new Set(rows.filter(r => selected ? r === selected : all || r.change !== 'same').map(r => r.id));
  const edges = new Map<string, EdgeMeta>(), nodes = new Map<string, NodeMeta>();
  const changes = new Map(rows.map(r => [r.id, r.change]));
  // C3 draws a context node only alongside the component it connects to.
  const context = new Set(rows.filter(r => {
    const n = r.after ?? r.before!;
    return 'components' in pair.b && keep.has(r.id) && 'kind' in n;
  }).map(r => r.id));
  const relationships = links.filter(e => keep.has(e.id) || context.has(e.source) || context.has(e.target) ||
    (selected && (e.source === focus || e.target === focus))).map(e => {
    keep.add(e.source);
    keep.add(e.target);
    const change = changes.get(e.id)!;
    edges.set(e.id, { change, basis: e.basis, dashed: e.metrics.some(m => m.key === 'runtimeImports' && !m.value) });
    return { ...e, label: (change === 'same' ? '' : marks[change] + ' ') + e.label };
  });
  const elements: C4Element[] = [], components: C4Component[] = [];
  for (const row of rows) {
    if (row.type !== 'node' || !keep.has(row.id)) continue;
    const n = row.after ?? row.before!;
    if ('source' in n) continue;
    nodes.set(row.id, { basis: n.basis, change: row.change, drillable: 'drillable' in n && n.drillable && !!row.before && !!row.after });
    if ('members' in n) components.push({ ...n, id: row.id });
    else elements.push({ ...n, id: row.id, drillable: nodes.get(row.id)?.drillable });
  }
  const words = { person: vi ? 'Người' : 'Person', 'web-app': 'Web', api: 'API', worker: 'Worker', app: vi ? 'Ứng dụng' : 'Application',
    datastore: vi ? 'Kho dữ liệu' : 'Data store', external: vi ? 'Hệ thống ngoài' : 'External system',
    component: vi ? 'Thành phần' : 'Component', file: vi ? 'Tệp' : 'File' };
  const subtitle = vi ? 'So sánh tĩnh · hai phiên bản' : 'Static comparison · two revisions';
  const layout = 'elements' in pair.b
    ? layoutContainers({ system: pair.b.system, elements, relationships }, words, subtitle)
    : layoutComponents({ container: pair.b.container, components, neighbors: elements, relationships }, words, subtitle);
  return { layout, nodes, edges };
}

// A drawing per pair and choice, kept while the pair is: a timeline step drawn ahead (or drawn before) costs nothing
// when it is shown.
const drawn = new WeakMap<Pair, Map<string, ReturnType<typeof draw>>>();
/** The boxes and lines of a compared pair, laid out. */
export function compareDrawing(pair: Pair, vi: boolean, all: boolean, focus?: string) {
  let byChoice = drawn.get(pair);
  if (!byChoice) drawn.set(pair, byChoice = new Map());
  const key = [vi, all, focus ?? ''].join('|');
  let made = byChoice.get(key);
  if (!made) byChoice.set(key, made = draw(pair, vi, all, focus));
  return made;
}
