// What a right number can still be wrong about: it is not the highest, it is the other row's, two of them are swapped,
// or the document has nothing for a name in the question. Each function tells one of these for numbers already found. Pure.
import { inVietnamese } from "../../domain/mentor/answerFormat.js";
import { FILLER, INSTRUCTION, meanings } from "./documentSearch.js";
import { nfc, numbersIn, placesIn, same, type Claim, type Place, type Row } from "./numberPlaces.js";

export type Cell = Place & { row: Row; column: string };
/** A number of the answer with the value cells it can come from. */
export interface Read { c: Claim; at: Cell[] }
export interface Doubt { c: Claim; detail: string }

const lastLine = (question: string) => nfc(question).split("\n").at(-1)!;
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isTotal = (label: string) => /^\W*(?:mean|average|median|total|all|overall|sum|tổng|trung\s+bình|trung\s+vị|tất\s+cả|toàn\s+bộ|cả)(?!\p{L})/iu.test(label);

/** The value of a cell; an interval, or a cell without a number, has none. */
function valueIn(cell: string): number | undefined {
  const first = placesIn(cell)[0];
  return !first || first.range || first.values.length !== 1 && !/\d[.,]\d{3}/.test(cell) ? undefined : (first.negative ? -1 : 1) * first.values[0];
}

const HIGH = /(?:cao|nhiều|lớn|dài|đông|nặng|đắt)\s+nhất|\b(?:highest|largest|greatest|longest|biggest|maximum)\b|\b(?:which|what|who|where)\b[^?]*(?<!\bat\s)\bmost\b(?!\s+(?:recent|of|important|common))/iu;
const LOW = /(?:thấp|(?<!có\s+)ít|nhỏ|ngắn|nhẹ|rẻ)\s+nhất(?!\s+(?:là\s+)?(?:bao|mấy|\d))|\b(?:lowest|smallest|fewest|shortest|minimum)\b|(?<!\bat\s)\bleast\b/iu;
/** "Which condition has the most": a number of the right row or column that is not the most there. */
export function notTheExtreme(question: string, reads: readonly Read[], rows: readonly Row[], asked: (r: Row) => boolean, wanted: readonly string[][]): Doubt[] {
  const last = lastLine(question), high = HIGH.test(last), low = LOW.test(last);
  if (high === low) return [];
  const out: Doubt[] = [];
  for (const r of reads) for (const p of r.at.slice(0, 1)) {
    // The name of a measure can have the word itself: "highest score per class".
    if (HIGH.test(p.row.label) || LOW.test(p.row.label) || HIGH.test(p.column) || LOW.test(p.column)) continue;
    const across = !wanted.length && asked(p.row), down = wanted.length === 1 && !mentions(last, rows.filter(o => o.table === p.row.table)).length && wanted[0].includes(p.column);
    if (!across && !down) continue;
    const cells = across ? p.row.cells.slice(1).map(c => ({ name: c.column, text: c.text }))
      : rows.filter(o => o.table === p.row.table && !isTotal(o.label)).map(o => ({ name: o.label, text: o.cells.find(c => c.column === p.column)?.text ?? "" }));
    const known = cells.flatMap(c => { const v = valueIn(c.text); return v === undefined ? [] : [{ ...c, v }]; });
    if (known.length < 2 || !known.some(k => r.c.values.some(v => Math.abs(k.v) === Math.abs(v)))) continue;
    const top = known.reduce((a, b) => (high ? b.v > a.v : b.v < a.v) ? b : a);
    if (reads.some(o => o.c.values.some(v => Math.abs(v) === Math.abs(top.v)))) continue;
    out.push({ c: r.c, detail: `${r.c.raw} is not the ${high ? "highest" : "lowest"}: "${top.name}" has ${top.text}.` });
  }
  return out;
}

