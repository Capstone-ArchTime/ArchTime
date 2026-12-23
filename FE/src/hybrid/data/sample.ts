// A made-up shop, to see the drawings change where the real workspace at hand does not. Labelled "Sample data" on every
// screen; it is never mixed with, or offered in place of, a workspace's own analysis.
import type { MiningOverview } from '@/features/mining-api';
import type { Point } from '@/features/c4/timeline';
import type { ArchitectureC4DataSource } from '@/features/c4/source';
import type { C4Component, C4Element, C4Relationship, C4Result, ComponentView, ContainerView, RelationshipEvidence } from '@/features/c4/types';

export const SAMPLE_ID = 'sample';

const COUNTS: [day: string, added: number, removed: number, title: string, tag?: string][] = [
  ['2026-11-24', 0, 0, 'Start of the mined history'], ['2026-11-25', 12, 0, 'Product catalogue'], ['2026-11-25', 3, 1, 'Product images'], ['2026-11-26', 22, 4, 'Cart'],
  ['2026-11-27', 1, 0, 'Fix the empty cart'], ['2026-11-28', 41, 6, 'Checkout and payment', 'v1.0'], ['2026-11-30', 0, 0, 'Update the readme'], ['2026-12-01', 8, 2, 'Order history'],
  ['2026-12-02', 0, 0, 'Translate the checkout'], ['2026-12-03', 17, 3, 'Order emails'], ['2026-12-05', 5, 0, 'Search'], ['2026-12-06', 2, 9, 'Drop the old search page'],
  ['2026-12-08', 63, 11, 'Move order emails to a worker', 'v1.1'], ['2026-12-09', 4, 0, 'Retry failed emails'], ['2026-12-10', 0, 0, 'Typo'], ['2026-12-12', 26, 14, 'Read the catalogue without the cache'],
  ['2026-12-14', 9, 2, 'Stock warnings'], ['2026-12-15', 0, 0, 'Bump packages'], ['2026-12-17', 31, 5, 'Refunds'], ['2026-12-19', 6, 1, 'Refund emails', 'v1.2'],
];
const hash = (i: number) => (0x5a3e1c7 + i * 0x2f3517).toString(16).padEnd(40, 'e');
export const samplePoints: Point[] = COUNTS.map(([day, added, removed, title, tag], i) => ({
  id: `sample-${i}`, hash: hash(i).slice(0, 7), fullHash: hash(i), date: `${day}T09:00:00.000Z`, author: 'sample', title, timelineIndex: i + 40, tags: tag ? [tag] : [],
  baseHash: i ? hash(i - 1) : undefined, baselineStatus: i ? 'compared' : 'none', rangeCommits: 1, scope: 'commit', resolvedAdded: i ? added : null, resolvedRemoved: i ? removed : null, files: 180 + i * 9,
}));
export const sampleMining: MiningOverview = {
  project: { id: SAMPLE_ID, name: 'Sample shop', status: 'PARTIAL' },
  history: { totalCommits: 64, monthly: [{ month: '2026-10', commits: 29 }, { month: '2026-11', commits: 20 }, { month: '2026-12', commits: 15 }] },
  mined: { count: 20, firstDate: samplePoints[0].date, lastDate: samplePoints[19].date, monthly: [{ month: '2026-11', commits: 7 }, { month: '2026-12', commits: 13 }] },
  remaining: 44, activeJob: null, lastJob: null,
};

const at = (id: string | undefined) => { const i = samplePoints.findIndex(p => p.id === id); return i < 0 ? samplePoints.length - 1 : i; };
const el = (id: string, name: string, kind: C4Element['kind'], technology: string[], outside = false): C4Element =>
  ({ id, name, kind, technology, outside, key: kind === 'external' ? `ext:${id}` : kind, basis: 'DEMO', evidence: [{ file: `sample/${id}.ts`, line: 1 }], drillable: kind === 'api' || kind === 'web-app' });
const rel = (source: string, target: string, label: string, n: number): C4Relationship =>
  ({ id: `${source}--${target}`, source, target, label, type: 'sample', detection: 'sample', basis: 'DEMO', metrics: [], evidenceCount: n });
