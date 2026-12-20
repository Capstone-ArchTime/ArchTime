// Flames around a card that changes often, shared by the component map (DiagramSvg) and the C4 drawing (C4Diagram).
import { FLAME_LAYERS, flamePath, flameSeed } from '@/features/architecture/flame';
import type { HotspotLevel } from '@/features/architecture/hotspots';

/** Flames around one card, outermost layer first, each swaying at its own pace; hot cards throw embers (index.css, Q-21). */
export default function Flames({ id, level, x, y, width, height, dim, prefix }: { id: string; level: HotspotLevel; x: number; y: number; width: number; height: number; dim: boolean; prefix: string }) {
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
