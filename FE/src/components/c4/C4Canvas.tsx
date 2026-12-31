import { memo, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Button, Dropdown, Select, Tooltip } from 'antd';
import { Download, Info, Map as MapIcon, Settings2, ScanSearch, Maximize2, Minus, Moon, Plus, Presentation, Sun } from 'lucide-react';
import { downloadBlob, svgToPng } from '@/components/architecture/export';
import type { DiagramTheme } from '@/features/architecture/theme';
import type { DiagramLayout } from '@/features/c4/layout';
import { centerCard, fitDrawing, keepSequence, layoutPicker, type Direction, type Density } from '@/features/c4/viewport';
import { DiagramMentor } from './DiagramMentor';
import type { MentorScope } from '@/features/c4/mentor';
import { C4Navigator } from './C4Navigator';
import { DiagramContent, LegendMark } from './C4Diagram';
import type { C4Selection, EdgeMeta, ExportFrame, Lit } from './C4Diagram';
import { OfflineContext } from './offlineContext';
import { useStill } from './useStill';
import type { Capture } from '@/features/c4/offline';
import { exportSvg } from './export';
import { legendFor } from '@/features/c4/palette';
import type { C4LevelKind, LegendKey, NodeMeta } from '@/features/c4/palette';
import { defineMessages, useMessages } from '@/i18n/define';

export type { C4Selection, EdgeMeta, NodeMeta } from './C4Diagram';

const MSG = defineMessages({
  auto: 'Auto', horizontal: 'Left to right', vertical: 'Top to bottom', density: 'Card detail', direction: 'Layout',
  full: 'Detailed', compact: 'Compact', find: 'Find in diagram', read: 'Read at 100%', map: 'Navigator', mapHint: 'Click or drag to pan',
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
  auto: 'Tự động', horizontal: 'Trái sang phải', vertical: 'Trên xuống dưới', density: 'Nội dung thẻ', direction: 'Bố cục',
  full: 'Chi tiết', compact: 'Thu gọn', find: 'Tìm trong sơ đồ', read: 'Đọc ở mức 100%', map: 'Bản đồ nhỏ', mapHint: 'Nhấn hoặc kéo để di chuyển',
  zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', fit: 'Vừa khung', legend: 'Chú giải', export: 'Xuất', exportSvg: 'SVG, như đang hiển thị', exportPng: 'PNG, như đang hiển thị',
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
  tourFocus?: C4Selection;
  offline?: Capture['meta'];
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
  mentor?: MentorScope;
  /**
   * The drawing is one step of a sequence (the timeline): a new layout keeps the person's zoom and place when they moved
   * the drawing, else the view eases to the new fit, and the boxes glide (see DiagramContent).
   */
  glide?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));


const Drawing = memo(DiagramContent);

