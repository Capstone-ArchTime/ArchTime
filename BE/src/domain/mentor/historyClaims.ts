/**
 * What the mentor may say of "the latest", "the first" and "the largest" change, and of why something was done. Both are
 * settled by the mined data and not by the model: the first has one right answer there, and a commit says what changed,
 * which is no evidence of why. Product only; the RQ2 evaluation keeps the data and the answers it was published with.
 */

import { citedHashes } from "./claimLabels.js";

/** A mined commit that added or removed dependencies. */
export interface DatedChange { hash: string; date: Date | string; title?: string; added: number; removed: number; /** Source files at the commit. */ files?: number }
export interface ChangeHistory {
  /** What `added` and `removed` count: dependencies between files, or raw imports in a workspace mined before those were counted. */
  basis: "resolved" | "raw";
  /** All commits of the history that changed dependencies, and how many of them removed some. */
  total: number; removing: number;
  /** The most recent of them, newest first. */
  newest: DatedChange[];
  oldest: DatedChange | null; largest: DatedChange | null; lastRemoval: DatedChange | null;
  /** The newest mined commit, whether or not it changed a dependency. */
  head: DatedChange | null;
  /** The oldest mined commit, likewise. */
  start: DatedChange | null;
}

const short = (hash: string) => String(hash).toLowerCase().slice(0, 7);
const day = (date: Date | string) => { const d = new Date(date); return Number.isNaN(+d) ? "unknown date" : d.toISOString().slice(0, 10); };
const flat = (text = "") => text.replace(/\s+/g, " ").trim().slice(0, 120);
const unit = (basis: ChangeHistory["basis"]) => (basis === "raw" ? "raw imports" : "file dependencies");
const row = (c: DatedChange) => `\`${short(c.hash)}\` ${day(c.date)}${c.title ? ` "${flat(c.title)}"` : ""}: +${c.added}/-${c.removed}`;

/** The section of the PROJECT DATA with these changes in the order of time. The one by size cannot tell which came last. */
export function changesByDate(h: ChangeHistory): string {
  const what = unit(h.basis);
  const lines = [`DEPENDENCY CHANGES BY DATE (${what}, whole mined history, newest first; showing ${h.newest.length} of ${h.total} commits that changed them):`];
  if (!h.total) lines.push(`- no mined commit changed ${what}`);
  for (const c of h.newest) lines.push(`- ${row(c)}`);
  const named = ([["Most recent change", h.newest[0]], ["Largest change", h.largest], ["Most recent removal", h.lastRemoval], ["First change", h.oldest]] as const).filter(([, c]) => c);
  for (const [name, c] of named) lines.push(`${name} of ${what}: ${row(c!)}`);
  if (h.total) lines.push(`Commits that removed ${what}: ${h.removing}.`);
  if (h.head) lines.push(`Newest mined commit: ${row(h.head)}${h.head.added + h.head.removed ? "" : ` (it changed no ${what})`}`);
  if (h.start?.files !== undefined && h.head?.files !== undefined) lines.push(`Source files: ${h.start.files} at the oldest mined commit \`${short(h.start.hash)}\` ${day(h.start.date)}, ${h.head.files} at the newest \`${short(h.head.hash)}\` ${day(h.head.date)}.`);
  return lines.join("\n");
}

// ── Which change is the latest, the first, the largest ──────────────────────────────────────────────────────────────

