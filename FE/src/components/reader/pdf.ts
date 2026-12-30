// pdf.js as the reader uses it. The worker and every file it needs come from ArchTime itself (vite.config.ts, pdfjsFiles).
import { GlobalWorkerOptions, TextLayer, VerbosityLevel, getDocument, version } from 'pdfjs-dist';
import type { PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { indexText } from '@/features/document-text';
import type { TextIndex } from '@/features/document-text';

GlobalWorkerOptions.workerSrc = workerUrl;
const files = `${window.location.origin}${import.meta.env.BASE_URL}assets/pdfjs-${version}/`;

export type PageText = { content: Awaited<ReturnType<PDFPageProxy['getTextContent']>>; index: TextIndex };
export interface PdfFile {
  pages: number;
  /** Of every page, in points, so that a page's place is known before it is drawn. */
  sizes: { width: number; height: number }[];
  page(n: number): Promise<PDFPageProxy>;
  text(n: number): Promise<PageText>;
  close(): void;
}

export async function openPdf(blob: Blob, signal: AbortSignal): Promise<PdfFile> {
  const task = getDocument({
    data: new Uint8Array(await blob.arrayBuffer()), enableXfa: false,
    // Oddities of a file's fonts are not the reader's news.
    verbosity: VerbosityLevel.ERRORS,
    cMapUrl: `${files}cmaps/`, cMapPacked: true, standardFontDataUrl: `${files}standard_fonts/`, wasmUrl: `${files}wasm/`, iccUrl: `${files}iccs/`,
  });
  const close = () => { void task.destroy(); };
  signal.addEventListener('abort', close, { once: true });
  const pdf = await task.promise;
  const sizes: PdfFile['sizes'] = [];
  for (let from = 1; from <= pdf.numPages; from += 40) {
    const some = await Promise.all(Array.from({ length: Math.min(40, pdf.numPages - from + 1) }, (_, i) => pdf.getPage(from + i)));
    for (const page of some) { const { width, height } = page.getViewport({ scale: 1 }); sizes.push({ width, height }); }
  }
  const texts = new Map<number, Promise<PageText>>();
  return {
    pages: pdf.numPages, sizes, page: n => pdf.getPage(n), close,
    text(n) {
      let text = texts.get(n);
      if (!text) {
        text = pdf.getPage(n).then(page => page.getTextContent()).then(content => ({
          content,
          // The text layer makes one element for each item that has a string, in this order.
          index: indexText(content.items.flatMap(item => ('str' in item ? [{ str: item.str, hasEOL: item.hasEOL }] : []))),
        }));
        texts.set(n, text);
        text.catch(() => texts.delete(n));
      }
      return text;
    },
  };
}

/** The page's text over its picture, invisible, for selecting and for finding where words stand. One element per item. */
export async function drawText(page: PDFPageProxy, text: PageText, container: HTMLElement): Promise<HTMLElement[]> {
  const layer = new TextLayer({ textContentSource: text.content, container, viewport: page.getViewport({ scale: 1 }) });
  await layer.render();
  return layer.textDivs;
}

const MOST_PIXELS = 16_000_000;
/** Draws a page on a canvas of its own. `cancel` ends it; the promise then rejects. */
export function drawPage(page: PDFPageProxy, scale: number): { canvas: HTMLCanvasElement; done: Promise<unknown>; cancel(): void } {
  const plain = page.getViewport({ scale });
  const density = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (plain.width * plain.height)));
  const viewport = page.getViewport({ scale: scale * density }), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const task = page.render({ canvas, viewport });
  return { canvas, done: task.promise, cancel: () => task.cancel() };
}
