import type { KeyboardEvent, Ref } from 'react';
import type { GraphLayout, RoutedEdge } from '@/features/architecture/layout';
import type { Scene, SceneNode } from '@/features/architecture/scene';
import type { Highlight } from '@/features/architecture/highlight';
import type { DiagramTheme } from '@/features/architecture/theme';
import { captionHeight } from '@/features/architecture/export-file';
import { wrapTitle } from '@/features/architecture/tiers';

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
}

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text);
/** How strongly an edge is drawn while nothing is selected or pointed at. */
const IDLE_EDGE = 0.4;
const edgeWidth = (weight: number) => 1.25 + Math.min(weight, 12) * 0.25;

export default function DiagramSvg({ scene, layout, theme, title, caption, highlight, selectedNode, selectedEdge, hoverEdge, showWeights, interactive = true, idPrefix = 'arch', svgRef, onNodeClick, onNodeOpen, onEdgeClick, onEdgeHover, marks, tiers, onTierToggle, onNodeHover }: DiagramSvgProps) {
  const nodeById = new Map(scene.nodes.map(n => [n.id, n]));
  const sceneEdge = new Map(scene.edges.map(e => [e.id, e]));
  const dimNode = (id: string) => !!highlight?.nodes && !highlight.nodes.has(id);
  const dimEdge = (id: string) => !!highlight?.edges && !highlight.edges.has(id);
  const primary = new Set(highlight?.primaryRoute?.edges ?? []);
  const marker = (name: string) => `${idPrefix}-arrow-${name}`;

  const edgeStyle = (e: RoutedEdge) => {
    const selected = e.id === selectedEdge;
    const dim = dimEdge(e.id) && !selected;
    const emphasised = !!highlight?.edges && highlight.edges.has(e.id);
    const color = dim ? theme.edgeDim : selected ? theme.focus : primary.has(e.id) ? theme.route : e.inCycle ? theme.cycle : emphasised ? theme.focus : theme.edge;
    const arrow = dim ? 'dim' : selected ? 'focus' : primary.has(e.id) ? 'route' : e.inCycle ? 'cycle' : emphasised ? 'focus' : 'default';
    // On screen, lines sit back until something is selected or pointed at; exports keep them at full strength.
    const opacity = dim ? 0.15 : !interactive || selected || emphasised || e.id === hoverEdge || primary.has(e.id) ? 1 : IDLE_EDGE;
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
      {tiers && tiers.length > 1 && <g>
        {tiers.map(tier => {
          const row = layout.layers.find(l => l.index === tier.index);
          if (!row) return null;
          const text = `${interactive ? (tier.collapsed ? '▸ ' : '▾ ') : ''}${tier.label}`;
          return (
            <g key={tier.index}>
              <rect x={8} y={row.top - 26} width={Math.max(0, layout.width - 16)} height={row.bottom - row.top + 36} rx={10} fill={theme.cardStroke} fillOpacity={0.1} stroke={theme.cardStroke} strokeOpacity={0.6} strokeDasharray="4 4" />
              <g data-tier={tier.index} {...(interactive ? {
                role: 'button', tabIndex: 0, 'aria-label': tier.toggleLabel, 'aria-expanded': !tier.collapsed, style: { cursor: 'pointer', outline: 'none' },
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
          const labelVisible = !!model && (showWeights || st.selected || st.emphasised || e.id === hoverEdge) && !st.dim;
          return (
            <g key={e.id} data-edge={e.id}>
              <path d={e.path} fill="none" stroke={st.color} strokeWidth={st.selected ? edgeWidth(model?.weight ?? 1) + 1 : edgeWidth(model?.weight ?? 1)} strokeDasharray={e.reversed && !e.inCycle ? '6 4' : undefined} strokeLinejoin="round" markerEnd={`url(#${marker(st.arrow)})`} opacity={st.opacity} />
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
          return (
            <g key={p.id} transform={`translate(${p.x},${p.y})`} data-node={p.id} opacity={dim ? 0.3 : 1}
              {...(interactive ? {
                role: 'button', tabIndex: 0, 'aria-label': mark ? `${node.aria} ${markText(mark)}` : node.aria, 'aria-pressed': selected,
                style: { cursor: 'pointer', outline: 'none' },
                onClick: () => onNodeClick?.(p.id), onDoubleClick: () => onNodeOpen?.(p.id), onKeyDown: (event: KeyboardEvent) => onNodeKey(event, p.id),
                onMouseEnter: () => onNodeHover?.(p.id), onMouseLeave: () => onNodeHover?.(undefined),
              } : {})}>
              {interactive && <title>{node.hint ?? node.title}</title>}
              <NodeCard node={node} width={p.width} height={p.height} theme={theme} selected={selected} />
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

function NodeCard({ node, width, height, theme, selected }: { node: SceneNode; width: number; height: number; theme: DiagramTheme; selected: boolean }) {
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
      {node.tag && <text x={left} y={lines.length === 2 ? 75 : 69} fontSize={11} fontWeight={700} letterSpacing={0.6} fontFamily={theme.mono} fill={tagColor}>{node.tag}</text>}
    </>
  );
}
