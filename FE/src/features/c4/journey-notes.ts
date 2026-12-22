// Notes checked by hand against a workspace's code: a plain-words name for a request, where Start here offers its
// journey, and a short conclusion for what a function's calls add up to. They are configuration, kept apart from the
// analysis, which never reads them: nothing here is inferred, and the general algorithms name no repository, function
// or URL. A note belongs to one repository and the commits it was checked at: another workspace, even one with the same
// pages and requests, and another snapshot of this one never see it. Inside its scope a conclusion is used only while
// the flow still shows what it cites (the callee of each cited call, in its file, at its line); as soon as the code
// moves on, the journey says only what the analysis found.
import { samePath, type Feature } from './story.ts';
import type { FeatureFlow, FlowEdge, FlowNode } from './flow.ts';

type Words = { en: string; vi: string };

/**
 * The conclusion as the simple pages draw it: the question it answers, how the work is done in a few steps (each one at
 * a cited line), and what comes out. `result` names data the workspace already shows that is the outcome (the reading
 * order of Start here), drawn as the example when it was read at the same commit.
 */
export interface PlainConclusion {
  question: Words;
  /** The short answer, said above the steps. */
  answer: Words;
  /** Each step at a cited call (its callee and line): the board opens that call's evidence and its rule's source. */
  steps: { callee: string; line: number; art: 'links' | 'order'; title: Words; body: Words }[];
  outcome: Words;
  result?: 'reading-order';
}

