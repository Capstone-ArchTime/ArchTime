// Whether the record of a commit shows what a sentence says about its dependencies: "added five dependencies and removed
// none", "không thêm phụ thuộc nào". Numbers are read as digits and as words, and a sentence may deny something. What cannot be
// read for certain is not shown: the caller then does not let it stand as a FACT. Pure.

export interface DependencyCounts { added: number; removed: number }
type Verb = "add" | "remove" | "change";

const UNITS: Record<string, number> = {
  zero: 0, one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const DIGITS_VI: Record<string, number> = { một: 1, mốt: 1, hai: 2, ba: 3, bốn: 4, tư: 4, năm: 5, lăm: 5, sáu: 6, bảy: 7, bẩy: 7, tám: 8, chín: 9 };

/** Every word that is a number or a part of one, for whoever asks which words are left. */
export const NUMBER_WORDS: readonly string[] = [...Object.keys(UNITS), ...Object.keys(DIGITS_VI), "mười", "mươi"];

const VERBS: [RegExp, Verb][] = [
  [/^(?:add(?:s|ed|ing|itions?)?|introduc(?:e|es|ed|ing)|gain(?:s|ed|ing)?|new|thêm)$/u, "add"],
  [/^(?:remov(?:e|es|ed|ing|als?)|delet(?:e|es|ed|ing|ions?)|drop(?:s|ped|ping)?|eliminat(?:e|es|ed|ing)|los(?:e|es|t|ing)|xóa|xoá|bỏ|gỡ|bớt)$/u, "remove"],
  [/^(?:chang(?:e|es|ed|ing)|alter(?:s|ed|ing)?|modif(?:y|ies|ied|ying)|touch(?:es|ed|ing)?|affect(?:s|ed|ing)?|đổi)$/u, "change"],
];
const NOT = /^(?:not|no|none|never|nothing|neither|nor|without|cannot|zero|không|chưa|chẳng|chả)$/u;
const SAME = /^(?:unchanged|untouched|unaffected|unaltered|intact)$/u;
/** More than one or two of something, without saying how many; and words that make a number something else than that number. */
const VAGUE = /^(?:many|few|several|multiple|various|numerous|dozens?|hundreds?|thousands?|most|half|about|around|approximately|roughly|nearly|almost|over|least|more|fewer|less|up|nhiều|vài|khoảng|hơn|gần|chục|ít)$/u;
const ALL = /^(?:all|every|each|both|whole|entire|tất|toàn|mọi|hết)$/u;
/** "Only added" also says that nothing was removed. */
const ONLY = /^(?:only|just|solely|merely|chỉ)$/u;
const DEPENDENCY = /^(?:dependenc(?:y|ies)|imports?|phụ_thuộc)$/u;
const OTHER = /^(?:files?|lines?|modules?|packages?|components?|class(?:es)?|functions?|tests?|folders?|director(?:y|ies)|commits?|snapshots?|versions?|releases?|services?|layers?|routes?|tệp|file|dòng|gói|lớp|hàm|thư_mục|mô_đun|thành_phần|phiên_bản)$/u;
/** Dependencies of a package file are another number than those between source files. */
const PACKAGES = /\b(?:npm|yarn|pnpm|packages?|package\.json|lockfile|versions?|bump\w*)\b|(?<!\p{L})(?:gói|phiên\s+bản)(?!\p{L})/iu;

interface Part { verbs: Set<Verb>; denied: boolean; numbers: number[]; vague: boolean; all: boolean; only: boolean; about: "dependency" | "other" | null; /** Words of the part, for "it says nothing". */ words: number }

/** Number words of both languages as digits. "năm 2024" is a year and no five. */
function numbers(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i], next = words[i + 1];
    const tens = /^([a-z]+)[-‑]([a-z]+)$/.exec(w);
    if (tens && UNITS[tens[1]] >= 20 && UNITS[tens[2]] < 10) { out.push(String(UNITS[tens[1]] + UNITS[tens[2]])); continue; }
    if (w in UNITS) {
      let n = UNITS[w];
      if (n >= 20 && next in UNITS && UNITS[next] > 0 && UNITS[next] < 10) { n += UNITS[next]; i++; }
      if (words[i + 1] === "hundred") { out.push("vague?"); i++; continue; }
      out.push(String(n));
      continue;
    }
    if ((w === "một" && /^(?:số|vài|ít)$/u.test(next ?? "")) || w === "mấy") { out.push("vài"); if (w === "một") i++; continue; }
    if (w === "năm" && /^\d{4}$/.test(next ?? "")) { i++; continue; }
    if (w === "mười" || (w in DIGITS_VI && /^(?:mươi|mười)$/u.test(next ?? ""))) {
      let n = 10;
      if (w !== "mười") { n = DIGITS_VI[w] * 10; i++; }
      if (words[i + 1] in DIGITS_VI) n += DIGITS_VI[words[++i]];
      out.push(String(n));
      continue;
    }
    if (w in DIGITS_VI && /^(?:trăm|nghìn|ngàn)$/u.test(next ?? "")) { out.push("vague?"); i++; continue; }
    // "tư" and "ba" alone are seldom numbers, yet reading one too many only costs a FACT, never makes one.
    out.push(w in DIGITS_VI && !/^(?:tư|mốt|lăm)$/u.test(w) ? String(DIGITS_VI[w]) : w);
  }
  return out;
}

