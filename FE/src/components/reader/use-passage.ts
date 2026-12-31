import { useEffect, useState } from 'react';
import type { DocumentSource } from '@/features/document-sources';
import { locateQuote } from '@/features/document-text';
import type { Mark } from './PdfPage';
import type { PdfFile } from './pdf';

export type Passage =
  | { state: 'locating'; at?: number }
  | { state: 'found'; pages: number[]; whole: boolean; area?: boolean }
  | { state: 'missing'; page?: number }
  | { state: 'page-only'; page: number }
  | { state: 'no-page'; page: number }
  | { state: 'no-place' };
export const PASSAGE = 'passage';

/** Where the source of an answer stands in the open document. Only words that are there, or an area the server read, are marked. */
export function usePassage(file: PdfFile | null, source: DocumentSource | undefined, turn: number): { passage: Passage | null; marks: ReadonlyMap<number, Mark> } {
  const [found, setFound] = useState<{ file: PdfFile; turn: number; passage: Passage; marks: ReadonlyMap<number, Mark> } | null>(null);
  useEffect(() => {
    if (!file || !source) return;
    let stopped = false;
    // A paragraph number of a Word file is never a page; a page the server gives is.
    const { page, quote, rect } = source;
    const say = (passage: Passage, marks: [number, Mark][] = []) => { if (!stopped) setFound({ file, turn, passage, marks: new Map(marks) }); };
    void (async () => {
      // Read from a picture: the page has no such words, or has them somewhere else than the picture.
      if (rect && page && page <= file.pages) { say({ state: 'found', pages: [page], whole: true, area: true }, [[page, { key: PASSAGE, kind: 'area', rect }]]); return; }
      if (page && page > file.pages && !quote) { say({ state: 'no-page', page }); return; }
      if (quote) {
        say({ state: 'locating' });
        const textOf = async (n: number) => (await file.text(n)).index;
        let told = 0;
        const onProgress = (at: number) => { if (at - told >= 10) { told = at; say({ state: 'locating', at }); } };
        const look = (from?: number) => locateQuote({ quote, page: from, pages: file.pages, textOf, onProgress, stopped: () => stopped });
        let result = await look(page);
        // Word files get their pages when they are turned into a PDF, so a page may be off by a few: the words decide.
        if (!result && page && source.type === 'docx') result = await look();
        if (stopped) return;
        if (result) {
          say({ state: 'found', pages: result.places.map(p => p.page), whole: result.whole },
            result.places.map(p => [p.page, { key: PASSAGE, kind: 'source', ranges: p.match.ranges }]));
          return;
        }
      }
      if (quote) say({ state: 'missing', page: page && page <= file.pages ? page : undefined });
      else say(page ? { state: 'page-only', page } : { state: 'no-place' });
    })().catch(() => say({ state: 'missing', page }));
    return () => { stopped = true; };
  }, [file, source, turn]);
  const now = found && found.file === file && found.turn === turn ? found : null;
  return { passage: now?.passage ?? null, marks: now?.marks ?? NO_MARKS };
}
const NO_MARKS: ReadonlyMap<number, Mark> = new Map();
