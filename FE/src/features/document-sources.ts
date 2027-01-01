// The documents behind an answer, as the server names them: which file, where in it, and the words the answer rests on.

export type DocumentType = 'pdf' | 'docx' | 'pptx';
/** A part of a page read from its picture (OCR): 0..1 from the page's top left corner. */
export interface PageRect { x: number; y: number; width: number; height: number }
export interface DocumentSource {
  fileId: string;
  name: string;
  type: DocumentType;
  /** The place as the document's own kind names it ("trang 14", "đoạn 3169", "slide 2"). */
  ref: string;
  /** 1-based, of a PDF or a deck. A Word file has no fixed pages, so its paragraph number is never taken for one. */
  page?: number;
  quote?: string;
  rect?: PageRect;
}

/** What an answer was read from: the document asked about (`open`), or every document of its learning path (`path`). */
export interface AnswerDocument { fileId: string; name: string; scope: 'open' | 'path' }
export function readAnswerDocument(value: unknown): AnswerDocument | null {
  const d = value as Partial<AnswerDocument> | null | undefined;
  if (!d || typeof d !== 'object' || typeof d.fileId !== 'string' || !d.fileId || d.scope !== 'open' && d.scope !== 'path') return null;
  return { fileId: d.fileId, name: typeof d.name === 'string' ? d.name.trim() : '', scope: d.scope };
}

const TYPES: readonly string[] = ['pdf', 'docx', 'pptx'];
const share = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;

function readRect(value: unknown): PageRect | undefined {
  const r = value as Partial<PageRect> | null | undefined;
  if (!r || typeof r !== 'object' || !share(r.x) || !share(r.y) || !share(r.width) || !share(r.height)) return undefined;
  const width = Math.min(r.width, 1 - r.x), height = Math.min(r.height, 1 - r.y);
  return width > 0 && height > 0 ? { x: r.x, y: r.y, width, height } : undefined;
}

/** The sources as sent, without what cannot be opened. Older answers have none: an empty list, and their text says it all. */
export function readDocumentSources(value: unknown): DocumentSource[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>(), out: DocumentSource[] = [];
  for (const item of value as (Partial<DocumentSource> | null)[]) {
    if (!item || typeof item !== 'object' || typeof item.fileId !== 'string' || !item.fileId || typeof item.type !== 'string' || !TYPES.includes(item.type)) continue;
    const page = Number.isInteger(item.page) && item.page! > 0 ? item.page : undefined;
    const quote = typeof item.quote === 'string' && item.quote.trim() ? item.quote : undefined;
    const rect = readRect(item.rect);
    const source: DocumentSource = {
      fileId: item.fileId, type: item.type, name: typeof item.name === 'string' && item.name.trim() ? item.name : `document.${item.type}`,
      ref: typeof item.ref === 'string' ? item.ref.trim() : '',
      ...(page ? { page } : {}), ...(quote ? { quote } : {}), ...(rect ? { rect } : {}),
    };
    const key = JSON.stringify([source.fileId, source.ref, page, quote, rect]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(source);
  }
  return out;
}
