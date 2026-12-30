import type { PointerEvent } from 'react';
import type { DiagramTheme } from '@/features/architecture/theme';
import type { DiagramLayout } from '@/features/c4/layout';
import type { Size } from '@/features/c4/viewport';

interface Props {
  layout: DiagramLayout;
  size: Size;
  theme: DiagramTheme;
  view: { x: number; y: number; k: number };
  current?: string;
  label: string;
  onMove: (x: number, y: number) => void;
}

export function C4Navigator({ layout, size, view, theme, current, label, onMove }: Props) {
  const { width, height } = layout;
  const navigate = (event: PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM();
    if (!matrix) return;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    onMove(Math.min(width, Math.max(0, p.x)), Math.min(height, Math.max(0, p.y)));
  };
  return <svg data-keep-clear className="absolute bottom-2 right-2 cursor-crosshair rounded-lg border border-[var(--at-line)] shadow-md"
    style={{ background: theme.background, touchAction: 'none' }} width={Math.min(170, size.w / 4)} height={Math.min(110, size.h / 4)}
    viewBox={`0 0 ${width} ${height}`} aria-label={label}
    onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); navigate(event); }}
    onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) navigate(event); }}>
    <title>{label}</title>
    {layout.edges.map(e => <path key={e.id} d={e.path} stroke={theme.muted} opacity={0.35} fill="none" vectorEffect="non-scaling-stroke" />)}
    {layout.nodes.map(n => <rect key={n.id} x={n.x} y={n.y} width={n.width} height={n.height}
      fill={current === n.id ? theme.focus : theme.muted} opacity={current === n.id ? 1 : 0.6} />)}
    <rect x={-view.x / view.k} y={-view.y / view.k} width={size.w / view.k} height={size.h / view.k}
      stroke={theme.focus} fill={theme.focus} fillOpacity={0.15} strokeWidth={2} vectorEffect="non-scaling-stroke" />
  </svg>;
}
