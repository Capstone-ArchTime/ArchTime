// What the AI mentor's answer may claim as FACT. The model is asked to label each claim FACT / INFERENCE / UNKNOWN and to
// cite commits, but nothing makes it obey; this is the check that does, after the answer comes back:
// 1. A cited commit must be a commit mined for this project. Any other hash (made up, from another project, vanished) is
//    taken out of the text.
// 2. A FACT must rest on at least one commit that is still cited after step 1; one that does not becomes an INFERENCE.
// The product ("names-apart" below) also looks at what a claim says:
// 3. An item of a list may rest on the one commit that the line above the list names.
// 4. A FACT about the whole history ("all later commits ...") becomes an INFERENCE: one commit cannot show it.
// 5. A FACT that gives a reason in the model's own words becomes an INFERENCE: a commit shows what changed, not why.
// 6. A FACT stands only when the mined records show ALL it says: the date, title, author and counts of the commit, and which
//    change is the latest or the largest (provenClaims.ts). A right number does not carry what is said beside it.
// A statement without a label stays without one: that its date or a number is right does not show the rest of it. The server
// writes FACT only in sentences it puts together itself from the mined data (historyClaims.ts).
// Nothing else in the answer changes. Pure, so it is unit-testable; the caller looks the commits up.

import { givesReason, type ChangeHistory } from "./historyClaims.js";
import { provenByRecords } from "./provenClaims.js";

export type ClaimLabel = "FACT" | "INFERENCE" | "UNKNOWN";

export interface LabelCheck {
  /** FACT claims that had no valid citation and now read INFERENCE. */
  downgraded: number;
  /** Hashes that were cited but are not mined commits of this project, as the answer wrote them. */
  removedCitations: string[];
  /** Labels in the answer as returned to the user. */
  labels: Record<ClaimLabel, number>;
  // Product only; the research path (RQ2) keeps the record it was published with.
  /** Labels as the model wrote them. */
  modelLabels?: Record<ClaimLabel, number>;
  /** FACTs that stand because the line above their list names one valid commit. */
  inherited?: number;
  /** Statements without any label. */
  unlabelled?: number;
  /** FACTs that now read INFERENCE because the records contradict them, or do not show all they say. */
  mismatched?: number;
  /** Claims about the whole history, whatever their label; a FACT among them now reads INFERENCE. */
  general?: number;
  /** FACTs that now read INFERENCE because they give a reason in the model's own words. */
  reasons?: number;
}

/** What is known of a cited commit, to compare a claim with. */
export interface CommitFacts { hash: string; fullHash?: string | null; title?: string; /** As the mentor names people: a code, no address. */ author?: string; date?: Date | string; depAdded?: number; depRemoved?: number; resolvedAdded?: number | null; resolvedRemoved?: number | null; /** Source files at the commit. */ files?: number }

const LABEL = /\[(FACT|INFERENCE|UNKNOWN)\]/g;
// A commit hash as the model writes it: in backticks (as it is told to), or bare. A bare hex word only counts when it
// mixes digits and letters, so plain numbers ("1234567") and words ("deadbeef", "acceded") are not taken for hashes.
const CITATION = /`([0-9a-fA-F]{7,40})`|\b([0-9a-fA-F]{7,40})\b/g;
const looksLikeHash = (token: string, quoted: boolean) => quoted || (/[0-9]/.test(token) && /[a-fA-F]/.test(token));

/**
 * Which bare hex words are citations.
 * - "names-apart" (the product): not the ones that are part of a file name or a path. Built files carry such words
 *   (`assets/js/00348b81.15f60abc75.js`), and taking them out left names that do not exist.
 * - "any-hex-word": all of them, the rule every published answer was checked with. The research path (evaluation/rq2.ts)
 *   and ARCHTIME_METHOD=v1 keep it, and it is what the functions below do when no rule is given.
 */
export type CitationRule = "names-apart" | "any-hex-word";

