import type { HotspotLevel } from './hotspots.ts';

/**
 * Flames drawn around a component card on the map when hotspots are on (heat.ts): tall tongues along the top, short
 * ones hooked upward on both sides, a flat base under the card. Pure geometry, so the shape is testable and the same on
 * every render: the heights of the tongues come from the component id, not from chance.
 */

export interface FlameLayer {
  /** How far the top tongues rise above the card, at most. */
  rise: number;
  /** Distance of the flame's base outline from the card. */
  margin: number;
  /** How far the side tongues reach out, at most. */
  reach: number;
  /** Colours from the tips (top) to the base. */
  tip: string;
  base: string;
  opacity: number;
  /** Seconds of one sway. */
  beat: number;
}

/** Outermost layer first; the card is drawn over them, so only the part outside it shows. Stable components have none. */
export const FLAME_LAYERS: Record<HotspotLevel, FlameLayer[]> = {
  // At most 26 above the card (rise + margin), inside the 28 the layout leaves above the first row.
  hot: [
    { rise: 19, margin: 7, reach: 10, tip: '#dc2626', base: '#ea580c', opacity: 0.95, beat: 1.7 },
    { rise: 13, margin: 4.5, reach: 6, tip: '#f97316', base: '#fb923c', opacity: 0.95, beat: 1.25 },
    { rise: 7, margin: 2.5, reach: 3, tip: '#facc15', base: '#fde68a', opacity: 0.95, beat: 0.9 },
  ],
  // Lower and a single colour, so it never reads as hot.
  active: [
    { rise: 8, margin: 3.5, reach: 3.5, tip: '#d97706', base: '#f59e0b', opacity: 0.75, beat: 1.9 },
  ],
  stable: [],
};

/** A number in [0, 1) that depends only on the seed and the position. */
function wobble(seed: number, i: number): number {
  const x = Math.sin(seed * 0.618 + i * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** A whole number from a component id, so each card has its own flames and keeps them. */
export function flameSeed(id: string): number {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 100_003;
  return h;
}

const r = (n: number) => Math.round(n * 10) / 10;

/** The closed outline of one flame layer around a `width` × `height` card whose top-left corner is the origin. */
export function flamePath(width: number, height: number, layer: Pick<FlameLayer, 'rise' | 'margin' | 'reach'>, seed = 0): string {
  const { rise, margin, reach } = layer;
  const L = -margin, R = width + margin, T = -margin, B = height + margin * 0.5;
  const parts = [`M${r(L)},${r(B)}`];

  // Left side, going up: tongues hooked up and out.
  const sides = Math.max(1, Math.round((B - T) / 28));
  const seg = (B - T) / sides;
  for (let i = 0; i < sides; i++) {
    const lo = B - i * seg, hi = lo - seg, tip = reach * (0.5 + 0.5 * wobble(seed, 100 + i));
    parts.push(`Q${r(L - tip * 0.9)},${r(lo - seg * 0.2)} ${r(L - tip)},${r(hi - seg * 0.35)}`, `Q${r(L - tip * 0.2)},${r(hi + seg * 0.1)} ${r(L)},${r(hi)}`);
  }

  // Top, left to right: the tall tongues, of uneven heights.
  const tongues = Math.max(3, Math.round((R - L) / 26));
  const span = (R - L) / tongues;
  for (let i = 0; i < tongues; i++) {
    const x0 = L + i * span, x1 = x0 + span, h = rise * (0.45 + 0.55 * wobble(seed, i));
    const tipX = x0 + span * (0.4 + 0.3 * wobble(seed, 50 + i));
    parts.push(`Q${r(x0 + span * 0.05)},${r(T - h * 0.55)} ${r(tipX)},${r(T - h)}`, `Q${r(x1 - span * 0.1)},${r(T - h * 0.35)} ${r(x1)},${r(T)}`);
  }

  // Right side, going down: the left side mirrored.
  for (let i = sides - 1; i >= 0; i--) {
    const lo = B - i * seg, hi = lo - seg, tip = reach * (0.5 + 0.5 * wobble(seed, 200 + i));
    parts.push(`Q${r(R + tip * 0.2)},${r(hi + seg * 0.1)} ${r(R + tip)},${r(hi - seg * 0.35)}`, `Q${r(R + tip * 0.9)},${r(lo - seg * 0.2)} ${r(R)},${r(lo)}`);
  }

  // The base, with rounded corners.
  parts.push(`Q${r(R)},${r(B + margin)} ${r(R - margin)},${r(B + margin)}`, `L${r(L + margin)},${r(B + margin)}`, `Q${r(L)},${r(B + margin)} ${r(L)},${r(B)}`, 'Z');
  return parts.join(' ');
}
