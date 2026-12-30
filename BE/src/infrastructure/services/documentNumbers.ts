// Whether the numbers of an answer are what the document gives for what was asked. A small model that sees a table can
// take the number beside the right one, the end of an interval, or a percentage that is none. Each number is looked up
// where it stands: its cell, row, column and unit. Pure: it never writes an answer, it says what does not fit.
import { rank } from "./documentSearch.js";
import { inVietnamese } from "../../domain/mentor/answerFormat.js";
import type { Section } from "./documentSources.js";

export interface NumberIssue {
  kind: "absent" | "unit" | "bound" | "row" | "direction" | "condition" | "name";
  /** As the answer has it. */
  value: string;
  /** For the model, in English. */
  detail: string;
}
export interface NumberEvidence { text: string; section?: Section }

interface Claim { raw: string; values: number[]; percent: boolean; start: number; end: number }
interface Place { values: number[]; percent: boolean; negative?: boolean; range?: string; row?: Row; column?: string }
interface Row { table: string; label: string; text: string; cells: { column: string; text: string }[] }

const NUMBER = /(?<![\p{L}\p{N}_/.,-])(?:(?<=[\s(=]))?[-−]?\d+(?:[.,]\d+)*(?![\p{L}\p{N}_]|[-/]\p{L}|[-/.,]\d)/gu;
const PERCENT = /^\s*(?:%|phần\s+trăm|percent\b|per\s+cent\b)/iu;
const nfc = (s: string) => s.normalize("NFC");

/** "90,9", "90.9", "1,743" and "1.743": the comma is a decimal sign in one language and groups thousands in another. */
function valuesOf(raw: string): number[] {
  const s = raw.replace("−", "-"), out = new Set<number>();
  if (/^-?\d{1,3}(?:[.,]\d{3})+$/.test(s)) out.add(Number(s.replace(/[.,]/g, "")));
  const parts = s.split(/[.,]/);
  if (parts.length <= 2) out.add(Number(parts.join(".")));
  else out.add(Number(parts.slice(0, -1).join("") + "." + parts.at(-1)));
  return [...out].filter(Number.isFinite);
}
const same = (a: number[], b: number[]) => a.some(x => b.some(y => Math.abs(x) === Math.abs(y)));

/** The numbers of an answer; the marker of a list item is none. */
export function numbersIn(answer: string): Claim[] {
  const text = nfc(answer);
  return [...text.matchAll(NUMBER)].flatMap((m): Claim[] => {
    const start = m.index, end = start + m[0].length;
    if (/(?:^|\n)\s*$/.test(text.slice(0, start)) && /^[.)]\s/.test(text.slice(end))) return [];
    return [{ raw: m[0], values: valuesOf(m[0]), percent: PERCENT.test(text.slice(end)), start, end }];
  });
}