// A slash beside the word always makes it part of a path. A dot or a hyphen only does with more of the name behind it:
// "a1b2c3d.js" is a file, "a1b2c3d." ends a sentence and "a1b2c3d..b2c3d4e" is a range of commits. A square bracket is no
// such "more": it opens the next label ("a1b2c3d.[FACT]"). An underscore needs no rule: it is a word character, so CITATION
// finds nothing beside one.
const NAME_BEFORE = /(?:[/\\]|[\p{L}\p{N}_}][.-])$/u;
const NAME_AFTER = /^(?:[/\\]|[.-][\p{L}\p{N}_{])/u;
/** ".../commit/a1b2c3d" is the address of a commit, so the hash is a citation although it stands in a path. */
const COMMIT_ADDRESS = /(?:^|[^\p{L}\p{N}_-])(?:commits?|compare)\/$/u;
/** The same commit as text: ".../commit/a1b2c3d.patch". */
const AS_PATCH = /^\.(?:diff|patch)(?!\.?[\p{L}\p{N}_/\\-])/u;
/** What a site shows at a commit: "https://.../blob/a1b2c3d/src/a.ts". Only in a web address: a repository can have a folder of that name. */
const WEB_ADDRESS = /https?:\/\/[^\s`"'<>]*\/(?:commits?|compare|tree|blob|raw)\/$/;

/** What stands beside a commit in Git's own notations: `owner/repo@a1b2c3d`, `origin/main..a1b2c3d`, `a1b2c3d:src/app.ts`. */
const REVISION_BEFORE = /(?:@|\.\.)$/;
const REVISION_AFTER = /^(?::|\.\.)/;

/** Whether text[start, end) lies in a backticked path: no space and a slash, and not one of Git's notations for a commit. */
function inQuotedPath(text: string, start: number, end: number): boolean {
  const open = text.lastIndexOf("`", start), close = text.indexOf("`", end);
  if (open < 0 || close < 0 || REVISION_BEFORE.test(text.slice(open, start)) || REVISION_AFTER.test(text.slice(end, close))) return false;
  const span = text.slice(open + 1, close);
  return /[/\\]/.test(span) && !/\s/.test(span);
}

/** Whether the hex word text[start, end) is part of a file name or a path. */
function partOfName(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(0, start - 10), start), after = text.slice(end, end + 8);
  if (COMMIT_ADDRESS.test(before) && AS_PATCH.test(after)) return false;
  if ((after[0] === "/" || !NAME_AFTER.test(after)) && WEB_ADDRESS.test(text.slice(Math.max(0, start - 300), start))) return false;
  if (NAME_AFTER.test(after)) return true;
  if (COMMIT_ADDRESS.test(before)) return false;
  return NAME_BEFORE.test(before) || inQuotedPath(text, start, end);
}

/** Two hashes joined by a slash or a hyphen, with nothing more of a path around them: "a1b2c3d/b2c3d4e" is two commits. */
const PAIR = /(`?)(?<![\p{L}\p{N}_./\\-])([0-9a-f]{7,40})[/-]([0-9a-f]{7,40})(?!\.*[\p{L}\p{N}_/\\-])\1/giu;

/** The text with each such pair replaced by what `by` makes of it. Only for "names-apart", which would take both for a path. */
function replacePairs(text: string, by: (pair: string, quote: string, hashes: string[]) => string): string {
  return text.replace(PAIR, (pair: string, quote: string, a: string, b: string, start: number) => {
    const name = !looksLikeHash(a, false) || !looksLikeHash(b, false) || (!quote && inQuotedPath(text, start, start + pair.length));
    return name ? pair : by(pair, quote, [a, b]);
  });
}

/** Whether what CITATION found at `start` of the text is a citation: `quoted` a hash in backticks, `bare` a hex word. */
function isCitation(text: string, start: number, quoted: string | undefined, bare: string | undefined, rule: CitationRule): boolean {
  if (!looksLikeHash(quoted ?? bare ?? "", quoted !== undefined)) return false;
  return bare === undefined || rule === "any-hex-word" || !partOfName(text, start, start + bare.length);
}

/** Every distinct hash the answer cites, lower-cased, for the caller to look up. */
export function citedHashes(answer: string, rule: CitationRule = "any-hex-word"): string[] {
  const found = new Set<string>();
  const text = rule === "names-apart" ? replacePairs(answer, (_pair, _quote, hashes) => hashes.join(" ")) : answer;
  for (const m of text.matchAll(CITATION)) {
    if (isCitation(text, m.index!, m[1], m[2], rule)) found.add((m[1] ?? m[2]).toLowerCase());
  }
  return [...found];
}

/** Takes the invalid citations out of one line and tidies what they leave behind: "()", "(, x)", doubled spaces. */
function stripCitations(line: string, isValid: (hash: string) => boolean, removed: Set<string>, rule: CitationRule): string {
  let changed = false;
  // An invalid hash of a pair goes together with what joins the two: "a1b2c3d/" alone would read as a path.
  const text = rule === "any-hex-word" ? line : replacePairs(line, (pair, quote, hashes) => {
    const kept = hashes.filter(h => isValid(h.toLowerCase()));
    if (kept.length === hashes.length) return pair;
    for (const h of hashes) if (!kept.includes(h)) removed.add(h);
    changed = true;
    return kept.length ? `${quote}${kept[0]}${quote}` : "";
  });
  const out = text.replace(CITATION, (whole, quoted: string | undefined, bare: string | undefined, start: number) => {
    const token = quoted ?? bare ?? "";
    if (!isCitation(text, start, quoted, bare, rule) || isValid(token.toLowerCase())) return whole;
    removed.add(token);
    changed = true;
    return "";
  });
  if (!changed) return line;
  return out
    // First, so that a long run of blanks costs the expressions below no time; they take a run whole or leave it whole.
    .replace(/[ \t]{2,}/g, " ")
    // "()", "(, )", "(see )", "(xem: )": brackets left with nothing to point at. No two \s* may stand side by side here:
    // on an open bracket followed by many blanks that takes cubic time, and the server answers nobody else meanwhile.
    .replace(/\(\s*(?:(?:see|cf\.?|xem)\s*)?(?:[:,;]\s*)?(?:[,;]\s*)*\)/gi, "")
    // "a1b2c3d`,." -> a list that lost its last item.
    .replace(/[ \t]*[,;][ \t]*([.!?:)])/g, "$1")
    .replace(/\(\s*[,;]\s*/g, "(")
    .replace(/\s*[,;]\s*\)/g, ")")
    .replace(/\s*,\s*,/g, ",")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]+$/, "");
}

