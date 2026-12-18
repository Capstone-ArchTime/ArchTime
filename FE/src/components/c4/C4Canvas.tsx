import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Button, Dropdown, Tooltip } from 'antd';
import { Download, Info, Maximize2, Minus, Moon, Plus, Presentation, Sun } from 'lucide-react';
import { downloadBlob, svgToPng } from '@/components/architecture/export';
import type { DiagramTheme } from '@/features/architecture/theme';
import type { DiagramLayout } from '@/features/c4/layout';
import { DiagramContent, LegendMark } from './C4Diagram';
import type { C4Selection, EdgeMeta, ExportFrame, Lit } from './C4Diagram';
import { exportSvg } from './export';
import { legendFor } from '@/features/c4/palette';
import type { C4LevelKind, LegendKey, NodeMeta } from '@/features/c4/palette';
import { defineMessages, useMessages } from '@/i18n/define';

export type { C4Selection, EdgeMeta, NodeMeta } from './C4Diagram';

const MSG = defineMessages({
  zoomIn: 'Zoom in', zoomOut: 'Zoom out', fit: 'Fit view', legend: 'Legend', export: 'Export', exportSvg: 'SVG, as shown', exportPng: 'PNG, as shown',
  exportSvgLight: 'SVG, light background (slides, documents)', exportPngLight: 'PNG, light background (slides, documents)',
  toLight: 'Light diagram', toDark: 'Dark diagram', present: 'Presentation mode', toolbar: 'Diagram tools',
  person: 'Person', app: 'Container (application)', component: 'Component', datastore: 'Data store', external: 'External system',
  file: 'File of this component', otherFile: 'File of another component',
  boundary_containers: 'System boundary', boundary_components: 'Container boundary', boundary_files: 'Component boundary',
  solid_containers: 'Backed by evidence in the code', dashed_containers: 'No code evidence (demo, assumed)',
  solid_components: 'Imports or calls seen in the code', dashed_components: 'Types only, or no code evidence',
  solid_files: 'Import used at run time', dashed_files: 'Import of types only',
  app_flows: 'Endpoint', component_flows: 'Code: handler, function, method, middleware', datastore_flows: 'Model or data store', external_flows: 'External system, async boundary, or not resolved',
  solid_flows: 'Call resolved by the compiler (FACT)', dashed_flows: 'Inferred, ambiguous or not resolved', boundary_flows: '',
  open: 'Double-click to open the level below', drill: 'Components', drillFiles: 'Files',
  canvasHelp: 'Drag to move, scroll to zoom. Select a box or a line to see its evidence. Keys: + and - zoom, 0 fits, Escape clears.',
}, {
  zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', fit: 'Vừa khung', legend: 'Chú giải', export: 'Xuất ảnh', exportSvg: 'SVG, như đang hiển thị', exportPng: 'PNG, như đang hiển thị',
  exportSvgLight: 'SVG, nền sáng (slide, tài liệu)', exportPngLight: 'PNG, nền sáng (slide, tài liệu)',
  toLight: 'Sơ đồ nền sáng', toDark: 'Sơ đồ nền tối', present: 'Chế độ trình chiếu', toolbar: 'Công cụ sơ đồ',
  person: 'Người', app: 'Container (ứng dụng)', component: 'Thành phần', datastore: 'Kho dữ liệu', external: 'Hệ thống ngoài',
  file: 'Tệp của thành phần này', otherFile: 'Tệp của thành phần khác',
  boundary_containers: 'Ranh giới hệ thống', boundary_components: 'Ranh giới container', boundary_files: 'Ranh giới thành phần',
  solid_containers: 'Có bằng chứng trong mã', dashed_containers: 'Không có bằng chứng trong mã (demo, giả định)',
  solid_components: 'Import hoặc lời gọi thấy trong mã', dashed_components: 'Chỉ dùng kiểu, hoặc không có bằng chứng trong mã',
  solid_files: 'Import dùng khi chạy', dashed_files: 'Import chỉ dùng kiểu',
  app_flows: 'Endpoint', component_flows: 'Mã: handler, hàm, phương thức, middleware', datastore_flows: 'Model hoặc kho dữ liệu', external_flows: 'Hệ thống ngoài, ranh giới bất đồng bộ, hoặc chưa xác định',
  solid_flows: 'Lời gọi trình biên dịch xác định được (FACT)', dashed_flows: 'Suy luận, mơ hồ hoặc chưa xác định', boundary_flows: '',
  open: 'Nhấp đúp để mở mức bên dưới', drill: 'Thành phần', drillFiles: 'Tệp',
  canvasHelp: 'Kéo để di chuyển, cuộn để phóng to. Chọn một ô hoặc một đường để xem bằng chứng. Phím: + và - phóng to, 0 vừa khung, Escape bỏ chọn.',
});