export interface JourneyNote {
  /** Where the note holds: one repository (host/owner/name, as repoKey gives it) at the commits it was checked against. */
  scope: { repository: string; commits: readonly string[] };
  /** The request the note is about. */
  endpoint: { method: string; path: string };
  /** Its name in plain words, shown before the technical one (and found by search). */
  label: { en: string; vi: string };
  /** Where Start here offers this journey: beside the section the request feeds, from this screen. */
  section?: { id: 'reading-order'; screenPath: string };
  /** What the calls of one function add up to, and the calls (callee, line) that show it. */
  conclusion?: { in: string; file: string; cites: { callee: string; line: number }[]; en: string; vi: string; plain?: PlainConclusion };
  /**
   * Plain words for parts of the code the checker read, used only inside the note's scope: a model's business name, a
   * function's purpose. A function is matched by name and file, a model by name.
   */
  named?: { kind: 'model' | 'code'; name: string; file?: string; what: Words; purpose?: Words }[];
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
  scope: { repository: 'github.com/capstone-archtime/archtime', commits: ['7d3619a2bb0577a73d128b73b00e2ab076c7436a'] },
  endpoint: { method: 'GET', path: '/api/projects/:id/onboarding/guide' },
  label: { en: 'Works out the reading order', vi: 'Tính thứ tự đọc mã' },
  section: { id: 'reading-order', screenPath: '/workspace/:projectId' },
  conclusion: {
    in: 'OnboardingGuideService.get',
    file: 'BE/src/infrastructure/services/OnboardingGuideService.ts',
    cites: [{ callee: 'componentDependencies', line: 185 }, { callee: 'readingOrder', line: 195 }],
    en: 'ArchTime works out which part depends on which, then uses those relations to order the reading.',
    vi: 'ArchTime xác định phần nào phụ thuộc vào phần nào, rồi dùng các quan hệ đó để xếp thứ tự đọc.',
    // Checked against domain/onboarding/guide.ts at 7d3619a: componentDependencies counts the file imports between two
    // components (imports inside one are left out); readingOrder puts a component after everything it imports and,
    // among those ready together, the one with the most imports from the other groups first (usedBy adds d.imports, so
    // three imports from one group outweigh one import each from two).
    plain: {
      question: { en: 'How does ArchTime choose the reading order?', vi: 'ArchTime chọn thứ tự đọc thế nào?' },
      // readingOrder: "a component after everything it imports"; "components that import each other (a cycle) are one
      // step". The most-imported rule only orders groups that are ready at the same time (said in step 2).
      answer: {
        en: 'Read a part before the parts that need it. Parts that depend on each other in a circle are read together.',
        vi: 'Đọc phần được dùng trước phần cần đến nó. Các phần phụ thuộc vòng tròn được đọc cùng nhau.',
      },
      steps: [
        { callee: 'componentDependencies', line: 185, art: 'links',
          title: { en: 'Find the dependencies', vi: 'Xác định quan hệ phụ thuộc' },
          body: { en: 'For each pair of parts, how many times files of one import files of the other.', vi: 'Với mỗi cặp phần, đếm số lần tệp của phần này import tệp của phần kia.' } },
        { callee: 'readingOrder', line: 195, art: 'order',
          title: { en: 'Order the reading', vi: 'Xếp thứ tự đọc mã' },
          // readingOrder groups a cycle with stronglyConnected; a group is ready once every group it imports was read;
          // among the ready groups the one used most by the others comes first (then by name).
          body: { en: 'Parts that depend on each other in a circle are read together. Among the groups that are ready (everything they import was read), ArchTime puts first the one imported most times by the other groups.', vi: 'Các phần phụ thuộc vòng được đọc cùng nhau. Trong các nhóm đã đủ điều kiện đọc (mọi phần nó import đã được đọc), ArchTime ưu tiên nhóm có tổng số lượt import từ các nhóm khác cao hơn.' } },
      ],
      outcome: { en: 'Each step of the reading order builds only on what was read before it.', vi: 'Mỗi bước trong thứ tự đọc chỉ dựa trên những phần đã đọc trước đó.' },
      result: 'reading-order',
    },
  },
  // Read at 7d3619a: ArchitectureMappingModel holds the components a snapshot's files were grouped into; the three
  // functions are in BE/src/domain/onboarding/guide.ts (lines 16, 87, 140).
  named: [
    { kind: 'model', name: 'ArchitectureMapping', what: { en: 'architecture mapping', vi: 'ánh xạ kiến trúc' } },
    { kind: 'code', name: 'componentDependencies', file: 'BE/src/domain/onboarding/guide.ts',
      what: { en: 'Find the dependencies', vi: 'Xác định quan hệ phụ thuộc' },
      purpose: { en: 'Counts how many times files of one part import files of another.', vi: 'Đếm số lần tệp của phần này import tệp của phần kia.' } },
    { kind: 'code', name: 'readingOrder', file: 'BE/src/domain/onboarding/guide.ts',
      what: { en: 'Order the reading', vi: 'Xếp thứ tự đọc mã' },
      purpose: { en: 'Reads a group after the groups it imports; among the ready ones, the one imported most times by the others first.', vi: 'Đọc một nhóm sau các nhóm nó import; trong các nhóm đã sẵn sàng, nhóm có tổng số lượt import từ các nhóm khác cao hơn đứng trước.' } },
    { kind: 'code', name: 'stronglyConnected', file: 'BE/src/domain/onboarding/guide.ts',
      what: { en: 'Group the circular dependencies', vi: 'Gom các phần phụ thuộc vòng' },
      purpose: { en: 'Finds the parts that import each other, so each such group is read in one step.', vi: 'Tìm những phần import lẫn nhau, để mỗi nhóm như vậy được đọc trong cùng một bước.' } },
  ],
  checked: {
    en: 'Summary written by the team, checked against the calls at the lines cited.',
    vi: 'Tóm tắt do nhóm biên tập, đã đối chiếu với các lời gọi ở những dòng được dẫn.',
  },
}];