const ITEM = /^(\s*)(?:[-*•+]|\d+[.)])\s+/;
const HEADING = /^\s*#{1,6}\s/;
const THING = "(?:commits?|snapshots?|releases?|versions?)";
// Claims about every commit, or about none. "All changes of this commit" is about one commit, so "changes" alone is not here.
const GENERAL = new RegExp([
  `\\ball\\s+(?!(?:of\\s+)?(?:the\\s+)?(?:listed|shown|these|those|cited)\\b)(?:[^\\s.]+\\s+){0,4}(?:commits|snapshots|releases|versions)\\b`, `\\b(?:every|each)\\s+(?:[^\\s.]+\\s+){0,2}${THING}\\b`,
  `\\bnone\\s+of\\s+the\\b`, `\\bno\\s+(?:other|later|earlier|further|subsequent|previous|more)\\s+(?:[^\\s.]+\\s+){0,2}(?:${THING}|changes?)\\b`,
  `\\bonly\\s+(?:[^\\s.]+\\s+){0,2}${THING}\\b`, `\\b(?:the\\s+rest|(?:the|all)\\s+(?:remaining|others?))\\b(?:\\s+of)?[^.]{0,20}(?:${THING}|history)\\b`,
  `\\b(?:entire|whole|full)\\s+(?:project\\s+)?history\\b`, `\\bnever\\b`,
  `(?<!\\p{L})(?:tất\\s+cả|mọi|toàn\\s+bộ)\\s+(?:[^\\s.]+\\s+){0,4}(?:commit|snapshot|phiên\\s+bản|lịch\\s+sử)(?!\\p{L})(?!\\s+(?:này|đó)(?!\\p{L}))`,
  `(?<!\\p{L})(?:các|những)\\s+(?:commit|snapshot|phiên\\s+bản)[^.]{0,40}(?<!\\p{L})đều(?!\\p{L})`,
  `(?<!\\p{L})không\\s+(?:có|còn)\\s+(?:commit|snapshot|phiên\\s+bản)\\s+nào(?!\\p{L})`, `(?<!\\p{L})(?:chưa\\s+(?:từng|bao\\s+giờ)|không\\s+bao\\s+giờ)(?!\\p{L})`,
  `(?<!\\p{L})(?:commit|snapshot)\\s+duy\\s+nhất(?!\\p{L})`,
].join("|"), "iu");
/** "[INFERENCE: based on ...]": a label with its reason in the same bracket, which LABEL does not see. */
const LONG_LABEL = /\[(FACT|INFERENCE|UNKNOWN)\s*[:\-–—]\s*([^\]\n]+)\]/g;
/** Whether a claim speaks of the whole history and not of the commits it names. */
export const isGeneral = (claim: string): boolean => GENERAL.test(claim.normalize("NFC"));

