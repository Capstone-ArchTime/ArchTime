// Numbers an answer works out from two others it gives: "27.3 % against 90.9 %, 3.3 times as much". No document has them,
// so they are held to the arithmetic, to the two values they come from and to which of the two is said to be larger. Pure.
import { askedColumns } from "./documentConditions.js";
import { nfc, numbersIn, type Claim, type Place } from "./numberPlaces.js";

export interface Derivation {
  c: Claim;
  /** The two values it comes from, as the answer gives them; none when no two of them give it. */
  from?: readonly [Claim, Claim];
  kind: "ratio" | "points" | "relative";
  /** What is wrong with it, for the model. */
  wrong?: { kind: "absent" | "direction"; detail: string };
}

const UP = /(?<!\p{L})(?:gấp|cao|nhiều|lớn|tăng|dài)(?!\p{L})|\b(?:higher|more|larger|greater|longer|increas\w*|ris(?:e|es|ing)|rose|gr[eo]w\w*|as\s+(?:much|many|high|large|long))\b/iu;
const DOWN = /(?<!\p{L})(?:thấp|ít|nhỏ|giảm|kém|ngắn)(?!\p{L})|\b(?:lower|less|fewer|smaller|shorter|decreas\w*|drop\w*|fell|falls?|reduc\w*|declin\w*)\b/iu;
const TIMES = /^\s*(?:lần(?!\s+lượt)(?!\p{L})|times\b|×)/iu, POINTS = /^\s*(?:điểm(?:\s+phần\s+trăm|\s*%)?(?!\p{L})|(?:percentage\s+)?points?\b)/iu;
const COMPARED = /(?<!\p{L})(?:gấp|bằng|hơn|chênh|khác)(?!\p{L})/iu, THAN = /^\s+(?:as|than|the)\b/iu;
/** "Over 3 times" of 3.7; in "cao hơn 3 lần" the word compares and does not say "over". */
const OVER = /(?:(?<!(?:cao|thấp|nhiều|ít|lớn|nhỏ|kém)\s+)(?<!\p{L})hơn|trên|\bover|\bmore\s+than)\s*$/iu;
const THEN = /^\s*(?:%|phần\s+trăm|percent)?\s*(?:\([^)]*\)|[^.,;\d]{0,60}?)\s*(?:xuống|còn|đến|tới|lên|→|->|\bto\b)\s*(?:còn|chỉ|mức|only|just)?\s*$/iu;

const size = (c: Claim) => Math.abs(c.values.at(-1)!);
const short = (n: number) => String(Number(n.toFixed(n < 10 ? 2 : 1)));
/** The value as exactly as it is written: "3.3" of 3.33, not of 3.4. */
function says(c: Claim, value: number, over: boolean): boolean {
  const step = 10 ** -(/[.,](\d+)$/.exec(c.raw)?.[1].length ?? 0), v = size(c);
  return Math.abs(v - value) <= step / 2 + 1e-9 || over && value >= v && value < v + step;
}