const RANGE = /(\d+(?:[.,]\d+)*)\s*%?\s*(?:[–—]|\s-\s|\s(?:to|đến)\s)\s*(\d+(?:[.,]\d+)*)\s*(%?)|\[\s*\d+(?:[.,]\d+)*\s*%?\s*;\s*\d+(?:[.,]\d+)*\s*%?\s*\]/giu;
function placesIn(source: string, where: Pick<Place, "row" | "column"> = {}, percentAbove = false): Place[] {
  const text = nfc(source), ranges = [...text.matchAll(RANGE)].map(m => ({ from: m.index, to: m.index + m[0].length, text: m[0].trim(), percent: !!m[3] }));
  // "Share (%)" beside a value says what the value is.
  const all = percentAbove || /\(\s*(?:%|percent)\s*\)/iu.test(text);
  return [...text.matchAll(/(?<![\p{L}\p{N}_])\d+(?:[.,]\d+)*(?![\p{L}_])/gu)].map(m => {
    const range = ranges.find(r => m.index >= r.from && m.index < r.to);
    return { values: valuesOf(m[0]), ...(/(?:^|[\s(=])[-−–]$/u.test(text.slice(0, m.index)) ? { negative: true } : {}), percent: all || !!range?.percent || PERCENT.test(text.slice(m.index + m[0].length)), ...(range ? { range: range.text } : {}), ...where };
  });
}

const SPELLED = [["zero", "không"], ["one", "một"], ["two", "hai"], ["three", "ba"], ["four", "bốn"], ["five", "năm"], ["six", "sáu"], ["seven", "bảy"], ["eight", "tám"], ["nine", "chín"], ["ten", "mười"], ["eleven", "mười một"], ["twelve", "mười hai"]];
const spelled = (text: string, n: number) => (SPELLED[n] ?? []).some(w => new RegExp(`(?<!\\p{L})${w}(?!\\p{L})`, "iu").test(text));

const FALLS = /giảm|xuống|\b(?:decreas|drop|fell|fall|reduc|lower|declin|down)/iu, RISES = /tăng|lên(?!\p{L})|\b(?:increas|ris(?:e|es|ing)|rose|grow|grew|up\s+to)/iu;
/** What stands between the two numbers of "from A to B". */
const TO = /^\s*(?:%|phần\s+trăm|percent)?\s*(?:\([^)]*\)|[^.,;\d]{0,60}?)\s*(?:xuống|còn|đến|tới|lên|thành|→|->|\bto\b)\s*(?:còn|chỉ|only|just)?\s*$/iu;
const ASKS_RANGE = /khoảng\s+(?:tin\s+cậy|giá\s+trị|biến\s+thiên|từ)|trong\s+khoảng|\b(?:interval|range|between|bounds?|confidence|at\s+(?:least|most)|minimum|maximum|lowest|highest)\b|giữa|cận|tối\s+(?:thiểu|đa)|(?:thấp|cao|ít|nhiều)\s+nhất|phạm\s+vi/iu;
/** "Không lấy khoảng tin cậy" names the interval to leave it out. */
const NO_RANGE = /(?:không|đừng|chưa|\bnot|\bno|n['’]t|\bwithout)\s+(?:\p{L}+\s+){0,3}(?:khoảng|cận|\w*\s*interval|range|bounds?)/giu;
const WITHOUT = /(?<!\p{L})(?:không|chưa)\s+(?:hề\s+)?(?:có|dùng|sử\s+dụng|kèm|được\s+cung\s+cấp|cung\s+cấp)|\bwithout\b|\bw\/o\b|\bno\s+\p{L}+/iu;
const WITH = /(?:khi|nếu|lúc)\s+(?:đã\s+)?(?:có|dùng|sử\s+dụng|kèm|được\s+cung\s+cấp)|\bwith\b/iu;

const rowOf = (s: Section | undefined): Row | undefined => s?.table && !s.table.header && s.table.cells.length
  ? { table: `${s.table.caption}\n${s.table.head}`, label: s.table.label, text: s.text, cells: s.table.cells } : undefined;

/** The rows the question is about, by their first cell: those that fit it about as well as the best of their table. "Pieces" alone does not make "chipped pieces" of "cracked pieces". */
function asked(rows: Row[], question: string) {
  // Across tables the first cells differ more in length and wording, so only a far better row elsewhere counts.
  const scores = rank(rows.map(r => r.label), question), most = new Map<string, number>(), top = Math.max(0, ...scores);
  rows.forEach((r, i) => most.set(r.table, Math.max(most.get(r.table) ?? 0, scores[i])));
  return new Map(rows.map((r, i) => [r, scores[i] > 0 && scores[i] >= most.get(r.table)! * 0.7 && scores[i] >= top * 0.4 ? scores[i] : 0]));
}

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The ways an answer can name a column: whole, by its code ("C0"), or by what follows the code. One plain word names nothing. */
function namesOf(column: string): string[] {
  const m = /^([\p{L}]{1,3}\d+)\s*[:.–-]\s*(.+)$/u.exec(column);
  return (m ? [column, m[2], m[1]] : [column]).filter(n => /\s/.test(n) || /^\p{L}{1,3}\d+$/u.test(n));
}
const naming = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, "giu");

export function checkNumbers(evidence: readonly NumberEvidence[], question: string, answer: string): NumberIssue[] {
  const claims = numbersIn(answer), known = numbersIn(question);
  if (!claims.length) return [];
  const rows = [...new Map(evidence.flatMap(e => { const r = rowOf(e.section); return r ? [[r.table + r.text, r] as const] : []; })).values()];
  const places: Place[] = [
    ...rows.flatMap(row => row.cells.flatMap(c => placesIn(c.text, { row, column: c.column }, /%|percent|phần\s+trăm/iu.test(`${c.column} ${row.label} ${row.table}`)))),
    ...evidence.flatMap(e => rowOf(e.section) ? [] : placesIn(e.text)),
  ];
  const all = evidence.map(e => nfc(e.text)).join("\n"), score = asked(rows, question);
  const wantsRange = ASKS_RANGE.test(nfc(question).replace(NO_RANGE, " ")) || ASKS_RANGE.test(nfc(answer).replace(NO_RANGE, " "));
  const issues: NumberIssue[] = [], text = nfc(answer);
  const say = (c: Claim, kind: NumberIssue["kind"], detail: string) => { if (!issues.some(i => i.value === c.raw && i.kind === kind)) issues.push({ kind, value: c.raw + (c.percent ? "%" : ""), detail }); };
  const found = new Map<Claim, Place[]>();
  for (const c of claims) {
    if (known.some(k => same(k.values, c.values))) continue;
    const at = places.filter(p => same(p.values, c.values) && (!/^[-−]/.test(c.raw) || p.negative));
    if (!at.length) {
      if (!c.percent && c.values.some(v => spelled(all, v))) continue;
      say(c, "absent", `${c.raw}${c.percent ? "%" : ""} is not in the extracts.`);
      continue;
    }
    const fits = c.percent ? at.filter(p => p.percent) : at;
    if (!fits.length) { say(c, "unit", `${c.raw} is in the extracts, but not as a percentage.`); continue; }
    const others = (p: Place) => claims.some(o => o !== c && p.range && placesIn(p.range).some(e => same(e.values, o.values) && !same(e.values, c.values)));
    if (!wantsRange && fits.every(p => p.range && !others(p))) { say(c, "bound", `${c.raw} is only one end of the range "${fits[0].range}", not the value itself.`); continue; }
    found.set(c, fits);
  }
  const inRows = (c: Claim) => { const at = found.get(c) ?? []; return at.length && at.every(p => p.row) ? at as (Place & { row: Row })[] : []; };
  const someRow = rows.some(r => (score.get(r) ?? 0) > 0);
  const wrongRow = (c: Claim, at: (Place & { row: Row })[]) => say(c, "row", `${c.raw} belongs to "${at[0].row.label}", which is another measure than the one asked about.`);

  // Every number from rows the question is not about, while the same table has a row it is about.
  const tabled = [...found.keys()].filter(c => inRows(c).length);
  const right = tabled.filter(c => inRows(c).some(p => (score.get(p.row) ?? 0) > 0));
  if (!right.length && someRow) for (const c of tabled) { const at = inRows(c); wrongRow(c, at); }

  for (let i = 1; i < claims.length; i++) {
    const [a, b] = [claims[i - 1], claims[i]], between = text.slice(a.end, b.start);
    if (!TO.test(between)) continue;
    // The answer's own word for the change comes before the question's.
    const sentence = text.slice(Math.max(0, ...[...text.slice(0, a.start).matchAll(/[.!?\n]\s/g)].map(m => m.index + 1)), a.start) + between;
    const falls = FALLS.test(sentence), rises = RISES.test(sentence), asks = nfc(question);
    const down = falls !== rises ? falls : FALLS.test(asks) !== RISES.test(asks) ? FALLS.test(asks) : undefined;
    const [x, y] = [a.values[0], b.values[0]];
    if (down !== undefined && x !== y && (x > y) !== down) say(a, "direction", `From ${a.raw} to ${b.raw} is ${x > y ? "a decrease" : "an increase"}, which is the opposite of what the sentence says.`);
    const [p, q] = [inRows(a), inRows(b)];
    if (!p.length || !q.length || p.some(m => q.some(n => m.row === n.row))) continue;
    const [rp, rq] = [p, q].map(at => at.some(m => (score.get(m.row) ?? 0) > 0));
    if (rp !== rq) wrongRow(rp ? b : a, rp ? q : p);
    else if (!p.some(m => q.some(n => m.row.table === n.row.table && m.column === n.column))) wrongRow(b, q);
  }

  // "Without the data: 27.3 %", read from the column with the data.
  // Columns are named first, so that a comma inside a name does not cut it in two.
  const names = [...new Set(rows.flatMap(r => r.cells.slice(1).map(c => c.column)))].slice(0, 500);
  const mark = (i: number) => String.fromCodePoint(0xF0000 + i);
  const masked = names.flatMap((c, i) => namesOf(c).map(n => [n, i] as const)).sort((a, b) => b[0].length - a[0].length)
    .reduce((s, [n, i]) => s.replace(naming(n), mark(i)), text);
  const pieces = masked.split(/(?<=\S)(?:[,;.]\s+|\s+(?=(?:và|còn|xuống|and|while|but|nhưng|trong\s+khi|to)\s)|\n+)/iu);
  for (const piece of pieces) {
    const [only, ...more] = numbersIn(piece);
    if (!only || more.length) continue;
    // A column named in the answer ("C1: data, no labels") says itself which one is meant; its words are no claim of their own.
    const columns = names.filter((_, i) => piece.includes(mark(i)));
    const lacks = WITHOUT.test(piece), has = !lacks && WITH.test(piece);
    if (!columns.length && !lacks && !has) continue;
    const claim = [...found.keys()].find(c => c.raw === only.raw), at = claim ? inRows(claim).concat((found.get(claim) ?? []).filter((p): p is Place & { row: Row } => !!p.row)) : [];
    // "C0: no project data" is without it; "C1: data, no labels" has the data, and lacks something else.
    const negative = (s: string) => /^(?:[\p{L}\p{N}]+\s*[:.–-]\s*)?(?:no|without|w\/o|không|chưa)(?!\p{L})/iu.test(s.trim());
    if (claim && at.length && columns.length) {
      if (at.every(p => !columns.includes(p.column ?? "") && p.row.cells.some(c => columns.includes(c.column)))) say(claim, "condition", `${claim.raw} is the value for "${at[0].column}", not for "${columns[0]}".`);
      continue;
    }
    if (claim && at.length && at.every(p => p.column && negative(p.column) !== lacks && p.row.cells.slice(1).some(c => c.column && negative(c.column) === lacks)))
      say(claim, "condition", `${claim.raw} is the value for "${at[0].column}".`);
  }
  // A number given to a name the document never mentions: "the rate in Vue.js was 27.3 %".
  if (found.size) for (const [name] of nfc(question).matchAll(/(?<=[\s(“"'])(?:\p{Lu}[\p{L}\p{N}]*(?:[._-][\p{L}\p{N}]+)*|[\p{L}]+[._-]?\d[\p{L}\p{N}._-]*)(?<![._-])/gu)) {
    const has = (s: string) => s.toLowerCase().includes(name.toLowerCase());
    if (name.length < 3 || has(all) || !has(text) || rows.some(r => has(r.table)) || issues.some(i => i.value === name)) continue;
    issues.push({ kind: "name", value: name, detail: `"${name}" is not in the extracts, so no number of the extracts can be given for it.` });
  }
  return issues;
}

/** Told to the model once more: what does not fit, and the rows of the document the question is about. */
export function numberCorrection(issues: readonly NumberIssue[], evidence: readonly NumberEvidence[], question: string): string {
  const language = inVietnamese(question) ? "in Vietnamese" : "in the language of the question";
  const rows = evidence.flatMap(e => rowOf(e.section) ?? []), score = asked(rows, question);
  const near = rows.filter(r => score.get(r)! > 0).sort((a, b) => score.get(b)! - score.get(a)!).slice(0, 2);
  return [
    "Your answer does not agree with the document:",
    ...issues.map(i => `- ${i.detail}`),
    ...(near.length ? ["Rows of the document about this question:", ...near.map(r => `"${r.text}"`)] : []),
    `Answer the question again ${language}, in one or two full sentences. Say which measure it is, and for each number which condition or group it belongs to. If the document does not give it, say that the document does not give it.`,
  ].join("\n");
}

/** What a small model needs to know to read `Column = value`; only when a table is among the extracts. */
export function numberGuidance(evidence: readonly NumberEvidence[]): string {
  return evidence.some(e => rowOf(e.section))
    ? " A line with \" | \" is one row of a table: each part is \"column = value\". Take a number only from the row of the measure that is asked about and the column of the condition that is asked about, and say which condition each number belongs to. An interval is not the value." : "";
}