/** Statements of a line without a label: not a heading, the line that leads a list, a rule or a fragment. */
function statements(line: string): number {
  if (HEADING.test(line) || /:\s*[*_]*\s*$/.test(line) || /^\s*(?:[-*_]{3,}|\|.*)\s*$/.test(line)) return 0;
  return line.split(/(?<=[.!?])\s+/u).filter(s => s.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length >= 4).length;
}

const counted = (text: string): Record<ClaimLabel, number> => {
  const labels: Record<ClaimLabel, number> = { FACT: 0, INFERENCE: 0, UNKNOWN: 0 };
  for (const m of text.matchAll(LABEL)) labels[m[1] as ClaimLabel]++;
  return labels;
};

/**
 * Applies the rules to an answer. `isValid` says whether a cited hash (lower case, 7 to 40 characters) is a mined
 * commit of the project. A claim runs from its label to the next label on the same line, and the first claim of a line
 * also takes the text before its label, so "`a1b2c3d` [FACT] ..." counts the citation. `rule` says which bare hex words
 * are citations. With "names-apart" the rules of the product apply too; `facts` are the commits and `history` the changes by date
 * they compare with. Without `facts` what a claim says is not looked at.
 */
export function enforceClaimLabels(given: string, isValid: (hash: string) => boolean, rule: CitationRule = "any-hex-word", facts: readonly CommitFacts[] = [], history?: ChangeHistory | null): { text: string; check: LabelCheck } {
  const removed = new Set<string>();
  const product = rule === "names-apart";
  const answer = product ? given.replace(LONG_LABEL, "[$1] ($2)") : given;
  let downgraded = 0, inherited = 0, unlabelled = 0, mismatched = 0, general = 0, reasons = 0;
  // What the next list may rest on: the line above it, and the items it is nested in.
  let lead: string[] = [];
  let above: { indent: number; cited: string[] }[] = [];
  const validIn = (text: string) => citedHashes(text, rule).filter(isValid);
  /** Two ways to write one commit are one commit. */
  const distinct = (hashes: string[]) => hashes.filter((h, i) => !hashes.some((o, j) => j !== i && (o.startsWith(h) && (o.length > h.length || j < i))));
  const factsOf = (hash: string) => { const found = facts.filter(f => (f.fullHash ?? f.hash).toLowerCase().startsWith(hash) || (!f.fullHash && hash.startsWith(f.hash.toLowerCase()))); return found.length === 1 ? found[0] : undefined; };

  const lines = answer.split("\n").map(raw => {
    const before = removed.size;
    const line = stripCitations(raw, isValid, removed, rule);
    const stripped = removed.size > before || line !== raw;
    const item = product ? ITEM.exec(line) : null, indent = item?.[1].length ?? 0;
    let base: string[] = [];
    if (product && line.trim()) {
      const own = distinct(validIn(line));
      if (item) {
        above = above.filter(x => x.indent < indent);
        base = [...above].reverse().find(x => x.cited.length)?.cited ?? lead;
        above.push({ indent, cited: own });
      } else if (!HEADING.test(line) || own.length) { lead = own; above = []; }
    }
    const marks = [...line.matchAll(LABEL)];
    if (!marks.length && product) {
      if (!HEADING.test(line) && isGeneral(line)) general++;
      // Whatever it cites: only the model can say how sure it is, and the part of a sentence that was not checked would pass for a fact too.
      unlabelled += statements(line);
    }
    if (!marks.some(m => m[1] === "FACT") && !product) return line;
    let out = "";
    let cursor = 0;
    marks.forEach((mark, i) => {
      const start = mark.index!;
      const end = i + 1 < marks.length ? marks[i + 1].index! : line.length;
      const claim = line.slice(i === 0 ? 0 : start, end);
      out += line.slice(cursor, start);
      const wide = product && isGeneral(claim);
      if (wide) general++;
      let stands = mark[1] !== "FACT";
      if (!stands) {
        let cited = validIn(claim);
        // A claim that named a commit of its own, if only a made-up one, does not borrow another.
        const borrows = !cited.length && !!item && marks.length === 1 && !stripped && base.length === 1 && !wide;
        if (borrows) cited = base;
        if (!cited.length) downgraded++;
        stands = cited.length > 0 && !wide;
        const one = product && stands ? distinct(cited) : [], known = one.flatMap(h => factsOf(h) ?? []);
        if (stands && product && givesReason(claim)) { stands = false; reasons++; }
        // A commit whose record is not at hand, or is one of several, shows nothing.
        else if (facts.length && one.length && !(known.length === one.length && provenByRecords(claim, known, history))) { stands = false; mismatched++; }
        if (stands && borrows) inherited++;
      }
      if (stands) out += mark[0];
      else out += "[INFERENCE]";
      cursor = start + mark[0].length;
    });
    return out + line.slice(cursor);
  });

  const text = lines.join("\n");
  return { text, check: {
    downgraded, removedCitations: [...removed], labels: counted(text),
    ...(product ? { modelLabels: counted(answer), inherited, unlabelled, mismatched, general, reasons } : {}),
  } };
}