export default function C4Canvas({ tourFocus, offline, layout: original, level, theme, lightTheme, dark, onDark, nodes, edges, selected, onSelect, onOpen, ariaLabel, exportName, exportFrame, badge, quietLabels, presenting, onPresent, highlight, mentor, glide }: Props) {
  const m = useMessages(MSG);
  const openExport = useContext(OfflineContext);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [legend, setLegend] = useState(false);
  const [direction, setDirection] = useState<Direction>('auto');
  const [density, setDensity] = useState<Density>('auto');
  const [navigator, setNavigator] = useState(true);
  const pick = useMemo(() => layoutPicker(original, level === 'containers'), [original, level]);
  // Gliding (a sequence of drawings), the orientation and density chosen for the first one are kept: each step then
  // lays out once instead of trying every variant, and the drawing does not turn sideways from one step to the next.
  const [kept, setKept] = useState<{ direction: Direction; density: Density } | null>(null);
  const { layout, compact, horizontal } = useMemo(() => {
    const auto = direction === 'auto' && density === 'auto';
    return glide && auto && kept ? pick(size, kept.direction, kept.density) : pick(size, direction, density);
  }, [pick, size, direction, density, glide, kept]);
  // Remembered during render (React's pattern for information from an earlier render), before any effect runs.
  if (glide && !kept && size.w && size.h && layout.nodes.length) setKept({ direction: horizontal ? 'horizontal' : 'vertical', density: compact ? 'compact' : 'full' });
  // The sequence's next drawing is laid out ahead in the orientation shown (see prepareSequence).
  useEffect(() => { if (glide) keepSequence({ horizontal, compact }); }, [glide, horizontal, compact]);
  const options = useMemo(() => original.nodes.map(n => ({
    value: n.id, label: n.kind === 'file' ? n.id : n.name || n.text.title,
    search: [n.name, n.text.title, ...n.text.kindLine, ...n.text.body, n.id].join(' ').toLowerCase(),
  })), [original]);
  const selectedNode = selected?.type === 'node' ? selected.id : undefined;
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

  // The observed area excludes the badge, legend and control rows, even when they wrap.
  const pending = useRef<string | undefined>(undefined);
  const fit = useCallback(() => {
    if (!size.w || !size.h) return;
    setView(fitDrawing(layout, size));
    pending.current = undefined;
    moved.current = false;
  }, [layout, size]);
  const jump = useCallback((id?: string) => {
    const node = layout.nodes.find(n => n.id === id) ?? layout.nodes[0];
    if (!node) return;
    moved.current = true;
    pending.current = id;
    setView(centerCard(node, size));
  }, [layout, size]);
  // A box picked near an edge stays in sight when the canvas narrows (the details panel opening beside it): recentred,
  // at the same zoom, only when part of it has left the canvas.
  const shown = useRef(view);
  useEffect(() => { shown.current = view; }, [view]);
  const keepInSight = useCallback((id: string) => {
    const node = layout.nodes.find(n => n.id === id);
    const v = shown.current;
    if (!node || !size.w || !size.h) return;
    const out = node.x * v.k + v.x < 0 || (node.x + node.width) * v.k + v.x > size.w || node.y * v.k + v.y < 0 || (node.y + node.height) * v.k + v.y > size.h;
    if (out) setView(centerCard(node, size, v.k));
  }, [layout, size]);
  // A new drawing is fitted once; a resize refits until the person moves or zooms the drawing.
  const stage = useRef<SVGGElement>(null);
  const easeTimer = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    // Gliding, the step to a new layout eases the view too (only that move: dragging and zooming stay immediate).
    const step = glide && fitted.current !== null && fitted.current !== layout;
    if (step && stage.current) {
      stage.current.classList.add('at-stage-ease');
      window.clearTimeout(easeTimer.current);
      easeTimer.current = window.setTimeout(() => stage.current?.classList.remove('at-stage-ease'), 700);
    }
    // Opening the inspector after a search can resize the canvas and change the chosen orientation.
    if (pending.current && pending.current === selectedNode) jump(selectedNode);
    else {
      pending.current = undefined;
      // A timeline step is the same drawing later: where the person zoomed to stays.
      if ((fitted.current !== layout && !(glide && moved.current)) || !moved.current) fit();
      else if (selectedNode) keepInSight(selectedNode);
    }
    fitted.current = layout;
  }, [layout, fit, selectedNode, jump, keepInSight, glide]);
  useEffect(() => () => window.clearTimeout(easeTimer.current), []);

  useLayoutEffect(()=>{
    if(!tourFocus || !size.w || !size.h)return;
    const edge=tourFocus.type==='edge'?layout.edges.find(e=>e.id===tourFocus.id):undefined;
    const boxes=layout.nodes.filter(n=>edge ? n.id===edge.source||n.id===edge.target : tourFocus.type==='node'&&n.id===tourFocus.id);
    if(!boxes.length)return;
    const x=Math.min(...boxes.map(n=>n.x)), y=Math.min(...boxes.map(n=>n.y));
    const width=Math.max(...boxes.map(n=>n.x+n.width))-x, height=Math.max(...boxes.map(n=>n.y+n.height))-y;
    const k=Math.min(1.25,(size.w*.83)/width,(size.h*.83)/height);
    // Framed on purpose: a click on a box afterwards keeps this view instead of fitting the whole drawing again.
    const frame=requestAnimationFrame(()=>{ moved.current=true; pending.current=undefined; setView(centerCard({x,y,width,height},size,k)); });
    return ()=>cancelAnimationFrame(frame);
  },[tourFocus,layout,size]);

  const zoomAt = useCallback((factor: number, cx = size.w / 2, cy = size.h / 2) => {
    pending.current = undefined;
    moved.current = true;
    setView(v => {
      const k = clamp(v.k * factor, Math.min(0.2, fitDrawing(layout, size).k), 3);
      return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k };
    });
  }, [size, layout]);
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
    if (!d.far && Math.hypot(dx, dy) > 3) { d.far = true; pending.current = undefined; moved.current = true; setDragging(true); }
    if (d.far) setView(v => ({ ...v, x: d.vx + dx, y: d.vy + dy }));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (d && !d.far) onSelect(null); // a click on the empty canvas clears the selection
  };

  // The box under the pointer lights its own lines while it is there; with nothing under it, the selection does. A box
  // that is no longer drawn lights nothing.
  const [hovered, setHovered] = useState<string | null>(null);
  const still = useStill();
  const [answerLight, setAnswerLight] = useState<{ drawing:DiagramLayout; lit:Lit }>();
  const activeLight = answerLight?.drawing === original ? answerLight.lit : undefined;
  // What stays bright: the selection, and what it is linked to.
  const lit = useMemo((): Lit | null => {
    const focus = hovered && layout.nodes.some(n => n.id === hovered) ? { type: 'node' as const, id: hovered } : selected;
    if (activeLight && !focus) return activeLight;
    if (!focus) return highlight ?? null;
    const nodesLit = new Set<string>(highlight?.nodes), edgesLit = new Set<string>(highlight?.edges);
    if (focus.type === 'node') {
      nodesLit.add(focus.id);
      for (const e of layout.edges) if (e.source === focus.id || e.target === focus.id) { edgesLit.add(e.id); nodesLit.add(e.source); nodesLit.add(e.target); }
    } else {
      const e = layout.edges.find(x => x.id === focus.id);
      if (e) { edgesLit.add(e.id); nodesLit.add(e.source); nodesLit.add(e.target); }
    }
    return { nodes: nodesLit, edges: edgesLit };
  }, [selected, hovered, layout, highlight, activeLight]);
  // Dots run along the lit lines when there are few enough of them to follow (and motion is welcome).
  const flowing = !still && !!lit && lit.edges.size > 0 && lit.edges.size <= 40;

  const onKey = (e: ReactKeyboardEvent<SVGGElement>, id: string, drillable?: boolean) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (drillable && selected?.type === 'node' && selected.id === id && e.key === 'Enter') onOpen?.(id);
      else onSelect({ type: 'node', id });
    }
  };
  const onCanvasKey = (e: ReactKeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '+' || e.key === '=') zoomAt(1.2);
    else if (e.key === '-') zoomAt(1 / 1.2);
    else if (e.key === '0') fit();
    else if (e.key === '1') jump(selectedNode);
    else if (e.key === 'Escape') onSelect(null);
  };

  // The drawing redraws only when what it shows changes, not when the view moves (a pan, a zoom, the fit after a step):
  // its handlers read the latest props through a ref, so they stay the same functions.
  const handlers = useRef({ onSelect, onOpen, onKey });
  useLayoutEffect(() => { handlers.current = { onSelect, onOpen, onKey }; });
  const canOpen = !!onOpen;
  const openHint = m('open');
  const interactive = useMemo(() => ({
    onSelect: (s: C4Selection) => handlers.current.onSelect(s),
    onOpen: canOpen ? (id: string) => handlers.current.onOpen?.(id) : undefined,
    onKey: (e: ReactKeyboardEvent<SVGGElement>, id: string, drillable?: boolean) => handlers.current.onKey(e, id, drillable),
    openHint, onHover: setHovered,
  }), [canOpen, openHint]);

  const legendKeys = legendFor(level);
  const drillWords = useMemo(() => ({ container: m('drill'), component: m('drillFiles') }), [m]);
  const exportAs = async (format: 'svg' | 'png', light: boolean) => {
    const t = light ? lightTheme : theme;
    const { svg, width, height } = exportSvg({ layout, theme: t, nodes, edges, drillWords, frame: { ...exportFrame, facts: compact ? [...exportFrame.facts, m('compact')] : exportFrame.facts, legend: legendKeys.map(key => ({ key, text: legendText(m, key, level) })) } });
    const blob = format === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : await svgToPng(svg, width, height, t.background);
    downloadBlob(`${exportName}${light ? '-light' : ''}.${format}`, blob);
  };

  const cropped = view.x < -1 || view.y < -1 || view.x + view.k * layout.width > size.w + 1 || view.y + view.k * layout.height > size.h + 1;
  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden" style={{ background: theme.background }}>
      {badge && <div className="flex shrink-0 items-start gap-2 px-3 pt-2">{badge}</div>}
      <div ref={box} tabIndex={0} role="application" aria-label={ariaLabel} aria-describedby="c4-canvas-help" onKeyDown={onCanvasKey}
      className="relative min-h-0 w-full flex-1 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-[var(--at-accent)]" style={{ background: theme.background }}>
      <span id="c4-canvas-help" className="sr-only">{m('canvasHelp')}</span>
      <svg width="100%" height="100%" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        style={{ cursor: dragging ? 'grabbing' : 'grab', touchAction: 'none', display: 'block' }}>
        <defs><pattern id="c4-grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill={theme.grid} /></pattern></defs>
        <rect width="100%" height="100%" fill="url(#c4-grid)" />
        {/* A CSS transform (not the attribute), so a timeline step can ease it. */}
        <g ref={stage} style={{ transform: `translate(${view.x}px,${view.y}px) scale(${view.k})` }}>
          <Drawing layout={layout} theme={theme} nodes={nodes} edges={edges} selected={selected} lit={lit} quietLabels={quietLabels} drillWords={drillWords} idPrefix="c4"
            interactive={interactive} flowing={flowing} glide={glide} />
        </g>
      </svg>

      {navigator && cropped && <C4Navigator layout={layout} size={size} view={view} current={selectedNode} theme={theme} label={m('mapHint')}
        onMove={(x, y) => {
          pending.current = undefined;
          moved.current = true;
          setView(v => ({ ...v, x: size.w / 2 - v.k * x, y: size.h / 2 - v.k * y }));
        }} />}
      </div>

      {legend && <div className="flex max-h-[25%] shrink-0 flex-wrap overflow-auto items-center gap-x-3.5 gap-y-1 rounded-xl border border-[var(--at-line)] bg-[var(--at-solid)] px-3 py-1.5 at-caption text-[var(--at-text)]" role="note" aria-label={m('legend')}>
        <span className="font-semibold uppercase tracking-wider text-[var(--at-muted)]">{m('legend')}</span>
        {legendKeys.map(key => <span key={key} className="flex items-center gap-1.5">
          <svg width="22" height="14" aria-hidden style={{ background: theme.background, borderRadius: 3 }}><LegendMark k={key} theme={theme} /></svg>{legendText(m, key, level)}</span>)}
      </div>}

      <div role="toolbar" aria-label={m('toolbar')} className="flex shrink-0 flex-wrap items-center justify-center gap-1 border-t border-[var(--at-line)] bg-[var(--at-solid)] px-2 py-1.5">
        {mentor && !presenting && <DiagramMentor
          key={JSON.stringify([mentor.project,mentor.snapshotId,mentor.baseId,level,mentor.container,mentor.component,mentor.entry,selected?.type,selected?.id])}
          scope={mentor} vi={m.language === 'vi'} level={level} layout={layout} selected={selected}
          lit={!!activeLight}
          light={value => {
            if (value) { onSelect(null); fit(); }
            setAnswerLight(value ? {drawing:original,lit:value} : undefined);
          }}
          focus={hit => {
            setAnswerLight(undefined);
            onSelect(hit);
            jump(hit.type==='node' ? hit.id : layout.edges.find(e=>e.id===hit.id)?.source);
          }} />}
        <Select size="small" className="min-w-32 max-w-64 flex-1" aria-label={m('find')} placeholder={m('find')} showSearch
          popupMatchSelectWidth={420} value={undefined} options={options}
          optionRender={option => { const text = String(option.label), cut = text.lastIndexOf('/'); return cut < 0 ? text : <span title={text}><b className="block truncate font-medium">{text.slice(cut + 1)}</b><span className="block truncate text-xs opacity-70">{text.slice(0, cut)}</span></span>; }}
          filterOption={(q, item) => !!item?.search.includes(q.trim().toLowerCase())}
          onChange={(id: string) => { onSelect({ type: 'node', id }); jump(id); }} />
        <Dropdown trigger={['click']} menu={{
          selectedKeys: ['dir-' + direction, 'detail-' + density],
          items: [
            { type: 'group', label: m('direction'), children: (['auto', 'horizontal', 'vertical'] as const).map(key => ({ key: 'dir-' + key, label: m(key) })) },
            { type: 'group', label: m('density'), children: (['auto', 'full', 'compact'] as const).map(key => ({ key: 'detail-' + key, label: m(key) })) },
          ],
          onClick: ({ key }) => {
            if (key.startsWith('dir-')) setDirection(key.slice(4) as Direction);
            else setDensity(key.slice(7) as Density);
            fit();
          },
        }}>
          <Button size="small" type="text" icon={<Settings2 size={14} />} aria-label={m('direction')}>{compact ? m('compact') : m('direction')}</Button>
        </Dropdown>
        <Tooltip title={m('map')}><Button size="small" type={navigator && cropped ? 'primary' : 'text'} shape="circle" icon={<MapIcon size={14} />}
          aria-label={m('map')} aria-pressed={navigator} onClick={() => setNavigator(v => !v)} /></Tooltip>
        <Tooltip title={m('read') + ' (1)'}><Button size="small" type="text" shape="circle" icon={<ScanSearch size={14} />} aria-label={m('read')} onClick={() => jump(selectedNode)} /></Tooltip>
        <Tooltip title={m('legend')}><Button size="small" type={legend ? 'primary' : 'text'} shape="circle" icon={<Info size={14} />} aria-label={m('legend')} aria-pressed={legend} onClick={() => setLegend(v => !v)} /></Tooltip>
        <Tooltip title={dark ? m('toLight') : m('toDark')}><Button size="small" type="text" shape="circle" icon={dark ? <Sun size={14} /> : <Moon size={14} />} aria-label={dark ? m('toLight') : m('toDark')} onClick={() => onDark(!dark)} /></Tooltip>
        <Tooltip title={`${m('zoomOut')} (-)`}><Button size="small" type="text" shape="circle" icon={<Minus size={14} />} aria-label={m('zoomOut')} onClick={() => zoomAt(1 / 1.2)} /></Tooltip>
        <span className="w-11 text-center text-xs tabular-nums text-[var(--at-muted)]" aria-live="polite">{view.k < 0.01 ? '<1' : Math.round(view.k * 100)}%</span>
        <Tooltip title={`${m('zoomIn')} (+)`}><Button size="small" type="text" shape="circle" icon={<Plus size={14} />} aria-label={m('zoomIn')} onClick={() => zoomAt(1.2)} /></Tooltip>
        <Tooltip title={`${m('fit')} (0)`}><Button size="small" type="text" shape="circle" icon={<Maximize2 size={14} />} aria-label={m('fit')} onClick={fit} /></Tooltip>
        {/* Remounted on each switch: the button moves when the canvas grows, so its tooltip would stay open. */}
        <Tooltip key={String(presenting)} title={m('present')}><Button size="small" type={presenting ? 'primary' : 'text'} shape="circle" icon={<Presentation size={14} />} aria-label={m('present')} aria-pressed={presenting} onClick={() => { onPresent(!presenting); box.current?.focus(); }} /></Tooltip>
        <Dropdown trigger={['click']} menu={{
          items: [...(offline && openExport?[{key:'html',label:m.language==='vi'?'HTML tương tác · ngoại tuyến':'Interactive HTML · offline'}]:[]), { key: 'svg', label: m('exportSvg') }, { key: 'png', label: m('exportPng') }, { type: 'divider' }, { key: 'svg-light', label: m('exportSvgLight') }, { key: 'png-light', label: m('exportPngLight') }],
          onClick: ({ key }) => {
            if(key==='html' && offline) return openExport?.({meta:offline,layout,level,nodes,edges});
            void exportAs(key.startsWith('svg') ? 'svg' : 'png', key.endsWith('light'));
          },
        }}>
          <Button size="small" type="text" shape="circle" icon={<Download size={14} />} aria-label={m('export')} />
        </Dropdown>
      </div>
    </div>
  );
}
