import type { KeyboardEvent, Ref } from 'react';
import type { GraphLayout, RoutedEdge } from '@/features/architecture/layout';
import type { Scene, SceneNode } from '@/features/architecture/scene';
import type { Highlight } from '@/features/architecture/highlight';
import type { DiagramTheme } from '@/features/architecture/theme';
import { captionHeight } from '@/features/architecture/export-file';
import { wrapTitle } from '@/features/architecture/tiers';
import { FLAME_LAYERS, flamePath, flameSeed } from '@/features/architecture/flame';
import type { HotspotLevel } from '@/features/architecture/hotspots';
import type { Provenance } from '@/features/architecture/types';

export interface DiagramSvgProps {
  scene: Scene;
  layout: GraphLayout;
  theme: DiagramTheme;
  title: string;
  /** Drawn as a header band above the diagram (exports only): what the picture shows, and optionally the commit line. */
  caption?: { title: string; subtitle?: string };
  highlight?: Highlight;
  selectedNode?: string;
  selectedEdge?: string;
  hoverEdge?: string;
  showWeights?: boolean;
  /** Static output (exports) has no handlers, no focus stops and no viewer state. */
  interactive?: boolean;
  idPrefix?: string;
  svgRef?: Ref<SVGSVGElement>;
  onNodeClick?: (id: string) => void;
  onNodeOpen?: (id: string) => void;
  onEdgeClick?: (id: string) => void;
  onEdgeHover?: (id: string | undefined) => void;
  /** Rows of the component map drawn as labelled bands; a label toggles its row folded (`onTierToggle`). */
  tiers?: { index: number; label: string; toggleLabel: string; collapsed: boolean }[];
  onTierToggle?: (index: number) => void;
  /** Pointer over a card (undefined when it leaves): the viewer dims everything not connected to it. */
  onNodeHover?: (id: string | undefined) => void;
  /** Evolution marks per component id (NEW, SPLIT, ...), drawn at the card's top right; components without one are unmarked. */
  marks?: Record<string, { label: string; color: string; from: string[] }>;
  /** How often each component changed (features/architecture/heat.ts): flames around hot and active cards, `title` read out. */
  heat?: Record<string, HeatData>;
  /** The evidence tag most cards share, said once in the legend: not repeated on those cards (exports keep every tag). */
  quietTag?: Provenance;
  /** A dense map (features/architecture/density.ts): arrows sit far back until a box is selected or pointed at (Q-25). */
  dense?: boolean;
  /** The loop group of each card in one (density.ts loopGroups), drawn as a label at its top left (Q-24). */
  loops?: Record<string, { label: string; title: string }>;
  /** The arrows suggested for review in the loop issue being shown: the only red arrows (Q-24). */
  suggested?: ReadonlySet<string>;
}

export interface HeatData { level: HotspotLevel; title: string }

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text);
/** How strongly an edge is drawn while nothing is selected or pointed at, and how strongly on a dense map. */
const IDLE_EDGE = 0.4;
const DENSE_IDLE_EDGE = 0.12;
/** A picture of a faded dense map keeps it faded, less so: nobody can point at its boxes (Q-27). */
const STATIC_DENSE_EDGE = 0.3;
/** Above this many lit arrows only the selected or pointed-at one carries its number, so a lit tangle stays readable (DENSE-04); W shows them all. */
const LABELS_WHEN_LIT_MAX = 8;
const edgeWidth = (weight: number) => 1.25 + Math.min(weight, 12) * 0.25;