const normal = (text: string) => text.normalize("NFC");
/** Words in quotes are the title of a commit, not what the answer claims. */
const unquoted = (text: string) => text.replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/gu, " ");
const SUBJECT = /\b(?:architectur\w*|structural|dependenc\w*|imports?)\b|kiến\s+trúc|cấu\s+trúc|phụ\s+thuộc/iu;
const CHANGE = /\bchang\w*|\brefactor\w*|thay\s+đổi/iu;
const LATEST = /\b(?:most\s+recent(?:ly)?|latest|newest|last|final)\b|gần\s+(?:đây\s+)?nhất|mới\s+(?:đây\s+)?nhất|(?:lần\s+)?cuối\s+cùng|lần\s+cuối|sau\s+cùng/iu;
const FIRST = /\b(?:first|earliest|oldest|initial)\b|đầu\s+tiên|lần\s+đầu|sớm\s+nhất|cũ\s+nhất/iu;
const LARGEST = /\b(?:largest|biggest|greatest)\b|\bmost\b(?!\s+recent)|(?:lớn|to)\s+nhất|nhiều\s+nhất/iu;
const REMOVAL = /\bremov\w*|\bdrop\w*|(?<!\p{L})(?:xóa|xoá|bỏ|gỡ)(?!\p{L})/iu;
// A claim about a part of the history (a module, a person, a year, the commits listed) is another claim, and no list of such
// words is ever complete. So it is the other way round: what is said is compared with the whole history only when every word of
// it is one of these. Whatever else it says, in any language, may narrow it, and then it is left alone.
const WHOLE_SCOPE = new RegExp([
  // The thing asked about.
  "(?:system(?:['’]s)?\\s+)?architectur(?:e|al|ally)", "structur(?:e|al|ally)", "(?:source\\s+)?file\\s+(?:dependenc(?:y|ies)|imports?)", "dependenc(?:y|ies)", "imports?", "between\\s+(?:the\\s+)?(?:source\\s+)?files",
  "chang(?:e|es|ed|ing)", "refactor(?:s|ed|ing|ings)?", "most\\s+recent(?:ly)?", "latest", "newest", "last", "first", "earliest", "oldest", "final", "initial", "very", "time", "largest", "biggest", "greatest", "most", "single", "overall", "by\\s+far", "by\\s+size",
  "commits?", "happen(?:ed|s)?", "occur(?:red|s)?", "ma(?:de|ke)", "took\\s+place", "ever", "so\\s+far", "(?:the\\s+)?dates?\\s+of", "mined",
  // The whole of it, in so many words.
  "(?:this|the|our|whole|entire|full|complete|mined|all\\s+of)", "(?:project|repo|repository|code\\s*base|workspace)(?:['’]s)?", "history",
  // Words that hold a question together.
  "when", "what", "which", "was", "were", "is", "are", "did", "does", "do", "has", "have", "had", "been", "that", "a", "an", "of", "in", "to", "it", "we", "and", "please", "tell", "me", "us", "show", "give", "name", "find", "identify", "can", "could", "you", "hi", "hello", "thanks", "thank",
  "(?:tổng\\s+thể\\s+)?kiến\\s+trúc(?:\\s+(?:của\\s+)?hệ\\s+thống)?", "cấu\\s+trúc", "phụ\\s+thuộc", "giữa\\s+các\\s+tệp(?:\\s+mã\\s+nguồn)?", "thay\\s+đổi", "đổi", "gần\\s+(?:đây\\s+)?nhất", "mới\\s+(?:đây\\s+)?nhất", "(?:lần\\s+)?cuối\\s+cùng", "lần\\s+cuối", "sau\\s+cùng", "lần\\s+đầu", "đầu\\s+tiên", "sớm\\s+nhất", "cũ\\s+nhất", "(?:lớn|to)\\s+nhất", "nhiều\\s+nhất",
  "(?:toàn\\s+bộ|cả|toàn|suốt)", "(?:dự\\s+án|kho\\s+mã(?:\\s+nguồn)?)(?:\\s+này)?", "lịch\\s+sử", "(?:đã|được)\\s+mine", "bị", "được", "đã", "là", "gì", "nào", "những", "các", "khi\\s+nào", "bao\\s+giờ", "lúc\\s+nào", "hồi\\s+nào", "(?:vào\\s+)?ngày\\s+nào", "lần", "của", "trong", "có", "và", "về", "cái", "ở", "hãy", "xin", "cho\\s+(?:tôi|mình|em)\\s+(?:biết|xem)", "xảy\\s+ra", "diễn\\s+ra", "làm", "khiến", "xin\\s+chào", "cảm\\s+ơn",
  // How people ask: these change neither what is asked nor of what. Whole phrases where one word could say more ("I" in "I made").
  "(?:what|when|which|who|that|it|here)['’]s", "i(?:['’]d|\\s+would)?\\s+(?:just\\s+)?(?:want|like|need|wish|love)\\s+to\\s+(?:know|see|understand|hear|learn|ask)", "i(?:['’]m|\\s+am)\\s+(?:curious|wondering|interested)(?:\\s+(?:about|in))?", "i\\s+wonder", "(?:help|let)\\s+(?:me|us)\\s+(?:know|see|understand)", "do\\s+you\\s+know",
  "explain", "describe", "summari[sz]e", "walk\\s+(?:me|us)\\s+through", "about", "would", "will", "should", "(?:in\\s+)?(?:more\\s+|full\\s+|some\\s+)?details?", "in\\s+(?:short|brief|general|total)", "briefly", "exactly", "please", "why", "how(?:\\s+(?:big|large))?", "(?:by\\s+)?who(?:m)?", "made\\s+(?:it|that|this)", "did\\s+(?:it|that|this)", "its\\s+(?:author|date|title)", "the\\s+author", "be", "there", "for\\s+(?:me|us)", "(?:as\\s+of|until|up\\s+to|till)\\s+(?:now|today)", "to\\s+date", "now", "ok(?:ay)?", "hey", "so",
  "vậy", "thế", "ạ", "nhé", "nha", "nhỉ", "hả", "à", "ơi", "dạ", "thưa", "với", "(?:cho\\s+)?(?:tôi|mình|em|tớ|chúng\\s+(?:tôi|mình|em))\\s+(?:muốn|cần)\\s+(?:biết|hỏi|xem|hiểu)(?:\\s+về)?", "(?:cho\\s+(?:tôi|mình|em|tớ|chúng\\s+(?:tôi|mình|em))\\s+)?hỏi", // A request: "kể mình nghe", "nói cho em biết", "chỉ giúp tớ xem". "Của tôi" and "do em" are none, and stay.
  "(?:(?:kể|nói|chỉ|báo|nhắc|bảo|đọc|tìm|xem)(?:\\s+(?:lại|rõ))?|(?:kể|nói|chỉ|báo|nhắc|bảo|tìm|xem)\\s+(?:giúp|giùm|hộ|cho)|giúp|giùm|hộ|cho)(?:\\s+(?:tôi|mình|em|tớ|anh|chị|bọn\\s+(?:tôi|mình|em)|chúng\\s+(?:tôi|mình|em|ta)))?(?:\\s+(?:biết|xem|hỏi|nghe|hiểu|rõ|với))*", "nghe", "đi", "luôn", "nào", "nhá",
  "giải\\s+thích", "trình\\s+bày", "mô\\s+tả", "tóm\\s+tắt", "nói(?:\\s+(?:rõ|về))?", "nêu", "chi\\s+tiết", "cụ\\s+thể", "ngắn\\s+gọn", "rõ(?:\\s+hơn)?", "vì\\s+sao", "tại\\s+sao", "như\\s+thế\\s+nào", "thế\\s+nào", "ra\\s+sao", "(?:do\\s+)?(?:ai|người\\s+nào)(?:\\s+(?:đã\\s+)?(?:làm|thực\\s+hiện|tạo)(?:\\s+ra)?)?", "bạn", "có\\s+thể", "(?:được\\s+)?không(?=[\\s?.!]*$)", "(?:từ\\s+trước\\s+|tính\\s+|cho\\s+)?(?:đến|tới)\\s+(?:nay|giờ)", "này",
].sort((a, b) => b.length - a.length).map(w => `(?<![\\p{L}\\p{N}_])(?:${w})(?![\\p{L}\\p{N}_])`).join("|"), "giu");
/** What an answer says around the commit it names, besides the words above. */
const ANSWER_WORDS = /(?<![\p{L}\p{N}_])(?:here|again|identified|as|based\s+on|according\s+to|from|recorded|data|removes?|removed|removal|dropped|theo|dữ\s+liệu|xóa|xoá|bỏ|gỡ|đó|nhất|ghi\s+nhận)(?![\p{L}\p{N}_])/giu;
/** Nothing is left but signs: `-` and `/` between letters are gone with the words, a path or a name is not. */
const nothingElse = (text: string) => !/[\p{L}\p{N}`@#/\\]/u.test(text);

/**
 * The text without the words of a list. One with a capital in the middle of a sentence is a name ("by An") and stays, unless the
 * text is written in capitals throughout, as a heading is; `strict` keeps it then too.
 */
export function withoutWords(text: string, words: RegExp, strict = false, by: (word: string) => string = () => " "): string {
  const all = text.match(/\p{L}+/gu) ?? [], heading = !strict && all.filter(w => /^\p{Lu}/u.test(w)).length * 2 > all.length;
  return text.replace(words, (...m: unknown[]) => {
    const word = m[0] as string, at = m.find((x, i) => i > 0 && typeof x === "number") as number;
    return !heading && /^\p{Lu}/u.test(word) && !/^I(?![\p{L}\p{N}])/u.test(word) && /[\p{Ll}\p{N}]\s+$/u.test(text.slice(0, at)) ? word : by(word);
  });
}

/** Whether what somebody asks is for certain about the whole mined history, and not about a part of it. */
export const asksWholeHistory = (question: string): boolean => nothingElse(withoutWords(normal(question), WHOLE_SCOPE));

// Words that say by themselves that only a part is meant.
const PART = new RegExp([
  "[`@#/\\\\\\d]", "\\b(?:modules?|packages?|folders?|director(?:y|ies)|components?|services?|layers?|class(?:es)?|areas?|parts?|branch(?:es)?|teams?|contributors?|authors?|developers?|files?)\\b",
  "\\b(?:second|third|fourth|next|previous|other|another|except|besides|excluding|before|after|since|during|between|among|within|inside|today|yesterday|recently|years?|months?|weeks?|days?|quarters?|sprints?|releases?|versions?|related|involving|regarding|concerning|affecting|i|my|mine|he|she|they|his|her|their)\\b",
  "(?<!\\p{L})(?:mô\\s*-?\\s*đun|gói|thư\\s+mục|thành\\s+phần|dịch\\s+vụ|lớp|tầng|phần|nhánh|nhóm|tác\\s+giả|người|tệp|thứ|nhì|trước|sau|ngoài|trừ|giữa|khoảng|hôm|tuần|tháng|năm|quý|ngày|phiên\\s+bản|liên\\s+quan|thuộc)(?!\\p{L})",
].join("|"), "iu");
/** Somebody who did it: "mình đã làm". The same word in "kể mình nghe" asks and narrows nothing. */
const DOER = /(?<!\p{L})(?:tôi|mình|em|tớ|anh|chị|ta)\s+(?:đã|vừa|từng|tự|làm|tạo|sửa|viết|commit|thực\s+hiện|phụ\s+trách)(?!\p{L})/iu;
// "in payments", "trong thanh toán": what stands behind such a word and is none of the words above is a part of the project.
const PLACE = /(?<![\p{L}\p{N}_])(?:in|of|to|for|by|on|from|at|with|under|that|which|where|trong|của|ở|cho|về|do|bởi|tại|từ|mà)\s+(?:(?:the|a|an|our|this|that|các|những|phần)\s+)*[\p{L}\p{N}]/iu;
const JOINS = /^(?:in|of|to|for|by|on|from|at|with|under|that|which|where|the|a|an|our|this|trong|của|ở|cho|về|do|bởi|tại|từ|mà|các|những)$/iu;
/**
 * Of what somebody asks. "whole": the mined history, for certain. "part": something narrows it, and a right answer names another commit.
 * "unsure": there are words that nobody here knows; no list is complete, so then the answer is neither corrected nor called wrong.
 */
