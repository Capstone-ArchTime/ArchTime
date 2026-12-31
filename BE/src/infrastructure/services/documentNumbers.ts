// Whether the numbers of an answer are what the document gives for what was asked. A small model that sees a table can
// take the number beside the right one, the end of an interval, or a percentage that is none. Each number is looked up
// where it stands: its cell, row, column and unit. Pure: it never writes an answer, it says what does not fit.
import { askedColumns, lacksAll, sameColumn, startsFromOne, withoutConditions, type AskedColumns } from "./documentConditions.js";
import { FILLER, meanings, overlap, rank } from "./documentSearch.js";
import { isTotalOf, nfc, numbersIn, placesIn, RANGE, same, valuesOf, type Claim, type Place, type Row } from "./numberPlaces.js";
import { asksDifference, belongTogether, besideInText, differenceOf, foreignIn, leftOut, NAME, notTheExtreme, outOfOrder, unknownIn, type Cell, type Read } from "./numberReadings.js";
import { asksRatio, derivationsIn, isTimes, timesIn } from "./numberDerivations.js";
import { inVietnamese, refuses } from "../../domain/mentor/answerFormat.js";
import type { Section } from "./documentSources.js";

export { numbersIn };

export interface NumberIssue {
  kind: "absent" | "unit" | "bound" | "row" | "direction" | "condition" | "measure" | "name" | "refusal" | "change" | "extreme" | "order" | "missing" | "unmatched" | "copied";
  /** As the answer has it. */
  value: string;
  /** For the model, in English. */
  detail: string;
  /** The row the number was read from, when its column is what does not fit. */
  label?: string;
}
export interface NumberEvidence { text: string; section?: Section }

const SPELLED = [["zero", "không"], ["one", "một"], ["two", "hai"], ["three", "ba"], ["four", "bốn"], ["five", "năm"], ["six", "sáu"], ["seven", "bảy"], ["eight", "tám"], ["nine", "chín"], ["ten", "mười"], ["eleven", "mười một"], ["twelve", "mười hai"]];
const spelled = (text: string, n: number) => (SPELLED[n] ?? []).some(w => new RegExp(`(?<!\\p{L})${w}(?!\\p{L})`, "iu").test(text));