export default function DiagramSvg({ scene, layout, theme, title, caption, highlight, selectedNode, selectedEdge, hoverEdge, showWeights, interactive = true, idPrefix = 'arch', svgRef, onNodeClick, onNodeOpen, onEdgeClick, onEdgeHover, marks, heat, quietTag, dense = false, loops, suggested, tiers, onTierToggle, onNodeHover }: DiagramSvgProps) {
  const nodeById = new Map(scene.nodes.map(n => [n.id, n]));
  const sceneEdge = new Map(scene.edges.map(e => [e.id, e]));
  const dimNode = (id: string) => !!highlight?.nodes && !highlight.nodes.has(id);
  const dimEdge = (id: string) => !!highlight?.edges && !highlight.edges.has(id);
  const primary = new Set(highlight?.primaryRoute?.edges ?? []);
  const fewLit = (highlight?.edges?.size ?? 0) <= LABELS_WHEN_LIT_MAX;
  const marker = (name: string) => `${idPrefix}-arrow-${name}`;

  const edgeStyle = (e: RoutedEdge) => {
    const selected = e.id === selectedEdge;
    const dim = dimEdge(e.id) && !selected;
    const emphasised = !!highlight?.edges && highlight.edges.has(e.id);
    // Red marks only the arrows suggested for review in the loop issue being shown; being in a loop is said by the
    // cards' labels, and pointing upward by the dashes (UX-20261216-02, DENSE-02 and Q-24).
    const flagged = !!suggested?.has(e.id);
    const color = dim ? theme.edgeDim : selected ? theme.focus : primary.has(e.id) ? theme.route : flagged ? theme.cycle : emphasised ? theme.focus : theme.edge;
    const arrow = dim ? 'dim' : selected ? 'focus' : primary.has(e.id) ? 'route' : flagged ? 'cycle' : emphasised ? 'focus' : 'default';
    // On screen, lines sit back until something is selected or pointed at, further back on a dense map; exports keep
    // them at full strength unless the map was faded.
    const lit = selected || emphasised || flagged || e.id === hoverEdge || primary.has(e.id);
    const opacity = dim ? 0.15 : lit ? 1 : !interactive ? (dense ? STATIC_DENSE_EDGE : 1) : dense ? DENSE_IDLE_EDGE : IDLE_EDGE;
    return { color, arrow, dim, selected, emphasised, opacity };
  };
  const arrows: [string, string][] = [['default', theme.edge], ['dim', theme.edgeDim], ['focus', theme.focus], ['route', theme.route], ['cycle', theme.cycle]];

  const band = captionHeight(caption);
  const onNodeKey = (event: KeyboardEvent, id: string) => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (event.shiftKey) onNodeOpen?.(id); else onNodeClick?.(id); }
  };

  return (
    <svg ref={svgRef} xmlns="http://www.w3.org/2000/svg" width={layout.width} height={layout.height + band} viewBox={`0 0 ${layout.width} ${layout.height + band}`} role="group" aria-label={title} fontFamily={theme.sans}>
      <title>{title}</title>
      <defs>
        {arrows.map(([name, color]) => (
          <marker key={name} id={marker(name)} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0,1 L10,5 L0,9 Z" fill={color} />
          </marker>
        ))}
      </defs>
      <rect width={layout.width} height={layout.height + band} fill={theme.background} />
      {caption && <g>
        <text x={16} y={26} fontSize={15} fontWeight={700} fill={theme.text}>{truncate(caption.title, Math.floor((layout.width - 32) / 8.6))}</text>
        {caption.subtitle && <text x={16} y={45} fontSize={11} fill={theme.muted}>{truncate(caption.subtitle, Math.floor((layout.width - 32) / 6.4))}</text>}
        <line x1={0} x2={layout.width} y1={band - 0.5} y2={band - 0.5} stroke={theme.cardStroke} />
      </g>}

      <g transform={band ? `translate(0,${band})` : undefined}>
      {/* Under everything else, so the row labels and the arrows stay readable over the flames. */}
      {heat && <g aria-hidden="true" pointerEvents="none">
        {layout.nodes.map(p => {
          const node = nodeById.get(p.id);
          const level = node?.kind === 'component' ? heat[p.id]?.level : undefined;
          if (!level || !FLAME_LAYERS[level].length) return null;
          return <Flames key={p.id} id={p.id} level={level} x={p.x} y={p.y} width={p.width} height={p.height} dim={dimNode(p.id)} prefix={idPrefix} />;
        })}
      </g>}
      {tiers && tiers.length > 1 && <g>
        {tiers.map(tier => {
          const row = layout.layers.find(l => l.index === tier.index);
          if (!row) return null;
          const text = `${interactive ? (tier.collapsed ? '▸ ' : '▾ ') : ''}${tier.label}`;
          return (
            <g key={tier.index}>
              <rect x={8} y={row.top - 26} width={Math.max(0, layout.width - 16)} height={row.bottom - row.top + 36} rx={10} fill={theme.cardStroke} fillOpacity={0.1} stroke={theme.cardStroke} strokeOpacity={0.6} strokeDasharray="4 4" />
              <g data-tier={tier.index} {...(interactive ? {
                role: 'button', tabIndex: 0, 'aria-label': tier.toggleLabel, 'aria-expanded': !tier.collapsed, style: { cursor: 'pointer' },
                onClick: () => onTierToggle?.(tier.index),
                onKeyDown: (event: KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onTierToggle?.(tier.index); } },
              } : {})}>
                <title>{tier.toggleLabel}</title>
                <text x={18} y={row.top - 10} fontSize={11} fontWeight={600} letterSpacing={0.4} fill={theme.muted}>{text}</text>
              </g>
            </g>
          );
        })}
      </g>}
      <g>
        {layout.edges.map(e => {
          const st = edgeStyle(e);
          const model = sceneEdge.get(e.id);
          const labelVisible = !!model && (showWeights || st.selected || (st.emphasised && fewLit) || e.id === hoverEdge) && !st.dim;
          return (
            <g key={e.id} data-edge={e.id}>
              <path d={e.path} fill="none" stroke={st.color} strokeWidth={st.selected ? edgeWidth(model?.weight ?? 1) + 1 : edgeWidth(model?.weight ?? 1)} strokeDasharray={e.reversed ? '6 4' : undefined} strokeLinejoin="round" markerEnd={`url(#${marker(st.arrow)})`} opacity={st.opacity} />
              {interactive && <path d={e.path} fill="none" stroke="transparent" strokeWidth={14} style={{ cursor: 'pointer' }} aria-hidden="true"
                onClick={() => onEdgeClick?.(e.id)} onMouseEnter={() => onEdgeHover?.(e.id)} onMouseLeave={() => onEdgeHover?.(undefined)} />}
              {labelVisible && model && (
                <g transform={`translate(${e.labelAt.x},${e.labelAt.y})`} pointerEvents="none">
                  <rect x={-14} y={-9} width={28} height={18} rx={9} fill={theme.badgeFill} stroke={st.color} strokeWidth={1} />
                  <text textAnchor="middle" y={4} fontSize={11} fontFamily={theme.mono} fill={theme.text}>{model.weight}</text>
                </g>
              )}
            </g>
          );
        })}
      </g>

      <g>
        {layout.nodes.map(p => {
          const node = nodeById.get(p.id);
          if (!node) return null;
          const dim = dimNode(p.id);
          const selected = p.id === selectedNode;
          const mark = node.kind === 'component' ? marks?.[p.id] : undefined;
          const hot = node.kind === 'component' ? heat?.[p.id] : undefined;
          const loop = loops?.[p.id];
          const aria = [node.aria, loop?.title, mark && markText(mark), hot?.title].filter(Boolean).join(' ');
          return (
            <g key={p.id} transform={`translate(${p.x},${p.y})`} data-node={p.id} opacity={dim ? 0.3 : 1}
              {...(interactive ? {
                role: 'button', tabIndex: 0, 'aria-label': aria, 'aria-pressed': selected,
                style: { cursor: 'pointer' },
                onClick: () => onNodeClick?.(p.id), onDoubleClick: () => onNodeOpen?.(p.id), onKeyDown: (event: KeyboardEvent) => onNodeKey(event, p.id),
                onMouseEnter: () => onNodeHover?.(p.id), onMouseLeave: () => onNodeHover?.(undefined),
              } : {})}>
              {interactive && <title>{hot ? `${node.hint ?? node.title}\n${hot.title}` : node.hint ?? node.title}</title>}
              <NodeCard node={node} width={p.width} height={p.height} theme={theme} selected={selected} hideTag={interactive && !!node.tag && node.tag === quietTag} />
              {loop && <LoopBadge loop={loop} theme={theme} />}
              {mark && <MarkBadge mark={mark} width={p.width} theme={theme} />}
            </g>
          );
        })}
      </g>
      </g>
    </svg>
  );
}