export function questionScope(question: string): "whole" | "part" | "unsure" {
  if (asksWholeHistory(question)) return "whole";
  const text = normal(question), left = withoutWords(text, WHOLE_SCOPE, false, w => (JOINS.test(w) ? w : " · "));
  return PART.test(left) || DOER.test(text) || PLACE.test(left) ? "part" : "unsure";
}

// Behind the commit an answer may describe it: "..., which split the store". What stands there and limits the claim makes it narrow.
const DESCRIBES = /^(?:[,;:.()–—-]|\s)*(?:on|ngày|vào(?:\s+ngày)?)?\s*\(?\s*(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})?\s*\)?\s*(?:$|[.,;:(–—-]|(?:which|that|with|it|and|when|was|với|và|khi|đã)(?!\p{L}))/iu;
const LIMITS = /(?<!\p{L})(?:in|within|inside|for|by|of|from|among|during|since|before|after|until|under|trong|của|ở|thuộc|do|bởi|từ|trước|sau|kể\s+từ)(?!\p{L})/iu;
/** Whether a sentence of an answer speaks for certain of the whole history. */
function saysWholeHistory(sentence: string): boolean {
  const text = sentence.replace(/\[(?:FACT|INFERENCE|UNKNOWN)\]/gu, " ").replace(/^\s*(?:[-*•+]|\d+[.)])\s+/u, "");
  const at = /`?\b[0-9a-f]{7,40}\b`?/iu.exec(text);
  if (!at) return false;
  const before = text.slice(0, at.index), after = text.slice(at.index + at[0].length);
  if (!nothingElse(withoutWords(before, WHOLE_SCOPE).replace(ANSWER_WORDS, " "))) return false;
  if (!nothingElse(after.replace(/(?<!\p{L})(?:on|with|ngày|vào|với)(?!\p{L})/giu, " ").replace(/\+\d+\s*\/\s*-\d+/gu, " ").replace(/\b\d{4}-\d{2}-\d{2}\b/gu, " ").replace(WHOLE_SCOPE, " ").replace(ANSWER_WORDS, " "))) {
    const first = after.replace(/\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4}/gu, " ").replace(/(?<!\p{L})on(?!\p{L})/giu, " ");
    return DESCRIBES.test(after) && !LIMITS.test(first);
  }
  return true;
}

