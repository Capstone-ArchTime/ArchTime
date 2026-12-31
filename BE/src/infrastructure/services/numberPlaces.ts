// The numbers of a text and where each one stands: its value, unit, interval, row and column. Pure.

export interface Claim { raw: string; values: number[]; percent: boolean; start: number; end: number }
export interface Place { values: number[]; percent: boolean; negative?: boolean; range?: string; row?: Row; column?: string }
export interface Row { table: string; label: string; text: string; cells: { column: string; text: string }[] }

const NUMBER = /(?<![\p{L}\p{N}_/.,-])(?:(?<=[\s(=]))?[-−]?\d+(?:[.,]\d+)*(?![\p{L}\p{N}_]|[-/]\p{L}|[-/.,]\d)/gu;
const PERCENT = /^\s*(?:%|phần\s+trăm|percent\b|per\s+cent\b)/iu;
export const nfc = (s: string) => s.normalize("NFC");

/** "90,9", "90.9", "1,743" and "1.743": the comma is a decimal sign in one language and groups thousands in another. */
export function valuesOf(raw: string): number[] {
  const s = raw.replace("−", "-"), out = new Set<number>();
  if (/^-?\d{1,3}(?:[.,]\d{3})+$/.test(s)) out.add(Number(s.replace(/[.,]/g, "")));
  const parts = s.split(/[.,]/);
  if (parts.length <= 2) out.add(Number(parts.join(".")));
  else out.add(Number(parts.slice(0, -1).join("") + "." + parts.at(-1)));
  return [...out].filter(Number.isFinite);
}
export const same = (a: number[], b: number[]) => a.some(x => b.some(y => Math.abs(x) === Math.abs(y)));

/** The numbers of an answer; the marker of a list item is none. */
export function numbersIn(answer: string): Claim[] {
  const text = nfc(answer);
  return [...text.matchAll(NUMBER)].flatMap((m): Claim[] => {
    const start = m.index, end = start + m[0].length;
    if (/(?:^|\n)\s*$/.test(text.slice(0, start)) && /^[.)]\s/.test(text.slice(end))) return [];
    return [{ raw: m[0], values: valuesOf(m[0]), percent: PERCENT.test(text.slice(end)), start, end }];
  });
}

/** "81.2 % of 234": how many the share was taken of, no value of its own. */
export function isTotalOf(text: string, claims: readonly Claim[], c: Claim): boolean {
  const before = claims[claims.indexOf(c) - 1];
  return !!before?.percent && !c.percent && /^\s*(?:%|phần\s+trăm|percent|per\s+cent)\s*\(?\s*(?:của|trên|trong(?:\s+số)?|of|\/)\s*(?:tổng(?:\s+số)?\s+)?$/iu.test(text.slice(before.end, c.start));
}

export const RANGE = /((?<![\d.,])[-−+]?\d+(?:[.,]\d+)*)\s*%?\s*(?:[–—]|\s-\s|\s(?:to|đến)\s|(?<=(?:between|giữa)\s+(?:about\s+|khoảng\s+)?[-−+]?[\d.,]+\s*%?\s*)(?:and|và)\s)\s*([-−+]?\d+(?:[.,]\d+)*)\s*(%?)|\[\s*\d+(?:[.,]\d+)*\s*%?\s*;\s*\d+(?:[.,]\d+)*\s*%?\s*\]/giu;
/** With its sign: "−11.9 to −1.7" rises. */
const signed = (raw: string) => (/^[-−]/.test(raw) ? -1 : 1) * valuesOf(raw.replace(/^[-−+]/, ""))[0];
export function placesIn(source: string, where: Pick<Place, "row" | "column"> = {}, percentAbove = false): Place[] {
  // An interval rises: "from 90.9 % to 27.3 %" is a change.
  const text = nfc(source), ranges = [...text.matchAll(RANGE)].filter(m => !m[1] || signed(m[1]) <= signed(m[2])).map(m => ({ from: m.index, to: m.index + m[0].length, text: m[0].trim(), percent: !!m[3] }));
  // "Share (%)" beside a value says what the value is.
  const all = percentAbove || /\(\s*(?:%|percent)\s*\)/iu.test(text);
  return [...text.matchAll(/(?<![\p{L}\p{N}_])\d+(?:[.,]\d+)*(?![\p{L}_])/gu)].map(m => {
    const range = ranges.find(r => m.index >= r.from && m.index < r.to);
    return { values: valuesOf(m[0]), ...(/(?:^|[\s(=])[-−–]$/u.test(text.slice(0, m.index)) ? { negative: true } : {}), percent: all || !!range?.percent || PERCENT.test(text.slice(m.index + m[0].length)), ...(range ? { range: range.text } : {}), ...where };
  });
}
