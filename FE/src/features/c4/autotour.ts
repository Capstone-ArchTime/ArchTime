// A first C4 tour of a workspace, written from the diagrams themselves (no AI): the system at a glance, its busiest
// line, the inside of the main container, its most connected components, and one API followed to the data. Each step
// is bound to its target with the same signature a mentor's own choice gets, so learners see exactly what was drafted
// and a later change of the code marks the step as changed. A mentor reads and edits it; nothing is saved by itself.

import type { TourTarget } from '../onboarding-api.ts';
import type { ArchitectureC4DataSource } from './source.ts';
import type { C4Element, C4Relationship, ComponentView, ContainerView } from './types.ts';
import type { FlowEntryPoint } from './flow.ts';
import { bindTarget, catalog, type Catalog } from './tour.ts';

export type PlannedStep = { level: TourTarget['level']; container?: string; type: TourTarget['type']; id?: string; title: string; body: string };
export type TourFlow = { entry: FlowEntryPoint; boxes: number; reachesData: boolean };
export type AutoTourStep = { title: string; body: string; tour: TourTarget };

const TITLE_MAX = 120;
const BODY_MAX = 4000;
const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1)}…`);
const firstSentence = (text: string | undefined) => {
  const t = (text ?? '').trim();
  const end = t.search(/[.!?](\s|$)/);
  return cut(end > 0 ? t.slice(0, end + 1) : t, 220);
};
const list = (names: string[], max = 4) => names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} +${names.length - max}`;

const TEXT = {
  en: {
    glance: 'The system at a glance',
    glanceBody: (system: string, inside: string, outside: string) => `${system} is made of ${inside}.${outside ? ` It relies on ${outside}, outside the system.` : ''} Each line says who calls whom and how (HTTP, a database driver, an SDK).`,
    line: (from: string, to: string) => `How ${from} reaches ${to}`,
    lineBody: (label: string, n: number) => `The busiest line of the system: ${label}, ${n === 1 ? '1 place' : `${n} places`} in the code. Open the line to see where the calls are made.`,
    inside: (name: string) => `Inside ${name}`,
    insideBody: (n: number, names: string) => `${n === 1 ? '1 component' : `${n} components`}, grouped from the code's folders and imports: ${names}. The steps after this one visit the most connected.`,
    component: (name: string) => `${name}, a central part`,
    uses: (names: string) => `It uses ${names}.`,
    usedBy: (names: string) => `It is used by ${names}.`,
    files: (n: number) => (n === 1 ? '1 file.' : `${n} files.`),
    flow: (method: string, path: string) => `Follow ${method} ${path}`,
    flowBody: (handler: string, component: string, boxes: number, data: boolean) => `One request from start to end: it enters at ${handler}${component ? ` in ${component}` : ''} and ${data ? 'reaches the data' : 'is followed'}${boxes ? ` through ${boxes} boxes` : ''}. Walk it one call at a time.`,
    other: (name: string) => `The other side: ${name}`,
    otherBody: (n: number, names: string) => `${n === 1 ? '1 component' : `${n} components`}: ${names}.`,
    basis: 'Drafted from the diagrams of this snapshot, not by an AI.',
  },
  vi: {
    glance: 'Toàn cảnh hệ thống',
    glanceBody: (system: string, inside: string, outside: string) => `${system} gồm ${inside}.${outside ? ` Hệ thống dựa vào ${outside}, nằm bên ngoài.` : ''} Mỗi đường nối cho biết ai gọi ai và gọi bằng gì (HTTP, driver cơ sở dữ liệu, SDK).`,
    line: (from: string, to: string) => `${from} gọi ${to} thế nào`,
    lineBody: (label: string, n: number) => `Đường nối bận nhất của hệ thống: ${label}, ${n} chỗ trong mã. Mở đường nối để xem các lời gọi nằm ở đâu.`,
    inside: (name: string) => `Bên trong ${name}`,
    insideBody: (n: number, names: string) => `${n} thành phần, gom từ thư mục và import của mã: ${names}. Các bước sau ghé những thành phần nối nhiều nhất.`,
    component: (name: string) => `${name}, một phần trung tâm`,
    uses: (names: string) => `Nó dùng ${names}.`,
    usedBy: (names: string) => `Nó được dùng bởi ${names}.`,
    files: (n: number) => `${n} tệp.`,
    flow: (method: string, path: string) => `Đi theo ${method} ${path}`,
    flowBody: (handler: string, component: string, boxes: number, data: boolean) => `Một request từ đầu đến cuối: vào ở ${handler}${component ? ` trong ${component}` : ''} và ${data ? 'tới dữ liệu' : 'được lần theo'}${boxes ? ` qua ${boxes} ô` : ''}. Hãy đi từng lời gọi một.`,
    other: (name: string) => `Phía bên kia: ${name}`,
    otherBody: (n: number, names: string) => `${n} thành phần: ${names}.`,
    basis: 'Soạn từ các sơ đồ của snapshot này, không do AI viết.',
  },
} as const;