/**
 * An answer that picks a commit for a part of the history nobody here can check. Its words stay. A right record is no proof that it is
 * the commit that was asked for, so no FACT stays in it. `picked`: whether it names a commit as an answer at all, and not under UNKNOWN.
 */
export function unprovenScope(checked: { text: string; check: LabelCheck }): { text: string; check: LabelCheck; picked: boolean } {
  const { text, check } = checked, facts = check.labels.FACT;
  const picked = text.split("\n").some(line => !line.includes("[UNKNOWN]") && citedHashes(line, "names-apart").length > 0);
  return {
    picked, text: text.replace(/\[FACT\]/g, "[INFERENCE]"),
    check: { ...check, labels: { ...check.labels, FACT: 0, INFERENCE: check.labels.INFERENCE + facts }, mismatched: (check.mismatched ?? 0) + facts },
  };
}

/**
 * A matcher over the project's mined commits. A citation is valid when it is a prefix of a mined commit's full hash;
 * old snapshots kept only 7 characters, so for those the first 7 must agree.
 */
export function minedCommitMatcher(commits: { hash: string; fullHash?: string | null }[]): (hash: string) => boolean {
  const full = commits.map(c => (c.fullHash ?? "").toLowerCase()).filter(Boolean);
  const short = new Set(commits.filter(c => !c.fullHash).map(c => c.hash.toLowerCase().slice(0, 7)));
  return (hash: string) => {
    const h = hash.toLowerCase();
    if (h.length < 7) return false;
    return full.some(f => f.startsWith(h)) || short.has(h.slice(0, 7));
  };
}
