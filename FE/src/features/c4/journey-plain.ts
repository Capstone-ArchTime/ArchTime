// Feature Journey in plain words, for the simple pages: what each scene does for the person, never how the code is
// written. No function, file, path, method, hook or middleware name is said here; those stay on the expert pages and in
// the evidence, which both modes open. The words are chosen from the scene's role and the edge that reaches it, which
// the analysis found: nothing is added that the flow does not show. A doubt is still said, in plain words.
import { humanize, type Scene } from './story.ts';
import type { FlowEdge, FlowNode } from './flow.ts';

/** A message key and its values: the view says it in the reader's language. */
export interface Said { key: string; params?: Record<string, string | number> }

export interface PlainContext {
  /** How the page started the journey, when it did. */
  screen?: { name: string; kind: 'effect' | 'navigation' | 'action'; actionName?: string; labelSource?: 'text' | 'key' | 'symbol' };
  /** What the request is for, in the journey's own words (its title). */
  what?: string;
  /** The store a model is kept in ("MongoDB"), if the flow says. */
  storeOf: (n: FlowNode) => string | undefined;
  /** The middleware the route declares, counted. */
  guards: number;
  /** The scene is the journey's first. */
  first: boolean;
  /** Plain words a checked note in scope gives a node (its business name, a function's purpose), in the reader's language. */
  named?: (n: FlowNode) => { what: string; purpose?: string } | undefined;
}

/** A model or a page in words: "ArchitectureMapping" → "Architecture mapping". */
const plain = (name: string) => humanize(name.replace(/Model$/, '')) || name;

const dataKind = (via?: FlowEdge) => via?.kind === 'DATABASE_WRITE' ? 'write' : via?.kind === 'DATABASE_READ' ? 'read' : 'use';

/** The step that names a scene: the first that is neither a React hook nor an unnamed function. */
const lead = (s: Scene) => s.steps.find(x => !/^use[A-Z]/.test(x.node.name) && x.node.name !== '(anonymous)') ?? s.steps[0];

/** What a scene's tile is called on the simple stage: two or three words. */
export function plainTile(s: Scene, ctx: Pick<PlainContext, 'screen' | 'named'>): Said {
  const n = lead(s).node, nm = ctx.named?.(n);
  if (nm && byCode(s, n)) return { key: 'pt_named', params: { what: nm.what } };
  switch (s.role) {
    case 'screen': return { key: 'pt_screen', params: { page: plain(ctx.screen?.name ?? n.componentName ?? n.name) } };
    case 'trigger': {
      const sc = ctx.screen;
      if (sc?.kind === 'effect') return { key: 'pt_open' };
      if (sc?.kind === 'navigation') return { key: 'pt_navigation' };
      return sc?.labelSource === 'text' && sc.actionName ? { key: 'pt_action', params: { label: sc.actionName } } : { key: 'pt_symbol' };
    }
    case 'data': return { key: `pt_${dataKind(lead(s).via)}`, params: { model: nm?.what ?? plain(n.name) } };
    default: return { key: `pt_${s.role}` };
  }
}

/** A scene's headline and sentence on the simple pages. */
export function plainStory(s: Scene, ctx: PlainContext): { headline: Said; sentence: Said; more?: Said } {
  const step = lead(s), n = step.node, nm = ctx.named?.(n);
  const more: Said | undefined = s.steps.length > 1 ? { key: 'ps_grouped', params: { n: s.steps.length } } : undefined;
  // A function a checked note explains: its name and purpose in the note's words, never guessed.
  if (nm && byCode(s, n)) return {
    headline: { key: 'ph_named', params: { what: nm.what } },
    sentence: nm.purpose ? { key: 'ps_named', params: { purpose: nm.purpose } } : { key: `ps_${s.role}` }, more,
  };
  switch (s.role) {
    // The journey's goal, when its name is known; else only where it starts.
    case 'screen': return { headline: { key: 'ph_screen', params: { page: plain(ctx.screen?.name ?? n.componentName ?? n.name) } }, sentence: ctx.what ? { key: 'ps_screenGoal', params: { what: ctx.what } } : { key: 'ps_screen' } };
    case 'trigger': {
      const sc = ctx.screen;
      if (sc?.kind === 'effect') return { headline: { key: 'ph_open' }, sentence: { key: 'ps_open' } };
      if (sc?.kind === 'navigation') return { headline: { key: 'ph_navigation' }, sentence: { key: 'ps_navigation' } };
      return sc?.labelSource === 'text' && sc.actionName
        ? { headline: { key: 'ph_action', params: { label: sc.actionName } }, sentence: { key: 'ps_action' } }
        : { headline: { key: 'ph_symbol' }, sentence: { key: 'ps_symbol' } };
    }
    case 'request': {
      const head: Said = { key: ctx.first ? 'ph_requestFirst' : 'ph_request' };
      const what: Said = ctx.what ? { key: 'ps_request', params: { what: ctx.what } } : { key: 'ps_requestBare' };
      return { headline: head, sentence: what, more: ctx.guards ? { key: 'ps_guards', params: { n: ctx.guards } } : undefined };
    }
    // Reading, writing, or a use the code does not tell the direction of: each said as what it is. The store is named
    // only when the flow says where the model is kept.
    case 'data': {
      const kind = dataKind(step.via), store = n.kind === 'model' ? ctx.storeOf(n) : undefined, model = nm?.what ?? plain(n.name);
      return {
        headline: store ? { key: `ph_${kind}In`, params: { model, store } } : { key: `ph_${kind}`, params: { model } },
        sentence: { key: `ps_${kind}` }, more,
      };
    }
    case 'external': return { headline: { key: 'ph_external' }, sentence: { key: 'ps_external', params: { name: n.name } } };
    default: return { headline: { key: `ph_${s.role}` }, sentence: { key: `ps_${s.role}` }, more };
  }
}

/** A scene of code (not the page, the click or the data): where a note's purpose may stand in for the role's words. */
const byCode = (s: Scene, n: FlowNode) => n.kind !== 'model' && !['screen', 'trigger', 'data', 'external', 'unresolved'].includes(s.role);

/** What an arrow between two scenes says on the simple stage. */
export function plainLink(e: FlowEdge, screen?: PlainContext['screen']): Said {
  switch (e.kind) {
    case 'HTTP_MATCH': return { key: 'pl_http' };
    case 'UI_EVENT': return { key: screen?.kind === 'effect' ? 'pl_open' : 'pl_event' };
    case 'DATABASE_READ': return { key: 'pl_reads' };
    case 'DATABASE_WRITE': return { key: 'pl_writes' };
    case 'DATABASE_ACCESS': return { key: 'pl_uses' };
    case 'ROUTE_HANDLER': return { key: 'pl_handles' };
    case 'EXTERNAL_API': return { key: 'pl_out' };
    default: return { key: e.timing === 'callback' ? 'pl_callback' : 'pl_then' };
  }
}

/** A scene's doubt in plain words; the expert pages and the evidence say which rule and why. */
export function plainDoubt(s: Scene): Said | undefined {
  const d = s.doubts[0];
  if (!d) return undefined;
  if (d === 'async') return { key: 'pd_async' };
  if (d === 'callback') return s.role === 'callback' ? undefined : { key: 'pd_callback' };
  if (d === 'cut') return { key: 'pd_cut' };
  return { key: 'pd_unsure' };
}
