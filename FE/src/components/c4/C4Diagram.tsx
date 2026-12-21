// The drawing of a C4 view, without pointing or zoom: used by the canvas on screen and, rendered detached, by the
// export (SVG, PNG, dark or light), which adds a frame naming the project, snapshot, level, analysis and data source.
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { DiagramTheme } from '@/features/architecture/theme';
import { headRoom, labelBox, labelLead, mix } from '@/features/c4/layout';
import { EXPORT_FOOT, EXPORT_HEAD, boundaryStroke, swatch, swatchOf, tagColor } from '@/features/c4/palette';
import type { LegendKey, NodeMeta } from '@/features/c4/palette';
import type { DiagramLayout } from '@/features/c4/layout';
import type { C4Label } from '@/features/c4/types';
import Flames from '@/components/architecture/Flames';
import { useSimple } from '@/features/view-mode';

export type C4Selection = { type: 'node' | 'edge'; id: string } | null;
/** lucide's Zap (24×24, stroked), drawn in the drawing itself so the SVG and PNG exports keep it. */
const ZAP = 'M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z';
export interface EdgeMeta { change?: NodeMeta['change']; basis: C4Label; dashed?: boolean }
export type { C4LevelKind, NodeMeta } from '@/features/c4/palette';

/** A legend mark, in SVG: a small box of the kind, a dashed frame, or a line. */
export function LegendMark({ k, theme, x = 0, y = 0 }: { k: LegendKey; theme: DiagramTheme; x?: number; y?: number }) {
  if (k === 'solid' || k === 'dashed') return <path d={`M${x + 1},${y + 7} H${x + 20}`} stroke={theme.edge} strokeWidth={1.6} strokeDasharray={k === 'dashed' ? '4 3' : undefined} />;
  if (k === 'boundary') return <rect x={x + 2} y={y + 2} width={18} height={10} rx={3} fill="none" stroke={boundaryStroke(theme)} strokeDasharray="3 2" />;
  const s = swatch(theme, k);
  if (k === 'datastore') return <path d={`M${x + 3},${y + 4} a8,2.5 0 0,1 16,0 v6 a8,2.5 0 0,1 -16,0 z M${x + 3},${y + 4} a8,2.5 0 0,0 16,0`} fill={s.fill} stroke={s.accent} />;
  return <rect x={x + 2} y={y + 2} width={18} height={10} rx={k === 'person' ? 5 : 3} fill={s.fill} stroke={s.accent} />;
}

export interface Lit { nodes: Set<string>; edges: Set<string> }
interface ContentProps {
  layout: DiagramLayout;
  theme: DiagramTheme;
  nodes: Map<string, NodeMeta>;
  edges: Map<string, EdgeMeta>;
  selected: C4Selection;
  lit: Lit | null;
  quietLabels?: Set<string>;
  /** The words at the foot of a box that opens a level below. */
  drillWords: { container: string; component: string };
  /** Unique per drawing on the page (marker ids). */
  idPrefix: string;
  interactive?: {
    onSelect: (s: C4Selection) => void;
    onOpen?: (id: string) => void;
    onKey: (e: ReactKeyboardEvent<SVGGElement>, id: string, drillable?: boolean) => void;
    openHint: string;
    /** The pointer (or the keyboard focus) is on a box, or left it. */
    onHover?: (id: string | null) => void;
  };
  /** Small dots run along the lit lines, from caller to callee (never in an export, nor with reduced motion). */
  flowing?: boolean;
  /**
   * The drawing changes in place (a timeline step): boxes glide from where they were, new boxes fade in, and a line
   * whose route changed fades in once the boxes are there, instead of everything jumping at once.
   */
  glide?: boolean;
}

