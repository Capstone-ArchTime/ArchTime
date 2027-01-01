// Whether the mined records show ALL that a FACT says. A right date or a right number shows itself and nothing beside it: in
// "`a1b2c3d` added 5 dependencies, which broke the build" the count is right and the rest is only the model's word.
// So it works by subtraction. What the records hold is compared and taken out (the hash, date, title, author, counts, which change is
// the latest); then nothing may be left but the words that hold such a sentence together. Any other word, in any language, is
// something nobody checked, and the caller lets the claim stand as an INFERENCE only. Pure.

import { NUMBER_WORDS, shownByCounts } from "./dependencyClaims.js";
import { namesExtreme, settledByHistory, withoutWords, type ChangeHistory } from "./historyClaims.js";
import type { CommitFacts } from "./claimLabels.js";

const DAY = 86_400_000;
const countsOf = (c: CommitFacts) => [[c.depAdded, c.depRemoved], [c.resolvedAdded, c.resolvedRemoved]]
  .flatMap(([added, removed]) => (typeof added === "number" && typeof removed === "number" ? [{ added, removed }] : []));
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordList = (list: readonly string[]) => new RegExp([...list].sort((a, b) => b.length - a.length).map(w => `(?<![\\p{L}\\p{N}_])(?:${w})(?![\\p{L}\\p{N}_])`).join("|"), "giu");

/** Words that say nothing that could be wrong by themselves. No word of time, place, cause, size or judgement is here. */
const GLUE = wordList([
  "a", "an", "the", "this", "that", "these", "those", "it", "its", "which", "is", "was", "are", "were", "be", "been", "has", "have", "had", "did", "does", "do", "and", "or", "but", "also", "both", "while", "of", "in", "on", "at", "with", "by", "as", "there",
  "commits?", "mined", "history", "project", "repository", "dated?", "data", "records?", "recorded", "according\\s+to", "see", "shows?", "named", "titled?", "messages?", "number", "counts?", "(?:a\\s+|in\\s+)?total(?:\\s+of)?", "made", "authors?", "authored",
  "là", "vào", "ngày", "đã", "có", "được", "bị", "và", "với", "trong", "của", "này", "đó", "các", "những", "cũng", "nhưng", "còn", "ở", "theo", "dữ\\s+liệu", "ghi\\s+nhận", "(?:đã|được)\\s+mine", "lịch\\s+sử", "dự\\s+án", "kho\\s+mã", "tiêu\\s+đề", "tên", "số", "tổng\\s+(?:cộng|số)", "lần", "do", "bởi", "tác\\s+giả", "thực\\s+hiện", "làm",
]);
/** What is said of dependencies. Whether it is so is decided by shownByCounts; here it only counts as looked at. */
const COUNTED = wordList([
  "(?:source\\s+)?file\\s+(?:dependenc(?:y|ies)|imports?)", "raw\\s+imports?", "dependenc(?:y|ies)", "imports?", "between\\s+(?:source\\s+)?files", "add(?:s|ed|ing|itions?)?", "introduc(?:es?|ed|ing)", "gain(?:s|ed|ing)?", "new", "remov(?:es?|ed|ing|als?)", "delet(?:es?|ed|ing|ions?)", "drop(?:s|ped|ping)?", "eliminat(?:es?|ed|ing)", "los(?:es?|t|ing)",
  "chang(?:es?|ed|ing)", "alter(?:s|ed|ing)?", "modif(?:y|ies|ied|ying)", "touch(?:es|ed|ing)?", "affect(?:s|ed|ing)?", "not", "no", "none", "neither", "nor", "without", "any", "n['’]t", "(?:did|does|do|was|were|has|have)n['’]t", "not\\s+only", "only(?=\\s+(?:add|remov|delet|drop|\\d))",
  "(?:left|leaves?|kept|keeps?|stay(?:s|ed)?|remain(?:s|ed)?)(?=[^.;]*\\b(?:unchanged|untouched|intact|same)\\b)", "unchanged", "untouched", "intact", "same",
  "(?:import|phụ\\s+thuộc)(?:\\s+thô)?", "giữa\\s+các\\s+tệp(?:\\s+mã\\s+nguồn)?", "thêm", "xóa", "xoá", "bỏ", "gỡ", "bớt", "mới", "thay\\s+đổi", "sửa\\s+đổi", "đổi", "không", "chưa", "chẳng", "nào", "gì", "hay", "hoặc", "giữ\\s+nguyên", "không\\s+chỉ", "mà(?:\\s+còn)?", "chỉ(?=\\s+(?:thêm|xóa|xoá|bỏ|gỡ|\\d))",
  "\\d+", ...NUMBER_WORDS,
]);
/** Said of the architecture: the record shows such a change when dependencies changed. */
const ARCHITECTURE = wordList(["architectur(?:e|al|ally)", "structur(?:e|al|ally)", "chang(?:es?|ed|ing)", "kiến\\s+trúc(?:\\s+(?:của\\s+)?hệ\\s+thống)?", "cấu\\s+trúc", "thay\\s+đổi", "đổi"]);
/** Only when the history settled it. */
const EXTREME = wordList(["most\\s+recent(?:ly)?", "latest", "newest", "last", "final", "initial", "first", "earliest", "oldest", "largest", "biggest", "greatest", "most", "gần\\s+(?:đây\\s+)?nhất", "mới\\s+(?:đây\\s+)?nhất", "(?:lần\\s+)?cuối\\s+cùng", "lần\\s+cuối", "sau\\s+cùng", "lần\\s+đầu", "đầu\\s+tiên", "sớm\\s+nhất", "cũ\\s+nhất", "(?:lớn|to)\\s+nhất", "nhiều\\s+nhất", "whole", "entire", "toàn\\s+bộ", "so\\s+far"]);

