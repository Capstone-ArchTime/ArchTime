import type { SceneRole } from '@/features/c4/story';

/**
 * The picture of a journey scene, drawn in a 64×52 box centred on (0, 0), in one line style: a soft tint of the role's
 * colour, an outline in that colour, and the page's panel colour for what sits in front. A picture says what kind of
 * place a step is (a page, a request arriving, a use case, a store); the step's own name is written under it.
 */
export default function JourneyArt({ role, tint, panel, variant }: { role: SceneRole; tint: string; panel: string; variant?: 'open' | 'action' | 'navigation' }) {
  const line = { stroke: tint, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  const soft = { fill: tint, fillOpacity: 0.14, stroke: tint, strokeWidth: 2, strokeLinejoin: 'round' as const };
  const solid = { fill: tint, fillOpacity: 0.55 };
  switch (role) {
    case 'screen': return <g aria-hidden>
      <rect x={-30} y={-22} width={60} height={44} rx={7} {...soft} />
      <path d="M-30 -12 H30" {...line} />
      {[-24, -19, -14].map(x => <circle key={x} cx={x} cy={-17} r={1.7} fill={tint} />)}
      <rect x={-23} y={-6} width={22} height={5} rx={2.5} {...solid} />
      <rect x={-23} y={3} width={30} height={3} rx={1.5} fill={tint} fillOpacity={0.35} />
      <rect x={-23} y={10} width={24} height={3} rx={1.5} fill={tint} fillOpacity={0.35} />
      <rect x={9} y={-6} width={15} height={19} rx={3} fill={panel} stroke={tint} strokeWidth={1.5} />
    </g>;
    case 'trigger':
      if (variant === 'action') return <g aria-hidden>
        <rect x={-26} y={-14} width={40} height={18} rx={9} {...soft} />
        <rect x={-18} y={-7} width={22} height={4} rx={2} {...solid} />
        <path d="M4 -2 L4 20 L9.5 14.5 L13.5 23 L17.5 21 L13.5 12.8 L21 12.6 Z" fill={panel} stroke={tint} strokeWidth={2} strokeLinejoin="round" />
      </g>;
      if (variant === 'navigation') return <g aria-hidden>
        <rect x={-28} y={-18} width={32} height={36} rx={5} {...soft} />
        <path d="M-2 0 H26 M18 -8 L26 0 L18 8" {...line} strokeWidth={2.5} />
      </g>;
      // The page appearing: a page with ripples, the moment its effect runs.
      return <g aria-hidden>
        <rect x={-16} y={-20} width={32} height={40} rx={5} {...soft} />
        <rect x={-10} y={-12} width={14} height={4} rx={2} {...solid} />
        <rect x={-10} y={-3} width={20} height={3} rx={1.5} fill={tint} fillOpacity={0.35} />
        <path d="M22 -12 A16 16 0 0 1 22 12 M28 -18 A24 24 0 0 1 28 18" {...line} strokeOpacity={0.6} />
        <path d="M-22 -12 A16 16 0 0 0 -22 12" {...line} strokeOpacity={0.6} />
      </g>;
    case 'client': return <g aria-hidden>
      <rect x={-27} y={-20} width={54} height={40} rx={7} {...soft} />
      <path d="M-9 -8 L-17 0 L-9 8 M9 -8 L17 0 L9 8 M4 -11 L-4 11" {...line} strokeWidth={2.6} />
    </g>;
    case 'request': return <g aria-hidden>
      {/* A doorway on the server's side, the request arriving through it. */}
      <path d="M-6 22 V-4 A16 16 0 0 1 26 -4 V22 Z" {...soft} />
      <path d="M-6 22 H26" {...line} />
      <rect x={-30} y={-1} width={22} height={14} rx={3} fill={panel} stroke={tint} strokeWidth={2} />
      <path d="M-30 1 L-19 8 L-8 1" {...line} strokeWidth={1.6} />
      <path d="M-4 6 H10 M5 1 L10 6 L5 11" {...line} strokeWidth={2.2} />
    </g>;
    case 'handler': return <g aria-hidden>
      {/* A reception tray: where the request is taken in. */}
      <path d="M0 -25 V-6 M-6 -12 L0 -6 L6 -12" {...line} strokeWidth={2.4} />
      <path d="M-26 2 L-18 -6 H18 L26 2 V20 H-26 Z" {...soft} />
      <path d="M-26 2 H-11 L-7 8 H7 L11 2 H26" {...line} />
    </g>;
    case 'use-case': return <g aria-hidden>
      {/* A checklist: the steps of one use of the system, in order. */}
      <rect x={-19} y={-21} width={38} height={44} rx={5} {...soft} />
      <rect x={-8} y={-25} width={16} height={7} rx={2.5} fill={panel} stroke={tint} strokeWidth={2} />
      {[-9, 1, 11].map(y => <g key={y}>
        <path d={`M-12 ${y} l3 3 l5 -6`} {...line} strokeWidth={1.8} />
        <rect x={0} y={y - 1} width={12} height={3} rx={1.5} fill={tint} fillOpacity={0.45} />
      </g>)}
    </g>;
    case 'service': return <g aria-hidden>
      {/* Gears: the logic that does the work. */}
      <path d={gear(-7, 2, 13, 8)} {...soft} />
      <circle cx={-7} cy={2} r={4.5} fill={panel} stroke={tint} strokeWidth={2} />
      <path d={gear(15, -10, 8.5, 6)} {...soft} />
      <circle cx={15} cy={-10} r={3} fill={panel} stroke={tint} strokeWidth={1.8} />
    </g>;
    case 'callback': return <g aria-hidden>
      {/* A function handed over and called back. */}
      <path d="M12 -14 A16 16 0 1 0 17 6" {...line} strokeWidth={2.4} />
      <path d="M18 -18 L12 -14 L18 -9" {...line} strokeWidth={2.4} />
      <text x={-1} y={6} textAnchor="middle" fontSize={17} fontStyle="italic" fontWeight={700} fill={tint} fontFamily="Georgia, serif">ƒ</text>
    </g>;
    case 'code': return <g aria-hidden>
      <rect x={-24} y={-18} width={48} height={36} rx={7} {...soft} />
      <text x={0} y={6} textAnchor="middle" fontSize={16} fontStyle="italic" fontWeight={700} fill={tint} fontFamily="Georgia, serif">ƒ(x)</text>
    </g>;
    case 'data': return <g aria-hidden>
      {/* A store: the cylinder every reader knows. */}
      <path d="M-22 -14 V14 A22 7 0 0 0 22 14 V-14" {...soft} />
      <ellipse cx={0} cy={-14} rx={22} ry={7} fill={panel} stroke={tint} strokeWidth={2} />
      <path d="M-22 0 A22 7 0 0 0 22 0" {...line} strokeOpacity={0.7} />
    </g>;
    case 'external': return <g aria-hidden>
      <path d="M-18 14 H16 A10 10 0 0 0 15 -6 A13 13 0 0 0 -9 -10 A10 10 0 0 0 -18 14 Z" {...soft} />
      <path d="M-4 4 H12 M7 -1 L12 4 L7 9" {...line} />
    </g>;
    case 'async': return <g aria-hidden>
      <circle cx={0} cy={0} r={19} {...soft} />
      <path d="M0 -10 V0 L8 5" {...line} strokeWidth={2.4} />
    </g>;
    case 'unresolved': return <g aria-hidden>
      <circle cx={0} cy={0} r={19} fill={tint} fillOpacity={0.08} stroke={tint} strokeWidth={2} strokeDasharray="4 4" />
      <text x={0} y={7} textAnchor="middle" fontSize={20} fontWeight={700} fill={tint}>?</text>
    </g>;
  }
}

/** A gear's outline: `teeth` square teeth around a circle of radius r. */
function gear(cx: number, cy: number, r: number, teeth: number): string {
  const out = r + 3.5, pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2, w = Math.PI / teeth / 1.6;
    for (const [rad, ang] of [[r, a - w * 1.25], [out, a - w * 0.7], [out, a + w * 0.7], [r, a + w * 1.25]] as const)
      pts.push(`${(cx + rad * Math.cos(ang)).toFixed(2)} ${(cy + rad * Math.sin(ang)).toFixed(2)}`);
  }
  return `M${pts.join(' L')} Z`;
}
