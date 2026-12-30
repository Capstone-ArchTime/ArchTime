import { useEffect, useState } from 'react';
import { searchText } from '@/features/document-text';
import type { PieceRange } from '@/features/document-text';
import type { PdfFile } from './pdf';

export interface Hit { page: number; ranges: PieceRange[] }
export interface Search { hits: Hit[]; read: number; done: boolean; hasText: boolean }
const MOST = 2000;

/** Looks for words through every page, in order, telling what it has so far. Null while nothing is asked. */
export function useSearch(file: PdfFile | null, query: string): Search | null {
  const [result, setResult] = useState<{ file: PdfFile; query: string; search: Search } | null>(null);
  const asked = query.trim();
  useEffect(() => {
    if (!file || asked.length < 2) return;
    let stopped = false;
    const wait = setTimeout(() => void (async () => {
      const hits: Hit[] = [];
      let hasText = false;
      for (let n = 1; n <= file.pages && !stopped; n++) {
        const index = await file.text(n).then(t => t.index, () => null);
        if (index?.text) hasText = true;
        if (index && hits.length < MOST) hits.push(...searchText(index, asked).map(ranges => ({ page: n, ranges })));
        if (!stopped && (n % 25 === 0 || n === file.pages)) setResult({ file, query: asked, search: { hits: [...hits], read: n, done: n === file.pages, hasText } });
      }
    })(), 200);
    return () => { stopped = true; clearTimeout(wait); };
  }, [file, asked]);
  if (!file || asked.length < 2) return null;
  return result && result.file === file && result.query === asked ? result.search : { hits: [], read: 0, done: false, hasText: false };
}
