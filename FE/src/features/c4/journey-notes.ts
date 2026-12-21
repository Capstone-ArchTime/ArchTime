// Notes checked by hand against a workspace's code: a plain-words name for a request, where Start here offers its
// journey, and a short conclusion for what a function's calls add up to. They are configuration, kept apart from the
// analysis, which never reads them: nothing here is inferred, and the general algorithms name no repository, function
// or URL. A note is used only while the flow still shows what it cites (the callee of each cited call, at its line);
// as soon as the code moves on, the journey says only what the analysis found.
import { samePath, type Feature } from './story.ts';
import type { FeatureFlow, FlowEdge } from './flow.ts';

export interface JourneyNote {
  /** The request the note is about. */
  endpoint: { method: string; path: string };
  /** Its name in plain words, shown before the technical one (and found by search). */
  label: { en: string; vi: string };
  /** Where Start here offers this journey: beside the section the request feeds, from this screen. */
  section?: { id: 'reading-order'; screenPath: string };
  /** What the calls of one function add up to, and the calls (callee, line) that show it. */
  conclusion?: { in: string; cites: { callee: string; line: number }[]; en: string; vi: string };
  /** Who checked it, against what. */
  checked: { en: string; vi: string };
}

/**
 * The sample workspace (ArchTime's own code). Checked on 21/12/2026 against snapshot 7d3619a:
 * OnboardingGuideService.get computes `dependencies = componentDependencies(components, edges)` (line 185) and returns
 * `readingOrder: readingOrder(components, dependencies)` (line 195); readingOrder's own comment in
 * domain/onboarding/guide.ts says "a component after everything it imports". To be confirmed by the workspace owner.
 */
export const JOURNEY_NOTES: readonly JourneyNote[] = [{
  endpoint: { method: 'GET', path: '/api/projects/:id/onboarding/guide' },
  label: { en: 'Works out the reading order', vi: 'Tính thứ tự đọc mã' },
  section: { id: 'reading-order', screenPath: '/workspace/:projectId' },
  conclusion: {
    in: 'OnboardingGuideService.get',
    cites: [{ callee: 'componentDependencies', line: 185 }, { callee: 'readingOrder', line: 195 }],
    en: 'ArchTime works out which part depends on which, then uses those relations to order the reading.',
    vi: 'ArchTime xác định phần nào phụ thuộc vào phần nào, rồi dùng các quan hệ đó để xếp thứ tự đọc.',
  },
  checked: {
    en: 'Summary written by the team, checked against the calls at the lines cited.',
    vi: 'Tóm tắt do nhóm biên tập, đã đối chiếu với các lời gọi ở những dòng được dẫn.',
  },
}];

/** The note about a request, if any. */
export const noteFor = (method: string, path: string, notes: readonly JourneyNote[] = JOURNEY_NOTES) =>
  notes.find(n => n.endpoint.method.toUpperCase() === method.toUpperCase() && samePath(n.endpoint.path, path));

/**
 * A note's conclusion for the calls of `fn` in this flow, with the edges it cites, or undefined when the flow does not
 * show every cited call at its line (the code moved on, or the note is about another function).
 */
export function conclusionFor(flow: FeatureFlow, fn: { id: string; name: string }, notes: readonly JourneyNote[] = JOURNEY_NOTES):
  { note: JourneyNote; text: { en: string; vi: string }; cites: FlowEdge[] } | undefined {
  const note = noteFor(flow.entry.method, flow.entry.path, notes);
  const c = note?.conclusion;
  if (!note || !c || c.in !== fn.name) return undefined;
  const names = new Map(flow.nodes.map(n => [n.id, n.name]));
  const cites = c.cites.map(cite => flow.edges.find(e => e.source === fn.id && e.at?.line === cite.line && names.get(e.target) === cite.callee));
  return cites.every(Boolean) ? { note, text: { en: c.en, vi: c.vi }, cites: cites as FlowEdge[] } : undefined;
}

/**
 * The feature whose journey a section of Start here is about: a checked note names the request and the screen, and the
 * workspace's own analysis must have found that screen sending that request. Nothing is offered otherwise.
 */
export function sectionFeature(features: readonly Feature[], section: 'reading-order', notes: readonly JourneyNote[] = JOURNEY_NOTES): Feature | undefined {
  for (const n of notes) {
    if (n.section?.id !== section) continue;
    const f = features.find(x => x.from === 'screen' && x.screen && samePath(x.screen.path, n.section!.screenPath)
      && x.entry.method.toUpperCase() === n.endpoint.method.toUpperCase() && samePath(x.entry.path, n.endpoint.path));
    if (f) return f;
  }
  return undefined;
}