/** Where the rows of a table are called by name in a text; of names within one another, the longest. */
function mentions(text: string, rows: readonly Row[]) {
  const all = rows.flatMap(row => {
    const name = row.label.replace(/\([^)]*\)/gu, " ").replace(/\s+/gu, " ").trim();
    // "ArchTime (anchored)" is not what "ArchTime" alone means where another row is "ArchTime without anchoring".
    if (!/\p{L}{2}/u.test(name) || name !== row.label.trim() && rows.some(o => o !== row && o.table === row.table && nfc(o.label).toLowerCase().includes(name.toLowerCase()))) return [];
    return [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped(name)}(?![\\p{L}\\p{N}_])`, "giu"))].map(m => ({ row, from: m.index, to: m.index + m[0].length }));
  });
  return all.filter(m => !all.some(o => o !== m && o.from <= m.from && o.to >= m.to && o.to - o.from > m.to - m.from)).sort((a, b) => a.from - b.from);
}
const sentencesOf = (text: string) => { const out: { from: number; to: number }[] = []; let from = 0; for (const m of text.matchAll(/(?<=[.;!?])\s+|\n+/gu)) { out.push({ from, to: m.index }); from = m.index + m[0].length; } out.push({ from, to: text.length }); return out; };

/** "Ward A 9.4 % and ward B 7.2 %", when it is the other way round, or ward A with the value of ward C. */
export function belongTogether(answer: string, reads: readonly Read[], rows: readonly Row[]): Doubt[] {
  const text = nfc(answer), out: Doubt[] = [];
  for (const table of new Set(reads.flatMap(r => r.at.map(p => p.row.table)))) {
    // "71.4 % (95 % interval 64.0 to 79.5 %)": the row of an interval has no value to compare.
    const named = mentions(text, rows.filter(r => r.table === table && !r.cells.slice(1).some(c => placesIn(c.text)[0]?.range)));
    if (!named.length) continue;
    for (const s of sentencesOf(text)) {
      const here = named.filter(m => m.from >= s.from && m.to <= s.to);
      const numbers = reads.filter(r => r.c.start >= s.from && r.c.end <= s.to && r.at.every(p => p.row.table === table) && !named.some(m => r.c.start >= m.from && r.c.end <= m.to));
      if (!here.length || !numbers.length) continue;
      const said = meanings(text.slice(s.from, s.to)), even = here.length === numbers.length && here.length > 1;
      numbers.forEach((r, i) => {
        const before = here.filter(m => m.to <= r.c.start).at(-1), its = even ? here[i] : before ?? here.find(m => m.from >= r.c.end);
        const own = here.some(m => r.at.some(p => p.row === m.row));
        // Its own row is named too, and there are more names than numbers: no telling which name it goes with.
        if (!its || own && !even || r.at.some(p => p.row === its.row || p.range)) return;
        // Or named by a part of its name: "the kiln with no fan".
        const theirs = meanings(its.row.label);
        if (!own && r.at.some(p => [...meanings(p.row.label)].some(w => !FILLER.has(w) && !/\d/.test(w) && !theirs.has(w) && said.has(w)))) return;
        if (r.at.some(p => its.row.cells.some(c => c.column === p.column && /\d/.test(c.text)))) out.push({ c: r.c, detail: `${r.c.raw} is the value of "${r.at[0].row.label}", not of "${its.row.label}".` });
      });
    }
  }
  return out;
}
/** Two rows asked about by name, and a value for only one of them. */
export function leftOut(question: string, reads: readonly Read[], rows: readonly Row[]): Doubt[] {
  const last = lastLine(question);
  if (/(?<!\p{L})(?:hay|hoặc|nào|or|which|than|hơn|chênh)(?!\p{L})/iu.test(last) || asksDifference(last)) return [];
  for (const table of new Set(reads.flatMap(r => r.at.map(p => p.row.table)))) {
    const named = [...new Set(mentions(last, rows.filter(r => r.table === table)).map(m => m.row))];
    const read = reads.flatMap(r => r.at.filter(p => p.row.table === table));
    if (named.length < 2 || !read.some(p => named.includes(p.row))) continue;
    const missing = named.find(r => !read.some(p => p.row === r) && read.some(p => r.cells.some(c => c.column === p.column && /\d/.test(c.text))));
    if (missing) return [{ c: reads[0].c, detail: `The question also asks about "${missing.label}", and the answer gives no value for it.` }];
  }
  return [];
}

/** "Without and with it, respectively: B and A": each value has its condition, in the wrong order. `order` is the order they are named in. */
export function outOfOrder(reads: readonly Read[], order: readonly string[][]): Doubt[] {
  if (order.length < 2 || reads.length !== order.length) return [];
  const from = (r: Read, names: readonly string[]) => r.at.some(p => names.includes(p.column));
  const wrong = reads.filter((r, i) => !from(r, order[i]) && order.some(names => from(r, names)));
  return wrong.length ? [{ c: wrong[0].c, detail: `${wrong[0].c.raw} is the value for "${wrong[0].at[0].column}", and in this order it stands for "${order[reads.indexOf(wrong[0])][0]}".` }] : [];
}

/** "How much higher is A than B": the answer is worked out from two values. */
export const asksDifference = (question: string) => /(?:hơn|chênh(?:\s+lệch)?|kém|tăng|giảm)(?:\s+(?!từ)[^\s?]+){0,8}?\s+(?:bao\s+nhiêu|mấy)|chênh\s+lệch|\bdifference\b|\bby\s+how\s+(?:much|many)\b|\bhow\s+(?:much|many)\b[^?]*\b(?:more|less|higher|lower|fewer|longer|shorter)\b|\bpercentage\s+points?\b/iu.test(lastLine(question));
/** The number is the difference, or with `ratio` the quotient, of two cells the question is about: of one row, or of one column. */
export function differenceOf(claim: Claim, rows: readonly Row[], wanted: (r: Row) => readonly string[][], ratio = false): boolean {
  const digits = /[.,](\d+)$/.exec(claim.raw)?.[1].length ?? 0, worked = (a: number, b: number) => ratio ? Math.max(a, b) / Math.min(a, b) : Math.abs(a - b);
  const fits = (a?: number, b?: number) => a !== undefined && b !== undefined && a !== b && (!ratio || a > 0 && b > 0) && claim.values.some(v => Math.abs(worked(a, b) - Math.abs(v)) < 0.5 * 10 ** -digits + 1e-9);
  const of = (r: Row, name: string) => valueIn(r.cells.find(c => c.column === name)?.text ?? "");
  return rows.some(r => {
    const names = wanted(r);
    if (names.length > 1) return names.some((a, i) => names.slice(i + 1).some(b => a.some(x => b.some(y => fits(of(r, x), of(r, y))))));
    const columns = names.length ? names[0] : [];
    return columns.some(c => rows.some(o => o !== r && o.table === r.table && fits(of(r, c), of(o, c))));
  });
}

/** "64 % chose the call and 21 % the letter": the number of the clause the question is not about. */
export function besideInText(claim: Claim, answer: readonly Claim[], texts: readonly string[], question: string): string | undefined {
  const words = meanings(lastLine(question));
  for (const text of texts) for (const s of sentencesOf(nfc(text))) {
    const sentence = nfc(text).slice(s.from, s.to);
    const clauses = sentence.split(/\s*[;,]\s+|\s+(?=(?:and|but|while|whereas|và|còn|nhưng|trong\s+khi)\s)/iu).map(t => ({ numbers: numbersIn(t), words: [...meanings(t)].filter(w => !/\d/.test(w) && !FILLER.has(w)) })).filter(c => c.numbers.length);
    const own = clauses.filter(c => c.numbers.some(n => same(n.values, claim.values)));
    if (own.length !== 1 || clauses.length < 2) continue;
    const only = (c: typeof clauses[number]) => c.words.filter(w => words.has(w) && !clauses.some(o => o !== c && o.words.includes(w)));
    const other = clauses.find(c => c !== own[0] && only(c).length && c.numbers.some(n => n.percent === claim.percent) && !c.numbers.some(n => answer.some(a => same(a.values, n.values))));
    if (other && !only(own[0]).length) return `${claim.raw} is what the document gives for something else; for "${only(other).join(" ")}" it gives ${other.numbers[0].raw}.`;
  }
  return undefined;
}

/** A capital in the first word of a sentence says nothing. */
export const NAME = /(?<=[\s(“"'])(?<![.?!:;…]["”)]?\s+)(?:\p{Lu}[\p{L}\p{N}]*(?:[._-][\p{L}\p{N}]+)*|[\p{L}]+[._-]?\d[\p{L}\p{N}._-]*)(?<![._-])/gu;
/** Names in a Vietnamese question that are no Vietnamese word: those have one group of vowels ("angular", "react-admin"). */
export const foreignIn = (question: string) => !inVietnamese(question) ? [] : (lastLine(question).match(/(?<![\p{L}\p{N}._-])[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*(?![\p{L}\p{N}])/giu) ?? []).filter(w => w.length > 3 && ((w.match(/[aeiouy]+/giu) ?? []).length > 1 || !VIETNAMESE.test(w.toLowerCase())));

const PLACE = /(?<!\p{L})(?:with|without|for|among|in|on|at|during|under|using|ở|tại|trong|của|khi|cho|bằng|theo|trên|nhóm|với|qua|vào)(?!\p{L})/giu;
/** Words that point, count or order, and name nothing a document would have to have. */
const GENERAL = new Set("only just đó này kia ấy đây từng mọi tất cả toàn bộ mỗi những các lần lượt tương ứng tổng cộng khoảng lâu nhất hơn cao thấp nhiều ít lớn nhỏ vừa trước sau cùng loại nhóm phần trăm nêu nói báo cáo tài liệu kết quả thực tế hiện nay điều kiện trường hợp lúc được bị có không là thì mà cả hai ba một bản lượt giá trị trung bình tính ra đã đang sẽ đến từ đâu each every total overall whole report document table study results result there here one two three per average mean about respectively order most least highest lowest which who where when that this these those same other both all any case cases condition conditions group groups value values it its they them their be been being has have had by than more less much answer question but and or with without when if then about so còn nhưng và hay hoặc nếu vậy thế rồi dùng tăng giảm lên xuống thay đổi bằng chung riêng cách rise rose fall fell change changed increase decrease".split(" "));
/** A syllable that can be Vietnamese without a mark ("kho", "theo"). */
const VIETNAMESE = /^(?:[bcdghklmnpqrstvx]|ch|gh|gi|kh|ngh?|nh|ph|qu|th|tr)?[aeiouy]{1,3}(?:ch?|m|ng?|nh|p|t)?$/;
/** What the question names that the document, as far as it was found, has nothing for: "with an e-mail reminder", "in winter", "ward X". Only where both are in one language, or for a name. */
export function unknownIn(question: string, evidence: string): string[] {
  const all = nfc(evidence).toLowerCase(), last = lastLine(question).split(/(?<=[.!?;])\s+/u).map(s => s.split(/,\s+/u).filter(c => !INSTRUCTION.test(c)).join(", ")).filter(Boolean).join(" ");
  const names = [...[...last.matchAll(NAME)].map(([n]) => n).filter(n => n.length > 2), ...foreignIn(question)].filter(n => !all.includes(n.toLowerCase()) && !n.split(/[._-]/).every(w => w.length > 2 && all.includes(w.toLowerCase())));
  if (names.length) return [...new Set(names)];
  if (inVietnamese(question) && !inVietnamese(all)) return [];
  const known = meanings(all), stems = [...known].filter(w => w.length >= 5), has = (w: string) => known.has(w) || /^[a-z]{5,}$/.test(w) && stems.some(k => k.slice(0, 5) === w.slice(0, 5));
  const content = (s: string) => [...meanings(s)].filter(w => !/\d/.test(w) && !FILLER.has(w) && !GENERAL.has(w) && !new RegExp(`^${PLACE.source}$`, "iu").test(w));
  // Only words as they are written tell that both are in one language.
  const native = inVietnamese(question) ? (w: string) => VIETNAMESE.test(w) || inVietnamese(w) : () => true;
  const written = new Set(nfc(question).toLowerCase().match(/[\p{L}\d]+/gu) ?? []), words = content(question).filter(w => (written.has(w) || written.has(`${w}s`)) && native(w));
  if (!words.length || words.filter(has).length / words.length < 0.5) return [];
  const starts = [...last.matchAll(PLACE)];
  // Translated words are there beside the ones as written: a word is unknown only when none of its meanings is there.
  return [...new Set(starts.flatMap((m, i) => {
    const phrase = last.slice(m.index + m[0].length, starts[i + 1]?.index).split(/[,.;:?!]/)[0];
    return (phrase.toLowerCase().match(/[\p{L}\d]+/gu) ?? []).filter(w => content(w).length && native(w) && !content(w).some(has) && !translatedThere(phrase, w, has));
  }))];
}
/** The phrase has an English meaning that is there: "gọi điện" is the phone call of the document. */
const translatedThere = (phrase: string, word: string, has: (w: string) => boolean) => {
  const written = new Set(phrase.toLowerCase().match(/[\p{L}\d]+/gu) ?? []), added = [...meanings(phrase)].filter(w => !written.has(w) && !written.has(`${w}s`));
  return inVietnamese(word) && added.some(has);
};