/** A repository URL as host/owner/name, lower case ("github.com/capstone-archtime/archtime"), or '' when it is not one. */
export function repoKey(url: string | undefined): string {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|git@|ssh:\/\/git@)?([a-z0-9.-]+\.[a-z]{2,})[/:]([^?#]+?)(?:\.git)?\/?$/i.exec((url ?? '').trim());
  const parts = m ? m[2].split('/').filter(Boolean) : [];
  return m && parts.length >= 2 ? [m[1], ...parts].join('/').toLowerCase() : '';
}

/** Two commit ids name the same commit: one is the start of the other, seven characters at least. */
export const sameCommit = (a: string, b: string) => {
  const x = a.trim().toLowerCase(), y = b.trim().toLowerCase();
  return x.length >= 7 && y.length >= 7 && /^[0-9a-f]+$/.test(x + y) && (x.startsWith(y) || y.startsWith(x));
};

/**
 * The workspace's own result may stand as the conclusion's example only when it was computed at the flow's snapshot:
 * the flow names one, the result names the same, and both are at the same commit. Anything less and the example is a
 * drawing, said to be one.
 */
export const sameSnapshot = (result: { id: string; hash: string }, snapshotId: string | undefined, commit: string) =>
  !!snapshotId && result.id === snapshotId && sameCommit(result.hash, commit);

/** Where a workspace's data comes from: its repository and the commit of the snapshot shown. */
export interface NoteScope { repository?: string; commit?: string }

/**
 * The notes that hold for this repository at this commit. With no repository or no commit known, none: a note is never
 * shown on data it was not checked against.
 */
export function notesIn(scope: NoteScope, notes: readonly JourneyNote[] = JOURNEY_NOTES): JourneyNote[] {
  const repo = repoKey(scope.repository), commit = scope.commit ?? '';
  if (!repo || !commit) return [];
  return notes.filter(n => n.scope.repository.toLowerCase() === repo && n.scope.commits.some(c => sameCommit(c, commit)));
}

/** The note about a request among the notes in scope (see notesIn), if any. */
export const noteFor = (method: string, path: string, notes: readonly JourneyNote[]) =>
  notes.find(n => n.endpoint.method.toUpperCase() === method.toUpperCase() && samePath(n.endpoint.path, path));

/**
 * A note's conclusion for the calls of `fn` in this flow, with the edges it cites, or undefined when the note is not in
 * scope for this repository and the flow's own commit, or the flow does not show every cited call in the note's file at
 * its line (the code moved on, or the note is about another function).
 */
export function conclusionFor(flow: FeatureFlow, fn: { id: string; name: string; file?: string }, repository: string | undefined, notes: readonly JourneyNote[] = JOURNEY_NOTES):
  { note: JourneyNote; text: { en: string; vi: string }; cites: FlowEdge[] } | undefined {
  const note = noteFor(flow.entry.method, flow.entry.path, notesIn({ repository, commit: flow.fullHash }, notes));
  const c = note?.conclusion;
  if (!note || !c || c.in !== fn.name || (fn.file && fn.file !== c.file)) return undefined;
  const names = new Map(flow.nodes.map(n => [n.id, n.name]));
  const cites = c.cites.map(cite => flow.edges.find(e => e.source === fn.id && e.at?.file === c.file && e.at.line === cite.line && names.get(e.target) === cite.callee));
  return cites.every(Boolean) ? { note, text: { en: c.en, vi: c.vi }, cites: cites as FlowEdge[] } : undefined;
}

/**
 * Plain words for the parts of one flow that a note in scope names (see JourneyNote.named): nothing outside the note's
 * repository and commits, and nothing for another node with the same name in another file.
 */
export function namedFor(flow: FeatureFlow, repository: string | undefined, notes: readonly JourneyNote[] = JOURNEY_NOTES):
  (n: Pick<FlowNode, 'kind' | 'name' | 'file'>) => { what: Words; purpose?: Words } | undefined {
  const note = noteFor(flow.entry.method, flow.entry.path, notesIn({ repository, commit: flow.fullHash }, notes));
  const list = note?.named ?? [];
  return n => list.find(e => e.name === n.name && (e.kind === 'model') === (n.kind === 'model') && (!e.file || e.file === n.file));
}

/**
 * The feature whose journey a section of Start here is about: a note in scope (see notesIn) names the request and the
 * screen, and the workspace's own analysis must have found that screen sending that request. Nothing is offered otherwise.
 */
export function sectionFeature(features: readonly Feature[], section: 'reading-order', notes: readonly JourneyNote[]): Feature | undefined {
  for (const n of notes) {
    if (n.section?.id !== section) continue;
    const f = features.find(x => x.from === 'screen' && x.screen && samePath(x.screen.path, n.section!.screenPath)
      && x.entry.method.toUpperCase() === n.endpoint.method.toUpperCase() && samePath(x.entry.path, n.endpoint.path));
    if (f) return f;
  }
  return undefined;
}
