import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Button, Dropdown, Tooltip } from 'antd';
import { Download, Info, Maximize2, Minus, Plus } from 'lucide-react';
import { downloadBlob, svgToPng } from '@/components/architecture/export';
import type { DiagramTheme } from '@/features/architecture/theme';
import type { DiagramLayout, PlacedNode } from '@/features/c4/layout';
import { headRoom, mix } from '@/features/c4/layout';
import type { C4Label } from '@/features/c4/types';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  zoomIn: 'Zoom in', zoomOut: 'Zoom out', fit: 'Fit view', legend: 'Legend', export: 'Export', exportSvg: 'Download SVG', exportPng: 'Download PNG',
  person: 'Person', container: 'Container (application)', datastore: 'Data store', external: 'External system', component: 'Component', file: 'File',
  solid: 'Backed by evidence in the code', dashed: 'No code evidence (demo, assumed) or types only', boundary: 'System or container boundary', open: 'Double-click to open the level below',
  drill: 'Components', drillFiles: 'Files', canvasHelp: 'Drag to move, scroll to zoom. Select a box or a line to see its evidence.',
}, {
  zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', fit: 'Vừa khung', legend: 'Chú giải', export: 'Xuất ảnh', exportSvg: 'Tải SVG', exportPng: 'Tải PNG',
  person: 'Người', container: 'Container (ứng dụng)', datastore: 'Kho dữ liệu', external: 'Hệ thống ngoài', component: 'Thành phần', file: 'Tệp',
  solid: 'Có bằng chứng trong mã', dashed: 'Không có bằng chứng trong mã (demo, giả định) hoặc chỉ dùng kiểu', boundary: 'Ranh giới hệ thống hoặc container', open: 'Nhấp đúp để mở mức bên dưới',
  drill: 'Thành phần', drillFiles: 'Tệp', canvasHelp: 'Kéo để di chuyển, cuộn để phóng to. Chọn một ô hoặc một đường để xem bằng chứng.',
});

export type C4Selection = { type: 'node' | 'edge'; id: string } | null;
export interface NodeMeta { basis?: C4Label; drillable?: boolean; member?: boolean }
export interface EdgeMeta { basis: C4Label; dashed?: boolean }

const tagColor = (theme: DiagramTheme, basis: C4Label) => ({
  FACT: theme.tag.FACT, INFERENCE: theme.tag.INFERENCE, UNKNOWN: theme.tag.UNKNOWN, USER_CONFIRMED: theme.tag.FACT, AMBIGUOUS: theme.cycle, DEMO: theme.role.service,
})[basis];

/** The colours of one kind of box. Applications and components blue, data stores teal, external systems neutral. */
function paint(theme: DiagramTheme, node: PlacedNode, meta: NodeMeta | undefined) {
  const blue = theme.role.util;
  const accent = node.kind === 'datastore' ? theme.role.repository : node.kind === 'external' ? theme.muted
    : node.kind === 'file' && !meta?.member ? theme.muted : blue;
  const strength = node.kind === 'person' ? 0.34 : node.kind === 'external' || (node.kind === 'file' && !meta?.member) ? 0.07 : 0.22;
  return { accent, fill: mix(theme.card, accent, strength) };
}