/** `standsFor`: the places of a number in the extracts; two values are compared only within one row, one column or one text. */
export function derivationsIn(answer: string, claims: readonly Claim[], standsFor: (c: Claim) => readonly Place[]): Derivation[] {
  const text = nfc(answer), out: Derivation[] = [];
  const kindOf = (c: Claim): Derivation["kind"] | undefined => {
    const after = text.slice(c.end), near = text.slice(Math.max(0, c.start - 40), c.start).split(/[.,;!?]\s/).at(-1)!, words = `${near} ${after.slice(0, 40).split(/[.,;!?]/)[0]}`;
    if (TIMES.test(after)) return COMPARED.test(near) || UP.test(words) || DOWN.test(words) || THAN.test(after.replace(TIMES, "")) ? "ratio" : undefined;
    if (POINTS.test(after)) return "points";
    return c.percent && (/(?:tăng|giảm|\bby)\s+(?:(?:khoảng|tới|đến|gần|hơn|about|nearly|over)\s+)*$/iu.test(near)) ? "relative" : undefined;
  };
  const kinds = new Map(claims.map(c => [c, kindOf(c)] as const)), given = claims.filter(c => !kinds.get(c) && standsFor(c).length);
  for (const [c, kind] of kinds) {
    if (!kind) continue;
    const start = Math.max(0, ...[...text.slice(0, c.start).matchAll(/[.;!?\n]\s/gu)].map(m => m.index + 1)), near = text.slice(Math.max(start, c.start - 40), c.start);
    const tail = text.slice(c.end).split(/[.;!?](?:\s|$)|\n/u)[0], over = OVER.test(near);
    const falls = DOWN.test(near) || !UP.test(near) && DOWN.test(tail.slice(0, 40)), rises = !falls && (UP.test(near) || UP.test(tail.slice(0, 40)));
    const pairs = given.flatMap((a, i) => given.slice(i + 1).filter(b => a.percent === b.percent && size(a) !== size(b) && size(a) > 0 && size(b) > 0 && together(standsFor(a), standsFor(b))).map(b => [a, b] as const));
    const valueOf = ([a, b]: readonly [Claim, Claim]) => {
      const high = Math.max(size(a), size(b)), low = Math.min(size(a), size(b));
      return kind === "ratio" ? high / low : kind === "points" ? high - low : (high - low) / (falls ? high : low) * 100;
    };
    const from = pairs.find(p => says(c, valueOf(p), over));
    if (!from) {
      const only = pairs.length === 1 ? pairs[0] : undefined;
      out.push({ c, kind, ...(only ? { wrong: { kind: "absent", detail: `${c.raw} is not what ${only[0].raw} and ${only[1].raw} give: that is about ${short(valueOf(only))}.` } } : {}) });
      continue;
    }
    const [a, b] = from, high = size(a) > size(b) ? a : b, low = high === a ? b : a;
    // "From 90.9 % to 27.3 %, up 63.6 points".
    const turned = THEN.test(text.slice(a.end, b.start)) && (falls && size(b) > size(a) || rises && size(b) < size(a));
    // "3.3 times higher than without the data", "with the data it is 3.3 times higher": the side that is named has to be the right one.
    const columns = columnsOf(standsFor(a), standsFor(b)), sideOf = (phrase: string) => {
      if (!columns) return undefined;
      const { wanted } = askedColumns(phrase, columns.all);
      return wanted.length !== 1 ? undefined : wanted[0].some(n => columns.a === n) ? a : wanted[0].some(n => columns.b === n) ? b : undefined;
    };
    const than = /(?<!\p{L})(?:so\s+với|than|compared\s+(?:with|to)|as\s+(?:much|many|high)\s+as)\s+(.+)$/iu.exec(tail)?.[1];
    const before = given.filter(o => o.start >= start && o.end <= c.start).at(-1), comma = before ? text.slice(before.end, c.start).lastIndexOf(",") : -1;
    const subject = before ? comma < 0 ? "" : text.slice(before.end + comma + 1, c.start) : text.slice(start, c.start);
    const reference = than ? sideOf(than.split(/\s\(|,/)[0]) : undefined, named = subject.trim() && !/so\s+với|than|compared/iu.test(subject) ? sideOf(subject) : undefined;
    const swapped = (rises || falls) && (reference === (rises ? high : low) || !reference && named === (rises ? low : high));
    out.push({ c, kind, from, ...(turned || swapped ? { wrong: { kind: "direction", detail: `${high.raw} is the larger value and ${low.raw} the smaller one, which is the opposite of what the sentence with ${c.raw} says.` } } : {}) });
  }
  return out;
}

/** Of one row, of one column of a table, or both of a text. */
function together(a: readonly Place[], b: readonly Place[]): boolean {
  return a.some(p => b.some(q => !p.row && !q.row || !!p.row && !!q.row && (p.row === q.row || p.row.table === q.row.table && p.column === q.column)));
}
function columnsOf(a: readonly Place[], b: readonly Place[]): { a: string; b: string; all: string[] } | undefined {
  for (const p of a) for (const q of b) if (p.row && p.row === q.row && p.column && q.column && p.column !== q.column) return { a: p.column, b: q.column, all: p.row.cells.slice(1).map(x => x.column) };
  return undefined;
}

/** "How many times as high": the answer is worked out from two values. */
export const asksRatio = (question: string) => /(?:gấp|bằng|hơn|kém)(?:\s+[^\s?]+){0,8}?\s+(?:bao\s+nhiêu|mấy)\s+lần|\bhow\s+many\s+times\b/iu.test(nfc(question).split("\n").at(-1)!);
export const isTimes = (answer: string, c: Claim) => TIMES.test(nfc(answer).slice(c.end));
/** "5 times" as a text of the document itself gives it. */
export const timesIn = (texts: readonly string[], c: Claim) => texts.some(t => numbersIn(t).some(n => TIMES.test(nfc(t).slice(n.end)) && n.values.some(v => c.values.includes(v))));
