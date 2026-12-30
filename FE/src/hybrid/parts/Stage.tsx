import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Maximize2, Minus, Plus, Scan, X } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import NodeCard, { TONE as tone } from '../ds/NodeCard';
import { besideLine } from '../lib/arrange';
import type { Card, Drawing } from '../lib/drawing';
import { HY } from '../words';

export interface Camera { x: number; y: number; k: number }
/** Below this the smallest text of a card is no longer read at ease: the drawing is panned instead of shrunk further. */
const MIN_FIT = 0.86, MIN_READ = 0.7, MIN = 0.35, MAX = 2;

/**
 * What is looked at, beside a panel: the part (or the two ends of the link) first, at a size its words are read at, then as
 * much of what it is linked to as there is room for. The rest of the drawing may run out of sight; it is not shrunk to stay in.
 */
const beside = (d: Drawing, part: string | undefined, chosen: ReadonlySet<string>, w: number, h: number): Camera => {
  const { width, height } = d.plan, pad = 28;
  const box = (ids: (id: string) => boolean) => { const c = d.plan.cards.filter(x => ids(x.id)); return c.length ? { x: Math.min(...c.map(p => p.x)) - pad, y: Math.min(...c.map(p => p.y)) - pad, r: Math.max(...c.map(p => p.x + p.w)) + pad, b: Math.max(...c.map(p => p.y + p.h)) + pad } : undefined; };
  const all = box(id => chosen.has(id)), eye = part ? box(id => id === part) ?? all : all;
  if (!all || !eye) return nearest(d, chosen, w, h);
  const k = Math.max(part ? MIN_FIT : MIN_READ, Math.min(1.1, Math.max(Math.min(w / (all.r - all.x), h / (all.b - all.y)), Math.min(w / width, h / height))));
  // Centred on everything linked, then moved until what was chosen is whole in the room; never past the drawing's edge.
  const along = (from: number, to: number, a: number, b: number, size: number, room: number) => {
    let at = room / 2 - (from + to) / 2 * k;
    at = Math.min(at, room - b * k); at = Math.max(at, -a * k);
    return size * k > room ? Math.min(0, Math.max(room - size * k, at)) : (room - size * k) / 2;
  };
  return { k, x: along(all.x, all.r, eye.x, eye.r, width, w), y: along(all.y, all.b, eye.y, eye.b, height, h) };
};

/** A camera two panes can share, so what is panned in one is panned in the other. */
export function useCamera() {
  const [{ camera, k }, put] = useState<{ camera: Camera | null; /** Kept while the drawing is another: how large, not where. */ k?: number }>({ camera: null });
  const now = useRef<Camera>({ x: 0, y: 0, k: 1 }), held = useRef(false);
  const set = useCallback((c: Camera | null) => { held.current = false; put({ camera: c }); }, []);
  /** The same size on another drawing of the same thing, on what is chosen. */
  const keep = useCallback(() => put(was => ({ camera: null, k: was.camera?.k ?? was.k })), []);
  /** Stays where it is though the drawing grows; `free` fits it again, unless it was moved by hand. */
  const seen = useCallback((c: Camera) => { now.current = c; }, []);
  const hold = useCallback(() => put(was => { if (was.camera) return was; held.current = true; return { camera: now.current }; }), []);
  const free = useCallback(() => { if (held.current) set(null); }, [set]);
  return useMemo(() => ({ camera, k, set, seen, keep, hold, free }), [camera, k, set, seen, keep, hold, free]);
}

const nearest = (d: Drawing, focus: ReadonlySet<string> | undefined, w: number, h: number, least = MIN_FIT, at?: number): Camera => {
  const { width, height } = d.plan;
  const k = at ?? Math.min(1.25, Math.max(least, Math.min(w / width, h / height)));
  const over = { x: width * k > w, y: height * k > h };
  // When it does not all fit, what is in focus (a change, the part selected) decides which part is seen first.
  const near = focus?.size ? d.plan.cards.filter(c => focus.has(c.id)) : [];
  const mid = (a: number, b: number) => (a + b) / 2;
  const cx = near.length ? mid(Math.min(...near.map(c => c.x)), Math.max(...near.map(c => c.x + c.w))) : width / 2;
  const cy = near.length ? mid(Math.min(...near.map(c => c.y)), Math.max(...near.map(c => c.y + c.h))) : 0;
  const hold = (want: number, size: number, room: number) => Math.min(0, Math.max(room - size, want));
  return { k, x: over.x ? hold(w / 2 - cx * k, width * k, w) : (w - width * k) / 2, y: over.y ? hold(h / 2 - cy * k, height * k, h) : (h - height * k) / 2 };
};