// "The newest commit changed no dependency" is about that commit, and not about the newest change.
const OF_COMMIT = /\b(?:most\s+recent|latest|newest|last|first|earliest|oldest)\s+(?:mined\s+)?(?:commit|snapshot|release|version)\b(?!\s+(?:that|which|to)\b)|(?:commit|snapshot|phiên\s+bản)\s+(?:được\s+mine\s+|đã\s+mine\s+)?(?:gần\s+(?:đây\s+)?nhất|mới\s+nhất|cuối\s+cùng|đầu\s+tiên|cũ\s+nhất|sớm\s+nhất)/iu;
/** Which change a text speaks of, when it is the latest, first or largest of the whole history. */
function changeKind(text: string): "latest" | "first" | "largest" | null {
  if (!SUBJECT.test(text) || !CHANGE.test(text) || OF_COMMIT.test(text)) return null;
  const kinds = [LATEST, FIRST, LARGEST].map(r => r.test(text));
  return kinds.filter(Boolean).length !== 1 ? null : kinds[0] ? "latest" : kinds[1] ? "first" : "largest";
}

export interface WrongChange { kind: "latest" | "first" | "largest" | "removal"; said: string; right: DatedChange }

const changeOf = (kind: "latest" | "first" | "largest", h: ChangeHistory) => (kind === "latest" ? h.newest[0] : kind === "first" ? h.oldest : h.largest) ?? null;