interface Props {
  layout: DiagramLayout;
  theme: DiagramTheme;
  nodes: Map<string, NodeMeta>;
  edges: Map<string, EdgeMeta>;
  selected: C4Selection;
  onSelect: (selection: C4Selection) => void;
  /** Double-click (or Enter on a selected box) on a box that has a level below. */
  onOpen?: (id: string) => void;
  ariaLabel: string;
  exportName: string;
  /** Extra overlay in the top-left corner (the demo badge). */
  badge?: ReactNode;
  /** Lines whose label shows only while they are lit (dense drawings). */
  quietLabels?: Set<string>;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export default function C4Canvas({ layout, theme, nodes, edges, selected, onSelect, onOpen, ariaLabel, exportName, badge, quietLabels }: Props) {
  const m = useMessages(MSG);
  const box = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [legend, setLegend] = useState(true);
  const [dragging, setDragging] = useState(false);
  const moved = useRef(false);
  const fitted = useRef<DiagramLayout | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fit = useCallback(() => {
    if (!size.w || !size.h) return;
    const bottom = 52; // the legend and the toolbar sit in a strip at the foot
    const k = clamp(Math.min((size.w - 40) / layout.width, (size.h - 24 - bottom) / layout.height), 0.2, 1.4);
    setView({ k, x: (size.w - layout.width * k) / 2, y: 12 + (size.h - 24 - bottom - layout.height * k) / 2 });
    moved.current = false;
  }, [layout, size]);
  // A new drawing is fitted once; a resize refits until the person moves or zooms the drawing.
  useEffect(() => {
    if (fitted.current !== layout || !moved.current) { fitted.current = layout; fit(); }
  }, [layout, fit]);

  const zoomAt = useCallback((factor: number, cx = size.w / 2, cy = size.h / 2) => {
    moved.current = true;
    setView(v => {
      const k = clamp(v.k * factor, 0.2, 3);
      return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
    });
  }, [size]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const drag = useRef<{ x: number; y: number; vx: number; vy: number; far: boolean } | null>(null);
  const onPointerDown = (e: ReactPointerEvent) => {
    if ((e.target as Element).closest('[data-hit]')) return;
    drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, far: false };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.far && Math.hypot(dx, dy) > 3) { d.far = true; moved.current = true; setDragging(true); }
    if (d.far) setView(v => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (d && !d.far) onSelect(null); // a click on the empty canvas clears the selection
  };

  // What stays bright: the selection, and what it is linked to.
  const lit = useMemo(() => {
    if (!selected) return null;
    const nodesLit = new Set<string>(), edgesLit = new Set<string>();
    if (selected.type === 'node') {
      nodesLit.add(selected.id);
      for (const e of layout.edges) if (e.source === selected.id || e.target === selected.id) { edgesLit.add(e.id); nodesLit.add(e.source); nodesLit.add(e.target); }
    } else {
      const e = layout.edges.find(x => x.id === selected.id);
      if (e) { edgesLit.add(e.id); nodesLit.add(e.source); nodesLit.add(e.target); }
    }
    return { nodes: nodesLit, edges: edgesLit };
  }, [selected, layout]);

  const onKey = (e: ReactKeyboardEvent<SVGGElement>, id: string, drillable?: boolean) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (drillable && selected?.type === 'node' && selected.id === id && e.key === 'Enter') onOpen?.(id);
      else onSelect({ type: 'node', id });
    }
  };
  const onCanvasKey = (e: ReactKeyboardEvent) => {
    if ((e.target as Element) !== box.current) return;
    if (e.key === '+' || e.key === '=') zoomAt(1.2);
    else if (e.key === '-') zoomAt(1 / 1.2);
    else if (e.key === '0') fit();
    else if (e.key === 'Escape') onSelect(null);
  };

  const exportAs = async (format: 'svg' | 'png') => {
    const svg = svgRef.current;
    if (!svg) return;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.querySelector('[data-viewport]')?.removeAttribute('transform');
    copy.setAttribute('width', String(layout.width));
    copy.setAttribute('height', String(layout.height));
    copy.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.querySelectorAll('[data-hit-path]').forEach(n => n.remove());
    copy.querySelectorAll('[opacity]').forEach(n => n.setAttribute('opacity', '1'));
    const text = new XMLSerializer().serializeToString(copy);
    const blob = format === 'svg' ? new Blob([text], { type: 'image/svg+xml' }) : await svgToPng(text, layout.width, layout.height, theme.background);
    downloadBlob(`${exportName}.${format}`, blob);
  };

  const sans = theme.sans, mono = theme.mono;
  // Labels that would sit on an earlier one move down a step (at most three), so two counts never print over each other.
  const labelAt = useMemo(() => {
    const placed: { x: number; y: number; w: number }[] = [];
    const out = new Map<string, { x: number; y: number; w: number }>();
    for (const e of layout.edges) {
      if (!e.text) continue;
      const w = Math.max(28, e.text.length * 6.6 + 14);
      const x = e.label.anchor === 'end' ? e.label.x - w + 4 : e.label.anchor === 'start' ? e.label.x - 4 : e.label.x - w / 2;
      let y = e.label.y;
      for (let step = 0; step < 3 && placed.some(p => x < p.x + p.w && p.x < x + w && Math.abs(p.y - y) < 18); step++) y += 19;
      placed.push({ x, y, w });
      out.set(e.id, { x, y, w });
    }
    return out;
  }, [layout]);
  const marker = (id: string, color: string) => <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill={color} /></marker>;
  const dim = (on: boolean) => (lit && !on ? 0.22 : 1);
  const legendItems: ['person' | 'container' | 'datastore' | 'external' | 'boundary', string, number, 'pill' | 'rect' | 'cyl' | 'dash'][] = [
    ['person', theme.role.util, 0.34, 'pill'], ['container', theme.role.util, 0.22, 'rect'], ['datastore', theme.role.repository, 0.22, 'cyl'],
    ['external', theme.muted, 0.07, 'rect'], ['boundary', theme.background, 0, 'dash'],
  ];

  return (
    <div ref={box} tabIndex={0} role="application" aria-label={ariaLabel} aria-describedby="c4-canvas-help" onKeyDown={onCanvasKey}
      className="relative h-full w-full overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[var(--at-accent)]" style={{ background: theme.background }}>
      <span id="c4-canvas-help" className="sr-only">{m('canvasHelp')}</span>
      <svg ref={svgRef} width="100%" height="100%" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        style={{ cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none', display: 'block' }}>
        <defs>
          <pattern id="c4-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill={theme.grid} /></pattern>
          {marker('c4-arrow', theme.edge)}{marker('c4-arrow-on', theme.focus)}{marker('c4-arrow-dim', theme.edgeDim)}
        </defs>
        <rect width="100%" height="100%" fill="url(#c4-grid)" />
        <g data-viewport transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {layout.boundary && <g>
            <rect x={layout.boundary.x} y={layout.boundary.y} width={layout.boundary.width} height={layout.boundary.height} rx={18}
              fill={mix(theme.background, theme.role.util, 0.035)} stroke={mix(theme.cardStroke, theme.role.util, 0.35)} strokeWidth={1.5} strokeDasharray="7 5" />
            <text x={layout.boundary.x + 22} y={layout.boundary.y + 28} fill={theme.text} fontFamily={sans} fontSize={15} fontWeight={700}>{layout.boundary.title}</text>
            <text x={layout.boundary.x + 22} y={layout.boundary.y + 44} fill={theme.muted} fontFamily={sans} fontSize={11}>{layout.boundary.subtitle}</text>
          </g>}

          {layout.edges.map(e => {
            const meta = edges.get(e.id);
            const on = !!lit?.edges.has(e.id);
            const color = on ? theme.focus : lit ? theme.edgeDim : theme.edge;
            const spot = labelAt.get(e.id);
            const w = spot?.w ?? 0, lx = spot?.x ?? 0, ly = spot?.y ?? e.label.y;
            return <g key={e.id} opacity={dim(on)}>
              <path d={e.path} fill="none" stroke={color} strokeWidth={on ? 2.4 : 1.5} strokeDasharray={meta?.dashed ? '6 5' : undefined}
                markerEnd={`url(#${on ? 'c4-arrow-on' : lit ? 'c4-arrow-dim' : 'c4-arrow'})`} />
              <path data-hit data-hit-path d={e.path} fill="none" stroke="transparent" strokeWidth={16} style={{ cursor: 'pointer' }}
                onClick={ev => { ev.stopPropagation(); onSelect({ type: 'edge', id: e.id }); }} />
              {e.text && (on || !quietLabels?.has(e.id)) && <g data-hit style={{ cursor: 'pointer' }} onClick={ev => { ev.stopPropagation(); onSelect({ type: 'edge', id: e.id }); }}>
                <rect x={lx} y={ly - 12} width={w} height={18} rx={9} fill={theme.background} opacity={0.92} stroke={on ? theme.focus : 'none'} />
                <text x={lx + w / 2} y={ly + 1} textAnchor="middle" fill={on ? theme.text : theme.muted} fontFamily={sans} fontSize={11.5} fontWeight={on ? 600 : 500}>{e.text}</text>
              </g>}
            </g>;
          })}

          {layout.nodes.map(n => {
            const meta = nodes.get(n.id);
            const on = !lit || lit.nodes.has(n.id);
            const chosen = selected?.type === 'node' && selected.id === n.id;
            const { accent, fill } = paint(theme, n, meta);
            const stroke = chosen ? theme.focus : accent;
            const headH = n.kind === 'person' ? 26 : 0;
            const bodyY = n.y + headH;
            const textTop = n.y + headRoom(n.kind);
            const textX = n.x + n.width / 2;
            let y = textTop + 18 + 16;
            const lines: ReactNode[] = [<text key="t" x={textX} y={y} textAnchor="middle" fill={theme.text} fontFamily={n.kind === 'file' ? mono : sans} fontSize={n.kind === 'file' ? 13 : 15} fontWeight={700}>{n.text.title}</text>];
            y += 6;
            n.text.kindLine.forEach((l, i) => { y += 15; lines.push(<text key={`k${i}`} x={textX} y={y} textAnchor="middle" fill={mix(theme.text, theme.muted, 0.55)} fontFamily={sans} fontSize={11.5}>{l}</text>); });
            if (n.text.body.length) y += 6;
            n.text.body.forEach((l, i) => { y += 15; lines.push(<text key={`b${i}`} x={textX} y={y} textAnchor="middle" fill={mix(theme.text, theme.muted, 0.2)} fontFamily={n.kind === 'file' ? mono : sans} fontSize={n.kind === 'file' ? 11 : 11.5}>{l}</text>); });
            const shape = n.kind === 'datastore'
              ? <path d={`M${n.x},${n.y + 14} a${n.width / 2},14 0 0,1 ${n.width},0 v${n.height - 28} a${n.width / 2},14 0 0,1 ${-n.width},0 z M${n.x},${n.y + 14} a${n.width / 2},14 0 0,0 ${n.width},0`}
                fill={fill} stroke={stroke} strokeWidth={chosen ? 2.6 : 1.6} />
              : <rect x={n.x} y={bodyY} width={n.width} height={n.height - headH} rx={n.kind === 'person' ? 26 : n.kind === 'file' ? 9 : 12} fill={fill} stroke={stroke}
                strokeWidth={chosen ? 2.6 : 1.6} />;
            const badgeText = meta?.basis && meta.basis !== 'FACT' ? meta.basis.replace('_', ' ') : null;
            const bw = badgeText ? badgeText.length * 5.8 + 12 : 0;
            return <g key={n.id} data-hit role="button" tabIndex={0} aria-pressed={chosen} aria-label={`${n.text.title}, ${n.text.kindLine.join(' ')}${meta?.basis ? `, ${meta.basis}` : ''}`}
              opacity={on ? 1 : 0.28} style={{ cursor: 'pointer', outline: 'none' }}
              onClick={ev => { ev.stopPropagation(); onSelect({ type: 'node', id: n.id }); }}
              onDoubleClick={ev => { ev.stopPropagation(); if (meta?.drillable) onOpen?.(n.id); }}
              onKeyDown={ev => onKey(ev, n.id, meta?.drillable)}>
              {chosen && <rect x={n.x - 5} y={bodyY - 5} width={n.width + 10} height={n.height - headH + 10} rx={16} fill="none" stroke={theme.focus} strokeOpacity={0.35} strokeWidth={6} />}
              {shape}
              {n.kind === 'person' && <circle cx={textX} cy={n.y + 16} r={17} fill={fill} stroke={stroke} strokeWidth={chosen ? 2.6 : 1.6} />}
              {lines}
              {badgeText && <g>
                <rect x={n.x + n.width - bw - 8} y={textTop + 7} width={bw} height={15} rx={7.5} fill={mix(theme.card, tagColor(theme, meta!.basis!), 0.2)} stroke={tagColor(theme, meta!.basis!)} strokeWidth={0.8} />
                <text x={n.x + n.width - bw / 2 - 8} y={textTop + 17.5} textAnchor="middle" fill={tagColor(theme, meta!.basis!)} fontFamily={sans} fontSize={8.5} fontWeight={700} letterSpacing={0.4}>{badgeText}</text>
              </g>}
              {meta?.drillable && n.text.drill !== false && <g>
                <title>{m('open')}</title>
                <line x1={n.x + 12} x2={n.x + n.width - 12} y1={n.y + n.height - 24} y2={n.y + n.height - 24} stroke={accent} strokeOpacity={0.35} />
                <text x={textX} y={n.y + n.height - 9} textAnchor="middle" fill={theme.focus} fontFamily={sans} fontSize={10.5} fontWeight={600}>⊕ {m(n.kind === 'component' ? 'drillFiles' : 'drill')}</text>
              </g>}
            </g>;
          })}
        </g>
      </svg>

      {badge && <div className="pointer-events-none absolute left-3 top-3">{badge}</div>}

      {legend && <div className="absolute bottom-3 left-3 right-56 flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-xl border border-[var(--at-line)] bg-[var(--at-solid)] px-3 py-1.5 text-[11px] text-[var(--at-text)] shadow-lg" role="note" aria-label={m('legend')}>
        <span className="font-semibold uppercase tracking-wider text-[var(--at-muted)]">{m('legend')}</span>
        {legendItems.map(([key, color, t, shape]) => <span key={key} className="flex items-center gap-1.5">
          <svg width="22" height="14" aria-hidden>{shape === 'cyl'
            ? <path d="M3,4 a8,2.5 0 0,1 16,0 v6 a8,2.5 0 0,1 -16,0 z M3,4 a8,2.5 0 0,0 16,0" fill={mix(theme.card, color, t)} stroke={color} />
            : <rect x="2" y="2" width="18" height="10" rx={shape === 'pill' ? 5 : 3} fill={mix(theme.card, color, t)} stroke={shape === 'dash' ? mix(theme.cardStroke, theme.role.util, 0.35) : color} strokeDasharray={shape === 'dash' ? '3 2' : undefined} />}</svg>
          {m(key)}</span>)}
        <span className="flex items-center gap-1.5"><svg width="22" height="14" aria-hidden><path d="M1,7 H20" stroke={theme.edge} strokeWidth="1.5" /></svg>{m('solid')}</span>
        <span className="flex items-center gap-1.5"><svg width="22" height="14" aria-hidden><path d="M1,7 H20" stroke={theme.edge} strokeWidth="1.5" strokeDasharray="4 3" /></svg>{m('dashed')}</span>
      </div>}

      <div role="toolbar" aria-label={m('legend')} className="absolute bottom-3 right-3 flex items-center gap-1 rounded-full border border-[var(--at-line)] bg-[var(--at-solid)] p-1 shadow-lg">
        <Tooltip title={m('legend')}><Button size="small" type={legend ? 'primary' : 'text'} shape="circle" icon={<Info size={14} />} aria-label={m('legend')} aria-pressed={legend} onClick={() => setLegend(v => !v)} /></Tooltip>
        <Tooltip title={`${m('zoomOut')} (-)`}><Button size="small" type="text" shape="circle" icon={<Minus size={14} />} aria-label={m('zoomOut')} onClick={() => zoomAt(1 / 1.2)} /></Tooltip>
        <span className="w-11 text-center text-xs tabular-nums text-[var(--at-muted)]" aria-live="polite">{Math.round(view.k * 100)}%</span>
        <Tooltip title={`${m('zoomIn')} (+)`}><Button size="small" type="text" shape="circle" icon={<Plus size={14} />} aria-label={m('zoomIn')} onClick={() => zoomAt(1.2)} /></Tooltip>
        <Tooltip title={`${m('fit')} (0)`}><Button size="small" type="text" shape="circle" icon={<Maximize2 size={14} />} aria-label={m('fit')} onClick={fit} /></Tooltip>
        <Dropdown trigger={['click']} menu={{ items: [{ key: 'svg', label: m('exportSvg') }, { key: 'png', label: m('exportPng') }], onClick: ({ key }) => void exportAs(key as 'svg' | 'png') }}>
          <Button size="small" type="text" shape="circle" icon={<Download size={14} />} aria-label={m('export')} />
        </Dropdown>
      </div>
    </div>
  );
}