const markText = (mark: { label: string; from: string[] }) => `${mark.label.charAt(0)}${mark.label.slice(1).toLowerCase()} since the previous snapshot${mark.from.length ? ` (from ${mark.from.join(', ')})` : ''}.`;

/** A small pill above the card's top-right corner, so it never covers the name. */
function MarkBadge({ mark, width, theme }: { mark: { label: string; color: string; from: string[] }; width: number; theme: DiagramTheme }) {
  // 11px monospace with letter spacing is about 7.4px a character.
  const w = mark.label.length * 7.4 + 14;
  return (
    <g transform={`translate(${width - w - 8},-9)`} aria-hidden="true">
      <title>{markText(mark)}</title>
      <rect width={w} height={18} rx={9} fill={theme.card} stroke={mark.color} />
      <text x={w / 2} y={13} textAnchor="middle" fontSize={11} fontWeight={700} letterSpacing={0.6} fontFamily={theme.mono} fill={mark.color}>{mark.label}</text>
    </g>
  );
}

/** The card's loop group ("L1 · 9 components") above its top-left corner, opposite the evolution mark; neutral, not red (Q-24). */
function LoopBadge({ loop, theme }: { loop: { label: string; title: string }; theme: DiagramTheme }) {
  // 10px bold sans is about 6px a character.
  const w = loop.label.length * 6 + 12;
  return (
    <g transform="translate(10,-9)" aria-hidden="true" data-loop={loop.label}>
      <title>{loop.title}</title>
      <rect width={w} height={18} rx={9} fill={theme.card} stroke={theme.muted} />
      <text x={w / 2} y={12.5} textAnchor="middle" fontSize={10} fontWeight={700} fill={theme.text}>{loop.label}</text>
    </g>
  );
}

