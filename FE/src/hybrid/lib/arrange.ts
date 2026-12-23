// Where the cards and connectors of a Hybrid drawing go: columns of cards read from left (what starts a call) to right
// (what is used), and orthogonal connectors that run only between cards. Pure and deterministic. A connector never
// crosses a card: past a column in its way it takes the gap between two of that column's cards.

export interface Item { id: string; w: number; h: number; col: number }
export interface Link { id: string; source: string; target: string }
export interface Placed { id: string; x: number; y: number; w: number; h: number; col: number }
export interface Point { x: number; y: number }
export interface Route { id: string; source: string; target: string; points: Point[]; path: string; label: Point & { room: number } }
export interface Arrangement { width: number; height: number; cards: Placed[]; routes: Route[] }

export interface Options { /** Where a column (by its number) began before: it begins there again, and grows downward. */ tops?: ReadonlyMap<number, number>; colGap?: number; rowGap?: number; padding?: number; lane?: number; /** 'top': a column grows downward and nothing in it moves. */ align?: 'middle' | 'top'; /** Keep the room at the right edge whether or not a line needs it now, so the width does not change when one does. */ edge?: boolean }

/** A polyline with rounded bends. */
export function rounded(points: readonly Point[], radius = 10): string {
  const p = points.filter((q, i) => !i || q.x !== points[i - 1].x || q.y !== points[i - 1].y);
  if (p.length < 2) return '';
  let d = `M${p[0].x} ${p[0].y}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i - 1], b = p[i], c = p[i + 1];
    const r = Math.min(radius, (Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) / 2, (Math.abs(c.x - b.x) + Math.abs(c.y - b.y)) / 2);
    const u = { x: Math.sign(a.x - b.x), y: Math.sign(a.y - b.y) }, v = { x: Math.sign(c.x - b.x), y: Math.sign(c.y - b.y) };
    d += ` L${b.x + u.x * r} ${b.y + u.y * r} Q${b.x} ${b.y} ${b.x + v.x * r} ${b.y + v.y * r}`;
  }
  const z = p[p.length - 1];
  return `${d} L${z.x} ${z.y}`;
}

const straighten = (pts: Point[]) => pts.filter((q, i) => {
  if (i && q.x === pts[i - 1].x && q.y === pts[i - 1].y) return false;
  const a = pts[i - 1], b = pts[i + 1];
  return !(a && b && ((a.x === q.x && q.x === b.x) || (a.y === q.y && q.y === b.y)));
});

/** `items` in the order they stack within a column. */
export function arrange(items: readonly Item[], links: readonly Link[], options: Options = {}): Arrangement {
  const { colGap = 88, rowGap = 26, padding = 24, lane = 9, align = 'middle' } = options;
  const cols = [...new Set(items.map(i => i.col))].sort((a, b) => a - b).map(c => items.filter(i => i.col === c));
  const heights = cols.map(c => c.reduce((n, i) => n + i.h, 0) + rowGap * Math.max(0, c.length - 1));
  const first = padding + rowGap, was = cols.map(c => options.tops?.get(c[0].col)), tall = Math.max(0, ...heights.map((h, k) => h + (was[k] === undefined ? 0 : was[k]! - first)));
  const cards: Placed[] = [];
  const spans: { left: number; right: number; cards: Placed[] }[] = [];
  let x = padding;
  cols.forEach((c, k) => {
    const w = Math.max(...c.map(i => i.w));
    let y = was[k] ?? first + (align === 'top' ? 0 : (tall - heights[k]) / 2);
    const placed = c.map(i => { const p = { id: i.id, x: x + (w - i.w) / 2, y, w: i.w, h: i.h, col: k }; y += i.h + rowGap; return p; });
    cards.push(...placed);
    spans.push({ left: x, right: x + w, cards: placed });
    x += w + colGap;
  });
  // A column of one card stands level with the card beside it that it is linked to, so the line between them is straight.
  spans.forEach((s, k) => {
    const only = s.cards.length === 1 ? s.cards[0] : undefined, beside = spans[k + 1];
    if (!only || !beside || was[k] !== undefined) return;
    const to = links.filter(l => l.source === only.id && beside.cards.some(c => c.id === l.target));
    const target = to.length === 1 ? beside.cards.find(c => c.id === to[0].target) : undefined;
    if (target) only.y = target.y + (target.h - only.h) / 2;
  });
  // Lines between cards of the last column that are not neighbours go round it: they get room there.
  const seat = new Map(spans.flatMap(s => s.cards.map((c, i) => [c.id, { col: c.col, i }] as const)));
  const round = options.edge ? spans[spans.length - 1]?.cards.length > 2 : links.some(l => { const s = seat.get(l.source), t = seat.get(l.target); return !!s && !!t && s.col === spans.length - 1 && t.col === s.col && Math.abs(s.i - t.i) > 1; });
  const width = x - colGap + padding + (round ? 36 : 0), height = tall + 2 * padding + 2 * rowGap;
  const at = new Map(cards.map(c => [c.id, c]));
  const real = links.filter(l => l.source !== l.target && at.has(l.source) && at.has(l.target));
  const mid = (c: Placed) => c.y + c.h / 2;

  // Connectors of one card leave from one point; those that arrive are spread along the side they come in by.
  const arrivals = new Map<string, Link[]>();
  const sideOf = (l: Link) => { const s = at.get(l.source)!, t = at.get(l.target)!; return t.col > s.col ? 'left' : t.col < s.col ? 'right' : 'same'; };
  for (const l of real) { const k = `${l.target}|${sideOf(l)}`; arrivals.set(k, [...(arrivals.get(k) ?? []), l]); }
  for (const list of arrivals.values()) list.sort((a, b) => mid(at.get(a.source)!) - mid(at.get(b.source)!) || a.id.localeCompare(b.id));
  const arriveY = (l: Link) => {
    const t = at.get(l.target)!, list = arrivals.get(`${l.target}|${sideOf(l)}`)!;
    const step = Math.min(14, (t.h - 24) / Math.max(1, list.length));
    return mid(t) + (list.indexOf(l) - (list.length - 1) / 2) * step;
  };
  // A lane of its own per source in every gap between columns, so two cards' connectors never run on one line.
  const lanes = new Map<number, string[]>();
  const channel = (k: number, source: string) => {
    const list = lanes.get(k) ?? [];
    if (!list.includes(source)) { list.push(source); lanes.set(k, list); }
    const i = list.indexOf(source);
    const left = k < 0 ? 0 : spans[k].right, right = k + 1 < spans.length ? spans[k + 1].left : width;
    const centre = (left + right) / 2, half = Math.max(0, (right - left) / 2 - (k + 1 < spans.length ? 16 : 8));
    const off = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * lane;
    return centre + Math.max(-half, Math.min(half, off));
  };
  const crossing = new Map<string, number>();
  /** The height at which a connector passes a column: the gap between its cards nearest to where it is heading. */
  const passAt = (k: number, want: number, source: string) => {
    const list = spans[k].cards;
    const gaps = [list[0].y - rowGap / 2, ...list.slice(1).map((c, i) => (list[i].y + list[i].h + c.y) / 2), list[list.length - 1].y + list[list.length - 1].h + rowGap / 2];
    const g = gaps.reduce((best, y) => (Math.abs(y - want) < Math.abs(best - want) ? y : best), gaps[0]);
    const key = `${k}|${g}`, mine = `${key}|${source}`;
    if (!crossing.has(mine)) { const n = crossing.get(key) ?? 0; crossing.set(mine, n); crossing.set(key, n + 1); }
    const n = crossing.get(mine)!;
    return g + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * Math.min(5, rowGap / 6);
  };

  // Short connectors first, so they get the straight lanes.
  const order = [...real].sort((a, b) => Math.abs(at.get(a.target)!.col - at.get(a.source)!.col) - Math.abs(at.get(b.target)!.col - at.get(b.source)!.col) || a.id.localeCompare(b.id));
  const routes = new Map<string, Route>();
  for (const l of order) {
    const s = at.get(l.source)!, t = at.get(l.target)!;
    let pts: Point[];
    if (s.col === t.col) {
      const stack = spans[s.col].cards, i = stack.indexOf(s), j = stack.indexOf(t);
      if (Math.abs(i - j) === 1) {
        // Apart by a few points when both ways are drawn.
        const both = real.some(o => o.source === l.target && o.target === l.source), dx = both ? (l.source < l.target ? -8 : 8) : 0;
        pts = i < j ? [{ x: s.x + s.w / 2 + dx, y: s.y + s.h }, { x: s.x + s.w / 2 + dx, y: t.y }] : [{ x: s.x + s.w / 2 + dx, y: s.y }, { x: s.x + s.w / 2 + dx, y: t.y + t.h }];
      } else { const c = channel(s.col, l.source); pts = [{ x: s.x + s.w, y: mid(s) }, { x: c, y: mid(s) }, { x: c, y: arriveY(l) }, { x: t.x + t.w, y: arriveY(l) }]; }
    } else {
      const dir = t.col > s.col ? 1 : -1, end = arriveY(l);
      pts = [{ x: dir > 0 ? s.x + s.w : s.x, y: mid(s) }];
      let y = mid(s);
      for (let k = s.col; k !== t.col; k += dir) {
        const c = channel(dir > 0 ? k : k - 1, l.source), next = k + dir;
        const to = next === t.col ? end : passAt(next, end, l.source);
        // A straight run where the card faces its target; a small step otherwise reads as a mistake.
        pts.push({ x: c, y }, { x: c, y: to });
        y = to;
      }
      pts.push({ x: dir > 0 ? t.x : t.x + t.w, y: end });
    }
    pts = straighten(pts);
    // The label sits on the longest level run.
    let label = { x: 0, y: 0, room: 0 };
    for (let i = 1; i < pts.length; i++) if (pts[i].y === pts[i - 1].y && Math.abs(pts[i].x - pts[i - 1].x) > label.room) label = { x: (pts[i].x + pts[i - 1].x) / 2, y: pts[i].y, room: Math.abs(pts[i].x - pts[i - 1].x) };
    routes.set(l.id, { id: l.id, source: l.source, target: l.target, points: pts, path: rounded(pts), label });
  }
  return { width, height, cards, routes: real.map(l => routes.get(l.id)!) };
}

// ---- which column ----

/**
 * Where the words of a line go when no level stretch of it has room for them: at the middle of its longest stretch. On a
 * short level one they stand above the line, beside the pictures of the two cards and not over their names.
 */
export function besideLine(points: readonly Point[]): Point {
  let best: Point = { x: points[0]?.x ?? 0, y: points[0]?.y ?? 0 }, longest = -1;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], level = a.y === b.y, long = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
    if (long > longest) { longest = long; best = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - (level ? 26 : 0) }; }
  }
  return best;
}

export type Role = 'person' | 'web-app' | 'api' | 'worker' | 'app' | 'datastore' | 'external';
/**
 * C2: people and web applications, then the applications they call, then the data, then the systems outside (in two
 * columns when there are many). A single data store of a single application sits under it, where the eye looks for it.
 */
export function containerColumns(elements: readonly { id: string; kind: string }[], perColumn = 3): Map<string, number> {
  const of = (...kinds: string[]) => elements.filter(e => kinds.includes(e.kind));
  const front = of('person', 'web-app'), apps = of('api', 'worker', 'app'), stores = of('datastore'), outside = of('external');
  const out = new Map<string, number>();
  let col = 0;
  for (const kind of [front, apps]) if (kind.length) { for (const e of kind) out.set(e.id, col); col++; }
  if (stores.length) {
    if (apps.length === 1 && stores.length <= 1) out.set(stores[0].id, col - 1);
    else { for (const e of stores) out.set(e.id, col); col++; }
  }
  const n = Math.max(1, Math.ceil(outside.length / perColumn)), each = Math.ceil(outside.length / n);
  outside.forEach((e, i) => out.set(e.id, col + Math.floor(i / each)));
  return out;
}

/**
 * The same in half the width (one side of a comparison): two columns, the system's own parts in the upper rows and what
 * lies outside under them.
 */
export function narrowColumns(elements: readonly { id: string; kind: string }[]): Map<string, number> {
  const out = new Map<string, number>(), filled = [0, 0];
  const put = (id: string, col: number) => { out.set(id, col); filled[col]++; };
  for (const e of elements) if (e.kind === 'person' || e.kind === 'web-app' || e.kind === 'worker') put(e.id, 0); else if (e.kind !== 'external') put(e.id, 1);
  for (const e of elements) if (e.kind === 'external') put(e.id, filled[0] < filled[1] ? 0 : 1);
  return out;
}

/**
 * Columns that lay a way out from left to right along the top, one part of it to a column, with the rest of the parts
 * under them. Too long a way to read so (`most`) gets no columns of its own.
 */
export function wayColumns(ids: readonly string[], way: readonly string[], rows: number, most = 5): { order: string[]; cols: Map<string, number> } | undefined {
  const lead = [...new Set(way)].filter(id => ids.includes(id));
  if (lead.length < 2 || lead.length > most) return undefined;
  const cols = new Map(lead.map((id, i) => [id, i])), n = Math.max(lead.length, Math.ceil(ids.length / Math.max(1, rows))), held: number[] = Array.from({ length: n }, (_, i) => Number(i < lead.length));
  const rest = ids.filter(id => !cols.has(id));
  for (const id of rest) { const c = held.indexOf(Math.min(...held)); cols.set(id, c); held[c]++; }
  return { order: [...lead, ...rest], cols };
}

/** Components: who uses more on the left, who is used more on the right, in columns of at most `rows`. */
export function componentColumns(ids: readonly string[], links: readonly (Link & { weight: number })[], rows = 3): Map<string, number> {
  const known = new Set(ids), net = new Map(ids.map(id => [id, 0]));
  for (const l of links) if (known.has(l.source) && known.has(l.target)) { net.set(l.source, net.get(l.source)! - l.weight); net.set(l.target, net.get(l.target)! + l.weight); }
  const sorted = [...ids].sort((a, b) => net.get(a)! - net.get(b)! || (a < b ? -1 : 1));
  const cols = Math.max(1, Math.ceil(sorted.length / rows)), out = new Map<string, number>();
  sorted.forEach((id, i) => out.set(id, Math.floor(i * cols / sorted.length)));
  return out;
}

export type Seats = Map<string, { col: number; row: number }>;
/**
 * The columns of a drawing that follows another one: a card already seated keeps its place, a new one goes under the
 * column it belongs to (or the shortest, when that one is full). Without it a single new part would shuffle the rest.
 */
export function seated(ids: readonly string[], cols: ReadonlyMap<string, number>, before: Seats | undefined, rows: number): Seats {
  const out: Seats = new Map(), filled = new Map<number, number>();
  const put = (id: string, col: number) => { const row = filled.get(col) ?? 0; out.set(id, { col, row }); filled.set(col, row + 1); };
  const old = ids.filter(id => before?.has(id)).sort((a, b) => before!.get(a)!.col - before!.get(b)!.col || before!.get(a)!.row - before!.get(b)!.row);
  for (const id of old) put(id, before!.get(id)!.col);
  for (const id of ids) {
    if (out.has(id)) continue;
    const want = cols.get(id) ?? 0;
    if ((filled.get(want) ?? 0) <= rows || !before) { put(id, want); continue; }
    const open = [...filled].sort((a, b) => a[1] - b[1] || Math.abs(a[0] - want) - Math.abs(b[0] - want))[0];
    put(id, open[1] < rows ? open[0] : Math.max(...filled.keys()) + 1);
  }
  return out;
}

/**
 * The connectors worth drawing first when there are too many to follow: the heaviest, and at least one per card. `wanted`
 * names the ones someone is looking at: they are drawn whatever their weight, on top of the limit, so choosing one never
 * takes another away.
 */
export function heaviest<L extends Link & { weight: number }>(links: readonly L[], limit: number, wanted?: ReadonlySet<string>): L[] {
  if (wanted?.size) {
    const kept = new Set(heaviest(links, limit));
    return links.filter(l => kept.has(l) || wanted.has(l.id));
  }
  if (links.length <= limit) return [...links];
  const sorted = [...links].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id));
  const keep = new Set<L>(), seen = new Set<string>();
  for (const l of sorted) if (!seen.has(l.source) || !seen.has(l.target)) { keep.add(l); seen.add(l.source); seen.add(l.target); }
  for (const l of sorted) { if (keep.size >= limit) break; keep.add(l); }
  return links.filter(l => keep.has(l));
}
