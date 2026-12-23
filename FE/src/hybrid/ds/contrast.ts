// How well one colour reads on another (WCAG 2.2), and every pair of the Hybrid look that has to. The same list is
// checked by tests/hybrid-design.test.mjs and shown on the design page, so neither can drift from the other.
import { EXTRA, HYBRID } from './theme.ts';

type Rgb = [number, number, number, number];
/** #rgb, #rrggbb, or rgb(r g b / a). */
export function parse(c: string): Rgb {
  if (c.startsWith('#')) { const h = c.length === 4 ? [...c.slice(1)].map(x => x + x).join('') : c.slice(1); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(1) as Rgb; }
  const n = (c.match(/[\d.]+/g) ?? []).map(Number);
  if (n.length < 3) throw new Error(`Not a colour: ${c}`);
  return [n[0], n[1], n[2], n[3] ?? 1];
}
const over = (top: Rgb, under: Rgb): Rgb => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as Rgb;
const light = (c: Rgb) => { const [r, g, b] = c.slice(0, 3).map(v => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** The ratio of `ink` on a stack of surfaces, the topmost first; the last one is solid. */
export function contrast(ink: string, ...surfaces: string[]): number {
  const under = surfaces.map(parse).reduceRight((below, s) => over(s, below));
  const a = light(over(parse(ink), under)), b = light(under);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export interface PairCheck { what: string; ink: string; on: string[]; least: number; ratio: number }
/** Text must reach 4.5:1 (what is read at length, 7:1); a mark or the edge of a control, 3:1. */
export function pairsOf(tone: 'dark' | 'light'): PairCheck[] {
  const t = HYBRID[tone].tokens, x = EXTRA[tone], out: PairCheck[] = [];
  const add = (what: string, ink: string, least: number, ...on: string[]) => out.push({ what, ink, on, least, ratio: contrast(ink, ...on) });
  const floors: [string, string][] = [['floor', t['floor-color']], ['sidebar', t.sidebar], ['panel', t.panel], ['panel-2', t['panel-2']], ['well', x.well]];
  for (const [name, bg] of floors) {
    add(`text / ${name}`, t.text, 7, bg); add(`muted / ${name}`, t.muted, 7, bg);
    for (const k of ['link', 'success', 'danger', 'warn'] as const) add(`${k} / ${name}`, t[k], 4.5, bg);
    add(`faint / ${name}`, x.faint, 4.5, bg);
    add(`link-hover / ${name}`, t['link-hover'], 4.5, bg);
  }
  add('on-fill / fill', t['on-fill'], 4.5, t.fill); add('on-fill / fill-hover', t['on-fill'], 4.5, t['fill-hover']);
  for (const [name, bg] of [['panel', t.panel], ['panel-2', t['panel-2']]] as const) {
    add(`link / accent-soft / ${name}`, t.link, 4.5, x['accent-soft'], bg); add(`success / success-soft / ${name}`, t.success, 4.5, x['success-soft'], bg);
    add(`danger / danger-soft / ${name}`, t.danger, 4.5, x['danger-soft'], bg); add(`warn / warn-soft / ${name}`, t.warn, 4.5, x['warn-soft'], bg);
    add(`muted / success-soft / ${name}`, t.muted, 4.5, x['success-soft'], bg); add(`muted / danger-soft / ${name}`, t.muted, 4.5, x['danger-soft'], bg);
  }
  // The mark in the corner of a changed part is drawn in the floor's colour on the change's own.
  for (const k of ['success', 'danger', 'warn'] as const) add(`floor / ${k} (mark)`, t['floor-color'], 4.5, t[k]);
  for (const [name, bg] of [['floor', t['floor-color']], ['panel', t.panel]] as const) {
    add(`focus ring (link) / ${name}`, t.link, 3, bg); add(`accent / ${name}`, t.accent, 3, bg); add(`edge / ${name}`, x.edge, 3, bg);
    add(`bar / ${name}`, x.bar, 3, bg); add(`line-strong / ${name}`, t['line-strong'], 3, bg); add(`front / ${name}`, x.front, 3, bg); add(`external / ${name}`, x.external, 3, bg);
  }
  return out;
}