const sentences = (line: string) => line.split(/(?<=[.!?])\s+(?=\S)/u);

/** Whether a text says which one is the latest, the first or the largest. */
export const namesExtreme = (text: string): boolean => [LATEST, FIRST, LARGEST].some(r => r.test(unquoted(normal(text))));

/** Whether the history shows that the commit is what a claim calls it: the latest, first or largest change, the latest removal, or the newest or oldest commit. */
export function settledByHistory(claim: string, hash: string, h: ChangeHistory): boolean {
  const text = unquoted(normal(claim)), is = (c: DatedChange | null | undefined) => !!c && short(c.hash) === short(hash);
  const kinds = [LATEST, FIRST, LARGEST].map(r => r.test(text));
  if (kinds.filter(Boolean).length !== 1) return false;
  if (OF_COMMIT.test(text)) return kinds[0] ? is(h.head) : kinds[1] && is(h.start);
  if (!SUBJECT.test(text)) return false;
  // What is said before the commit says which change is meant; behind it, what that one did.
  const at = text.search(/\b[0-9a-f]{7,40}\b/iu), before = at > 0 ? text.slice(0, at) : text;
  const removal = REMOVAL.test(before);
  if (removal && kinds[0] && (!CHANGE.test(before) || /\b(?:that|which|to)\s+(?:\w+\s+)?(?:remov|drop)/iu.test(before))) return is(h.lastRemoval);
  if ((removal && !kinds[0]) || (kinds[2] && /\badd\w*|(?<!\p{L})thêm(?!\p{L})/iu.test(before))) return false;
  const kind = changeKind(text);
  if (kind !== "largest") return !!kind && is(changeOf(kind, h));
  const most = h.largest;
  return !!most && (is(most) || h.newest.some(c => is(c) && c.added + c.removed === most.added + most.removed));
}

/**
 * Whether a question asks to pick a commit: the latest, first or largest change, or "which commit". What a commit holds is in its
 * record; that it is the one of the module, person or time that was asked about is not. "The newest commit" itself is known.
 */
export const asksToPick = (question: string): boolean => {
  const text = unquoted(normal(question));
  return !OF_COMMIT.test(text) && (namesExtreme(text) || /\bwhich\s+(?:\w+\s+){0,2}(?:commits?|changes?)\b|(?<!\p{L})(?:commit|thay\s+đổi)\s+nào(?!\p{L})/iu.test(text));
};

/** The change a sentence gives as the latest, first or largest when the data has another one; null when it is right or not such a claim. */
export function wrongChange(sentence: string, h: ChangeHistory): WrongChange | null {
  const text = unquoted(normal(sentence));
  if (!saysWholeHistory(text)) return null;
  const cited = [...new Set(citedHashes(text, "names-apart").map(short))];
  const kind = cited.length === 1 ? changeKind(text) : null;
  if (!kind) return null;
  const removal = REMOVAL.test(text);
  if (removal && kind !== "latest") return null;
  // A sentence that says what the latest change removed is about the change; "the latest removal" is right for either.
  const right = changeOf(kind, h), [said] = cited;
  if (!right || short(right.hash) === said) return null;
  if (removal && h.lastRemoval) return short(h.lastRemoval.hash) === said ? null : { kind: "removal", said, right: h.lastRemoval };
  // Two changes of the same size are both the largest.
  const same = kind === "largest" && h.newest.find(c => short(c.hash) === said);
  if (same && same.added + same.removed === right.added + right.removed) return null;
  return { kind, said, right };
}

