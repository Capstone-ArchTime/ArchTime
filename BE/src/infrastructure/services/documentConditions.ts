// Which columns of a table a question is about: "without the lining", "with the lining but no fan", "store North, last
// quarter". A column says what it has and what it lacks ("K1: lining, no fan"), and so does a question. Pure.
import { meanings } from "./documentSearch.js";

const nfc = (s: string) => s.normalize("NFC");
/** The code in front of a column name: "K1" of "K1: lining, no fan", or the whole of a column that is only a code. */
export const codeOf = (column: string) => /^\s*(\p{L}{1,3}\d+)\s*(?:[:.–-]|$)/u.exec(nfc(column))?.[1];
export const sameColumn = (a: string, b: string) => a === b || (!!codeOf(a) && codeOf(a) === codeOf(b));

const wordsOf = (s: string): string[] => nfc(s).toLowerCase().match(/[\p{L}\d]+/gu) ?? [];
interface Condition { /** Every word of the name, small ones too: "this month" and "last month" differ by one. */ words: string[]; has: Set<string>; lacks: Set<string> }
const LACKS = /^(?:no|not|without|w\/o|không|chưa)(?!\p{L})\s*(?:có|dùng|kèm|gắn)?/iu;
function conditionOf(column: string): Condition {
  const has = new Set<string>(), lacks = new Set<string>(), code = codeOf(column);
  const name = code ? nfc(column).replace(/^\s*\p{L}{1,3}\d+\s*[:.–-]?\s*/u, "") : nfc(column);
  for (const part of name.split(/[,;/]|(?<!\p{L})(?:and|but|và|nhưng)(?!\p{L})/iu).map(s => s.trim())) {
    const none = LACKS.exec(part);
    for (const word of meanings(none ? part.slice(none[0].length) : part.replace(/^(?:with|có)(?!\p{L})/iu, ""))) (none ? lacks : has).add(word);
  }
  return { words: wordsOf(name), has, lacks };
}

const VERB = "(?:có|lắp(?:\\s+đặt)?|dùng|sử\\s+dụng|kèm|gắn|thêm|được\\s+cung\\s+cấp|cung\\s+cấp)";
const MARKER = new RegExp(`(?<!\\p{L})(?:(?<no>(?:không|chưa)(?:\\s+(?:hề|được))?(?:\\s+${VERB})*|without|w/o|no)|(?<yes>${VERB}(?:\\s+${VERB})*|with))(?!\\p{L})`, "giu");
/** Where the thing a condition is about ends. */
const END = /[,.;:?!()]|(?<!\p{L})(?:thì|là|so\s+với|nhưng|mà|khi|nếu|xuống|từ|của|trong|ở|làm|lần\s+lượt|but|when|is|was|are|were|compared|than|versus|vs|to|from|in|did)(?!\p{L})|(?<!\p{L})(?:và|hoặc|hay|and|or)\s+(?=(?:khi|không|chưa|có|bản|ở|with|without|the|no)(?!\p{L}))/iu;
const AGAINST = /(?<!\p{L})(?:so\s+với|compared\s+(?:with|to)|versus|vs|than)(?!\p{L})/iu;

/** The question without its conditions: "and with the lining but no fan?" leaves nothing it asks about. */
export function withoutConditions(question: string): string {
  let text = nfc(question), out = "";
  for (let m = nextMark(text); m; m = nextMark(text)) {
    const rest = text.slice(m.index + m[0].length), stop = END.exec(rest)?.index ?? rest.length;
    out += `${text.slice(0, m.index)} `;
    text = rest.slice(stop);
  }
  return out + text;
}
const nextMark = (text: string) => { MARKER.lastIndex = 0; const m = MARKER.exec(text); MARKER.lastIndex = 0; return m; };

export interface AskedColumns {
  /** For each condition of the question, the columns that fit it. */
  wanted: string[][];
  /** Columns that lack what the question says is there, or have what it says is missing. */
  against: string[];
  /** The columns of what is compared with: "compared with only the lining". */
  base: string[];
}

/** The columns a question names. Only the last line counts: a question before it is there to find passages. */
export function askedColumns(question: string, columns: readonly string[]): AskedColumns {
  const text = nfc(question).trim().split("\n").at(-1)!;
  const known = columns.map(name => ({ name, ...conditionOf(name) }));
  const versus = AGAINST.exec(text)?.index ?? Infinity;
  const marks = [...text.matchAll(MARKER)].map(m => {
    const from = m.index + m[0].length, rest = text.slice(from), stop = END.exec(rest)?.index ?? rest.length;
    return { at: m.index, from, to: from + stop, no: !!m.groups!.no, words: meanings(rest.slice(0, stop)) };
  });
  // "Without and with the lining": the first says no more than that it lacks what the second has.
  marks.forEach((m, i) => { const next = marks[i + 1]; if (!m.words.size && next && /^\s*(?:và|hoặc|hay|and|or)?\s*(?:khi|when)?\s*$/iu.test(text.slice(m.from, next.at))) m.words = next.words; });
  const groups: { has: Set<string>; lacks: Set<string>; at: number }[] = [];
  marks.forEach((m, i) => {
    if (!m.words.size) return;
    const before = marks[i - 1], joined = groups.length && before?.words.size && /^\s*(?:,|nhưng|mà|but)?\s*(?:và|and|nhưng|but)?\s*$/iu.test(text.slice(before.to, m.at)) && !/^\s*(?:và|and)\s*$/iu.test(text.slice(before.to, m.at)) && before.no !== m.no;
    const group = joined ? groups.at(-1)! : { has: new Set<string>(), lacks: new Set<string>(), at: m.at };
    for (const w of m.words) (m.no ? group.lacks : group.has).add(w);
    if (!joined) groups.push(group);
  });
  const share = (a: Set<string>, b: Set<string>) => [...a].filter(w => b.has(w)).length;
  const wanted: string[][] = [], base: string[] = [], against = new Set<string>();
  for (const g of groups) {
    const fit = known.map(c => ({ name: c.name, score: share(g.has, c.has) + share(g.lacks, c.lacks), clash: share(g.has, c.lacks) + share(g.lacks, c.has) }));
    for (const c of fit) if (c.clash) against.add(c.name);
    const top = Math.max(0, ...fit.filter(c => !c.clash).map(c => c.score));
    const best = top ? fit.filter(c => !c.clash && c.score === top).map(c => c.name) : [];
    // "With the lining" is the column that says just that, not the one that adds a fan.
    const exact = known.filter(c => best.includes(c.name) && [...c.has].every(w => g.has.has(w)) && [...c.lacks].every(w => g.lacks.has(w)));
    const names = exact.length === 1 ? [exact[0].name] : best;
    if (!names.length || names.length === columns.length) continue;
    wanted.push(names);
    if (g.at > versus) base.push(...names);
  }
  // Named already, or by more of its words: "with the lining and a fan" is not also "with the lining".
  const named = known.filter(c => wanted.some(w => w.includes(c.name)) || c.has.size > 1 && [...c.has].every(w => meanings(text).has(w)));
  // A column whose every word is in the question is named by it. One word can be there by chance.
  const said = new Set([...meanings(text), ...wordsOf(text)]);
  for (const c of known) if (!c.lacks.size && !against.has(c.name) && c.words.length > 1 && c.words.every(w => said.has(w)) && !wanted.some(w => w.includes(c.name)) && !named.some(o => c.has.size < o.has.size && [...c.has].every(w => o.has.has(w)))) wanted.push([c.name]);
  return { wanted, base, against: [...against].filter(n => !wanted.some(w => w.includes(n))) };
}