const provenance = (i: number): ContainerView['provenance'] => ({ source: 'demo', analysisVersion: 'sample', snapshot: { hash: samplePoints[i].hash }, generatedAt: samplePoints[i].date, notes: [] });

function containers(i: number): ContainerView {
  const worker = i >= 12, cache = i >= 3 && i < 15, pay = i >= 5, mail = i >= 9;
  return {
    system: { name: 'Sample shop' }, limitations: [], provenance: provenance(i),
    elements: [el('web', 'Shop website', 'web-app', ['React']), el('api', 'Shop API', 'api', ['Node.js']), ...(worker ? [el('worker', 'Email worker', 'worker', ['Node.js'])] : []),
      el('db', 'Orders database', 'datastore', ['PostgreSQL']), ...(cache ? [el('cache', 'Catalogue cache', 'datastore', ['Redis'])] : []),
      ...(pay ? [el('payment', 'Payment gateway', 'external', ['HTTP API'], true)] : []), ...(mail ? [el('email', 'Email service', 'external', ['SMTP'], true)] : [])],
    relationships: [rel('web', 'api', 'HTTP / JSON', 40 + i), rel('api', 'db', 'SQL', 20 + i), ...(cache ? [rel('api', 'cache', 'Cache', 6)] : []), ...(worker ? [rel('api', 'worker', 'Jobs', 3), rel('worker', 'email', 'SMTP', 4), rel('worker', 'db', 'SQL', 2)] : mail ? [rel('api', 'email', 'SMTP', 4)] : []),
      ...(pay ? [rel('api', 'payment', 'HTTP API', 5)] : [])],
  };
}

const part = (id: string, name: string, files: number): C4Component => ({ id, name, responsibility: '', basis: 'DEMO', members: Array.from({ length: files }, (_, k) => ({ path: `sample/${id}/${k}.ts` })) });
function components(i: number, container: string): ComponentView {
  const root = containers(i).elements.find(e => e.id === container)!;
  const list: [string, string, number, number][] = container === 'api'
    ? [['catalogue', 'Catalogue', 14, 0], ['cart', 'Cart', 9, 3], ['orders', 'Orders', 12, 5], ['payments', 'Payments', 7, 5], ['search', 'Search', 5, 10], ['refunds', 'Refunds', 6, 18]]
    : [['pages', 'Pages', 12, 0], ['checkout', 'Checkout', 8, 5], ['history', 'Order history', 5, 7]];
  const shown = list.filter(c => i >= c[3]), has = new Set(shown.map(c => c[0]));
  const links = ([['cart', 'catalogue', 8], ['orders', 'cart', 6], ['orders', 'payments', 9], ['search', 'catalogue', 5], ['refunds', 'orders', 7], ['refunds', 'payments', 4], ['pages', 'checkout', 5], ['pages', 'history', 3]] as const).filter(([a, b]) => has.has(a) && has.has(b));
  return {
    container: root, components: shown.map(([id, name, files]) => part(id, name, files)), neighbors: [], relationships: links.map(([a, b, n]) => rel(a, b, 'import', n)),
    focus: [], limitations: [], provenance: provenance(i), mapping: { source: 'proposed', generator: 'sample', algorithmVersion: 'sample', stale: false },
  };
}

const ready = <T,>(data: T): C4Result<T> => ({ status: 'demo', data });
export const sampleSource: ArchitectureC4DataSource = {
  kind: 'demo',
  getContainers: async (_, snapshotId) => ready(containers(at(snapshotId))),
  getComponents: async (_, container, snapshotId) => ready(components(at(snapshotId), container)),
  getComponentFiles: async () => ({ status: 'unavailable', reason: 'sample' }),
  getRelationshipEvidence: async (_, id): Promise<C4Result<RelationshipEvidence[]>> => ready([{ id, kind: 'import', source: { file: 'sample/example.ts', line: 1 }, status: 'observed', detection: 'sample', snapshot: 'sample', analysisVersion: 'sample' }]),
};