/**
 * The change a question asks for when the answer does not name it. A short answer may be a hash alone, which claims nothing by
 * itself; what it was given as is in the question. `sure`: only for a question about the whole history for certain.
 */
export function missedChange(question: string, answer: string, h: ChangeHistory, sure = true): WrongChange | null {
  const text = unquoted(normal(question));
  if (WHY.test(text) || REMOVAL.test(text) || citedHashes(text, "names-apart").length || (sure ? !asksWholeHistory(question) : questionScope(question) === "part")) return null;
  const kind = changeKind(text), right = kind && changeOf(kind, h);
  if (!right) return null;
  const cited = citedHashes(answer, "names-apart").map(short);
  // Any commit of the same size answers for the largest.
  const fits = kind === "largest" ? [right, ...h.newest.filter(c => c.added + c.removed === right.added + right.removed)] : [right];
  return fits.some(c => cited.includes(short(c.hash))) ? null : { kind, said: cited[0] ?? "", right };
}

export const wrongChanges = (answer: string, h: ChangeHistory): WrongChange[] =>
  answer.split("\n").flatMap(line => sentences(line).flatMap(s => wrongChange(s, h) ?? []));

const NAMES = {
  latest: ["most recent", "gần nhất"], first: ["first", "đầu tiên"], largest: ["largest", "lớn nhất"], removal: ["most recent", "gần nhất"],
} as const;

/** What the data says, as a sentence of the answer. */
export function rightChange(w: WrongChange, h: ChangeHistory, vi: boolean): string {
  const [en, viName] = NAMES[w.kind], c = w.right, removal = w.kind === "removal", raw = h.basis === "raw";
  const title = c.title ? ` ("${flat(c.title)}")` : "";
  return vi
    ? `[FACT] Commit ${removal ? "bỏ" : "thay đổi"} phụ thuộc ${raw ? "(import thô) " : "giữa các tệp "}${viName} trong lịch sử đã mine là \`${short(c.hash)}\`, ngày ${day(c.date)}${title}: +${c.added}/-${c.removed}.`
    : `[FACT] The ${en} mined commit that ${removal ? "removed" : "changed"} ${unit(h.basis)} is \`${short(c.hash)}\`, ${day(c.date)}${title}: +${c.added}/-${c.removed}.`;
}

/** The same as a landmark beside an answer that may be right about a part: it says of what it speaks, and nothing of the answer. */
export const landmark = (w: WrongChange, h: ChangeHistory, vi: boolean): string =>
  `${vi ? "Mốc từ toàn bộ lịch sử đã mine, để đối chiếu" : "For reference, over the whole mined history"}: ${rightChange(w, h, vi).slice(7)}`;

/** What to say to the model before it answers once more. */
export const changeCorrection = (wrong: WrongChange[], h: ChangeHistory): string =>
  `Your answer does not agree with the PROJECT DATA. ${[...new Set(wrong.map(w => `${w.said ? `\`${w.said}\` is not it. ` : ""}${rightChange(w, h, false).slice(7)}`))].join(" ")} Answer the question again from the section DEPENDENCY CHANGES BY DATE, and label each statement.`;

/** The answer with each such sentence replaced by what the data says, once. What is said of the wrong commit in the rest of its line goes too. */
export function correctChanges(answer: string, h: ChangeHistory, vi: boolean): string {
  const done = new Set<string>();
  return answer.split("\n").flatMap(line => {
    const parts = sentences(line), at = parts.findIndex(s => wrongChange(s, h));
    if (at < 0) return [line];
    const right = rightChange(wrongChange(parts[at], h)!, h, vi), again = done.has(right);
    done.add(right);
    const before = parts.slice(0, at).join(" ").trim();
    return again ? (before ? [before] : []) : [[before, right].filter(Boolean).join(" ")];
  }).join("\n");
}

/**
 * A statement that holds only the hash of a commit, its date or its title says nothing of what was asked: the commit's own record is
 * put in its place, one line for each commit. Anything more, or a number that is not the commit's, leaves the line as it is.
 */