/** A way through the drawing: the steps at each part, the links it takes, and the one it is on. */
export interface Trail { cards: ReadonlyMap<string, { text: string; now: boolean; label: string }>; wires: ReadonlySet<string>; now?: string }

export default function Stage({ drawing, selected, onSelect, onOpen, wire, onWire, expert = false, camera: shared, tools = true, corner, focus, inset = 0, reserve = 0, least, label, calm = false, edited = 'edge', trail, whole = false, quiet = false, peek, children, footer }: {
  drawing: Drawing; selected?: string; onSelect: (id: string | undefined) => void; onOpen?: (card: Card) => void;
  wire?: string; onWire?: (id: string | undefined) => void; expert?: boolean; camera?: ReturnType<typeof useCamera>;
  tools?: boolean; corner?: ReactNode; focus?: ReadonlySet<string>; /** Room taken on the right by a panel laid over the drawing. */ inset?: number; /** Room kept free at the bottom for the buttons over it. */ reserve?: number; /** How small the drawing may be made to fit. */ least?: number; label: string; /** Lines step back until something is chosen: the parts are read first. */ calm?: boolean; /** How what changed inside is marked (NodeCard). */ edited?: 'edge' | 'mark'; /** Kept in sight over the rest until a part off it is chosen; passing over a part shows its own links. */ trail?: Trail; /** Beside a panel, all of it is shown when that is not smaller than `least`. */ whole?: boolean; /** Words on a line only while that line is looked at: chosen, under the pointer, in focus, or `peek`. */ quiet?: boolean; /** The line named beside the drawing, as in a list. */ peek?: string; children?: ReactNode; footer?: ReactNode;
}) {
  const m = useMessages(HY);
  const own = useCamera(), { camera, set, seen, k: size } = shared ?? own;
  const frame = useRef<HTMLDivElement>(null);
  const arrow = useId();
  const [room, setRoom] = useState<{ w: number; h: number }>();
  const [hover, setHover] = useState<string>(), [over, setOver] = useState<string>(), eyed = over ?? peek;
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const read = () => setRoom({ w: el.clientWidth, h: el.clientHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const { plan, cards, wires } = drawing;
  // The part chosen and what it is linked to: what a panel over the drawing must not cover.
  const onTrail = !!trail && !wire && (!selected || trail.cards.has(selected));
  const chosen = useMemo(() => onTrail && selected ? new Set(trail!.cards.keys()) : new Set(wires.flatMap(w => (w.id === wire || (!wire && selected && (w.source === selected || w.target === selected)) ? [w.source, w.target] : [])).concat(selected && !wire ? [selected] : [])), [wires, wire, selected, onTrail, trail]);
  // Beside the panel the drawing is fitted again, in the room that is left; when it closes, in all of it.
  const cam = camera ?? (!room ? { x: 0, y: 0, k: 1 } : !size && inset && chosen.size && !(whole && Math.min((room.w - inset) / drawing.plan.width, (room.h - reserve) / drawing.plan.height) >= (least ?? 1)) ? beside(drawing, wire ? undefined : selected, chosen, Math.max(240, room.w - inset), room.h - reserve) : nearest(drawing, focus, Math.max(240, room.w - inset), room.h - reserve, least, size));
  const now = useRef(cam);
  useEffect(() => { now.current = cam; seen(cam); });
  const [held, setHeld] = useState(false);
  const zoom = useCallback((by: number, at?: { x: number; y: number }) => {
    const c = now.current, el = frame.current!;
    const p = at ?? { x: el.clientWidth / 2, y: el.clientHeight / 2 };
    const k = Math.min(MAX, Math.max(MIN, c.k * by));
    set({ k, x: p.x - (p.x - c.x) * (k / c.k), y: p.y - (p.y - c.y) * (k / c.k) });
  }, [set]);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect(), c = now.current;
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.0022), { x: e.clientX - r.left, y: e.clientY - r.top });
      else set({ ...c, x: c.x - (e.shiftKey ? e.deltaY : e.deltaX), y: c.y - (e.shiftKey ? 0 : e.deltaY) });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [set, zoom]);

  const drag = useRef<{ x: number; y: number; from: Camera; moved: boolean }>(undefined);
  const down = (e: PointerEvent<HTMLDivElement>) => { if (e.button !== 0 || (e.target as HTMLElement).closest('button, a, [data-wire]')) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, from: cam, moved: false }; setHeld(true); };
  const move = (e: PointerEvent) => { const d = drag.current; if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (!d.moved && Math.hypot(dx, dy) < 4) return; d.moved = true; set({ ...d.from, x: d.from.x + dx, y: d.from.y + dy }); };
  const up = () => { if (drag.current && !drag.current.moved) { onSelect(undefined); onWire?.(undefined); } drag.current = undefined; setHeld(false); };
  const keys = (e: KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') zoom(1.2); else if (e.key === '-') zoom(1 / 1.2); else if (e.key === '0') set(null);
    else if (e.key === 'Escape' && (selected || wire)) { onSelect(undefined); onWire?.(undefined); } else return;
    e.preventDefault(); e.stopPropagation();
  };
  /** Keyboard focus on a card out of sight brings it in. */
  const reveal = (id: string) => {
    const p = plan.cards.find(c => c.id === id);
    if (!p || !room) return;
    const l = cam.x + p.x * cam.k, t = cam.y + p.y * cam.k, r = l + p.w * cam.k, b = t + p.h * cam.k;
    if (l >= 0 && t >= 0 && r <= room.w && b <= room.h) return;
    set({ ...cam, x: cam.x + (l < 0 ? 16 - l : r > room.w ? room.w - 16 - r : 0), y: cam.y + (t < 0 ? 16 - t : b > room.h ? room.h - 16 - b : 0) });
  };

  // A drawing a person has moved keeps its zoom: it only steps aside for the panel, as far as its left edge allows.
  const near_ = plan.cards.filter(c => chosen.has(c.id));
  const right = Math.max(...near_.map(c => cam.x + (c.x + c.w) * cam.k)), left = Math.min(...near_.map(c => cam.x + c.x * cam.k));
  const aside = camera && room && inset && near_.length ? -Math.max(0, Math.min(right - (room.w - inset - 20), Math.max(0, left - 16))) : 0;

  const place = useMemo(() => new Map(plan.cards.map(c => [c.id, c])), [plan]);
  const route = useMemo(() => new Map(plan.routes.map(r => [r.id, r])), [plan]);
  // What was chosen stays in focus; passing over a part only shows its links while nothing is.
  const lit = onTrail ? hover : selected ?? hover;
  const litWire = wires.find(w => w.id === wire);
  const near = useMemo(() => {
    if (litWire) return new Set([litWire.source, litWire.target]);
    if (!lit || !place.has(lit)) return onTrail ? new Set(trail!.cards.keys()) : null;
    return new Set([lit, ...wires.flatMap(w => (w.source === lit ? [w.target] : w.target === lit ? [w.source] : []))]);
  }, [lit, litWire, wires, place, onTrail, trail]);
  // The frame is round the applications of the system: a drawing of one application's inside has none.
  const inside = cards.filter(c => !c.outside).flatMap(c => place.get(c.id) ?? []), hasOutside = cards.some(c => c.outside) && !cards.some(c => c.node && 'members' in c.node);
  const frameBox = hasOutside && inside.length > 1 ? { x: Math.min(...inside.map(c => c.x)) - 18, y: Math.min(...inside.map(c => c.y)) - 34, r: Math.max(...inside.map(c => c.x + c.w)) + 18, b: Math.max(...inside.map(c => c.y + c.h)) + 18 } : undefined;
  const fits = !room || (plan.width * cam.k <= room.w - inset + 2 && plan.height * cam.k <= room.h - reserve + 2 && cam.x >= -2 && cam.y >= -2);
  const small = 150 / Math.max(plan.width, plan.height * 1.8);

  return <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" onKeyDown={keys}>
    <div ref={frame} role="group" aria-label={label} className="hy-dots relative min-h-0 flex-1 cursor-grab touch-none select-none overflow-hidden active:cursor-grabbing" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = undefined; setHeld(false); }} data-stage>
      {room && <div className="absolute left-0 top-0 origin-top-left" style={{ width: plan.width, height: plan.height, transform: `translate(${cam.x + aside}px, ${cam.y}px) scale(${cam.k})`, transition: held ? undefined : 'transform 260ms ease-out' }}>
        {frameBox && <div aria-hidden className="absolute rounded-2xl border border-dashed border-[var(--at-line-strong)]" style={{ left: frameBox.x, top: frameBox.y, width: frameBox.r - frameBox.x, height: frameBox.b - frameBox.y }}>
          <span className="absolute left-3 top-1.5 text-xs font-medium text-[var(--at-muted)]">{m('system')}</span></div>}
        <svg className="absolute left-0 top-0 overflow-visible" width={plan.width} height={plan.height} style={{ pointerEvents: 'none' }}>
          <defs>{(['same', 'added', 'removed', 'modified', 'lit'] as const).map(k => <marker key={k} id={`${arrow}${k}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 .8 9.4 5 0 9.2z" fill={k === 'same' ? 'var(--hy-edge)' : k === 'lit' ? 'var(--at-accent)' : tone[k]} /></marker>)}</defs>
          {wires.map(w => {
            const r = route.get(w.id);
            if (!r) return null;
            const on = wire === w.id || (!litWire && (w.id === eyed || (lit ? w.source === lit || w.target === lit : onTrail && trail!.wires.has(w.id)))), mark = w.change === 'added' || w.change === 'removed' || (w.change === 'modified' && (edited === 'edge' || wire === w.id)) ? w.change : undefined;
            // Chosen is a thicker line on a glow; its colour still says what happened to it. Only a line that stayed as it was turns coral.
            const color = mark ? tone[mark] : on ? 'var(--at-accent)' : 'var(--hy-edge)', first = r.points[0];
            const dim = !on && !!near;
            const moves = on && !mark && (onTrail && !lit ? w.id === trail!.now : true);
            return <g key={`${w.id}:${r.path}`} data-wire={w.id} data-on={on || undefined} data-moves={moves || undefined} style={{ opacity: dim ? 0.14 : calm && !on && !mark ? 0.42 : 1, transition: 'opacity 180ms' }}>
              {(wire === w.id || w.id === eyed) && <path d={r.path} fill="none" stroke={color} strokeOpacity={wire === w.id ? 0.22 : 0.14} strokeWidth={11} strokeLinecap="round" data-lit={wire === w.id ? w.id : undefined} />}
              <path d={r.path} pathLength={1} fill="none" stroke={color} strokeWidth={on ? 2.8 : mark && !calm ? 2.2 : 1.6} markerEnd={`url(#${arrow}${mark ?? (on ? 'lit' : 'same')})`} className={mark === 'added' ? 'hy-draw' : undefined} />
              {mark === 'removed' && <path d={r.path} fill="none" stroke="var(--at-floor-color)" strokeWidth={3} strokeDasharray="4 7" />}
              {mark === 'modified' && <path d={r.path} fill="none" stroke="var(--at-floor-color)" strokeWidth={3.4} strokeDasharray="3 15" />}
              {moves && <path d={r.path} fill="none" stroke="var(--at-text)" strokeWidth={3} strokeLinecap="round" className="hy-flow" />}
              <circle cx={first.x} cy={first.y} r={3} fill="var(--at-panel)" stroke={color} strokeWidth={1.5} />
              {onWire && <path d={r.path} fill="none" stroke="transparent" strokeWidth={14} style={{ pointerEvents: 'stroke', cursor: 'pointer', outline: 'none' }} onClick={e => { e.stopPropagation(); onWire(wire === w.id ? undefined : w.id); }}
                onPointerEnter={() => setOver(w.id)} onPointerLeave={() => setOver(undefined)} onFocus={() => setOver(w.id)} onBlur={() => setOver(undefined)} data-hit={w.id}
                {...(selected && (w.source === selected || w.target === selected) ? { tabIndex: 0, role: 'button', 'aria-pressed': wire === w.id, 'aria-label': `${cards.find(c => c.id === w.source)?.name ?? ''} → ${cards.find(c => c.id === w.target)?.name ?? ''}${w.label ? `: ${w.label}` : ''}`, onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onWire(wire === w.id ? undefined : w.id); } } } : {})}><title>{w.label}</title></path>}
            </g>;
          })}
        </svg>
        {wires.map(w => {
          const r = route.get(w.id), a = cards.find(c => c.id === w.source), b = cards.find(c => c.id === w.target);
          const eye = w.id === wire || w.id === eyed, on = quiet ? eye : eye || (!litWire && (lit ? w.source === lit || w.target === lit : w.id === trail?.now));
          if (!r || !a || !b || !w.label || (!on && (quiet || drawing.size === 'small' || (near && calm)))) return null;
          const short = w.label.split(/[,/]/)[0].trim(), text = expert && w.label.length * 6.6 + 34 <= r.label.room ? w.label : short;
          // Simple says how the system's own parts talk; the words on the lines outward are for the expert view and the detail.
          const roomy = r.label.room > 0 && text.length * 6.6 + 34 <= r.label.room, mid = roomy ? r.label : besideLine(r.points);
          // Between two cards one under the other the words stand beside the line: over it they would hide all of it.
          const at = !roomy && r.points.every(q => q.x === r.points[0].x) ? { x: mid.x + text.length * 3.3 + 18, y: mid.y } : mid;
          if (!eye && (!roomy || !(expert || on || (!a.outside && !b.outside)))) return null;
          return <span key={w.id} aria-hidden data-wire-label={w.id} className="hy-mono pointer-events-none absolute whitespace-nowrap rounded border border-[var(--at-line)] bg-[var(--at-panel-2)] px-1.5 text-[11px] leading-[18px] text-[var(--at-muted)]" style={{ left: at.x, top: at.y, transform: 'translate(-50%, -50%)', zIndex: eye ? 2 : undefined, opacity: !eye && near && !(near.has(a.id) && near.has(b.id)) ? 0.2 : 1 }}>{text}</span>;
        })}
        <AnimatePresence initial={false}>
          {cards.map(c => {
            const p = place.get(c.id);
            if (!p) return null;
            return <motion.div key={c.id} className="absolute left-0 top-0" initial={{ opacity: 0, x: p.x, y: p.y, scale: 0.94 }} animate={{ opacity: 1, x: p.x, y: p.y, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }} transition={{ duration: 0.38, ease: 'easeOut' }}
              onPointerEnter={() => setHover(c.id)} onPointerLeave={() => setHover(undefined)} onFocus={() => reveal(c.id)}>
              <NodeCard card={c} box={p} size={drawing.size} expert={expert} showSame={edited} badge={trail?.cards.get(c.id)} selected={selected === c.id} dim={!!near && !near.has(c.id)} onSelect={() => { onWire?.(undefined); onSelect(selected === c.id ? undefined : c.id); }} onOpen={(c.drill || c.group) && onOpen ? () => onOpen(c) : undefined} />
            </motion.div>;
          })}
        </AnimatePresence>
      </div>}
      {children}
    </div>
    {tools && <>
      <div className="absolute bottom-3 left-3 z-10 flex items-center rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] text-[var(--at-muted)]">
        <button type="button" aria-label={m('zoomOut')} title={m('zoomOut')} onClick={() => zoom(1 / 1.2)} className="flex h-8 w-8 items-center justify-center hover:text-[var(--at-text)]"><Minus size={15} aria-hidden /></button>
        <button type="button" title={m('fit')} aria-label={m('fit')} onClick={() => set(null)} className="h-8 w-12 text-center text-xs tabular-nums hover:text-[var(--at-text)]">{Math.round(cam.k * 100)}%</button>
        <button type="button" aria-label={m('zoomIn')} title={m('zoomIn')} onClick={() => zoom(1.2)} className="flex h-8 w-8 items-center justify-center hover:text-[var(--at-text)]"><Plus size={15} aria-hidden /></button>
      </div>
      {!fits && !reserve && room && !selected && !wire && <svg aria-hidden width={plan.width * small + 12} height={plan.height * small + 12} className="absolute bottom-3 right-3 z-10 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)]">
        <g transform={`translate(6 6) scale(${small})`}>{plan.cards.map(c => <rect key={c.id} x={c.x} y={c.y} width={c.w} height={c.h} rx={10} fill={tone[cards.find(k => k.id === c.id)?.change ?? ''] ?? 'var(--at-line-strong)'} />)}
          <rect x={-cam.x / cam.k} y={-cam.y / cam.k} width={room.w / cam.k} height={room.h / cam.k} fill="none" stroke="var(--at-accent)" strokeWidth={1.5 / small} /></g></svg>}
    </>}
    {corner && <div className="absolute bottom-3 left-[148px] z-10">{corner}</div>}
    {footer}
  </div>;
}

/** The two buttons of a drawing: fit it, and give it the whole screen (or give it back). */
export function StageButtons({ onFit, target }: { onFit: () => void; target: React.RefObject<HTMLElement | null> }) {
  const m = useMessages(HY);
  const [full, setFull] = useState(false);
  useEffect(() => { const read = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', read); return () => document.removeEventListener('fullscreenchange', read); }, []);
  return <><button type="button" className="hy-btn" data-size="s" data-icon data-kind="quiet" aria-label={m('fit')} title={m('fit')} onClick={onFit}><Scan size={16} aria-hidden /></button>
    <button type="button" className="hy-btn" data-size="s" data-icon data-kind="quiet" aria-label={m('full')} title={m('full')} aria-pressed={full} onClick={() => { void (full ? document.exitFullscreen() : target.current?.requestFullscreen())?.catch(() => undefined); }}>{full ? <X size={16} aria-hidden /> : <Maximize2 size={16} aria-hidden />}</button></>;
}
