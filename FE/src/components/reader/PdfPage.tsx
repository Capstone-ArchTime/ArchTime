import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import type { PieceRange } from '@/features/document-text';
import type { PageRect } from '@/features/document-sources';
import { drawPage, drawText } from './pdf';
import type { PdfFile } from './pdf';

/** Something marked on a page: words (parts of its text), or an area of its picture. */
export interface Mark { key: string; kind: 'source' | 'area' | 'search' | 'active'; ranges?: PieceRange[]; rect?: PageRect }
type Box = PageRect & { key: string; kind: Mark['kind'] };

/** The boxes around words, as shares of the page, so they stay in place while the page is resized. Pieces of one line join. */
function boxesOf(mark: Mark, texts: HTMLElement[], paper: DOMRect): Box[] {
  if (mark.rect) return [{ ...mark.rect, key: mark.key, kind: mark.kind }];
  const out: Box[] = [];
  for (const { item, start, end } of mark.ranges ?? []) {
    const node = texts[item]?.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) continue;
    const range = document.createRange(), length = node.textContent?.length ?? 0;
    range.setStart(node, Math.min(start, length));
    range.setEnd(node, Math.min(end, length));
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      const box = { x: (r.left - paper.left) / paper.width, y: (r.top - paper.top) / paper.height, width: r.width / paper.width, height: r.height / paper.height };
      const last = out[out.length - 1];
      const sameLine = last && Math.abs(last.y - box.y) < box.height * 0.4 && Math.abs(last.height - box.height) < box.height * 0.5;
      const near = sameLine && box.x >= last.x && box.x - (last.x + last.width) < (box.height * paper.height * 0.8) / paper.width;
      if (near) {
        const y = Math.min(last.y, box.y), bottom = Math.max(last.y + last.height, box.y + box.height);
        last.width = Math.max(last.width, box.x + box.width - last.x); last.y = y; last.height = bottom - y;
      } else out.push({ ...box, key: mark.key, kind: mark.kind });
    }
  }
  return out;
}

interface Props {
  file: PdfFile; n: number; scale: number; style: CSSProperties; marks: readonly Mark[]; label: string; failed: string;
  /** The mark to bring into view, told once it is on the page. */
  seek: string | null; onSeek(page: number, at: PageRect): void;
}

export default function PdfPage({ file, n, scale, style, marks, label, failed, seek, onSeek }: Props) {
  const paper = useRef<HTMLDivElement>(null), picture = useRef<HTMLDivElement>(null), words = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'drawing' | 'drawn' | 'failed'>('drawing');
  const [texts, setTexts] = useState<HTMLElement[] | null>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);

  // The picture. The one before stays, stretched, until the new size is ready.
  useEffect(() => {
    let stopped = false, cancel = () => {};
    void file.page(n).then(async page => {
      if (stopped) return;
      const drawing = drawPage(page, scale);
      cancel = drawing.cancel;
      await drawing.done;
      if (stopped) return;
      drawing.canvas.className = 'block h-full w-full';
      picture.current?.replaceChildren(drawing.canvas);
      setState('drawn');
    }).catch(() => { if (!stopped) setState('failed'); });
    return () => { stopped = true; cancel(); };
  }, [file, n, scale]);

  // The words, once: their layer grows with the page (--total-scale-factor).
  useEffect(() => {
    const layer = words.current!;
    let stopped = false;
    const own = document.createElement('div');
    own.className = 'at-reader-text';
    layer.replaceChildren(own);
    void Promise.all([file.page(n), file.text(n)]).then(([page, text]) => (stopped ? null : drawText(page, text, own)))
      .then(divs => { if (!stopped && divs) setTexts(divs); }).catch(() => { /* A page that is only a picture still shows. */ });
    return () => { stopped = true; };
  }, [file, n]);

  useLayoutEffect(() => {
    const box = paper.current!.getBoundingClientRect();
    setBoxes(marks.flatMap(mark => (mark.rect || texts ? boxesOf(mark, texts ?? [], box) : [])));
  }, [marks, texts, scale]);

  const wanted = seek ? boxes.find(b => b.key === seek) : undefined;
  useEffect(() => { if (wanted) onSeek(n, wanted); }, [wanted, n, onSeek]);

  return <div ref={paper} data-page={n} role="group" aria-label={label} aria-busy={state === 'drawing'} className="absolute overflow-hidden rounded-sm bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3),0_8px_24px_rgb(0_0_0/0.18)]"
    style={{ ...style, '--total-scale-factor': scale, '--scale-round-x': '1px', '--scale-round-y': '1px' } as CSSProperties}>
    <div ref={picture} aria-hidden="true" className="absolute inset-0" />
    {state === 'drawing' && <Loader2 size={20} aria-hidden="true" className="absolute left-1/2 top-24 -ml-2.5 animate-spin text-slate-400" />}
    {state === 'failed' && <p role="alert" className="absolute inset-x-4 top-16 flex items-center justify-center gap-2 text-sm text-slate-600"><AlertTriangle size={14} aria-hidden="true" />{failed}</p>}
    {boxes.map((b, i) => <div key={i} className="at-reader-mark" data-kind={b.kind} data-mark={b.key} style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%` }} />)}
    <div ref={words} className="absolute inset-0" />
  </div>;
}
