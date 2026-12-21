/**
 * Line bridges: where two right-angled lines cross, the horizontal one hops over the vertical one in a small arc, so a
 * crossing never reads as a junction. Only true crossings hop: lines that run side by side, meet at a shared port or
 * cross near a corner are left as they are.
 */

export interface Point { x: number; y: number }
export interface RoutedLine { id: string; points: Point[] }

/** Half the width of a bridge. */
export const BRIDGE = 5;
/** The corner radius of the lines (as `orthogonalPath` draws them): no bridge closer than this to a bend. */
const CORNER = 6;
const EPS = 0.5;

const round = (n: number) => Math.round(n * 10) / 10;
const horizontal = (a: Point, b: Point) => Math.abs(a.y - b.y) < EPS && Math.abs(a.x - b.x) >= EPS;
const vertical = (a: Point, b: Point) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) >= EPS;

/** Where each line's horizontal runs cross another line's vertical runs: line id → run index → x of each crossing. */
export function crossings(lines: RoutedLine[]): Map<string, Map<number, number[]>> {
  const verticals = lines.flatMap(l => l.points.slice(1).flatMap((b, i) => {
    const a = l.points[i];
    return vertical(a, b) ? [{ id: l.id, x: a.x, y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) }] : [];
  }));
  const out = new Map<string, Map<number, number[]>>();
  for (const line of lines) {
    line.points.slice(1).forEach((b, i) => {
      const a = line.points[i];
      if (!horizontal(a, b)) return;
      const y = a.y, x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
      // Room for the arc and the rounded corners at both ends of the run.
      const margin = BRIDGE + CORNER + 1;
      const xs = verticals
        .filter(v => v.id !== line.id && v.x > x0 + margin && v.x < x1 - margin && y > v.y0 + CORNER && y < v.y1 - CORNER)
        .map(v => v.x);
      if (xs.length) {
        const runs = out.get(line.id) ?? new Map<number, number[]>();
        runs.set(i, [...new Set(xs.map(round))].sort((p, q) => p - q));
        out.set(line.id, runs);
      }
    });
  }
  return out;
}

/** Crossings closer than a bridge's width share one wider bridge: [from, to] spans along the run. */
function spans(xs: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const x of xs) {
    const last = out[out.length - 1];
    if (last && x - BRIDGE <= last[1] + 2) last[1] = x + BRIDGE;
    else out.push([x - BRIDGE, x + BRIDGE]);
  }
  return out;
}

/** The SVG path of a right-angled line with rounded corners and a bridge over each crossing in `hops` (run index → x). */
export function bridgedPath(pts: Point[], hops?: Map<number, number[]>): string {
  let d = `M${round(pts[0].x)},${round(pts[0].y)}`;
  const run = (i: number, a: Point, b: Point) => {
    const xs = hops?.get(i);
    if (!xs?.length) return;
    const dir = b.x >= a.x ? 1 : -1;
    const list = spans(xs);
    for (const [from, to] of dir > 0 ? list : [...list].reverse()) {
      const [start, end] = dir > 0 ? [from, to] : [to, from];
      // Over the top: clockwise going right, anticlockwise going left (SVG's y grows downwards).
      // Radii are space-separated: only "x,y" pairs are points, so a later move of the drawing leaves them alone.
      d += `L${round(start)},${round(a.y)}A${round((to - from) / 2)} ${BRIDGE} 0 0 ${dir > 0 ? 1 : 0} ${round(end)},${round(a.y)}`;
    }
  };
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    run(i - 1, a, p);
    const l1 = Math.hypot(p.x - a.x, p.y - a.y), l2 = Math.hypot(b.x - p.x, b.y - p.y);
    const turn = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
    if (l1 < 0.01 || l2 < 0.01 || Math.abs(turn) < 0.01) { d += `L${round(p.x)},${round(p.y)}`; continue; }
    const r = Math.min(CORNER, l1 / 2, l2 / 2);
    d += `L${round(p.x - ((p.x - a.x) / l1) * r)},${round(p.y - ((p.y - a.y) / l1) * r)}`
      + `Q${round(p.x)},${round(p.y)} ${round(p.x + ((b.x - p.x) / l2) * r)},${round(p.y + ((b.y - p.y) / l2) * r)}`;
  }
  const z = pts[pts.length - 1];
  if (pts.length > 1) run(pts.length - 2, pts[pts.length - 2], z);
  return `${d}L${round(z.x)},${round(z.y)}`;
}

/** Every line's path, with bridges where it crosses another. */
export function bridgedPaths(lines: RoutedLine[]): Map<string, string> {
  const hops = crossings(lines);
  return new Map(lines.map(l => [l.id, bridgedPath(l.points, hops.get(l.id))]));
}