/** How much a line carries: its evidence, at least 1. */
const weight = (r: C4Relationship) => Math.max(1, r.evidenceCount ?? 0);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/** The container a newcomer should open first: the drillable one with the most traffic on its lines. */
export function mainContainer(root: ContainerView): C4Element | undefined {
  const traffic = (id: string) => root.relationships.filter(r => r.source === id || r.target === id).reduce((n, r) => n + weight(r), 0);
  return root.elements.filter(e => e.drillable && !e.outside).sort((a, b) => traffic(b.id) - traffic(a.id) || byName(a, b))[0];
}

/**
 * Components the rest depend on, most first: how many others use it, then how much they use it. What only uses many
 * others (the wiring that assembles the app) is not central to read, however many lines it has.
 */
export function centralComponents(view: ComponentView, count = 3) {
  const lines = view.relationships.filter(r => r.source !== r.target);
  const users = (id: string) => new Set(lines.filter(r => r.target === id).map(r => r.source)).size;
  const load = (id: string) => lines.filter(r => r.target === id).reduce((n, r) => n + weight(r), 0);
  return view.components.filter(c => users(c.id) > 0)
    .sort((a, b) => users(b.id) - users(a.id) || load(b.id) - load(a.id) || byName(a, b)).slice(0, count);
}

/** Endpoints worth following, best first: those of the given component, writes before reads, short paths first. */
export function entryCandidates(entries: FlowEntryPoint[], componentIds: string[], count = 6) {
  const rank = (e: FlowEntryPoint) => {
    const at = e.componentId ? componentIds.indexOf(e.componentId) : -1;
    return [at < 0 ? componentIds.length : at, e.method === 'GET' ? 1 : 0, e.path.split('/').length, e.path.length];
  };
  return [...entries].sort((a, b) => {
    const x = rank(a), y = rank(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return (a.method + a.path).localeCompare(b.method + b.path);
  }).slice(0, count);
}

/** The steps, in order, from the views alone (pure; binding them to signed targets is `autoTour`'s job). */
export function planTour(input: { root: ContainerView; main?: ComponentView; others?: ComponentView[]; flow?: TourFlow; language: 'en' | 'vi' }): PlannedStep[] {
  const t = TEXT[input.language];
  const { root, main } = input;
  const out: PlannedStep[] = [];
  const add = (s: PlannedStep) => out.push({ ...s, title: cut(s.title, TITLE_MAX), body: cut(`${s.body}\n${t.basis}`, BODY_MAX) });
  const names = new Map(root.elements.map(e => [e.id, e.name]));

  const inside = root.elements.filter(e => !e.outside && e.kind !== 'person').sort(byName);
  const outside = root.elements.filter(e => e.outside && e.kind !== 'person').sort(byName);
  add({ level: 'containers', type: 'overview', title: t.glance,
    body: t.glanceBody(root.system.name, list(inside.map(e => e.technology.length ? `${e.name} (${e.technology.slice(0, 2).join(', ')})` : e.name), 6), list(outside.map(e => e.name))) });

  const internal = new Set(inside.map(e => e.id));
  const busiest = root.relationships.filter(r => r.source !== r.target && internal.has(r.source) && internal.has(r.target))
    .sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id))[0];
  if (busiest) add({ level: 'containers', type: 'edge', id: busiest.id, title: t.line(names.get(busiest.source)!, names.get(busiest.target)!), body: t.lineBody(busiest.label, weight(busiest)) });

  if (main) {
    const container = main.container.id;
    const comps = [...main.components].sort((a, b) => b.members.length - a.members.length || byName(a, b));
    add({ level: 'components', container, type: 'overview', title: t.inside(main.container.name), body: t.insideBody(comps.length, list(comps.map(c => c.name), 6)) });
    const label = new Map([...main.components, ...main.neighbors].map(n => [n.id, n.name]));
    for (const c of centralComponents(main)) {
      const lines = main.relationships.filter(r => r.source !== r.target);
      const uses = [...new Set(lines.filter(r => r.source === c.id).sort((a, b) => weight(b) - weight(a)).map(r => label.get(r.target)).filter((n): n is string => !!n))];
      const usedBy = [...new Set(lines.filter(r => r.target === c.id).sort((a, b) => weight(b) - weight(a)).map(r => label.get(r.source)).filter((n): n is string => !!n))];
      const about = firstSentence(c.responsibility);
      // A responsibility made up from the folder already counts the files.
      const files = /\b\d+ (files?|tệp)\b/.test(about) ? '' : t.files(c.members.length);
      const body = [about, usedBy.length ? t.usedBy(list(usedBy)) : '', uses.length ? t.uses(list(uses)) : '', files].filter(Boolean).join('\n');
      add({ level: 'components', container, type: 'node', id: c.id, title: t.component(c.name), body });
    }
    if (input.flow) {
      const { entry, boxes, reachesData } = input.flow;
      add({ level: 'flows', container, type: 'entry', id: entry.id, title: t.flow(entry.method, entry.path),
        body: t.flowBody(entry.handler ?? entry.file, entry.componentName ?? '', boxes, reachesData) });
    }
  }
  for (const view of input.others ?? []) {
    const comps = [...view.components].sort((a, b) => b.members.length - a.members.length || byName(a, b));
    if (comps.length) add({ level: 'components', container: view.container.id, type: 'overview', title: t.other(view.container.name), body: t.otherBody(comps.length, list(comps.map(c => c.name), 6)) });
  }
  return out;
}