/** Flames around one card, outermost layer first, each swaying at its own pace; hot cards throw embers (index.css, Q-21). */
function Flames({ id, level, x, y, width, height, dim, prefix }: { id: string; level: HotspotLevel; x: number; y: number; width: number; height: number; dim: boolean; prefix: string }) {
  const seed = flameSeed(id);
  const gradient = (i: number) => `${prefix}-flame-${seed}-${level}-${i}`;
  return (
    <g transform={`translate(${x},${y})`} opacity={dim ? 0.25 : 1} data-flame={level}>
      <defs>
        {FLAME_LAYERS[level].map((layer, i) => <linearGradient key={i} id={gradient(i)} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={layer.tip} stopOpacity={0.55} /><stop offset="0.45" stopColor={layer.tip} /><stop offset="1" stopColor={layer.base} />
        </linearGradient>)}
      </defs>
      {FLAME_LAYERS[level].map((layer, i) => <path key={i} className="at-flame" d={flamePath(width, height, layer, seed + i * 17)} fill={`url(#${gradient(i)})`} opacity={layer.opacity}
        style={{ animationDuration: `${layer.beat}s`, animationDelay: `${-((seed + i * 3) % 10) / 10}s` }} />)}
      {level === 'hot' && [0.18, 0.42, 0.66, 0.86].map((at, i) => <circle key={i} className="at-ember" cx={width * at} cy={-6} r={1.7} fill="#fde047"
        style={{ animationDuration: `${1.5 + ((seed + i) % 4) * 0.25}s`, animationDelay: `${-((seed * 7 + i * 5) % 18) / 10}s` }} />)}
    </g>
  );
}

function NodeCard({ node, width, height, theme, selected, hideTag = false }: { node: SceneNode; width: number; height: number; theme: DiagramTheme; selected: boolean; hideTag?: boolean }) {
  const accent = node.role ? theme.role[node.role] : theme.muted;
  const neighbour = node.kind === 'neighbour' || node.kind === 'tier';
  const roomy = height > 60;
  const left = neighbour ? 12 : 16;
  const tagColor = node.tag ? theme.tag[node.tag] : theme.muted;
  const subtitleRoom = Math.floor((width - left - 12) / 6.1);
  const titleRoom = Math.floor((width - left - 12) / 7.2);
  // Only the tall cards of the component map have room for a second line; the others shorten the name (the hover text has it whole).
  const lines = roomy && !neighbour ? wrapTitle(node.title, titleRoom) : [node.title];
  return (
    <>
      <rect width={width} height={height} rx={8} fill={theme.card} stroke={selected ? theme.focus : theme.cardStroke} strokeWidth={selected ? 2 : 1} strokeDasharray={neighbour ? '5 4' : undefined} />
      {!neighbour && <rect x={0} y={0} width={5} height={height} rx={2.5} fill={accent} />}
      {lines.length === 2 ? <text x={left} y={24} fontSize={13} fontWeight={600} fill={theme.text}><tspan x={left}>{lines[0]}</tspan><tspan x={left} dy={16}>{lines[1]}</tspan></text>
        : <text x={left} y={roomy ? 28 : neighbour ? 19 : 22} fontSize={13} fontWeight={600} fill={neighbour ? theme.muted : theme.text}>{truncate(node.title, titleRoom)}</text>}
      <text x={left} y={lines.length === 2 ? 57 : roomy ? 47 : neighbour ? 34 : 40} fontSize={11} fill={theme.muted}>{truncate(node.subtitle, subtitleRoom)}</text>
      {/* The evidence tag (FACT / INFERENCE / UNKNOWN) is what the diagram is about: readable size, not 9px. */}
      {node.tag && !hideTag && <text x={left} y={lines.length === 2 ? 75 : 69} fontSize={11} fontWeight={700} letterSpacing={0.6} fontFamily={theme.mono} fill={tagColor}>{node.tag}</text>}
    </>
  );
}