const DEPENDENCY = /dependenc|phụ\s+thuộc|\bimports?\b/iu;
const ABOUT_ARCHITECTURE = /\b(?:architectur|structur)\w*|kiến\s+trúc|cấu\s+trúc/iu;
const DATE = /(?<!\d)(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\/(\d{1,2})\/(\d{4}))(?!\d)/gu;
const PAIR = /\+(\d+)\s*\/\s*[-−–](\d+)(?!\d)/gu;
const FILES = /(?<!\d)(\d+)\s+(?:(?:source|analy[sz]able)\s+files?|tệp\s+mã\s+nguồn)(?!\p{L})/giu;

/** The text without the title of the commit: as it is, without "feat(x):" before it, or a part of it in quotes. */
function withoutTitle(text: string, commit: CommitFacts): string {
  const title = (commit.title ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  if (title.length <= 3) return text;
  let out = text;
  for (const t of [...new Set([title, title.slice(0, 120).trim(), title.replace(/^\w+(?:\([^)]*\))?!?:\s+/u, "")])]) {
    if (t.length > 3) out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped(t).replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}_])`, "giu"), " ");
  }
  const whole = title.toLowerCase();
  return out.replace(/"([^"\n]*)"|“([^”\n]*)”|«([^»\n]*)»/gu, (quote, a?: string, b?: string, c?: string) => {
    const said = (a ?? b ?? c ?? "").replace(/\s+/g, " ").replace(/(?:…|\.{3})\s*$/u, "").trim().toLowerCase();
    return said.length > 3 && whole.includes(said) ? " " : quote;
  });
}

/**
 * Whether the records of the commits a claim rests on, and the mined history, show everything it says. A claim on several commits
 * gives a date or a pair of counts for each of them, in the same order, or for none.
 */
export function provenByRecords(claim: string, commits: readonly CommitFacts[], history?: ChangeHistory | null): boolean {
  if (!commits.length) return false;
  let text = claim.normalize("NFC").replace(/\[(?:FACT|INFERENCE|UNKNOWN)\]/gu, " ").replace(/^\s*(?:[-*•+]|\d+[.)])\s+/u, "");
  for (const c of commits) text = withoutTitle(text, c);

  // The commits in the order in which the claim names them, as dates and pairs follow it. One taken from the line above is not named.
  const order: CommitFacts[] = [];
  const unhashed = text.replace(/`([0-9a-f]{7,40})`|(?<![\p{L}\p{N}_])([0-9a-f]{7,40})(?![\p{L}\p{N}_])/giu, (whole, a?: string, b?: string) => {
    const h = (a ?? b)!.toLowerCase(), found = commits.find(c => (c.fullHash ?? c.hash).toLowerCase().startsWith(h) || (!c.fullHash && h.startsWith(c.hash.toLowerCase())));
    if (!found) return whole;
    if (!order.includes(found)) order.push(found);
    return " § ";
  });
  const named = order.length === commits.length ? order : commits.length === 1 ? commits : [];
  const each = (found: RegExpMatchArray[], fits: (m: RegExpMatchArray, c: CommitFacts) => boolean) =>
    !found.length || (named.length === 1 ? found.every(m => fits(m, named[0])) : found.length === named.length && found.every((m, i) => fits(m, named[i])));

  const dated = each([...unhashed.matchAll(DATE)], (m, c) => {
    const said = m[1] ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : Date.UTC(+m[6], +m[5] - 1, +m[4]), at = c.date ? +new Date(c.date) : NaN;
    // A day either way is the time zone.
    return Math.abs(said + DAY / 2 - at) <= DAY * 1.5;
  });
  if (!dated || !each([...unhashed.matchAll(PAIR)], (m, c) => countsOf(c).some(k => k.added === +m[1] && k.removed === +m[2])) || !each([...unhashed.matchAll(FILES)], (m, c) => c.files === +m[1])) return false;
  const years = new Set(commits.map(c => (c.date ? new Date(c.date).getUTCFullYear() : NaN)));
  let rest = unhashed.replace(DATE, " ").replace(PAIR, " ").replace(FILES, " ")
    .replace(/(?<![\p{L}\p{N}_])(?:in|năm)\s+(\d{4})(?!\d)/giu, (whole, y: string) => (years.size === 1 && years.has(+y) ? " " : whole));
  if (commits.length === 1 && commits[0].author) rest = rest.replace(new RegExp(`(?<=(?<!\\p{L})(?:by|authors?|is|was|do|bởi|là|tác\\s+giả)[\\s:\`]+)${escaped(commits[0].author)}(?![\\p{L}\\p{N}_-])`, "giu"), " ");

  // Which change is the latest or the largest is no matter of this commit's own record.
  const extreme = namesExtreme(rest);
  if (extreme && !(commits.length === 1 && history && settledByHistory(text, commits[0].hash, history))) return false;
  const dependency = DEPENDENCY.test(rest), architecture = ABOUT_ARCHITECTURE.test(rest);
  if ((dependency || architecture) && commits.some(c => !countsOf(c).length)) return false;
  if (architecture && commits.some(c => countsOf(c).every(k => k.added + k.removed === 0))) return false;
  if (!commits.every(c => shownByCounts(rest.replace(/§/g, " "), countsOf(c)))) return false;

  // Whole phrases first: "giữa các tệp" holds a word that is glue elsewhere.
  if (extreme) rest = withoutWords(rest, EXTREME, true);
  if (dependency) rest = withoutWords(rest, COUNTED, true);
  if (architecture || extreme) rest = withoutWords(rest, ARCHITECTURE, true);
  return !/[\p{L}\p{N}@#\\]/u.test(withoutWords(rest, GLUE, true));
}