/**
 * Loads the current snapshot's views, plans the tour and binds every step to its target. A step whose target the
 * catalog does not offer is left out rather than pointed elsewhere.
 */
export async function autoTour(api: ArchitectureC4DataSource, project: string, language: 'en' | 'vi', signal: AbortSignal): Promise<{ steps: AutoTourStep[]; snapshotId: string; commit: string }> {
  const c2 = await catalog(api, project, 'containers', undefined, signal);
  const root = c2.root;
  const main = mainContainer(root);
  const catalogs = new Map<string, Catalog>([['containers', c2]]);
  let c3: Catalog | undefined;
  let flow: TourFlow | undefined;
  if (main) {
    c3 = await catalog(api, project, 'components', main.id, signal, root);
    catalogs.set(`components|${main.id}`, c3);
    if (api.getEntrypoints) {
      try {
        const flows = await catalog(api, project, 'flows', main.id, signal, root);
        catalogs.set(`flows|${main.id}`, flows);
        const central = c3.components ? centralComponents(c3.components).map(c => c.id) : [];
        const candidates = entryCandidates(flows.entries?.entries ?? [], central);
        // A first walk should be short: of the candidates, the smallest flow that reaches the data.
        const found: TourFlow[] = [];
        for (const entry of candidates) {
          if (!api.getFlow) { found.push({ entry, boxes: 0, reachesData: false }); break; }
          const r = await api.getFlow(project, main.id, entry.id, root.analysis?.snapshotId, signal);
          if (r.status === 'ready') found.push({ entry, boxes: r.data.nodes.length, reachesData: r.data.coverage.data === 'reached' });
        }
        flow = found.filter(f => f.reachesData).sort((a, b) => a.boxes - b.boxes)[0] ?? found[0];
      } catch (error) {
        if (signal.aborted) throw error;
      }
    }
  }
  const others: ComponentView[] = [];
  for (const e of root.elements.filter(x => x.drillable && !x.outside && x.id !== main?.id).sort(byName).slice(0, 1)) {
    try {
      const c = await catalog(api, project, 'components', e.id, signal, root);
      catalogs.set(`components|${e.id}`, c);
      if (c.components) others.push(c.components);
    } catch (error) {
      if (signal.aborted) throw error;
    }
  }
  const planned = planTour({ root, main: c3?.components, others, flow, language });
  const steps: AutoTourStep[] = [];
  for (const p of planned) {
    const c = catalogs.get(p.level === 'containers' ? 'containers' : `${p.level}|${p.container}`);
    const option = c?.options.find(o => o.type === p.type && o.id === p.id);
    if (!c || !option || c.components?.mapping?.stale) continue;
    steps.push({ title: p.title, body: p.body, tour: await bindTarget(c, option) });
  }
  return { steps, snapshotId: root.analysis!.snapshotId, commit: (root.analysis!.fullHash ?? '').slice(0, 7) };
}