/** The text in lower case without what a claim does not say itself: titles in quotes, hashes, dates, labels and file names. */
function plain(claim: string, title?: string): string {
  let text = claim.normalize("NFC");
  if (title && title.trim().length > 3) text = text.split(title.trim().normalize("NFC")).join(" ");
  return text.replace(/\[(?:FACT|INFERENCE|UNKNOWN)\]/gu, " ").replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»/gu, " ").replace(/`[^`\n]*`/gu, " ").replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/giu, " ")
    .replace(/\bcontributor-[0-9a-f]+\b/giu, " ").replace(/(?<!\d)(?:\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{4})(?!\d)/gu, " ").replace(/\+\d+\s*\/\s*[-−–]\d+/gu, " ").toLowerCase()
    .replace(/n['’]t\b/gu, " not").replace(/\bnot\s+only\b|(?<!\p{L})không\s+(?:chỉ|những)(?!\p{L})/gu, " ")
    // Which commit is the latest or the largest is settled by the whole history (historyClaims.ts), not by this one.
    .replace(/\bmost\s+recent(?:ly)?\b|\bthe\s+most\b|(?:gần\s+(?:đây\s+)?|nhiều\s+)nhất/gu, " ")
    .replace(/phụ\s+thuộc/gu, "phụ_thuộc").replace(/thư\s+mục/gu, "thư_mục").replace(/mô\s*-?\s*đun/gu, "mô_đun").replace(/thành\s+phần/gu, "thành_phần").replace(/phiên\s+bản/gu, "phiên_bản")
    .replace(/(?:giữ|y)\s+nguyên|nguyên\s+vẹn|\b(?:stay(?:s|ed)?|remain(?:s|ed)?|kept|keeps?|left|leaves?)\s+(?:(?:all|the|its|file|dependenc\w+|imports?|count|number|of|exactly)\s+)*(?:the\s+)?(?:same|as\s+(?:they|it)\s+(?:was|were|is|are)|alone)\b/gu, " unchanged ")
    .replace(/thay\s+đổi|sửa\s+đổi/gu, "đổi");
}

function parts(text: string): Part[] {
  return text.split(/[.;:,()!?\n—–]|\s-\s|\s(?:and|but|while|whereas|yet|và|nhưng|còn|mà)(?=\s)|\s(?=without\s)/u).flatMap(piece => {
    const words = numbers(piece.match(/[\p{L}\p{N}_‑-]+/gu) ?? []);
    if (!words.length) return [];
    const part: Part = { verbs: new Set(), denied: false, numbers: [], vague: false, all: false, only: false, about: null, words: words.length };
    words.forEach((w, i) => {
      for (const [is, verb] of VERBS) if (is.test(w)) part.verbs.add(verb);
      if (NOT.test(w) || w === "0") part.denied = true;
      if (SAME.test(w)) { part.denied = true; part.verbs.add("change"); }
      if (VAGUE.test(w) || w === "vague?") part.vague = true;
      if (ALL.test(w)) part.all = true;
      if (ONLY.test(w)) part.only = true;
      if (/^\d+$/.test(w) && w !== "0") {
        // The number counts the first thing named after it; "file dependencies" are dependencies.
        const named = words.slice(i + 1).find((x, j, rest) => DEPENDENCY.test(x) || (OTHER.test(x) && !DEPENDENCY.test(rest[j + 1] ?? "")));
        if (!named || DEPENDENCY.test(named)) part.numbers.push(+w);
      }
    });
    part.about = words.some(w => DEPENDENCY.test(w)) ? "dependency" : words.some(w => OTHER.test(w)) ? "other" : null;
    return [part];
  });
}

/**
 * Whether the counts show what the claim says. `known` are the ways the commit was counted (file dependencies, raw imports):
 * each statement has to be right by one of them. True when the claim says nothing that the counts could settle. A denial that is
 * not about dependencies is never shown by a commit record, so it is false.
 */
export function shownByCounts(claim: string, known: readonly DependencyCounts[], title?: string): boolean {
  const text = plain(claim, title), all = parts(text), dependency = all.some(p => p.about === "dependency");
  const packages = PACKAGES.test(text);
  const count = (c: DependencyCounts, verb: Verb) => (verb === "add" ? c.added : verb === "remove" ? c.removed : c.added + c.removed);
  const some = (ok: (c: DependencyCounts) => boolean) => known.some(ok);
  let last: Set<Verb> = new Set();
  return all.every((p, i) => {
    // "removed none", "two removed": about dependencies when the sentence is, and the part names nothing else.
    const about = p.about === "dependency" || (p.about === null && dependency && (p.verbs.size > 0 || (p.denied && p.words <= 3)));
    // A number that counts nothing named, beside what is said of dependencies, was compared with nothing.
    if (!about) { if (p.verbs.size) last = new Set(); return !p.denied && !(dependency && p.numbers.length); }
    let verbs = p.verbs;
    if (!verbs.size) verbs = last.size ? last : all.slice(i + 1).find(n => n.verbs.size)?.verbs ?? verbs;
    last = verbs;
    if (p.denied) return !p.numbers.length && !p.vague && verbs.size > 0 && !packages && some(c => [...verbs].every(v => count(c, v) === 0));
    if (p.vague || (p.all && verbs.size)) return false;
    if (p.only && (packages || !(["add", "remove"] as const).every(v => verbs.has(v) || verbs.has("change") || some(c => count(c, v) === 0)))) return false;
    if (p.numbers.length) return p.numbers.length === 1 && verbs.size === 1 && !packages && some(c => count(c, [...verbs][0]) === p.numbers[0]);
    // "changed the dependencies" without a number is wrong only when none was.
    return packages || !known.length || !verbs.size || some(c => [...verbs].every(v => count(c, v) > 0));
  });
}
