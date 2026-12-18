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
export function layoutPicker(base: DiagramLayout, custom: boolean) {
  const variants = new Map<string, DiagramLayout>();
  function variant(horizontal: boolean, compact: boolean) {
    if (!custom && !horizontal && !compact) return base;
    const key = String(horizontal) + '/' + compact;
    if (!variants.has(key)) variants.set(key, reflow(base, horizontal, compact));
    return variants.get(key)!;
  }
  return (size: Size, direction: Direction, density: Density) => {
    let layout = base, compact = false;
    if (!size.w || !size.h || !base.nodes.length) return { layout, compact };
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
    return { layout, compact };
  };
}
