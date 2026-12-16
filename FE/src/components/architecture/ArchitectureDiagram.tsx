import { useEffect, useRef, useState } from 'react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { ConfigProvider } from 'antd';
import DiagramSvg from './DiagramSvg';
import type { DiagramSvgProps } from './DiagramSvg';
import Minimap from './Minimap';
import { isFrameKey } from '@/features/architecture/panels';
import { boundsOf, centerOn, fitAll, fitReadable, frame, visibleRect, wheel, zoomAt } from '@/features/architecture/viewport';
import type { Size, Transform } from '@/features/architecture/viewport';
import { message } from '@/i18n/define';
import { ARCH } from './messages';
const m = (key: 'minimapLabel' | 'diagramLabel') => message(ARCH, key);

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** What the floating controls drawn over the artboard can read and do. */
export interface Viewport {
  zoom: number;
  /** Width of the artboard on screen, so floating controls can fold into a menu when it is narrow. */
  width: number;
  zoomIn: () => void;
  zoomOut: () => void;
  /** Whole diagram. */
  fit: () => void;
  /** The selection (focused node and what it highlights), or the whole diagram when nothing is selected. */
  frameSelection: () => void;
  /** Brings these nodes into view, zooming out if they do not fit. */
  reveal: (ids: string[]) => void;
  minimap: boolean;
  toggleMinimap: () => void;
  setZoom: (k: number) => void;
  /** Where popups go, so they stay inside the artboard's own layer. */
  container: () => HTMLElement;
}

/**
 * The artboard: the diagram on a dotted canvas that fills the space, with design-tool navigation. Scroll or two-finger
 * swipe pans, Ctrl/Cmd + scroll or pinch zooms at the cursor, dragging the background pans, and +, -, 0, F, M work from the
 * keyboard. Controls are drawn by the caller through `overlay`, on top of the canvas.
 */
