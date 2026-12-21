import { reflow, type DiagramLayout, type Box } from './layout.ts';

export type Direction = 'auto' | 'vertical' | 'horizontal';
export type Density = 'auto' | 'full' | 'compact';
export type Size = { w: number; h: number };

export function fitDrawing(layout: Pick<DiagramLayout, 'width' | 'height'>, size: Size) {
  const k = Math.min(1.6, Math.max(1, size.w - 24) / layout.width, Math.max(1, size.h - 24) / layout.height);
  return { k, x: (size.w - layout.width * k) / 2, y: (size.h - layout.height * k) / 2 };
}

export function centerCard(node: Box, size: Size, k = 1) {
  return { k, x: size.w / 2 - (node.x + node.width / 2) * k, y: size.h / 2 - (node.y + node.height / 2) * k };
}

// Memoize geometry per drawing, independent of the pixel size. The original C2 has a custom layout.
// Reflowed drawings per base drawing, kept while the base is: a drawing prepared ahead is not laid out again.
const reflowed = new WeakMap<DiagramLayout, Map<string, DiagramLayout>>();
function variantOf(base: DiagramLayout, custom: boolean, horizontal: boolean, compact: boolean) {
  if (!custom && !horizontal && !compact) return base;
  let variants = reflowed.get(base);
  if (!variants) reflowed.set(base, variants = new Map());
  const key = String(horizontal) + '/' + compact;
  let made = variants.get(key);
  if (!made) variants.set(key, made = reflow(base, horizontal, compact));
  return made;
}

// The orientation a sequence of drawings (the timeline) keeps, so its next drawing can be laid out ahead.
let sequence: { horizontal: boolean; compact: boolean } | undefined;
export function keepSequence(choice: { horizontal: boolean; compact: boolean }) { sequence = choice; }
/** Lays out ahead the drawing a sequence will show next, in the orientation it keeps. */
export function prepareSequence(base: DiagramLayout, custom: boolean) {
  if (sequence) variantOf(base, custom, sequence.horizontal, sequence.compact);
}

export function layoutPicker(base: DiagramLayout, custom: boolean) {
  // Which way each drawing runs, so a caller can keep that orientation for the next drawing of a sequence.
  const across = new Map<DiagramLayout, boolean>([[base, false]]);
  function variant(horizontal: boolean, compact: boolean) {
    const made = variantOf(base, custom, horizontal, compact);
    across.set(made, horizontal);
    return made;
  }
  return (size: Size, direction: Direction, density: Density) => {
    let layout = base, compact = false;
    if (!size.w || !size.h || !base.nodes.length) return { layout, compact, horizontal: false };
    const score = (d: DiagramLayout) => fitDrawing(d, size).k;
    const auto = direction === 'auto';
    const best = (small: boolean) => {
      if (!auto) return variant(direction === 'horizontal', small);
      const first = small ? variant(false, true) : base;
      if (score(first) >= 1 || base.edges.length > 500) return first;
      const candidates = [first, variant(true, small)];
      if (custom && !small) candidates.push(variant(false, false));
      return candidates.reduce((a, b) => score(b) > score(a) * 1.04 ? b : a);
    };
    if (density !== 'compact') layout = best(false);
    if (density === 'compact' || (density === 'auto' && score(layout) < 0.76 && base.edges.length <= 500)) {
      const smaller = best(true);
      if (density === 'compact' || score(smaller) > score(layout) * 1.08) {
        layout = smaller;
        compact = true;
      }
    }
    return { layout, compact, horizontal: across.get(layout) ?? false };
  };
}