/** The boxes, lines and labels of a view, in drawing coordinates. */
export function DiagramContent({ layout, theme, nodes, edges, selected, lit, quietLabels, drillWords, idPrefix, interactive, flowing, glide }: ContentProps) {
  const sans = theme.sans, mono = theme.mono;
  // Simple pages show the evidence label as a dot (its word on hover); a detached export is outside them and keeps the word.
  const simple = useSimple();
  const colors = { added: '#16a34a', removed: '#e34d59', modified: '#d99012' };
  const arrow = (on: boolean) => `url(#${idPrefix}-${on ? 'on' : lit ? 'dim' : 'arrow'})`;
  const marker = (id: string, color: string) => <marker id={`${idPrefix}-${id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill={color} /></marker>;
  const b = layout.boundary;
  return <>
    <defs>{Object.entries(colors).map(([key, color]) => <g key={key}>{marker(key, color)}</g>)}{marker('arrow', theme.edge)}{marker('on', theme.focus)}{marker('dim', theme.edgeDim)}</defs>
    {b && <rect x={b.x} y={b.y} width={b.width} height={b.height} rx={18} fill={mix(theme.background, theme.role.util, 0.04)} stroke={boundaryStroke(theme)} strokeWidth={1.5} strokeDasharray="7 5" />}

    {/* Lines first, then the boundary title, then every label: no line is drawn across a label. */}
    {layout.edges.map(e => {
      const meta = edges.get(e.id);
      const on = !!lit?.edges.has(e.id);
      const change = meta?.change !== 'same' && meta?.change;
      const color = on ? theme.focus : lit ? theme.edgeDim : change ? colors[change] : theme.edge;
      const select = interactive ? (ev: { stopPropagation: () => void }) => { ev.stopPropagation(); interactive.onSelect({ type: 'edge', id: e.id }); } : undefined;
      // Gliding, a line is keyed by its route too: one that moved is drawn anew and fades in after the boxes.
      return <g key={glide ? `${e.id}|${e.path}` : e.id} className={glide ? 'at-line-in' : undefined} opacity={lit && !on ? 0.22 : 1}>
        <path d={e.path} fill="none" stroke={color} strokeWidth={on ? 2.4 : 1.6} strokeDasharray={meta?.dashed ? '6 5' : undefined} markerEnd={!lit && change ? 'url(#' + idPrefix + '-' + change + ')' : arrow(on)} />
        {interactive && <path data-hit d={e.path} fill="none" stroke="transparent" strokeWidth={16} style={{ cursor: 'pointer' }} onClick={select}><title>{e.text}</title></path>}
        {/* Which way the call goes, at a glance: two dots run along a lit line from its source to its target. */}
        {/* Hidden until its motion begins: before that a dot would sit at the drawing's top-left corner. */}
        {flowing && on && [0, 0.8].map(begin => <circle key={begin} r={4} fill={theme.focus} pointerEvents="none" aria-hidden visibility="hidden">
          <set attributeName="visibility" to="visible" begin={`${begin}s`} />
          <animateMotion dur="1.6s" begin={`${begin}s`} repeatCount="indefinite" path={e.path} />
        </circle>)}
      </g>;
    })}

    {b && (() => {
      const y = b.titleAt === 'bottom' ? b.y + b.height - 32 : b.y + 28;
      const halo = { stroke: mix(theme.background, theme.role.util, 0.04), strokeWidth: 5, paintOrder: 'stroke' as const, strokeLinejoin: 'round' as const };
      return <g>
        <text x={b.x + 22} y={y} fill={theme.text} fontFamily={sans} fontSize={16} fontWeight={700} {...halo}>{b.title}</text>
        <text x={b.x + 22} y={y + 17} fill={theme.muted} fontFamily={sans} fontSize={11.5} {...halo}>{b.subtitle}</text>
      </g>;
    })()}

    {[...layout.edges].sort((x, y) => Number(!!lit?.edges.has(x.id)) - Number(!!lit?.edges.has(y.id))).map(e => {
      const on = !!lit?.edges.has(e.id);
      if ((!e.text && !e.icon) || (!on && quietLabels?.has(e.id))) return null;
      const lead = labelLead(e);
      const box = labelBox(e.label, e.text, lead);
      const ink = on ? theme.text : mix(theme.text, theme.muted, 0.35);
      const select = interactive ? (ev: { stopPropagation: () => void }) => { ev.stopPropagation(); interactive.onSelect({ type: 'edge', id: e.id }); } : undefined;
      return <g key={glide ? `label-${e.id}|${e.label.x},${e.label.y}` : `label-${e.id}`} className={glide ? 'at-line-in' : undefined} opacity={lit && !on ? 0.22 : 1} data-hit={interactive ? true : undefined} style={interactive ? { cursor: 'pointer' } : undefined} onClick={select}>
        <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={9} fill={theme.background} stroke={on ? theme.focus : theme.cardStroke} strokeOpacity={on ? 1 : 0.6} />
        {e.icon === 'async' && <path d={ZAP} transform={`translate(${box.x + 7},${box.y + 3.5}) scale(${11 / 24})`} fill="none" stroke={ink} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden />}
        <text x={box.x + lead + (box.width - lead) / 2} y={box.y + 13} textAnchor="middle" fill={ink} fontFamily={sans} fontSize={11.5} fontWeight={on ? 600 : 500}>{e.text}</text>
      </g>;
    })}

    {/* Flames under every box, as on the component map: a component that changes often, with Health on. */}
    <g aria-hidden="true" pointerEvents="none">{layout.nodes.map(n => {
      const heat = nodes.get(n.id)?.health?.heat;
      if (!heat) return null;
      const headH = n.kind === 'person' ? 26 : 0;
      return <Flames key={n.id} id={n.id} level={heat} x={n.x} y={n.y + headH} width={n.width} height={n.height - headH} dim={!!lit && !lit.nodes.has(n.id)} prefix={idPrefix} />;
    })}</g>
    {layout.nodes.map(n => {
      const meta = nodes.get(n.id);
      const on = !lit || lit.nodes.has(n.id);
      const chosen = selected?.type === 'node' && selected.id === n.id;
      const { accent, fill } = swatch(theme, swatchOf(n, meta));
      const change = meta?.change !== 'same' && meta?.change;
      const stroke = chosen ? theme.focus : change ? colors[change] : accent;
      const headH = n.kind === 'person' ? 26 : 0;
      const bodyY = n.y + headH;
      const textTop = n.y + headRoom(n.kind);
      const cx = n.x + n.width / 2;
      const isFile = n.kind === 'file';
      let y = textTop + 34;
      const lines: ReactNode[] = [<text key="t" x={cx} y={y} textAnchor="middle" fill={theme.text} fontFamily={isFile ? mono : sans} fontSize={isFile ? 13 : 15} fontWeight={700}>{n.text.title}</text>];
      y += 6;
      n.text.kindLine.forEach((l, i) => { y += 15; lines.push(<text key={`k${i}`} x={cx} y={y} textAnchor="middle" fill={mix(theme.text, theme.muted, 0.5)} fontFamily={sans} fontSize={11.5}>{l}</text>); });
      if (n.text.body.length) y += 6;
      n.text.body.forEach((l, i) => { y += 15; lines.push(<text key={`b${i}`} x={cx} y={y} textAnchor="middle" fill={mix(theme.text, theme.muted, 0.15)} fontFamily={isFile ? mono : sans} fontSize={isFile ? 11 : 11.5}>{l}</text>); });
      const sw = chosen ? 2.6 : 1.6;
      const shape = n.kind === 'datastore'
        ? <path d={`M${n.x},${n.y + 14} a${n.width / 2},14 0 0,1 ${n.width},0 v${n.height - 28} a${n.width / 2},14 0 0,1 ${-n.width},0 z M${n.x},${n.y + 14} a${n.width / 2},14 0 0,0 ${n.width},0`} fill={fill} stroke={stroke} strokeWidth={sw} />
        : <rect x={n.x} y={bodyY} width={n.width} height={n.height - headH} rx={n.kind === 'person' ? 26 : isFile ? 9 : 12} fill={fill} stroke={stroke} strokeWidth={sw} />;
      const badge = change ? ({ added: '+', removed: '−', modified: 'Δ' })[change] : meta?.basis && meta.basis !== 'FACT' ? meta.basis.replace('_', ' ') : null;
      const bw = badge ? badge.length * 5.8 + 12 : 0;
      const tone = change ? colors[change] : meta?.basis ? tagColor(theme, meta.basis) : theme.muted;
      const drill = meta?.drillable && n.text.drill;
      const handlers = interactive ? {
        'data-hit': true, role: 'button', tabIndex: 0, 'aria-pressed': chosen,
        'aria-label': `${n.text.title}, ${n.text.kindLine.join(' ')}${meta?.basis ? `, ${meta.basis}` : ''}`,
        style: { cursor: 'pointer', outline: 'none' },
        onClick: (ev: { stopPropagation: () => void }) => { ev.stopPropagation(); interactive.onSelect({ type: 'node', id: n.id }); },
        onDoubleClick: (ev: { stopPropagation: () => void }) => { ev.stopPropagation(); if (meta?.drillable) interactive.onOpen?.(n.id); },
        onKeyDown: (ev: ReactKeyboardEvent<SVGGElement>) => interactive.onKey(ev, n.id, meta?.drillable),
        onPointerEnter: () => interactive.onHover?.(n.id), onPointerLeave: () => interactive.onHover?.(null),
        onFocus: () => interactive.onHover?.(n.id), onBlur: () => interactive.onHover?.(null),
      } : {};
      // A component with open errors (Health on) wears a red ring that breathes slowly (still with reduced motion). How
      // often it changes is already said by its flames, so the ring says only what they do not.
      const hot = meta?.health?.tone === 'error' ? theme.cycle : undefined;
      const box = <g key={n.id} opacity={on ? 1 : 0.28} {...handlers}>
        {interactive && <title>{[n.kind === 'file' ? n.id : n.name || n.text.title, meta?.drillable ? interactive.openHint : ''].filter(Boolean).join(' · ')}</title>}
        {hot && <rect className="at-hot-ring" x={n.x - 7} y={bodyY - 7} width={n.width + 14} height={n.height - headH + 14} rx={18} fill="none" stroke={hot} strokeWidth={4} pointerEvents="none" aria-hidden />}
        {chosen && <rect x={n.x - 5} y={bodyY - 5} width={n.width + 10} height={n.height - headH + 10} rx={16} fill="none" stroke={theme.focus} strokeOpacity={0.35} strokeWidth={6} />}
        {shape}
        {n.kind === 'person' && <circle cx={cx} cy={n.y + 16} r={17} fill={fill} stroke={stroke} strokeWidth={sw} />}
        {lines}
        {meta?.health && (() => {
          const color = meta.health.tone === 'error' ? theme.cycle : meta.health.tone === 'warning' ? theme.route : theme.muted;
          return <g>
            <rect x={n.x+8} y={textTop+7} width={75} height={15} rx={7.5} fill={mix(theme.card, color, 0.2)} stroke={color} strokeWidth={0.8}/>
            <text x={n.x+45} y={textTop+17.5} textAnchor="middle" fill={color} fontFamily={sans} fontSize={10} fontWeight={700}>{meta.health.text}</text>
          </g>;
        })()}
        {badge && simple && !change && <circle cx={n.x + n.width - 14} cy={textTop + 14.5} r={4.5} fill={mix(theme.card, tone, 0.35)} stroke={tone} strokeWidth={1}><title>{badge}</title></circle>}
        {badge && !(simple && !change) && <g>
          <rect x={n.x + n.width - bw - 8} y={textTop + 7} width={bw} height={15} rx={7.5} fill={mix(theme.card, tone, 0.2)} stroke={tone} strokeWidth={0.8} />
          <text x={n.x + n.width - bw / 2 - 8} y={textTop + 17.5} textAnchor="middle" fill={tone} fontFamily={sans} fontSize={8.5} fontWeight={700} letterSpacing={0.4}>{badge}</text>
        </g>}
        {drill && <g>
          {interactive && <title>{interactive.openHint}</title>}
          <line x1={n.x + 12} x2={n.x + n.width - 12} y1={n.y + n.height - 24} y2={n.y + n.height - 24} stroke={accent} strokeOpacity={0.35} />
          <text x={cx} y={n.y + n.height - 9} textAnchor="middle" fill={theme.focus} fontFamily={sans} fontSize={10.5} fontWeight={600}>⊕ {n.kind === 'component' ? drillWords.component : drillWords.container}</text>
        </g>}
      </g>;
      // Gliding: the outer group moves by CSS (so the move is eased from the old place), the inner one puts the box back
      // at its drawing coordinates at once. Together they show the box where it was, then slide it where it is.
      return glide ? <g key={n.id} className="at-glide" style={{ transform: `translate(${n.x}px,${n.y}px)` }}>
        <g transform={`translate(${-n.x},${-n.y})`}>{box}</g>
      </g> : box;
    })}
  </>;
}

/** What the exported picture says about itself (C4-UI-02): it travels without the page around it. */
export interface ExportFrame {
  title: string;
  /** Project, snapshot, level, analysis version, data source, date. */
  facts: string[];
  /** The DEMO pill and its sentence, when the data is demo data. */
  demo?: { label: string; note: string };
  legend: { key: LegendKey; text: string }[];
}

const HEAD = EXPORT_HEAD, FOOT = EXPORT_FOOT;
export type ContentPropsForExport = Omit<ContentProps, 'selected' | 'lit' | 'interactive' | 'quietLabels' | 'idPrefix'>;
/** The export: the drawing on a solid background, a header with title, facts and the DEMO pill, a legend at the foot. */
export function ExportSvg({ frame, width, ...content }: Omit<ContentProps, 'selected' | 'lit' | 'interactive' | 'quietLabels'> & { frame: ExportFrame; width: number }) {
  const { layout, theme } = content;
  const height = HEAD + layout.height + FOOT;
  const x0 = (width - layout.width) / 2;
  const facts = frame.facts.join('  ·  ');
  const at = frame.legend.reduce<number[]>((xs, _item, i) => [...xs, i ? xs[i - 1] + 30 + frame.legend[i - 1].text.length * 6.3 + 14 : 24], []);
  return <svg xmlns="http://www.w3.org/2000/svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} fontFamily={theme.sans}>
    <rect width={width} height={height} fill={theme.background} />
    <text x={24} y={30} fill={theme.text} fontSize={18} fontWeight={700}>{frame.title}</text>
    <text x={24} y={52} fill={theme.muted} fontSize={12}>{facts}</text>
    {frame.demo && <g>
      <rect x={width - 24 - (frame.demo.label.length * 8 + 24)} y={14} width={frame.demo.label.length * 8 + 24} height={24} rx={12} fill={mix(theme.background, theme.role.service, 0.18)} stroke={theme.role.service} strokeWidth={1.2} />
      <text x={width - 24 - (frame.demo.label.length * 8 + 24) / 2} y={30.5} textAnchor="middle" fill={theme.role.service} fontSize={12} fontWeight={700} letterSpacing={1}>{frame.demo.label}</text>
      <text x={width - 24} y={54} textAnchor="end" fill={theme.role.service} fontSize={11}>{frame.demo.note}</text>
    </g>}
    <line x1={24} x2={width - 24} y1={HEAD - 6} y2={HEAD - 6} stroke={theme.cardStroke} />
    <g transform={`translate(${x0},${HEAD})`}><DiagramContent {...content} selected={null} lit={null} /></g>
    <g transform={`translate(0,${HEAD + layout.height + 8})`} fontSize={11.5}>
      {frame.legend.map((item, i) => <g key={item.key}>
        <LegendMark k={item.key} theme={theme} x={at[i]} y={4} /><text x={at[i] + 26} y={15} fill={theme.text}>{item.text}</text></g>)}
    </g>
  </svg>;
}