export default function ArchitectureDiagram(props: Omit<DiagramSvgProps, 'interactive' | 'svgRef'> & {
  className?: string;
  gridColor?: string;
  overlay?: (viewport: Viewport) => ReactNode;
  /** Lets controls outside the artboard (the toolbar's Find, the issues list) move the view. */
  apiRef?: MutableRefObject<Viewport | null>;
  /** False on a dense map: the minimap draws only the boxes and the part on screen. */
  minimapEdges?: boolean;
}) {
  const { className, gridColor = 'var(--at-grid)', overlay, apiRef, minimapEdges = true, ...svgProps } = props;
  const { layout, highlight, selectedNode, theme, scene } = svgProps;
  const shell = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const [manual, setManual] = useState<(Transform & { key: string }) | null>(null);
  // The layout for which the whole drawing was asked for (0, the fit button); any other opens readable from its top.
  const [whole, setWhole] = useState<string | null>(null);
  const [minimap, setMinimap] = useState(true);
  const drag = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // Measure at once: the observer only reports on the next rendered frame, and controls depend on the width.
    const first = el.getBoundingClientRect();
    setSize({ w: first.width, h: first.height });
    const observer = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A manual pan/zoom belongs to the layout it was made for; another diagram (or the inner view) is framed again: at a
  // readable zoom from its top (fitReadable), or whole once that was asked for. Both follow the artboard's size.
  const key = `${layout.width}x${layout.height}:${layout.nodes.length}`;
  const t: Transform = manual && manual.key === key ? manual : whole === key ? fitAll(size, layout) : fitReadable(size, layout);
  const update = (next: Transform) => setManual({ ...next, key });
  const showWhole = () => { setManual(null); setWhole(key); };

  const placed = (ids: Iterable<string>) => {
    const want = new Set(ids);
    return layout.nodes.filter(n => want.has(n.id));
  };

  const viewport: Viewport = {
    zoom: t.k,
    width: size.w,
    zoomIn: () => update(zoomAt(t, 1.25, size.w / 2, size.h / 2)),
    zoomOut: () => update(zoomAt(t, 0.8, size.w / 2, size.h / 2)),
    fit: showWhole,
    frameSelection: () => {
      const ids = highlight?.nodes ? [...highlight.nodes] : selectedNode ? [selectedNode] : [];
      const rect = boundsOf(placed(ids));
      if (rect) update(frame(size, rect)); else showWhole();
    },
    reveal: ids => {
      const nodes = placed(ids);
      const rect = boundsOf(nodes);
      if (!rect) return;
      const seen = visibleRect(t, size);
      const inside = rect.x >= seen.x && rect.y >= seen.y && rect.x + rect.width <= seen.x + seen.width && rect.y + rect.height <= seen.y + seen.height;
      if (inside) return;
      // Keep the zoom when the nodes fit at it; otherwise zoom out just enough.
      const fits = rect.width * t.k <= size.w - 48 && rect.height * t.k <= size.h - 144;
      update(fits ? centerOn(t, size, rect.x + rect.width / 2, rect.y + rect.height / 2) : frame(size, rect, { maxZoom: t.k }));
    },
    minimap,
    toggleMinimap: () => setMinimap(v => !v),
    setZoom: k => update(zoomAt(t, k / t.k, size.w / 2, size.h / 2)),
    container: () => shell.current ?? document.body,
  };
  // Keyboard shortcuts read the latest viewport without re-binding the listener on every render.
  const vp = useRef(viewport);
  useEffect(() => { vp.current = viewport; if (apiRef) apiRef.current = viewport; });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault(); // the artboard owns the wheel; the page scrolls from outside it
      const rect = el.getBoundingClientRect();
      update(wheel(t, event, { x: event.clientX - rect.left, y: event.clientY - rect.top }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      const v = vp.current;
      if (event.key === '+' || event.key === '=') v.zoomIn();
      else if (event.key === '-' || event.key === '_') v.zoomOut();
      else if (event.key === '0') v.fit();
      else if (isFrameKey(event)) v.frameSelection(); // Shift + F is full screen, handled by the viewer
      else if (event.key.toLowerCase() === 'm') v.toggleMinimap();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onPointerDown = (event: ReactPointerEvent) => {
    if (event.button !== 0 || (event.target as Element).closest('[data-node],[data-edge],[data-overlay],[data-tier]')) return;
    drag.current = { x: event.clientX, y: event.clientY, tx: t.tx, ty: t.ty };
    setDragging(true);
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent) => {
    const d = drag.current;
    if (d) update({ k: t.k, tx: d.tx + event.clientX - d.x, ty: d.ty + event.clientY - d.y });
  };
  const onPointerUp = () => { drag.current = null; setDragging(false); };

  const grid = 24 * t.k;
  return (
    <div ref={shell} className={`relative ${className ?? ''}`} style={{ background: theme.background }}>
      <div ref={box} className="absolute inset-0 overflow-hidden touch-none select-none"
        style={{
          cursor: dragging ? 'grabbing' : 'grab',
          backgroundImage: grid >= 6 ? `radial-gradient(circle, ${gridColor} ${Math.max(0.8, t.k)}px, transparent ${Math.max(0.8, t.k)}px)` : undefined,
          backgroundSize: `${grid}px ${grid}px`,
          backgroundPosition: `${t.tx}px ${t.ty}px`,
        }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        role="application" aria-label={m('diagramLabel')}>
        <div style={{ transform: `translate(${t.tx}px, ${t.ty}px) scale(${t.k})`, transformOrigin: '0 0', width: layout.width, height: layout.height }}>
          <DiagramSvg {...svgProps} interactive />
        </div>
      </div>
      {minimap && size.w > 0 && (layout.width * t.k > size.w || layout.height * t.k > size.h) && (
        <Minimap scene={scene} layout={layout} theme={theme} highlight={highlight} view={visibleRect(t, size)} edges={minimapEdges}
          onMove={(x, y) => update(centerOn(t, size, x, y))} />
      )}
      <ConfigProvider getPopupContainer={viewport.container}>{overlay?.(viewport)}</ConfigProvider>
    </div>
  );
}