export function completeBare(answer: string, records: readonly DatedChange[], basis: ChangeHistory["basis"], vi: boolean): string {
  const what = vi ? (basis === "raw" ? "import thô" : "phụ thuộc giữa các tệp") : unit(basis);
  return answer.split("\n").flatMap(line => {
    const cited = [...new Set(citedHashes(line, "names-apart").map(short))], found = cited.map(h => records.find(r => short(r.hash) === h));
    if (!cited.length || found.some(c => !c)) return [line];
    const counts = [...line.matchAll(/\+(\d+)\s*\/\s*-(\d+)/gu)];
    if (counts.length && !(found.length === 1 && counts.every(m => +m[1] === found[0]!.added && +m[2] === found[0]!.removed))) return [line];
    const rest = line.replace(/\[(?:FACT|INFERENCE)\]/gu, " ").replace(/"[^"\n]*?["`](?=[\s:,.;]|$)/gu, " ").replace(/`?\b[0-9a-f]{7,40}\b`?/giu, " ").replace(/\d{4}-\d{2}-\d{2}/gu, " ").replace(/\+\d+\s*\/\s*-\d+(?:\s+(?:file dependencies|phụ thuộc giữa các tệp))?/gu, " ").replace(/^\s*\d+[.)]/u, " ");
    if (/[\p{L}\p{N}]/u.test(rest)) return [line];
    return found.map(c => `${cited.length > 1 ? "- " : /^\s*(?:[-*•]|\d+[.)])\s+/u.exec(line)?.[0] ?? ""}[FACT] \`${short(c!.hash)}\` ${day(c!.date)}${c!.title ? ` "${flat(c!.title)}"` : ""}: +${c!.added}/-${c!.removed} ${what}${c!.files === undefined ? "" : vi ? `, ${c!.files} tệp mã nguồn` : `, ${c!.files} source files`}.`);
  }).join("\n");
}

// ── Why something was done ──────────────────────────────────────────────────────────────────────────────────────────

const WHY = /\bwhy\b|\breasons?\b|\brationale\b|\bmotivat\w*|(?<!\p{L})(?:vì\s+sao|tại\s+sao|lý\s+do|lí\s+do|động\s+cơ|vì\s+lẽ\s+gì)(?!\p{L})/iu;
/** Someone decided or did something; "why does A depend on B" asks for imports, which the data has. */
const DEED = /\bwhy\s+(?:did|was|were|has|have|had|would)\b|\b(?:cho(?:o|i)[sc]e|chosen?|decid\w+|decision|prefer\w*|adopt\w*|instead\s+of|rather\s+than|maintainers?|team|authors?|developers?|motivat\w*|rationale|reasons?\s+(?:for|behind))\b|(?<!\p{L})(?:chọn|quyết\s+định|thay\s+vì|nhóm|tác\s+giả|người\s+viết|động\s+cơ|commit|không\s+còn|đã|bị|được|lại|bỏ|thêm|đổi|chuyển|tách|gộp)(?!\p{L})/iu;
/** Whether a question asks for the reason of something people did. */
export const asksWhy = (question: string): boolean => WHY.test(normal(question)) && DEED.test(normal(question));

// A purpose given to what was done. "suggests", "possibly" and the like make it a guess, and it is still one about a reason.
const IMPROVE = "(?:improv|simplif|reduc|enabl|support|increas|enhanc|centrali[sz]|decoupl|avoid|ensur|allow|integrat|facilitat|streamlin|moderni[sz]|reus|separat|mak|help|keep|prevent|optimi[sz])";
const PURPOSE = new RegExp([
  "\\bbecause\\b", "\\bin\\s+order\\s+to\\b", "\\bso\\s+(?:that|as\\s+to)\\b", "\\bdue\\s+to\\b", "\\baim(?:s|ed|ing)?\\s+(?:to|at)\\b", "\\bintend\\w*", "\\bintention\\w*", "\\bmotivat\\w*", "\\bdesires?\\b",
  "\\b(?:want|wish|need)(?:s|ed)?\\s+to\\b", "\\bgoals?\\b", "\\bpurposes?\\b", "\\breasons?\\b", "\\brationale\\b", "\\bfocus(?:ed|es)?\\s+on\\b", `\\bto\\s+(?:better\\s+|further\\s+)?${IMPROVE}\\w*`, `\\bfor\\s+(?:better|easier|greater|more)\\b`,
  "\\b(?:likely|probably|possibly|presumably)\\b", "\\b(?:suggest|impl(?:y|ies|ied)|indicat)\\w*",
  "(?<!\\p{L})(?:bởi\\s+vì|vì|nhằm|mục\\s+đích|mục\\s+tiêu|động\\s+cơ|lý\\s+do|lí\\s+do|mong\\s+muốn|muốn|có\\s+lẽ|có\\s+thể|cho\\s+thấy|để\\s+(?:cải\\s+thiện|giảm|tăng|dễ|tránh|tách|đơn\\s+giản|hỗ\\s+trợ|giúp|đảm\\s+bảo|bảo\\s+đảm|tối\\s+ưu|quản\\s+lý|phù\\s+hợp))(?!\\p{L})",
].join("|"), "iu");
/** Whether a statement gives a reason in its own words; the title of a commit in quotes is not its own. */
export const givesReason = (text: string): boolean => PURPOSE.test(unquoted(normal(text)));

// A record states a reason only with a word for it: "to" alone says what a change does.
const STATED = /\bbecause\b|\bdue\s+to\b|\bin\s+order\s+to\b|\bso\s+that\b|\breasons?\b|(?<!\p{L})(?:vì|bởi|nhằm|lý\s+do|lí\s+do|do\s+(?:lỗi|yêu\s+cầu))(?!\p{L})/iu;
/** The commits whose own title or summary states a reason. */
export const statedReasons = (records: readonly { hash: string; text: string }[]): { hash: string; text: string }[] =>
  records.filter(r => STATED.test(normal(r.text))).map(r => ({ hash: short(r.hash), text: flat(r.text) }));

const SAYS_UNKNOWN = /\[UNKNOWN\]|\b(?:does|do|did)\s+not\s+(?:say|state|give|explain|record|contain|include|provide)\b|\b(?:doesn|don|didn)['’]t\s+(?:say|state|give|explain|record)\b|\bno\s+(?:stated\s+)?(?:reason|information|evidence)\b|\bcannot\s+(?:be\s+)?(?:determin|answer|say|tell)\w*|(?<!\p{L})(?:không|chưa)\s+(?:\p{L}+\s+){0,2}(?:nêu|ghi|nói|cho\s+biết|có\s+(?:thông\s+tin|bằng\s+chứng|lý\s+do))(?!\p{L})/iu;

/** The rule for such a question, given last: a small model follows what it read last. */
export function whyRule(stated: readonly { hash: string; text: string }[]): string {
  const list = stated.slice(0, 5).map(s => `\`${s.hash}\` "${s.text}"`).join("; ");
  return `The question asks why something was done. ${list
    ? `Only these records state a reason: ${list}. If one of them is about what is asked, give its reason as it is written, label it [FACT] and cite it.`
    : "No record of the PROJECT DATA states a reason."} Otherwise answer [UNKNOWN]: the data records what changed, not why. Never offer a reason of your own, not as a guess either. You may add what a cited commit changed.`;
}

/**
 * An answer to such a question without the reasons no record states: a statement that gives one stays only when it cites a
 * commit whose own words state it. What is left begins with UNKNOWN, unless such a reason was given.
 */
export function withoutGuessedReasons(answer: string, stated: readonly { hash: string; text: string }[], vi: boolean): { text: string; removed: number } {
  const known = new Set(stated.map(s => s.hash));
  const rests = (text: string) => { const c = citedHashes(text, "names-apart").map(short); return c.length > 0 && c.every(h => known.has(h)); };
  let removed = 0, given = false, unknown = false;
  const lines = answer.split("\n").flatMap(line => {
    const kept = sentences(line).filter(s => {
      if (!/[\p{L}\p{N}]/u.test(s)) return true;
      // A label with nothing behind it says nothing.
      if (!/\p{L}/u.test(s.replace(/\[(?:FACT|INFERENCE|UNKNOWN)\]/gu, ""))) return false;
      const says = SAYS_UNKNOWN.test(normal(s));
      if (rests(line) && !says) { given = true; return true; }
      // "The data does not say why, but it was probably for speed" still offers one.
      if (says && !/\b(?:but|however|although|likely|probably|possibly)\b|(?<!\p{L})(?:nhưng|tuy\s+nhiên|có\s+lẽ|có\s+thể)(?!\p{L})/iu.test(normal(s))) { unknown = true; return true; }
      // What was done stays when a commit shows it; anything else here is an explanation without evidence.
      if (!givesReason(s) && citedHashes(s, "names-apart").length) return true;
      removed++;
      return false;
    });
    const text = kept.join(" ");
    return text.trim() || !line.trim() ? [text] : [];
  });
  const rest = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (given || unknown && !removed) return { text: rest, removed };
  // The reason may be recorded and the answer did not cite it: these records are shown, and the reader judges whether one fits.
  const records = stated.slice(0, 3).map(s => `\`${s.hash}\` "${s.text}"`).join("; ");
  const lead = (vi ? "[UNKNOWN] Dữ liệu đã mine ghi lại thay đổi gì, không ghi lý do cho điều bạn hỏi." : "[UNKNOWN] The mined data records what changed, and states no reason that could be matched to what you ask.")
    + (records ? (vi ? ` Các bản ghi có nêu lý do, có thể là cho thay đổi khác: ${records}.` : ` Records that do state a reason, maybe for another change: ${records}.`) : "");
  return { text: unknown || !rest ? [rest, unknown ? "" : lead].filter(Boolean).join("\n") : `${lead}\n\n${rest}`, removed };
}