const FALLS = /giảm|xuống|\b(?:decreas|drop|fell|fall|reduc|lower|declin|down)/iu, RISES = /tăng|lên(?!\p{L})|\b(?:increas|ris(?:e|es|ing)|rose|grow|grew|up\s+to)/iu;
/** "Giảm từ", "rose from": the verb right before the first number of a change. */
const LEADS = /(giảm|tăng|\b(?:decreas|drop|fell|fall|reduc|declin|increas|ris(?=e|i)|rose|grew|grow)\p{L}*)\s+(?:(?!không|chưa|not)[\p{L}]+\s+){0,2}(?:từ|from)\s+(?:mức\s+)?$/iu;
/** What stands between the two numbers of "from A to B". */
const TO = /^\s*(?:%|phần\s+trăm|percent)?\s*(?:\([^)]*\)|[^.,;\d]{0,60}?)\s*(?:xuống|còn|đến|tới|lên|thành|→|->|\bto\b)\s*(?:còn|chỉ|mức|only|just)?\s*$/iu;
const ASKS_RANGE = /khoảng\s+(?:tin\s+cậy|giá\s+trị|biến\s+thiên|từ)|trong\s+khoảng|\b(?:interval|range|between|bounds?|confidence|at\s+(?:least|most)|minimum|maximum|lowest|highest)\b|giữa|cận|tối\s+(?:thiểu|đa)|(?:thấp|cao|ít|nhiều)\s+nhất|phạm\s+vi/iu;
/** The question is about the interval itself, so both numbers are its ends. */
const INTERVAL = /khoảng\s+tin\s+cậy|\b(?:confidence\s+)?interval\b/iu;
/** "Không lấy khoảng tin cậy" names the interval to leave it out. */
const NO_RANGE = /(?:không|đừng|chưa|\bnot|\bno|n['’]t|\bwithout)\s+(?:\p{L}+\s+){0,3}(?:khoảng|cận|\w*\s*interval|range|bounds?)/giu;
const WITHOUT = /(?<!\p{L})(?:không|chưa)\s+(?:hề\s+)?(?:có|dùng|sử\s+dụng|kèm|được\s+cung\s+cấp|cung\s+cấp)|\bwithout\b|\bw\/o\b|\bno\s+\p{L}+/iu;
const WITH = /(?:khi|nếu|lúc)\s+(?:đã\s+)?(?:có|dùng|sử\s+dụng|kèm|được\s+cung\s+cấp)|\bwith\b/iu;

/** "95 % interval": how sure the interval is, not a value of it. */
const LEVEL = /(?:tin\s+cậy|confidence(?:\s+(?:level|interval))?)\s*(?:là|of|\()?\s*$/iu, LEVEL_BEFORE = /^\s*%?\s*(?:confidence|interval|CI\b)/iu;
const LINKING = new Set("còn nhưng mà là thì và hay hoặc lúc nếu vậy thế rồi and but or with without when if then about so it".split(" "));
/** The last question asks for an interval, or only changes the condition of one that did. */
function asksInterval(question: string): boolean {
  const lines = nfc(question).split("\n"), last = lines.at(-1)!;
  if (INTERVAL.test(last.replace(NO_RANGE, " "))) return true;
  // "And that of the difference B − C?" says again what the question before was about.
  const before = meanings(lines.slice(0, -1).join("\n"));
  return lines.length > 1 && ![...meanings(withoutConditions(last))].some(w => !LINKING.has(w) && !FILLER.has(w) && !before.has(w) && !/^[a-z]?\d+$/.test(w)) && asksInterval(lines.slice(0, -1).join("\n"));
}
/** "From what to what": two values, unless they are the ends of an interval. */
const CHANGE = /(?<!\p{L})từ\s+(?:đâu|mức\s+nào|mấy|bao\s+nhiêu)(?!\p{L})|\bfrom\s+(?:what|which|how\s+(?:much|many))\b/iu;
const asksChange = (question: string) => CHANGE.test(nfc(question).split("\n").at(-1)!) && !asksInterval(question);
/** Where a change starts: what the question compares with, or the columns without what it adds. */
const startOf = (question: string, asked: AskedColumns) => asked.base.length || !asksChange(question) ? asked.base : asked.opposite.filter(n => !asked.wanted.some(w => w.includes(n)));
/** Answers in the order of what was asked: "27.3 and 90.9 respectively". */
const IN_ORDER = /lần\s+lượt|tương\s+ứng|respectively/iu;

const rowOf = (s: Section | undefined): Row | undefined => s?.table && !s.table.header && s.table.cells.length
  ? { table: `${s.table.caption}\n${s.table.head}`, label: s.table.label, text: s.text, cells: s.table.cells } : undefined;

const hasRange = (r: Row) => r.cells.slice(1).some(c => [...c.text.matchAll(RANGE)].length > 0);
/** A table gives the interval of a measure in the row below it. */
const intervalOf = (r: Row, rows: readonly Row[]) => rows.slice(rows.indexOf(r) + 1).find(o => o.table === r.table && hasRange(o));
const RATE = /tỷ\s+lệ|tỉ\s+lệ|phần\s+trăm|%|\b(?:rate|share|percent(?:age)?|proportion)\b/iu;
const inPercent = (r: Row) => /%|percent|phần\s+trăm/iu.test(r.label) || r.cells.slice(1).some(c => /%|percent|phần\s+trăm/iu.test(`${c.text} ${c.column}`));
/** "If the refusals are left out": a value of all of them is not what was asked for. */
const LEAVES_OUT = /(?<!\p{L})(?:(?:nếu|khi|sau\s+khi)\s+(?:đã\s+)?(?:bỏ|loại|trừ)|loại\s+(?:bỏ|trừ)|không\s+(?:tính|kể)|trừ\s+(?:đi|ra)|ngoại\s+trừ)(?!\p{L})|\b(?:exclud\w+|leaving\s+out|left\s+out|not\s+counting|without\s+counting|except\s+for|leave\s+out)\b/iu;
const LEFT_OUT = /(?<!\p{L})(?:bỏ|loại|trừ|không\s+(?:tính|kể|gồm))(?!\p{L})|\b(?:without|exclud\w+|leaving\s+out|left\s+out|not\s+counting|except|keeps?\b[^.]*\bout\s+of)\b/iu;
/** "The difference C0 − C1", "chênh lệch giữa hai bản". */
const OF_DIFFERENCE = /(?<!\p{L})(?:chênh(?:\s+lệch)?|hiệu\s+số)(?!\p{L})|\bdifferences?\b|(?<![\p{L}\p{N}])\p{L}{1,3}\d+\s+[-−–]\s+\p{L}{1,3}\d+(?![\p{L}\p{N}])/iu;
/** "Resampling the templates instead of the questions": another way of working it out than the usual one. */
const OTHERWISE = /(?<!\p{L})(?:thay\s+vì|thay\s+cho)(?!\p{L})|\b(?:instead\s+of|rather\s+than)\b/iu;
/** The measure a row of intervals stands below. */
const measureOf = (interval: Row, rows: readonly Row[]) => rows.slice(0, rows.indexOf(interval)).reverse().find(o => o.table === interval.table && !hasRange(o));

/** The rows the question is about, by their first cell: those that fit it about as well as the best of their table. "Pieces" alone does not make "chipped pieces" of "cracked pieces". */
function asked(rows: Row[], question: string): Map<Row, number> {
  // "And the waiting time?": the measure of the question before is not asked about any more.
  const lines = nfc(question).split("\n"), last = meanings(withoutConditions(lines.at(-1)!)), naming = (r: Row) => [...meanings(r.label.replace(/\([^)]*\)/gu, " "))].filter(w => !/\d/.test(w) && !FILLER.has(w));
  if (lines.length > 1 && rows.some(r => { const own = naming(r), here = own.filter(w => last.has(w)).length; return here > 0 && here >= Math.min(2, own.length); })) return asked(rows, lines.at(-1)!);
  // "And the rejection of valid cards?" on a table in another language: those of the measure before are no longer asked about, and without a word of its own in a row none is.
  const columnWords = new Set(rows.flatMap(r => r.cells.slice(1).flatMap(c => [...meanings(c.column)]))), own = [...meanings(withoutConditions(lines.at(-1)!.replace(/(?<!\p{L})(?:khi|với|ở|bằng)\s+[^,.;?!]*?(?=\s+thì(?!\p{L})|[,.;?!]|$)/giu, " ")))].filter(w => !FILLER.has(w) && !LINKING.has(w) && !columnWords.has(w) && !/\d/.test(w));
  if (lines.length > 1 && own.length > 1 && inVietnamese(lines.at(-1)!) && !INTERVAL.test(lines.at(-1)!) && !rows.some(r => own.every(w => meanings(r.table).has(w)))) return own.some(w => rows.some(r => meanings(r.label).has(w))) ? asked(rows, lines.at(-1)!) : new Map(rows.map(r => [r, 0]));
  // Across tables the first cells differ more in length and wording, so only a far better row elsewhere counts.
  const scores = rank(rows.map(r => r.label), nfc(question).replace(NO_RANGE, " ")), most = new Map<string, number>(), top = Math.max(0, ...scores);
  rows.forEach((r, i) => most.set(r.table, Math.max(most.get(r.table) ?? 0, scores[i])));
  // "Damaged parcels" asked: the row called just that, not "Faulty parcels (damaged or lost)", which has nothing more of the question.
  // What a condition is about is no part of the measure: "without the data" does not ask about a row on data.
  const asks = nfc(question).replace(NO_RANGE, " "), bareWords = meanings(withoutConditions(asks)), words = meanings(asks), measure = [...bareWords].some(w => !FILLER.has(w) && rows.some(r => meanings(r.label).has(w))) ? bareWords : words, named = (label: string) => [...meanings(label)].filter(w => !/\d/.test(w));
  const shared = rows.map(r => named(r.label).filter(w => words.has(w))), sharedOf = rows.map(r => named(r.label).filter(w => measure.has(w)));
  const whole = rows.map((r, i) => { const bare = r.label.replace(/\([^)]*\)/gu, " "), all = named(bare);
    // "ArchTime (anchored)" is not named by "ArchTime" where another row is "ArchTime without anchoring".
    if (bare !== r.label && named(r.label).some(w => !words.has(w)) && rows.some(o => o !== r && o.table === r.table && all.length > 0 && all.every(w => meanings(o.label).has(w)))) return false;
    return all.length > 0 && all.every(w => words.has(w)) && shared[i].length > 0; });
  rows.forEach((r, i) => { if (!whole[i] && !(hasRange(r) && asksInterval(question)) && rows.some((o, k) => whole[k] && o.table === r.table && shared[k].length > 0 && shared[i].every(w => shared[k].includes(w)))) scores[i] = 0; });
  // "Supported claims" asked: a row that has "claims" only is another measure than the one that has both words.
  rows.forEach((r, i) => { if (!(hasRange(r) && asksInterval(question)) && shared[i].length && rows.some((o, k) => o.table === r.table && scores[k] > 0 && !(hasRange(o) && !hasRange(r)) && sharedOf[k].length > sharedOf[i].length && sharedOf[i].every(w => sharedOf[k].includes(w)))) scores[i] = 0; });
  // A rate is not a count of the same things.
  if (RATE.test(lines.at(-1)!)) rows.forEach((r, i) => { if (!whole[i] && !inPercent(r) && rows.some((o, k) => o.table === r.table && scores[k] > 0 && inPercent(o))) scores[i] = 0; });
  // Two tables with a row of one name are told apart by their titles: "in autumn" is not the table of the spring.
  const title = (r: Row) => meanings(r.table.split("\n")[0]), titles = new Map(rows.map(r => [r.table, title(r)])), name = (r: Row) => nfc(r.label).trim().toLowerCase();
  rows.forEach((r, i) => {
    const mine = titles.get(r.table)!;
    if (rows.some((o, k) => o.table !== r.table && scores[k] > 0 && name(o) === name(r) && [...titles.get(o.table)!].some(w => words.has(w) && !mine.has(w)) && ![...mine].some(w => words.has(w) && !titles.get(o.table)!.has(w)))) scores[i] = 0;
  });
  const found = new Map(rows.map((r, i) => [r, scores[i] > 0 && (whole[i] || scores[i] >= most.get(r.table)! * 0.7) && (scores[i] >= top * 0.4 || whole[i] && most.get(r.table) === top) ? scores[i] : 0]));
  if (asksInterval(question)) for (const [r, score] of [...found]) {
    const after = score > 0 && !hasRange(r) && intervalOf(r, rows);
    if (after) found.set(after, Math.max(score, found.get(after)!));
  }
  // "The interval of the precision" is not the one that stands below another measure of the table.
  if (asksInterval(question)) for (const [r, score] of [...found]) {
    if (!score || !hasRange(r) || [...meanings(r.label)].some(w => measure.has(w) && !FILLER.has(w) && !/^(?:interval|khoảng|tin|cậy|confidence|\d+)$/u.test(w))) continue;
    const its = measureOf(r, rows), named = [...found].filter(([o, s]) => s > 0 && o.table === r.table && !hasRange(o)).map(([o]) => o);
    if (its && named.length && !named.includes(its)) found.set(r, 0);
  }
  return found;
}

/** "Authorised" and "unauthorised" of two rows: a question that says "không hợp lệ" is about the second, though it has neither word. */
function otherSide(question: string, row: Row, rows: readonly Row[]): string | undefined {
  const last = nfc(question).split("\n").at(-1)!, words = meanings(last);
  const denied = [...last.matchAll(/(?<!\p{L})(?<!(?:khi|hay|có)\s)(?:không|chưa)\s+((?!có|được\s+cung|dùng|sử|kèm|gắn|thêm|lắp|cấp|cung|phải|bao|nêu)\p{L}+(?:\s+\p{L}+)?)/giu)].map(m => meanings(m[1]));
  const inColumns = new Set(row.cells.slice(1).flatMap(c => [...meanings(c.column)]));
  if (!inVietnamese(last) || !denied.some(d => d.size && ![...d].some(w => inColumns.has(w)))) return undefined;
  const measure = hasRange(row) ? measureOf(row, rows) : undefined, label = meanings(`${row.label} ${measure?.label ?? ""}`);
  const there = rows.filter(r => r.table === row.table).flatMap(r => [...meanings(r.label)]);
  return [...label].find(w => w.length > 3 && there.some(o => o !== w && new RegExp(`^(?:un|in|im|ir|il|non|dis)${escaped(w)}$`).test(o) && !label.has(o) && !words.has(w) && !words.has(o)));
}

const CONDITION = (s: string) => WITHOUT.test(s) || WITH.test(s);
/** "With the lining but no fan" is one condition. */
const joined = (cut: string[]) => cut.reduce<string[]>((out, piece) => {
  const last = out.at(-1);
  if (last && /^(?:but|nhưng|mà)\s/iu.test(piece) && CONDITION(last) && CONDITION(piece) && !numbersIn(last).length) out[out.length - 1] = `${last} ${piece}`;
  else out.push(piece);
  return out;
}, []);
/** The parts of a sentence with one number each. "Without the data, the rate is 90.9 %": what stands alone in front, or behind, belongs to the number beside it. */
function piecesOf(sentence: string): string[] {
  const cut = joined(sentence.split(/(?<=\S)(?:[,;]\s+|\s+(?=(?:và|còn|xuống|and|while|but|nhưng|trong\s+khi|to)\s))/iu).filter(Boolean));
  const out: string[] = [];
  let ahead = "";
  const numbered = cut.map(p => numbersIn(p).length > 0), alone = cut.map((p, i) => !numbered[i] && CONDITION(p));
  // "81 %, without it, and 19 %, with it": every condition follows its number.
  const behind = numbered.indexOf(true) < alone.indexOf(true) && alone.lastIndexOf(true) > numbered.lastIndexOf(true);
  for (const [i, piece] of cut.entries()) {
    const says = CONDITION(piece) || /[\u{F0000}-\u{FFFFD}]/u.test(piece);
    if (numbersIn(piece).length) {
      const next = cut[i + 1];
      // "With the data, it fell from A to B": the condition is that of B.
      if (ahead && next && /(?:từ|from)\s*[-−]?\d[^\s]*\s*(?:%|percent)?[^\d]*$/iu.test(piece) && /^(?:xuống|còn|to)\s/iu.test(next) && numbersIn(next).length) { out.push(piece); cut[i + 1] = `${ahead} ${next}`; }
      else out.push(ahead && !TO_INSIDE.test(piece) ? `${ahead} ${piece}` : piece);
      ahead = "";
    } else if (says && behind && out.length && !CONDITION(out.at(-1)!)) out[out.length - 1] += ` ${piece}`;
    else if (says) ahead = `${ahead} ${piece}`.trim();
  }
  return IN_ORDER.test(sentence) ? [] : out;
}
/** Two numbers of a change in one part. */
const TO_INSIDE = /\d[^\d]*(?:xuống|đến|tới|lên|→|->)[^\d]*\d/iu;

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The ways an answer can name a column: whole, by its code ("C0"), or by what follows the code. One plain word names nothing. */
function namesOf(column: string): string[] {
  const m = /^([\p{L}]{1,3}\d+)\s*[:.–-]\s*(.+)$/u.exec(column);
  return (m ? [column, m[2], m[1]] : [column]).filter(n => /\s/.test(n) || /^\p{L}{1,3}\d+$/u.test(n));
}
const naming = (name: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, "giu");

const tableRows = (evidence: readonly NumberEvidence[]) => [...new Map(evidence.flatMap(e => { const r = rowOf(e.section); return r ? [[r.table + r.text, r] as const] : []; })).values()];
/** The rows closest to the question, those with a cell for its conditions first; for an interval, the interval that follows the measure. */
function closest(rows: Row[], question: string, fits: (r: Row) => boolean) {
  const score = asked(rows, question), interval = asksInterval(question);
  const near = rows.filter(fits).sort((a, b) => score.get(b)! - score.get(a)!).flatMap(r => {
    if (!interval || hasRange(r)) return [r];
    const next = intervalOf(r, rows);
    return next ? [r, next] : [r];
  });
  const found = [...new Set(near)].map(row => {
    const columns = askedColumns(question, row.cells.slice(1).map(c => c.column)), named = [...new Set([...columns.wanted.length ? startOf(question, columns) : [], ...columns.wanted.flat()])];
    const cells = named.flatMap(name => row.cells.slice(1).filter(c => c.column === name));
    return { row, cells: cells.filter(c => /\d/.test(c.text)), blank: cells.filter(c => !/\d/.test(c.text)) };
  });
  const exact = found.filter(f => f.cells.length && (!interval || hasRange(f.row)));
  const ranges = interval ? found.filter(f => hasRange(f.row)) : [];
  return (exact.length ? exact : ranges.length ? ranges : found).slice(0, 2);
}
/** The row asked about has no value under the condition asked about ("n/a"): that is then the answer. */
export function numbersBlank(evidence: readonly NumberEvidence[], question: string): boolean {
  const rows = tableRows(evidence), score = asked(rows, question), near = closest(rows, question, r => score.get(r)! > 0);
  return near.some(f => f.blank.length) && near.every(f => !f.cells.length);
}
/** Words of the question the document does not have. Only when both are in one language does that mean anything. */
function unknownWords(all: string, rows: Row[], question: string): string[] {
  if (overlap([all], question) < 0.6) return [];
  const known = meanings(`${all}\n${rows.map(r => r.table).join("\n")}`);
  return [...meanings(question.split("\n").at(-1)!)].filter(w => !known.has(w) && !/\d/.test(w) && !FILLER.has(w) && !LINKING.has(w));
}
/** "The document does not say", while it has a row for the measure and a column for the condition that were asked about. */
function refusedThough(evidence: readonly NumberEvidence[], question: string): NumberIssue[] {
  const rows = tableRows(evidence), all = nfc(evidence.map(e => e.text).join("\n")), score = asked(rows, question);
  const last = nfc(question).split("\n").at(-1)!, interval = asksInterval(question);
  if (!interval && !asksChange(question) && !/bao\s+nhiêu|mức\s+nào|mấy|\bhow\s+(?:many|much|often)|\b(?:rate|percentage|share|number)\b|\bwhat\s+(?:is|was|are|were)\s+the\b|tỷ\s+lệ/iu.test(last)) return [];
  if (unknownWords(all, rows, question).length || unknownIn(question, `${all}\n${rows.map(r => r.table).join("\n")}`).length || rows.some(r => askedColumns(question, r.cells.slice(1).map(c => c.column)).unmet && score.get(r)! > 0) || [...last.matchAll(NAME)].some(([n]) => n.length > 2 && !all.toLowerCase().includes(n.toLowerCase())) || foreignIn(question).some(n => !all.toLowerCase().includes(n.toLowerCase()))) return [];
  const best = closest(rows, question, r => score.get(r)! > 0).map(f => f.cells.length || !interval || !hasRange(f.row) ? f : { ...f, cells: f.row.cells.slice(1).filter(c => /\d/.test(c.text)) }).find(f => f.cells.length && (!interval || hasRange(f.row)));
  return best ? [{ kind: "refusal", value: best.row.label, detail: `The document has the row "${best.row.label}" with ${best.cells.map(c => `"${c.column}" = ${c.text}`).join(" and ")}. If that is the measure asked about, answer with it. If it is another measure, say again that the document does not give it.` }] : [];
}

/** `before`: what did not fit in the answer this one replaces. */
export function checkNumbers(evidence: readonly NumberEvidence[], question: string, answer: string, before: readonly NumberIssue[] = []): NumberIssue[] {
  const answered = nfc(answer), known = numbersIn(question), interval = asksInterval(question);
  const written = numbersIn(answer), totals = written.filter(c => isTotalOf(answered, written, c)), stated = written.filter(c => !totals.includes(c));
  if (!stated.length) return refuses(answer) || asksChange(question) ? refusedThough(evidence, question) : [];
  const rows = tableRows(evidence);
  const places: Place[] = [
    ...rows.flatMap(row => row.cells.flatMap(c => placesIn(c.text, { row, column: c.column }, /%|percent|phần\s+trăm/iu.test(`${c.column} ${row.label} ${row.table}`)))),
    ...evidence.flatMap(e => rowOf(e.section) ? [] : placesIn(e.text)),
  ];
  const all = evidence.map(e => nfc(e.text)).join("\n"), score = asked(rows, question);
  // "3.3 times as much" is in no document: held to the two values of the answer it comes from, which are checked themselves.
  const standsFor = (c: Claim) => places.filter(p => !p.range && same(p.values, c.values) && (!c.percent || p.percent));
  const derived = derivationsIn(answered, stated, standsFor).filter(d => d.from || d.wrong && !(d.kind === "ratio" ? timesIn(evidence.map(e => e.text), d.c) : standsFor(d.c).length));
  const claims = stated.filter(c => !derived.some(d => d.c === c));
  // An answer can give an interval beside the value; one of nothing but intervals is no answer to a question about the value.
  const wantsRange = ASKS_RANGE.test(nfc(question).replace(NO_RANGE, " ")) || ASKS_RANGE.test(nfc(answer).replace(NO_RANGE, " ")) && claims.some(c => places.some(p => !p.range && same(p.values, c.values) && (!p.row || p.row.cells[0]?.column !== p.column && score.get(p.row)! > 0)));
  const issues: NumberIssue[] = [], text = answered, someRow = rows.some(r => (score.get(r) ?? 0) > 0);
  /** What stands between two numbers, without "of 234". */
  const betweenOf = (a: Claim, b: Claim) => { const t = totals.find(o => o.start >= a.end && o.end <= b.start); return t ? `% ${text.slice(t.end, b.start)}` : text.slice(a.end, b.start); };
  const say = (c: Claim, kind: NumberIssue["kind"], detail: string, label?: string) => { const value = c.raw + (c.percent ? "%" : ""); if (!issues.some(i => i.value === value && i.kind === kind)) issues.push({ kind, value, detail, ...(label ? { label } : {}) }); };
  for (const d of derived) if (d.wrong) say(d.c, d.wrong.kind, d.wrong.detail);
  const found = new Map<Claim, Place[]>();
  for (const c of claims) {
    if (known.some(k => same(k.values, c.values)) || (LEVEL.test(text.slice(0, c.start)) || LEVEL_BEFORE.test(text.slice(c.end))) && rows.some(r => numbersIn(r.label).some(n => same(n.values, c.values)))) continue;
    const at = places.filter(p => same(p.values, c.values) && (!/^[-−]/.test(c.raw) || p.negative));
    if (!at.length) {
      if (!c.percent && c.values.some(v => spelled(all, v))) continue;
      if (asksDifference(question) && differenceOf(c, rows.filter(r => score.get(r)! > 0 || !someRow), r => askedColumns(question, r.cells.slice(1).map(x => x.column)).wanted)) continue;
      if (asksRatio(question) && isTimes(answered, c) && differenceOf(c, rows.filter(r => score.get(r)! > 0 || !someRow), r => askedColumns(question, r.cells.slice(1).map(x => x.column)).wanted, true)) continue;
      say(c, "absent", `${c.raw}${c.percent ? "%" : ""} is not in the extracts.`);
      continue;
    }
    const fits = c.percent ? at.filter(p => p.percent) : at;
    if (!fits.length) { say(c, "unit", `${c.raw} is in the extracts, but not as a percentage.`); continue; }
    const others = (p: Place) => claims.some(o => o !== c && p.range && placesIn(p.range).some(e => same(e.values, o.values) && !same(e.values, c.values)));
    if (!wantsRange && fits.every(p => p.range && !others(p))) { say(c, "bound", `${c.raw} is only one end of the range "${fits[0].range}", not the value itself.`); continue; }
    found.set(c, fits);
  }
  // "From 6 – 11 % to 7 – 12 %" for a rate: the intervals of it, read whole from the row that is called an interval.
  const ofInterval = (p: Place) => !!p.range && !!p.row && INTERVAL.test(`${p.row.label} ${p.column}`);
  if (!interval && !ASKS_RANGE.test(nfc(question).replace(NO_RANGE, " ")) && found.size && [...found.values()].every(at => at.every(ofInterval)))
    for (const [c, at] of found) say(c, "bound", `${c.raw} is an end of the interval "${at[0].range}", and the question asks for the value itself.`);
  const cellsOf = (c: Claim) => (found.get(c) ?? []).filter((p): p is Cell => !!p.row && !!p.column && p.row.cells[0]?.column !== p.column);
  // 0.0 % stands in many rows: where one of them is the row asked about, it is held to that one.
  for (const [c, at] of found) { const its = at.filter(p => p.row && score.get(p.row)! > 0); if (its.length) found.set(c, [...its, ...at.filter(p => !p.row)]); }
  const inRows = (c: Claim) => { const at = found.get(c) ?? []; return at.length && at.every(p => p.row) ? at as (Place & { row: Row })[] : []; };
  const wrongRow = (c: Claim, at: (Place & { row: Row })[]) => say(c, "row", `${c.raw} belongs to "${at[0].row.label}", which is another measure than the one asked about.`);

  for (const c of found.keys()) {
    const at = cellsOf(c), other = at.length && at.every(p => otherSide(question, p.row, rows)) ? otherSide(question, at[0].row, rows) : undefined;
    if (other) say(c, "row", `${c.raw} belongs to "${at[0].row.label}", which is about what is ${other}, and the question is about what is not.`);
  }
  // A table counts them all, unless it says that it leaves some out.
  if (LEAVES_OUT.test(nfc(question).split("\n").at(-1)!)) for (const c of found.keys()) {
    const at = cellsOf(c);
    if (at.length && at.length === found.get(c)!.length && at.every(p => !LEFT_OUT.test(`${p.row.label} ${p.column} ${p.row.table}`))) say(c, "condition", `${c.raw} is the value with nothing left out, and the question leaves something out.`);
  }

  // Every number from rows the question is not about, while the same table has a row it is about.
  const tabled = [...found.keys()].filter(c => inRows(c).length);
  // A right value can stand in the text as well.
  const right = [...found.values()].filter(at => at.some(p => p.row && (score.get(p.row) ?? 0) > 0));
  if (!right.length && someRow) for (const c of tabled) { const at = inRows(c); wrongRow(c, at); }
  // One right number does not make the one beside it right, unless the answer says itself that it is of another row.
  else if (right.length) for (const c of tabled) {
    const at = inRows(c), sentence = sentenceAt(text, c.start);
    if (at.some(p => (score.get(p.row) ?? 0) > 0) || !rows.some(r => at.some(p => p.row.table === r.table) && score.get(r)! > 0)) continue;
    // Its row can be named in the question by a word of its own, less plainly than the others.
    const words = meanings(question), covered = new Set(rows.filter(r => score.get(r)! > 0).flatMap(r => [...meanings(r.label)]));
    if (at.some(p => [...meanings(p.row.label)].some(w => words.has(w) && !FILLER.has(w) && !covered.has(w)))) continue;
    const said = meanings(sentence), label = [...meanings(at[0].row.label.replace(/\([^)]*\)/gu, " "))].filter(w => !FILLER.has(w));
    if (!label.length || !label.every(w => said.has(w))) wrongRow(c, at);
  }

  for (let i = 1; i < claims.length; i++) {
    const [a, b] = [claims[i - 1], claims[i]], between = betweenOf(a, b);
    if (!TO.test(between)) continue;
    // The answer's own word for the change comes before the question's.
    const sentence = text.slice(Math.max(0, ...[...text.slice(0, a.start).matchAll(/[.!?\n]\s/g)].map(m => m.index + 1)), a.start) + between;
    // "It fell from 29 up to 69": the verb says which way, whatever stands between the two.
    const verb = LEADS.exec(text.slice(0, a.start))?.[1];
    const falls = FALLS.test(verb ?? sentence), rises = RISES.test(verb ?? sentence), asks = nfc(question);
    const down = falls !== rises ? falls : FALLS.test(asks) !== RISES.test(asks) ? FALLS.test(asks) : undefined;
    const [x, y] = [a.values[0], b.values[0]];
    const oneRange = [...found.get(a) ?? []].some(p => p.range && placesIn(p.range).some(e => same(e.values, b.values)));
    if (!oneRange && down !== undefined && x !== y && (x > y) !== down) say(a, "direction", `From ${a.raw} to ${b.raw} is ${x > y ? "a decrease" : "an increase"}, which is the opposite of what the sentence says.`);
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
  for (const piece of masked.split(/(?<=[.;])\s+|\n+/u).flatMap(piecesOf)) {
    const [only, ...more] = numbersIn(piece);
    if (!only || more.length) continue;
    // A column named in the answer ("C1: data, no labels") says itself which one is meant; its words are no claim of their own.
    const columns = names.filter((_, i) => piece.includes(mark(i)));
    const lacks = WITHOUT.test(piece), has = WITH.test(piece.replace(new RegExp(WITHOUT, "giu"), " "));
    // "With the lining but without a fan", "without and with it, respectively": no single side to hold the number to.
    if (!columns.length && lacks && has) continue;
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
  // The conditions the question itself names, against the columns the numbers were read from.
  const read = [...found.keys()].flatMap(c => { const at = found.get(c)!.filter((p): p is Place & { row: Row; column: string } => !!p.row && !!p.column && p.row.cells[0]?.column !== p.column); return at.length ? [{ c, at }] : []; });
  const ends = (c: Claim, o: Claim) => found.get(c)!.some(p => p.range && placesIn(p.range).some(e => same(e.values, o.values)) && placesIn(p.range).some(e => same(e.values, c.values)));
  if (asksInterval(question) && found.size) {
    const taken = [...found.keys()];
    for (const c of taken) if (!taken.some(o => o !== c && ends(c, o))) say(c, "bound", `The question asks for an interval, and ${c.raw} is not an end of one together with another number of the answer.`);
  }
  if (read.length && !issues.some(i => i.kind === "condition")) {
    const table = read[0].at[0].row.table, columns = [...new Set(rows.filter(r => r.table === table).flatMap(r => r.cells.slice(1).map(c => c.column)))];
    const columnsAsked = askedColumns(question, columns), { wanted, against } = columnsAsked, base = startOf(question, columnsAsked);
    const from = (r: typeof read[number], names: readonly string[]) => r.at.some(p => names.some(n => sameColumn(n, p.column)));
    const change = claims.flatMap((c, i) => i && TO.test(betweenOf(claims[i - 1], c)) ? [[claims[i - 1], c]] : []);
    const start = (c: Claim) => change.some(([a]) => a === c) || asksChange(question) && /(?:từ|from)\s+(?:mức\s+)?$/iu.test(text.slice(0, c.start)), missing = wanted.filter(names => !read.some(r => from(r, names)));
    const outside = read.filter(r => !wanted.some(names => from(r, names)));
    // Where a change starts is often left unsaid ("it fell to 27.3 % with the data"), so its end is what is held to the question.
    const wrong = missing.length ? (outside.filter(r => !start(r.c)).length ? outside.filter(r => !start(r.c)) : outside)
      : !wanted.length && against.length && read.every(r => r.at.every(p => against.some(n => sameColumn(n, p.column)))) ? read : [];
    for (const r of wrong) say(r.c, "condition", `${r.c.raw} is the value for "${r.at[0].column}"${missing[0] ? `, and the question asks about "${missing[0][0]}"` : ", which is not the condition the question asks about"}.`, r.at[0].row.label);
    const first = base.length ? read.find(r => start(r.c)) : undefined;
    if (first && !from(first, base)) say(first.c, "condition", `The question compares with "${base[0]}", and ${first.c.raw} is the value for "${first.at[0].column}".`);
  }
  // Neither end of "compared with only the lining, adding a fan" is the column without a lining, whatever the language of the table.
  if (startsFromOne(question)) for (const r of read) {
    const { wanted } = askedColumns(question, r.at[0].row.cells.slice(1).map(c => c.column));
    if (r.at.every(p => lacksAll(p.column) && !wanted.some(w => w.includes(p.column))) && !issues.some(i => i.value.startsWith(r.c.raw)))
      say(r.c, "condition", `${r.c.raw} is the value for "${r.at[0].column}", and the question starts from where one thing is there already, not from where it is missing.`, r.at[0].row.label);
  }
  if (asksChange(question) && !issues.length && found.size && !/không\s+(?:thay\s+)?đổi|giữ\s+nguyên|\b(?:unchanged|the\s+same)\b/iu.test(text)) {
    const [only, ...others] = [...found.keys()];
    if (others.every(o => same(o.values, only.values))) say(only, "change", `The question asks from which value to which value. ${only.raw} is only one of the two.`);
  }
  const reads: Read[] = [...found.keys()].flatMap(c => { const at = cellsOf(c); return at.length ? [{ c, at }] : []; });
  const tableOf = reads[0]?.at[0].row.table, columnsThere = [...new Set(rows.filter(r => r.table === tableOf).flatMap(r => r.cells.slice(1).map(c => c.column)))];
  const sought = askedColumns(question, columnsThere);
  const clean = (c: Claim) => !issues.some(i => i.value.startsWith(c.raw));
  if (!interval) for (const d of notTheExtreme(question, reads, rows, r => score.get(r)! > 0, askedColumns(nfc(question).split("\n").at(-1)!, columnsThere).wanted)) if (clean(d.c)) say(d.c, "extreme", d.detail);
  for (const d of belongTogether(text, reads, rows)) if (clean(d.c)) say(d.c, "row", d.detail);
  for (const d of leftOut(question, reads, rows)) if (!issues.length && !wantsRange) say(d.c, "missing", d.detail);
  if (!asksChange(question) && !interval && !asksDifference(question)) {
    const own = askedColumns(text.split("\n").at(-1)!, columnsThere).wanted;
    // In order as the answer names them; one that names none keeps the order of the question.
    const order = own.length === reads.length && IN_ORDER.test(text) ? own : own.length ? [] : sought.wanted;
    if (!issues.length) for (const d of outOfOrder(reads, order)) say(d.c, "order", d.detail);
    const left = !wantsRange && sought.wanted.length > 1 && reads.length ? sought.wanted.filter(names => !reads.some(r => r.at.some(p => names.some(n => sameColumn(n, p.column))))) : [];
    if (left.length && !issues.length && !HAY.test(nfc(question).split("\n").at(-1)!)) say(reads[0].c, "missing", `The question also asks about "${left[0][0]}", and the answer gives no value for it.`);
  }
  if (!interval) for (const [c, at] of found) if (!at.some(p => p.row) && clean(c)) { const beside = besideInText(c, claims, evidence.flatMap(e => rowOf(e.section) ? [] : [e.text]), question); if (beside) say(c, "row", beside); }
  // "Returned orders" asked, "late orders" read: a word the document does not have, and a row that says something else instead.
  if (read.length) {
    // An answer that says itself which other row it read from does not pass it off as what was asked. Asked again because
    // the document has no such measure, it was to say so, and another row is no answer.
    const said = new Set([...meanings(question.split("\n").at(-1)!), ...before.some(i => i.kind === "measure") ? [] : meanings(text)]), unknown = unknownWords(all, rows, question);
    for (const r of unknown.length ? read : []) {
      const others = r.at.map(p => { const label = [...meanings(p.row.label)].filter(w => !FILLER.has(w)); return label.filter(w => !said.has(w)).length / (label.length || 1); });
      const asks = meanings(question.split("\n").at(-1)!), apart = r.at.every(p => { const label = [...meanings(p.row.label)].filter(w => !FILLER.has(w)); return label.length > 0 && label.filter(w => !asks.has(w)).length / label.length >= 0.4; });
      // Named openly, it is still not what was asked about, unless the answer says that too, or the question asks which row it is.
      if (Math.min(...others) < 0.4 && apart && !saysNone(text) && !text.split(/(?<=[.!?;])\s+|\n+/u).some(refuses) && !WHICH.test(nfc(question).split("\n").at(-1)!))
        say(r.c, "unmatched", `The document has nothing called "${unknown.join(" ")}", and ${r.c.raw} is the value of "${r.at[0].row.label}".`);
      if (Math.min(...others) >= 0.4) say(r.c, "measure", `${r.c.raw} is the value of "${r.at[0].row.label}". The document has nothing called "${unknown.join(" ")}", so it may not give what was asked.`);
    }
  }
  // A number given to a name the document never mentions: "the rate in Vue.js was 27.3 %".
  if (found.size) for (const [name] of nfc(question).matchAll(NAME)) {
    const has = (s: string) => s.toLowerCase().includes(name.toLowerCase());
    if (name.length < 3 || has(all) || !has(text) || rows.some(r => has(r.table)) || issues.some(i => i.value === name)) continue;
    issues.push({ kind: "name", value: name, detail: `"${name}" is not in the extracts, so no number of the extracts can be given for it.` });
  }
  // The same for a name in small letters, when no row the question is about was read: the total is not the value of what is missing.
  if (![...found.values()].some(at => at.some(p => p.row && (score.get(p.row) ?? 0) > 0)) && found.size) for (const name of foreignIn(question)) {
    const has = (s: string) => s.toLowerCase().includes(name.toLowerCase());
    if (has(all) || !has(text) || rows.some(r => has(r.table)) || issues.some(i => i.value === name)) continue;
    issues.push({ kind: "name", value: name, detail: `"${name}" is not in the extracts, so no number of the extracts can be given for it.` });
  }
  // "Measure = Late boats | No notice = 11 | Notice = 7": the row, not an answer to which of its values was asked about.
  if (!issues.length && reads.length > 1 && /\S = [^|\n]*\d[^|\n]*\| [^|\n]+ = /u.test(text) && (!sought.wanted.length || reads.some(r => !sought.wanted.some(names => r.at.some(p => names.includes(p.column)))))) say(reads[0].c, "copied", "It copies a row of the table. Say only the value that is asked about.");
  // The table has the very row and column by name, and the number is another one, found somewhere in the text.
  if (!issues.length && found.size && !interval && !wantsRange && !asksDifference(question) && !saysNone(text) && !LEAVES_OUT.test(nfc(question).split("\n").at(-1)!)) {
    const words = meanings(question), whole = (r: Row) => { const own = [...meanings(r.label.replace(/\([^)]*\)/gu, " "))].filter(w => !/\d/.test(w) && !FILLER.has(w)); return own.length > 0 && own.every(w => words.has(w)); };
    const near = closest(rows, question, r => score.get(r)! > 0).filter(f => whole(f.row)), cells = near.flatMap(f => f.cells);
    if (cells.length && !claims.some(c => cells.some(x => placesIn(x.text).some(p => same(p.values, c.values))))) { const [c] = found.keys(); say(c, "row", `The table gives ${cells[0].text} for "${near[0].row.label}" under "${cells[0].column}", not ${c.raw}.`); }
  }
  // The interval of a difference between two conditions does not stand under one of them.
  if (interval && OF_DIFFERENCE.test(nfc(question).split("\n").at(-1)!)) for (const [c, at] of found)
    if (at.length && at.every(p => p.row && !OF_DIFFERENCE.test(`${p.row.label} ${p.column} ${p.row.table}`)) && !issues.some(i => i.value.startsWith(c.raw))) say(c, "row", `${c.raw} is an end of the interval for "${at[0].column}" alone, and the question asks for the interval of a difference between two of them.`);
  // An interval of a text that was worked out in another way than usual, which the question does not say.
  if (!issues.length && interval && !OTHERWISE.test(nfc(question))) for (const c of found.keys()) {
    // The same digits can stand in a table: what counts is where both ends of the interval stand together.
    const both = found.get(c)!.filter(p => p.range && claims.some(o => o !== c && placesIn(p.range!).some(e => same(e.values, o.values) && !same(e.values, c.values))));
    const its = !both.length || both.some(p => p.row) ? [] : evidence.filter(e => !rowOf(e.section)).flatMap(e => nfc(e.text).split(/(?<=[.!?;])\s+/u)).filter(s => both.some(p => s.includes(p.range!)));
    if (its.length && its.every(s => OTHERWISE.test(s))) say(c, "unmatched", `${c.raw} is of an interval worked out in another way: "${its[0].slice(0, 160)}".`);
  }
  // Nothing against the numbers themselves, but the question names something the document has nothing for: said beside the answer, never made into another one.
  if (!issues.length && found.size && !saysNone(text)) {
    const none = unknownIn(question, `${all}\n${rows.map(r => r.table).join("\n")}`), [first] = found.keys();
    if (none.length) say(first, "unmatched", `The extracts have nothing called "${none.join(" ")}".`);
    else if (sought.unmet && !asksChange(question)) say(first, "unmatched", "No column of the table has the condition of the question.");
  }
  return issues;
}
/** The part of an answer that says what the document does not give. */
const saysNone = (text: string) => /(?<!\p{L})(?:không|chưa)\s+(?:\p{L}+\s+){0,2}(?:có|nêu|cung\s+cấp|đề\s+cập|tìm\s+thấy|ghi|nói)(?!\p{L})[^.]*(?:thông\s+tin|số\s+liệu|dữ\s+liệu\s+(?:về|cho)|trong\s+(?:tài\s+liệu|bảng))|\b(?:does|do|did|is|are)(?:\s+not|n['’]t)\s+(?:give|say|state|mention|cover|include|contain|provide|provided|given|stated)\b/iu.test(text);
const WHICH = /(?<!\p{L})(?:(?<!mức\s|lúc\s|khi\s|thế\s)nào|ai|which|who)(?!\p{L})/iu;
const HAY = /(?<!\p{L})(?:hay|hoặc|or|nào|which|than|hơn|chênh)(?!\p{L})/iu;
const sentenceAt = (text: string, at: number) => { const from = Math.max(0, ...[...text.slice(0, at).matchAll(/[.;!?\n]\s/gu)].map(m => m.index + 1)), end = /[.;!?](?:\s|$)|\n/u.exec(text.slice(at)); return text.slice(from, end ? at + end.index : undefined); };

/** The numbers of an answer that stand under the conditions the question names, when it names any. */
export function numbersAsked(evidence: readonly NumberEvidence[], question: string, answer: string): Claim[] {
  const rows = tableRows(evidence);
  return numbersIn(answer).filter(c => rows.some(r => {
    const cells = r.cells.slice(1), { wanted } = askedColumns(question, cells.map(x => x.column));
    return cells.some(x => wanted.some(w => w.includes(x.column)) && placesIn(x.text).some(p => same(p.values, c.values)));
  }));
}

/**
 * Whether a second answer can stand without a note. That nothing speaks against it is not enough: a number of a row the
 * question does not lead to looks just as good. Each number has to stand in a row and column that were asked about, or in a
 * sentence that is plainly about it; or it is the first answer put right, with the same numbers or from the same row.
 */
export function numbersSettled(evidence: readonly NumberEvidence[], question: string, first: string, second: string, doubts: readonly NumberIssue[]): boolean {
  const rows = tableRows(evidence), score = asked(rows, question), known = numbersIn(question), last = nfc(question).split("\n").at(-1)!;
  const places = [...rows.flatMap(row => row.cells.flatMap(c => placesIn(c.text, { row, column: c.column }, inPercent(row)))), ...evidence.flatMap(e => rowOf(e.section) ? [] : placesIn(e.text))];
  const of = (answer: string) => { const all = numbersIn(answer), text = nfc(answer), derived = derivationsIn(text, all, c => places.filter(p => !p.range && same(p.values, c.values))); return all.filter(c => !derived.some(d => d.c === c && d.from && !d.wrong) && !known.some(k => same(k.values, c.values)) && !isTotalOf(text, all, c) && !LEVEL.test(text.slice(0, c.start)) && !LEVEL_BEFORE.test(text.slice(c.end))); };
  const before = of(first), now = of(second);
  if (!now.length) return true;
  // The numbers were never in doubt, only what was said about them.
  if (now.every(c => before.some(b => same(b.values, c.values))) && doubts.every(d => ["direction", "copied", "order", "change", "missing"].includes(d.kind))) return true;
  const cells = (c: Claim) => rows.flatMap(row => row.cells.slice(1).filter(x => placesIn(x.text).some(p => same(p.values, c.values))).map(x => ({ row, column: x.column })));
  const fits = (p: { row: Row; column: string }) => { const { wanted, against } = askedColumns(question, p.row.cells.slice(1).map(c => c.column)); return wanted.length ? asksChange(question) || wanted.some(w => w.some(n => sameColumn(n, p.column))) : !against.includes(p.column); };
  const from = new Set(before.flatMap(c => cells(c).map(p => p.row))), rowKept = !doubts.some(d => ["row", "measure", "name", "absent", "bound", "unit"].includes(d.kind));
  const asks = [...meanings(withoutConditions(last))].filter(w => !FILLER.has(w) && !LINKING.has(w) && !/\d/.test(w)), leavesOut = LEAVES_OUT.test(last);
  const inProse = (c: Claim) => evidence.filter(e => !rowOf(e.section)).some(e => nfc(e.text).split(/(?<=[.!?;])\s+/u).some(s => {
    if (!numbersIn(s).some(n => same(n.values, c.values)) && !placesIn(s).some(p => same(p.values, c.values))) return false;
    const has = meanings(s), shared = asks.filter(w => has.has(w)).length;
    return leavesOut ? LEFT_OUT.test(s) && shared > 0 : shared > 1 && shared >= asks.length * 0.5;
  }));
  const led = (p: { row: Row; column: string }) => score.get(p.row)! > 0 || rowKept && from.has(p.row);
  // "With the notes, and before that?": the second value stands in the same row, under a column the question names by "before" only.
  const anchors = new Set(leavesOut ? [] : now.flatMap(c => cells(c).filter(p => led(p) && fits(p)).map(p => p.row)));
  return now.every(c => !leavesOut && cells(c).some(p => led(p) && (fits(p) || anchors.has(p.row))) || inProse(c));
}

/** Told to the model once more: what does not fit, and the rows of the document the question is about. */
export function numberCorrection(issues: readonly NumberIssue[], evidence: readonly NumberEvidence[], question: string): string {
  const language = inVietnamese(question) ? "in Vietnamese" : "in the language of the question";
  const rows = evidence.flatMap(e => rowOf(e.section) ?? []), score = asked(rows, question);
  // Without a row that shares words with the question (another language), the one the answer itself read from.
  const about = rows.some(r => score.get(r)! > 0) ? (r: Row) => score.get(r)! > 0 : (r: Row) => issues.some(i => i.label === r.label);
  // The document has no such measure or name: a row shown here would be taken for the answer.
  const found = issues.some(i => i.kind === "measure" || i.kind === "name") ? [] : closest(rows, question, about), near = found.map(f => f.row);
  const cells = found.flatMap(f => [...f.cells, ...f.blank].map(c => `- "${f.row.label}" for "${c.column}": ${c.text}`));
  // Offered only when it can be true: told of a way out, a small model takes it beside the right numbers.
  const absent = issues.some(i => ["absent", "unit", "bound", "row", "measure", "name"].includes(i.kind));
  return [
    question.split("\n").at(-1)!,
    "",
    "An earlier answer to this did not agree with the document:",
    ...issues.filter(i => i.kind !== "unmatched").map(i => `- ${i.detail}`),
    ...(near.length ? ["Rows of the document about this question:", ...near.map(r => `"${r.text}"`)] : []),
    ...(cells.length ? ["What these rows give for the conditions in the question:", ...new Set(cells)] : []),
    `Answer the question ${language}, in one or two full sentences. Say which measure it is, and for each number which condition or group it belongs to.${asksChange(question) ? " Give both values of the change, the one it starts from first." : ""}${absent ? " If the document does not give it, say only that the document does not give it, without a number." : ""}`,
  ].join("\n");
}

/** What a small model needs to know to read `Column = value`; only when a table is among the extracts. */
export function numberGuidance(evidence: readonly NumberEvidence[]): string {
  return evidence.some(e => rowOf(e.section))
    ? " A line with \" | \" is one row of a table: each part is \"column = value\". Take a number only from the row of the measure that is asked about and the column of the condition that is asked about, and say which condition each number belongs to. An interval is not the value." : "";
}