type M = ReturnType<typeof useMessages<typeof MSG.en>>;
const legendText = (m: M, key: LegendKey, level: C4LevelKind): string =>
  level === 'flows' ? m(`${key as 'app' | 'component' | 'datastore' | 'external' | 'solid' | 'dashed' | 'boundary'}_flows`)
    : key === 'boundary' || key === 'solid' || key === 'dashed' ? m(`${key}_${level}`) : m(key);

interface Props {
  layout: DiagramLayout;
  level: C4LevelKind;
  theme: DiagramTheme;
  /** The light palette, for the light-background export. */
  lightTheme: DiagramTheme;
  dark: boolean;
  onDark: (dark: boolean) => void;
  nodes: Map<string, NodeMeta>;
  edges: Map<string, EdgeMeta>;
  selected: C4Selection;
  onSelect: (selection: C4Selection) => void;
  /** Double-click (or Enter on a selected box) on a box that has a level below. */
  onOpen?: (id: string) => void;
  ariaLabel: string;
  exportName: string;
  /** Title, facts and DEMO note written into every exported picture. */
  exportFrame: Omit<ExportFrame, 'legend'>;
  /** Overlay along the top (the DEMO pill, the title in presentation mode). */
  badge?: ReactNode;
  /** Lines whose label shows only while they are lit (dense drawings). */
  quietLabels?: Set<string>;
  presenting: boolean;
  onPresent: (on: boolean) => void;
  /** What stays bright besides the selection (the Path Explorer's paths). */
  highlight?: Lit | null;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const FOOT = 52; // the legend strip and the toolbar at the foot of the canvas

export default function C4Canvas({ layout, level, theme, lightTheme, dark, onDark, nodes, edges, selected, onSelect, onOpen, ariaLabel, exportName, exportFrame, badge, quietLabels, presenting, onPresent, highlight }: Props) {
  const m = useMessages(MSG);
  const box = useRef<HTMLDivElement>(null);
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

  // Fits the drawing between the overlay at the top and the legend strip, as large as it goes (up to 160%), centred.
  const top = badge ? 46 : 12;
  const bottom = legend ? FOOT + 8 : 56;
  const fit = useCallback(() => {
    if (!size.w || !size.h) return;
    const k = clamp(Math.min((size.w - 32) / layout.width, (size.h - top - bottom) / layout.height), 0.2, 1.6);
    setView({ k, x: (size.w - layout.width * k) / 2, y: top + (size.h - top - bottom - layout.height * k) / 2 });
    moved.current = false;
  }, [layout, size, top, bottom]);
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
  const lit = useMemo((): Lit | null => {
    if (!selected) return highlight ?? null;
    const nodesLit = new Set<string>(highlight?.nodes), edgesLit = new Set<string>(highlight?.edges);
    if (selected.type === 'node') {
      nodesLit.add(selected.id);
      for (const e of layout.edges) if (e.source === selected.id || e.target === selected.id) { edgesLit.add(e.id); nodesLit.add(e.source); nodesLit.add(e.target); }
    } else {
      const e = layout.edges.find(x => x.id === selected.id);
      if (e) { edgesLit.add(e.id); nodesLit.add(e.source); nodesLit.add(e.target); }
    }
    return { nodes: nodesLit, edges: edgesLit };
  }, [selected, layout, highlight]);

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

  const legendKeys = legendFor(level);
  const drillWords = { container: m('drill'), component: m('drillFiles') };
  const exportAs = async (format: 'svg' | 'png', light: boolean) => {
    const t = light ? lightTheme : theme;
    const { svg, width, height } = exportSvg({ layout, theme: t, nodes, edges, drillWords, frame: { ...exportFrame, legend: legendKeys.map(key => ({ key, text: legendText(m, key, level) })) } });
    const blob = format === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : await svgToPng(svg, width, height, t.background);
    downloadBlob(`${exportName}${light ? '-light' : ''}.${format}`, blob);
  };

  return (
    <div ref={box} tabIndex={0} role="application" aria-label={ariaLabel} aria-describedby="c4-canvas-help" onKeyDown={onCanvasKey}
      className="relative h-full w-full overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[var(--at-accent)]" style={{ background: theme.background }}>
      <span id="c4-canvas-help" className="sr-only">{m('canvasHelp')}</span>
      <svg width="100%" height="100%" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        style={{ cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none', display: 'block' }}>
        <defs><pattern id="c4-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill={theme.grid} /></pattern></defs>
        <rect width="100%" height="100%" fill="url(#c4-grid)" />
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          <DiagramContent layout={layout} theme={theme} nodes={nodes} edges={edges} selected={selected} lit={lit} quietLabels={quietLabels} drillWords={drillWords} idPrefix="c4"
            interactive={{ onSelect, onOpen, onKey, openHint: m('open') }} />
        </g>
      </svg>

      {badge && <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start gap-2 [&>*]:pointer-events-auto">{badge}</div>}

      {legend && <div className="absolute bottom-3 left-3 right-[20rem] flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-xl border border-[var(--at-line)] bg-[var(--at-solid)] px-3 py-1.5 text-[11.5px] text-[var(--at-text)] shadow-lg" role="note" aria-label={m('legend')}>
        <span className="font-semibold uppercase tracking-wider text-[var(--at-muted)]">{m('legend')}</span>
        {legendKeys.map(key => <span key={key} className="flex items-center gap-1.5">
          <svg width="22" height="14" aria-hidden style={{ background: theme.background, borderRadius: 3 }}><LegendMark k={key} theme={theme} /></svg>{legendText(m, key, level)}</span>)}
      </div>}

      <div role="toolbar" aria-label={m('toolbar')} className="absolute bottom-3 right-3 flex items-center gap-1 rounded-full border border-[var(--at-line)] bg-[var(--at-solid)] p-1 shadow-lg">
        <Tooltip title={m('legend')}><Button size="small" type={legend ? 'primary' : 'text'} shape="circle" icon={<Info size={14} />} aria-label={m('legend')} aria-pressed={legend} onClick={() => setLegend(v => !v)} /></Tooltip>
        <Tooltip title={dark ? m('toLight') : m('toDark')}><Button size="small" type="text" shape="circle" icon={dark ? <Sun size={14} /> : <Moon size={14} />} aria-label={dark ? m('toLight') : m('toDark')} onClick={() => onDark(!dark)} /></Tooltip>
        <Tooltip title={`${m('zoomOut')} (-)`}><Button size="small" type="text" shape="circle" icon={<Minus size={14} />} aria-label={m('zoomOut')} onClick={() => zoomAt(1 / 1.2)} /></Tooltip>
        <span className="w-11 text-center text-xs tabular-nums text-[var(--at-muted)]" aria-live="polite">{Math.round(view.k * 100)}%</span>
        <Tooltip title={`${m('zoomIn')} (+)`}><Button size="small" type="text" shape="circle" icon={<Plus size={14} />} aria-label={m('zoomIn')} onClick={() => zoomAt(1.2)} /></Tooltip>
        <Tooltip title={`${m('fit')} (0)`}><Button size="small" type="text" shape="circle" icon={<Maximize2 size={14} />} aria-label={m('fit')} onClick={fit} /></Tooltip>
        {/* Remounted on each switch: the button moves when the canvas grows, so its tooltip would stay open. */}
        <Tooltip key={String(presenting)} title={m('present')}><Button size="small" type={presenting ? 'primary' : 'text'} shape="circle" icon={<Presentation size={14} />} aria-label={m('present')} aria-pressed={presenting} onClick={() => { onPresent(!presenting); box.current?.focus(); }} /></Tooltip>
        <Dropdown trigger={['click']} menu={{
          items: [{ key: 'svg', label: m('exportSvg') }, { key: 'png', label: m('exportPng') }, { type: 'divider' }, { key: 'svg-light', label: m('exportSvgLight') }, { key: 'png-light', label: m('exportPngLight') }],
          onClick: ({ key }) => void exportAs(key.startsWith('svg') ? 'svg' : 'png', key.endsWith('light')),
        }}>
          <Button size="small" type="text" shape="circle" icon={<Download size={14} />} aria-label={m('export')} />
        </Dropdown>
      </div>
    </div>
  );
}
