// The document open beside the page, if any. Steps of a learning path and the sources under an answer open it;
// components/reader/ReaderHost shows it. Kept outside React so a click costs no context through every page.

import type { DocumentSource, DocumentType } from './document-sources.ts';

export interface ReaderDocument { fileId: string; name: string; type: DocumentType; size?: number; /** The step of the learning path it is read in. */ stepId?: string }
export interface ReaderRequest {
  projectId: string;
  document: ReaderDocument;
  /** Opened from an answer: the place to show. Without it the person goes on from the page they were on. */
  source?: DocumentSource;
  /** The other documents of the path, when the page that opens this one knows them. */
  siblings?: readonly ReaderDocument[];
  /** The learning path they belong to. */
  pathId?: string;
  /** The document is known to be in `pathId`: the question whose answer names it was asked there. */
  inPath?: boolean;
  /** Goes up with each request, so asking for the same source again shows it again. */
  turn: number;
}

export function createReaderStore() {
  let current: ReaderRequest | null = null, turn = 0;
  const listeners = new Set<() => void>();
  const set = (next: ReaderRequest | null) => { if (next === current) return; current = next; for (const listener of listeners) listener(); };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    get: () => current,
    open(request: Omit<ReaderRequest, 'turn'>) { set({ ...request, turn: ++turn }); },
    /** `askedIn`: the learning path the answer with this source was read from. */
    openSource(projectId: string, source: DocumentSource, askedIn?: string) {
      // From one source to the next the path stays known.
      const same = current?.projectId === projectId && (!askedIn || !current.pathId || current.pathId === askedIn) ? current : null;
      const stepId = same?.siblings?.find(d => d.fileId === source.fileId)?.stepId;
      set({
        projectId, document: { fileId: source.fileId, name: source.name, type: source.type, ...(stepId ? { stepId } : {}) }, source,
        siblings: same?.siblings, pathId: askedIn ?? same?.pathId, ...(askedIn ? { inPath: true } : {}), turn: ++turn,
      });
    },
    /** Asks for the same document once more. */
    again() { if (current) set({ ...current, turn: ++turn }); },
    close() { set(null); },
  };
}

export const readerStore = createReaderStore();

type StepLike = { id?: string; material?: { source: string; fileId?: string; name: string; type: string; size?: number } };
/** The uploaded documents of a path, each once, in the order of its steps. Links open on their own site, not here. */
export function pathDocuments(steps: readonly StepLike[]): ReaderDocument[] {
  const out = new Map<string, ReaderDocument>();
  for (const { id, material: m } of steps) {
    if (m?.source !== 'upload' || !m.fileId || m.type === 'link' || out.has(m.fileId)) continue;
    out.set(m.fileId, { fileId: m.fileId, name: m.name, type: m.type as DocumentType, ...(m.size ? { size: m.size } : {}), ...(id ? { stepId: id } : {}) });
  }
  return [...out.values()];
}
