import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Dropdown, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import { Minus, Plus, Scan } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import { boundsOf, frame, zoomAt, type Size, type Transform } from '@/features/architecture/viewport';
import { BOX, canvasSize, diagramPositions, MAX_COORDINATE } from '@/features/component-diagram';
import { arrowKey, type ArrowState, type ReviewedArrow } from '@/features/diagram-setup';
import type { Component, Dependency } from '../workspace-store';
import { FOLDER_DRAG } from './FolderTray';
import { InlineText } from './InlineText';
import { SETUP } from './messages';

export type Point = { x: number; y: number };
/** What a menu is about: a box, an arrow, or a place on the empty canvas. */
export type MenuTarget = { kind: 'box'; id: string } | { kind: 'arrow'; source: string; target: string } | { kind: 'canvas'; at: Point };
/** The text being written on the canvas: the name of a box, or the label of an arrow. */
export type Editing = { kind: 'box'; id: string } | { kind: 'label'; source: string; target: string };
type Gesture =
  | { kind: 'move'; id: string; offset: Point; start: Point; at: Point | null }
  | { kind: 'link'; from: string; at: Point }
  | { kind: 'pan'; start: Point; from: Transform; moved: boolean };

const STROKE: Record<ArrowState, string> = { allowed: 'stroke-[var(--at-accent)]', undecided: 'stroke-[var(--at-warn)]', forbidden: 'stroke-[var(--at-danger)]' };
const FILL: Record<ArrowState, string> = { allowed: 'fill-[var(--at-accent)]', undecided: 'fill-[var(--at-warn)]', forbidden: 'fill-[var(--at-danger)]' };
/** With more arrows than this the labels go, and the arrows of the selected box stand out from the rest. */
const CROWDED = 10;
const STEP = 1.25;
const PAD = { top: 12, right: 12, bottom: 56, left: 12 };

/**
 * The diagram, changed by hand: drag a box to move it, drop a folder on it, pull its dot to another box to allow a
 * dependency, and right-click a box, an arrow or the empty canvas for everything else. Arrows the code has but the
 * diagram does not are drawn dashed. The whole diagram is shown until the person zooms or moves it; the wheel alone
 * scrolls the page, since lists follow below.
 */
