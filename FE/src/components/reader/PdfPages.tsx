import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Ref } from 'react';
import type { PageRect } from '@/features/document-sources';
import PdfPage from './PdfPage';
import type { Mark } from './PdfPage';
import type { PdfFile } from './pdf';

const GAP = 14, SIDE = 16;
/** Where in the window the page being read is taken from, and where a marked passage is put. */
const EYE = 0.3;
const NONE: readonly Mark[] = [];

export interface PagesHandle { goTo(page: number): void; focus(): void }
interface Props {
  file: PdfFile; start: number;
  /** null: as wide as the room there is. */
  zoom: number | null;
  marks: ReadonlyMap<number, readonly Mark[]>;
  /** The mark to bring into view; `turn` goes up to ask for the same one again. */
  seek: { page: number; key: string; turn: number } | null;
  label: string; pageLabel(page: number): string; pageFailed: string;
  onPage(page: number): void; onScale(scale: number): void;
  ref?: Ref<PagesHandle>;
}

/** The pages under one another. Only those near the window are drawn, so a report of hundreds of pages opens like a short one. */
export default function PdfPages({ file, start, zoom, marks, seek, label, pageLabel, pageFailed, onPage, onScale, ref }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const [near, setNear] = useState<{ first: number; last: number }>({ first: start, last: start });
  /** The point being read, as a share of its page, kept while pages are resized. */
  const eye = useRef({ page: Math.min(start, file.pages), y: 0, x: 0.5, top: true });
  const current = useRef(0), sought = useRef(0);
  /** The passage last brought into view, until the person scrolls away: it stays in view when the window changes. */
  const pin = useRef<{ page: number; at: PageRect; top: number } | null>(null);

  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => setRoom(now => (now && now.width === element.clientWidth && now.height === element.clientHeight ? now : { width: element.clientWidth, height: element.clientHeight }));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  const fit = room ? Math.min(2.2, Math.max(0.2, (room.width - 2 * SIDE) / file.sizes[0].width)) : 1;
  const scale = zoom ?? fit;
  useEffect(() => { if (room) onScale(scale); }, [room, scale, onScale]);

  const layout = useMemo(() => {
    let y = GAP;
    const width = Math.max(room?.width ?? 0, ...file.sizes.map(s => s.width * scale + 2 * SIDE));
    const pages = file.sizes.map(s => {
      const page = { top: y, left: (width - s.width * scale) / 2, width: s.width * scale, height: s.height * scale };
      y += page.height + GAP;
      return page;
    });
    return { pages, width, height: y };
  }, [file, scale, room?.width]);

  const look = useCallback(() => {
    const element = box.current;
    if (!element || !element.clientHeight) return;
    if (pin.current && Math.abs(element.scrollTop - pin.current.top) > 2) pin.current = null;
    const { pages, width } = layout, from = element.scrollTop, to = from + element.clientHeight, at = from + element.clientHeight * EYE;
    const under = (y: number) => { let a = 0, b = pages.length - 1; while (a < b) { const mid = (a + b + 1) >> 1; if (pages[mid].top - GAP <= y) a = mid; else b = mid - 1; } return a; };
    // At the very end the last page counts as read, however short it is.
    const read = from > 0 && to >= element.scrollHeight - 2 ? under(to) : under(at);
    eye.current = { page: read + 1, y: (at - pages[read].top) / pages[read].height, x: (element.scrollLeft + element.clientWidth / 2) / width, top: false };
    if (current.current !== read + 1) { current.current = read + 1; onPage(read + 1); }
    const first = Math.max(1, under(from)), last = Math.min(pages.length, under(to) + 2);
    setNear(now => (now.first === first && now.last === last ? now : { first, last }));
  }, [layout, onPage]);

  const showPassage = useCallback((page: number, at: PageRect) => {
    const element = box.current!, place = layout.pages[page - 1];
    // The page from its top when the passage shows there too: a slide is read whole. Else the passage, with some lines above.
    const whole = GAP + (at.y + at.height) * place.height < element.clientHeight * 0.92;
    element.scrollTop = whole ? place.top - GAP : place.top + at.y * place.height - element.clientHeight * EYE;
    const left = place.left + at.x * place.width, right = left + at.width * place.width;
    if (left < element.scrollLeft || right > element.scrollLeft + element.clientWidth) element.scrollLeft = left - SIDE * 2;
    pin.current = { page, at, top: element.scrollTop };
  }, [layout]);

  // Another size, or the first one: back to the point being read.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !room) return;
    const { page, y, x, top } = eye.current, place = layout.pages[page - 1];
    if (pin.current) { showPassage(pin.current.page, pin.current.at); look(); return; }
    element.scrollTop = top ? place.top - GAP : place.top + y * place.height - element.clientHeight * EYE;
    element.scrollLeft = x * layout.width - element.clientWidth / 2;
    look();
  }, [layout, room, look, showPassage]);

  const goTo = useCallback((page: number) => {
    const place = layout.pages[Math.min(Math.max(page, 1), layout.pages.length) - 1];
    if (box.current) box.current.scrollTop = place.top - GAP;
    look();
  }, [layout, look]);
  useImperativeHandle(ref, () => ({ goTo, focus: () => box.current?.focus({ preventScroll: true }) }), [goTo]);

  // First the page, so that it is drawn; then, once its words have their place, the marked ones.
  const ready = room !== null, gone = useRef(0);
  useEffect(() => {
    if (!seek || !ready || gone.current === seek.turn) return;
    gone.current = seek.turn;
    // Words already drawn were brought into view by their page, before this runs.
    if (sought.current !== seek.turn) goTo(seek.page);
  }, [seek, ready, goTo]);
  const onSeek = useCallback((page: number, at: PageRect) => {
    if (!box.current || !seek || sought.current === seek.turn || page !== seek.page) return;
    sought.current = seek.turn;
    showPassage(page, at);
    look();
  }, [seek, showPassage, look]);

  const shown = [];
  for (let n = near.first; room && n <= near.last; n++) {
    const { top, left, width, height } = layout.pages[n - 1];
    shown.push(<PdfPage key={n} file={file} n={n} scale={scale} style={{ top, left, width, height }} marks={marks.get(n) ?? NONE} label={pageLabel(n)} failed={pageFailed}
      seek={seek?.page === n ? seek.key : null} onSeek={onSeek} />);
  }
  return <div ref={box} tabIndex={0} role="document" aria-label={label} onScroll={look} data-reader-pages
    className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-[var(--at-panel-2)] outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--at-link)]">
    <div className="relative" style={{ width: layout.width, height: layout.height }}>{shown}</div>
  </div>;
}