export function DiagramCanvas({ components, dependencies, arrows, ahead, selected, locked, label, fitKey, menuFor, editing, onText, onTextEnd, onEdit, onSelect, onMove, onLink, onDropFolder }: {
  components: Component[];
  dependencies: Dependency[];
  /** The arrows of the code; those the diagram does not allow are drawn too. */
  arrows: ReviewedArrow[];
  /** Arrows a rule forbids that the code does not have. */
  ahead: { source: string; target: string }[];
  selected: string | null;
  locked: boolean;
  label: string;
  /** A new value shows the whole diagram again. */
  fitKey: number;
  menuFor: (target: MenuTarget) => MenuProps['items'];
  editing: Editing | null;
  /** Null when the text was taken, else what is wrong with it. */
  onText: (text: string) => string | null;
  onTextEnd: () => void;
  onEdit: (what: Editing) => void;
  onSelect: (id: string | null) => void;
  onMove: (id: string, at: Point) => void;
  onLink: (source: string, target: string) => void;
  onDropFolder: (id: string) => void;
}) {
  const m = useMessages(SETUP);
  const boxRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  // The click that ends a drag must not select or open anything.
  const dragged = useRef(false);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  // Null: the whole diagram, whatever its size.
  const [moved, setMoved] = useState<Transform | null>(null);
  const [menu, setMenu] = useState<{ target: MenuTarget; at: Point; n: number } | null>(null);
  const [fitted, setFitted] = useState(fitKey);
  if (fitted !== fitKey) { setFitted(fitKey); setMoved(null); }

  const placed = diagramPositions(components);
  const bounds = boundsOf([...placed.values()].map(p => ({ ...p, ...BOX })), 30) ?? { x: 0, y: 0, ...canvasSize(placed) };
  const view = moved ?? frame(size, bounds, { pad: PAD });
  const positions = new Map(placed);
  if (gesture?.kind === 'move' && gesture.at) positions.set(gesture.id, gesture.at);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const zoom = (factor: number, at: Point = { x: size.w / 2, y: size.h / 2 }) => setMoved(zoomAt(view, factor, at.x, at.y));
  // The wheel listener is attached once and zooms from the view of the latest render.
  const latestZoom = useRef(zoom);
  useEffect(() => { latestZoom.current = zoom; });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    // A pinch on a trackpad arrives as Ctrl and wheel.
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      latestZoom.current(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 16 : 1) * 0.0022), { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  // Escape lets go of an arrow that is being pulled.
  const pulling = gesture?.kind === 'link';
  useEffect(() => {
    if (!pulling) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setGesture(null); setOver(null); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [pulling]);

  const boxAt = (p: Point) => components.findLast(c => { const b = positions.get(c.id)!; return p.x >= b.x && p.x <= b.x + BOX.width && p.y >= b.y && p.y <= b.y + BOX.height; })?.id ?? null;
  function onScreen(event: { clientX: number; clientY: number }): Point {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: event.clientX - r.left, y: event.clientY - r.top };
  }
  const toCanvas = (p: Point): Point => ({ x: (p.x - view.tx) / view.k, y: (p.y - view.ty) / view.k });
  const toScreen = (p: Point): Point => ({ x: p.x * view.k + view.tx, y: p.y * view.k + view.ty });
  // Held once a drag begins, so it goes on outside the canvas; before that the click still belongs to the box or arrow.
  const hold = (event: React.PointerEvent) => { dragged.current = true; svgRef.current?.setPointerCapture(event.pointerId); };

  function move(event: React.PointerEvent) {
    if (!gesture) return;
    const s = onScreen(event), p = toCanvas(s);
    if (gesture.kind === 'link') { setGesture({ ...gesture, at: p }); setOver(boxAt(p)); return; }
    const far = Math.hypot(s.x - gesture.start.x, s.y - gesture.start.y) > 4;
    if (gesture.kind === 'pan') {
      if (!gesture.moved && !far) return;
      if (!gesture.moved) { hold(event); setGesture({ ...gesture, moved: true }); }
      setMoved({ ...gesture.from, tx: gesture.from.tx + s.x - gesture.start.x, ty: gesture.from.ty + s.y - gesture.start.y });
      return;
    }
    if (!gesture.at && !far) return;
    // The view stays where it is from here on: fitting again would move the canvas under the pointer.
    if (!gesture.at) { hold(event); setMoved(view); }
    setGesture({ ...gesture, at: { x: p.x - gesture.offset.x, y: p.y - gesture.offset.y } });
  }
  function end(finished: boolean) {
    if (gesture?.kind === 'move' && gesture.at) {
      const keep = (v: number) => Math.min(Math.max(0, Math.round(v)), MAX_COORDINATE);
      onMove(gesture.id, { x: keep(gesture.at.x), y: keep(gesture.at.y) });
    }
    if (gesture?.kind === 'link') {
      const target = finished ? boxAt(gesture.at) : null;
      if (target && target !== gesture.from) onLink(gesture.from, target);
      setOver(null);
    }
    setGesture(null);
  }
  function openMenu(event: React.MouseEvent, target: MenuTarget, fallback?: Point) {
    event.preventDefault(); event.stopPropagation();
    setGesture(null);
    // Opened with the menu key there is no pointer to open it at.
    const at = event.clientX || event.clientY || !fallback ? onScreen(event) : fallback;
    setMenu(old => ({ target, at, n: (old?.n ?? 0) + 1 }));
  }
  function keys(event: React.KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest('input')) return;
    if (event.key === '+' || event.key === '=') zoom(STEP);
    else if (event.key === '-') zoom(1 / STEP);
    else if (event.key === '0') setMoved(null);
    else return;
    event.preventDefault();
  }

  const imports = new Map(arrows.map(a => [arrowKey(a.source, a.target), a.count]));
  const drawn = [
    ...dependencies.map(d => ({ source: d.source, target: d.target, state: 'allowed' as ArrowState, text: d.label })),
    ...arrows.filter(a => a.state !== 'allowed').map(a => ({ source: a.source, target: a.target, state: a.state, text: '' })),
    ...ahead.map(a => ({ ...a, state: 'forbidden' as ArrowState, text: '' })),
  ].flatMap((e, i) => {
    const a = positions.get(e.source), b = positions.get(e.target);
    return a && b ? [{ ...e, key: arrowKey(e.source, e.target), ...route(a, b, i) }] : [];
  });
  const crowded = drawn.length > CROWDED;
  const nameOf = (id: string) => components.find(c => c.id === id)?.name ?? '';
  const menuArrow = menu?.target.kind === 'arrow' ? arrowKey(menu.target.source, menu.target.target) : editing?.kind === 'label' ? arrowKey(editing.source, editing.target) : null;
  const menuBox = menu?.target.kind === 'box' ? menu.target.id : null;
  const items = menu ? menuFor(menu.target) : undefined;

  let field: ReactNode = null;
  if (editing) {
    const box = editing.kind === 'box' ? components.find(c => c.id === editing.id) : undefined;
    const arrow = editing.kind === 'label' ? drawn.find(d => d.key === arrowKey(editing.source, editing.target)) : undefined;
    const at = box ? toScreen(positions.get(box.id)!) : arrow ? toScreen({ x: arrow.mid.x - 80, y: arrow.mid.y - 16 }) : null;
    const width = Math.max(180, BOX.width * view.k);
    if (at) field = <InlineText key={box?.id ?? arrow!.key} initial={box?.name ?? arrow!.text} maxLength={box ? 80 : 40} label={m(box ? 'nameLabel' : 'labelLabel')} onText={onText} onEnd={onTextEnd}
      style={{ left: Math.min(Math.max(4, at.x), Math.max(4, size.w - width - 4)), top: Math.min(Math.max(4, at.y), Math.max(4, size.h - 60)), width }} />;
  }

  return <div ref={boxRef} onKeyDown={keys} className="relative overflow-hidden h-[60vh] min-h-[360px] bg-[var(--at-page)] border border-[var(--at-line)]">
    <svg ref={svgRef} className={`block w-full h-full touch-none select-none ${gesture?.kind === 'pan' && gesture.moved ? 'cursor-grabbing' : 'cursor-grab'}`} aria-label={label}
      onPointerDownCapture={() => { dragged.current = false; }}
      onPointerDown={e => { if (e.button === 0) setGesture({ kind: 'pan', start: onScreen(e), from: view, moved: false }); }}
      onPointerMove={move} onPointerUp={() => end(true)} onPointerCancel={() => end(false)}
      onPointerLeave={e => { if (!svgRef.current?.hasPointerCapture(e.pointerId)) end(false); }}
      onClick={e => { if (e.target === svgRef.current && !dragged.current) onSelect(null); }}
      onContextMenu={e => openMenu(e, { kind: 'canvas', at: toCanvas(onScreen(e)) })}>
      <defs>{(Object.keys(FILL) as ArrowState[]).map(state => <marker key={state} id={`arrow-${state}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 Z" className={FILL[state]} /></marker>)}</defs>
      <g transform={`translate(${view.tx},${view.ty}) scale(${view.k})`}>
        {drawn.map(e => {
          const mine = !selected || e.source === selected || e.target === selected, active = e.key === menuArrow;
          const target: MenuTarget = { kind: 'arrow', source: e.source, target: e.target };
          const count = imports.get(e.key);
          return <g key={e.key} className="group cursor-pointer" onClick={event => { if (!dragged.current) openMenu(event, target); }} onContextMenu={event => openMenu(event, target)}>
            <title>{`${nameOf(e.source)} → ${nameOf(e.target)}${count ? `: ${m('importsCount', { count })}` : ''}`}</title>
            <g className={active ? '' : `group-hover:opacity-100 ${crowded && !mine ? 'opacity-15' : crowded && !selected && e.state === 'allowed' ? 'opacity-45' : ''}`}>
              <path d={e.path} fill="none" className={`${STROKE[e.state]} group-hover:[stroke-width:2.5]`} strokeWidth={active ? 3 : 1.5} strokeDasharray={e.state === 'allowed' ? undefined : '5 4'} markerEnd={`url(#arrow-${e.state})`} />
              {!crowded && e.text && <text x={e.mid.x + 8} y={e.mid.y} className="fill-[var(--at-muted)]" fontSize="10">{e.text.slice(0, 24)}</text>}
            </g>
            {/* The line itself is too thin to hit. */}
            <path d={e.path} fill="none" stroke="transparent" strokeWidth={14} pointerEvents="stroke" />
          </g>;
        })}
        {components.map(c => {
          const p = positions.get(c.id)!, active = c.id === selected || c.id === over || c.id === menuBox;
          return <g key={c.id} transform={`translate(${p.x},${p.y})`} role="button" tabIndex={0} aria-label={m('boxLabel', { name: c.name })} aria-pressed={c.id === selected} aria-haspopup="menu"
            onPointerDown={e => { e.stopPropagation(); if (e.button !== 0) return; const s = onScreen(e), at = toCanvas(s); setGesture({ kind: 'move', id: c.id, offset: { x: at.x - p.x, y: at.y - p.y }, start: s, at: null }); }}
            onClick={() => { if (!dragged.current) onSelect(c.id === selected ? null : c.id); }}
            onDoubleClick={() => { if (!locked) onEdit({ kind: 'box', id: c.id }); }}
            onContextMenu={e => openMenu(e, { kind: 'box', id: c.id }, toScreen({ x: p.x + BOX.width / 2, y: p.y + BOX.height }))}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(c.id === selected ? null : c.id); } else if (e.key === 'F2' && !locked) { e.preventDefault(); onEdit({ kind: 'box', id: c.id }); } }}
            onDragOver={e => { if (e.dataTransfer.types.includes(FOLDER_DRAG)) { e.preventDefault(); setOver(c.id); } }} onDragLeave={() => setOver(null)}
            onDrop={e => { e.preventDefault(); setOver(null); onDropFolder(c.id); }}
            className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-[var(--at-text-strong)] hover:[&>rect]:stroke-[var(--at-text-strong)]">
            <title>{[c.name, c.pathPrefixes.join(', ') || c.description].filter(Boolean).join(': ')}</title>
            <rect width={BOX.width} height={BOX.height} rx="12" strokeWidth={active ? 3 : 1} className={`fill-[var(--at-solid)] ${active ? 'stroke-[var(--at-text-strong)]' : 'stroke-[var(--at-accent)]'}`} />
            <text x="14" y="25" className="fill-[var(--at-link)]" fontSize="10">{c.kind.toUpperCase()}</text>
            <text x="14" y="46" className="fill-[var(--at-text)]" fontSize="13">{c.name.length > 23 ? `${c.name.slice(0, 22)}…` : c.name}</text>
            <text x="14" y="65" className="fill-[var(--at-muted)]" fontSize="10">{pathText(c.pathPrefixes)}</text>
            {!locked && <circle cx={BOX.width} cy={BOX.height / 2} r="6" className="fill-[var(--at-panel)] stroke-[var(--at-accent)] cursor-crosshair hover:fill-[var(--at-accent)]" strokeWidth="1.5"
              onPointerDown={e => { if (e.button !== 0) return; e.stopPropagation(); hold(e); setGesture({ kind: 'link', from: c.id, at: toCanvas(onScreen(e)) }); }}><title>{m('pullDot')}</title></circle>}
          </g>;
        })}
        {gesture?.kind === 'link' && (() => { const p = positions.get(gesture.from)!; return <line x1={p.x + BOX.width} y1={p.y + BOX.height / 2} x2={gesture.at.x} y2={gesture.at.y} className="stroke-[var(--at-accent)] pointer-events-none" strokeWidth="1.5" strokeDasharray="4 3" />; })()}
      </g>
    </svg>
    <div role="toolbar" aria-label={m('zoomTools')} className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] px-1.5 py-1 shadow-[var(--at-shadow-overlay)]">
      <Tool label={m('zoomOut')} onClick={() => zoom(1 / STEP)}><Minus size={16} /></Tool>
      <span className="w-11 text-center text-xs tabular-nums text-[var(--at-muted)]">{Math.round(view.k * 100)}%</span>
      <Tool label={m('zoomIn')} onClick={() => zoom(STEP)}><Plus size={16} /></Tool>
      <Tool label={m('zoomFit')} onClick={() => setMoved(null)}><Scan size={16} /></Tool>
    </div>
    {menu && !!items?.length && <Dropdown key={menu.n} open autoFocus trigger={['click']} menu={{ items, onClick: () => setMenu(null) }} onOpenChange={open => { if (!open) setMenu(null); }}>
      <span aria-hidden="true" className="absolute w-px h-px" style={{ left: menu.at.x, top: menu.at.y }} />
    </Dropdown>}
    {field}
  </div>;
}

function Tool({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return <Tooltip title={label}><button type="button" aria-label={label} onClick={onClick} className="h-8 w-8 flex items-center justify-center rounded-md text-[var(--at-text)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text-strong)]">{children}</button></Tooltip>;
}

/** The line of an arrow between two boxes, and the middle of that line. `i` spreads arrows that would overlap. */
function route(a: Point, b: Point, i: number): { path: string; mid: Point } {
  const curve = (from: Point, bend: Point, to: Point) => ({
    path: `M${from.x},${from.y} Q${bend.x},${bend.y} ${to.x},${to.y}`,
    mid: { x: (from.x + 2 * bend.x + to.x) / 4, y: (from.y + 2 * bend.y + to.y) / 4 },
  });
  const middleX = BOX.width / 2, middleY = BOX.height / 2;
  const sameRow = Math.abs(a.y - b.y) < BOX.height, forward = a.x < b.x, down = a.y < b.y;
  // The way there and the way back leave and arrive a little apart, so two boxes that use each other show two arrows.
  const side = (sameRow ? forward : down) ? -12 : 12;
  // In one row with a box between them it goes over the top.
  if (sameRow && Math.abs(a.x - b.x) > BOX.width * 1.8) return curve({ x: a.x + middleX + side, y: a.y }, { x: (a.x + b.x + BOX.width) / 2, y: Math.min(a.y, b.y) - 60 - side }, { x: b.x + middleX + side, y: b.y });
  // Straight down past another box the arrow would hide behind it: it goes round the left side instead.
  if (Math.abs(a.x - b.x) < middleX && Math.abs(a.y - b.y) > BOX.height * 2.5) return curve({ x: a.x, y: a.y + middleY + side }, { x: Math.min(a.x, b.x) - 44 - (side > 0 ? 12 : 0), y: (a.y + b.y + BOX.height) / 2 }, { x: b.x, y: b.y + middleY + side });
  const from = sameRow ? { x: a.x + (forward ? BOX.width : 0), y: a.y + middleY + side } : { x: a.x + middleX + side, y: a.y + (down ? BOX.height : 0) };
  const to = sameRow ? { x: b.x + (forward ? 0 : BOX.width), y: b.y + middleY + side } : { x: b.x + middleX + side, y: b.y + (down ? 0 : BOX.height) };
  return curve(from, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + 25 + (i % 3) * 12 }, to);
}

/** The end of the first path (its last folders say the most), and how many more there are. */
function pathText(prefixes: string[]): string {
  if (!prefixes.length) return '';
  const first = prefixes[0].length > 27 ? `…${prefixes[0].slice(-26)}` : prefixes[0];
  return prefixes.length > 1 ? `${first.length > 23 ? `…${first.slice(-22)}` : first} +${prefixes.length - 1}` : first;
}
