// What a learning document forbids, and whether an answer kept that meaning. "Billing must not import Orders" is a rule: it
// says nothing about what the code does now. A small model turns it into "Billing does not import Orders", which is another
// claim, and may be false. Pure: it reads English and Vietnamese wording, and never writes an answer itself.

export interface DocumentRule {
  /** The sentence as the document has it. */
  text: string;
  /** Who must not, and what: names as written ("Billing", "Orders"). */
  subject: string;
  objects: string[];
}

const FORBIDS = /\b(?:must|may|shall|should|can|could)\s*(?:not|never)\b|\bcannot\b|\b(?:must|should|can)n['’]?t\b|\bnever\b|\b(?:is|are)\s+(?:not\s+(?:allowed|permitted)|forbidden|prohibited)\b|không\s+được(?:\s+phép)?|không\s+cho\s+phép|(?:nghiêm\s+)?cấm/iu;
/** A ban that is denied: "không cấm", "no rule forbids", "is not forbidden", "does not say that it must not". It holds the word, and says the opposite. */
const NOT_FORBIDDEN = /(?:không|chưa|chẳng)\s+(?:hề\s+)?(?:(?:có|phải)\s+)?(?:là\s+)?(?:(?:bất\s+kỳ\s+)?(?:quy\s+tắc|quy\s+định|luật|lệnh|điều\s+khoản|điều|câu|dòng|chỗ|tài\s+liệu|gì|ai)\s+)?(?:nào\s+|gì\s+)?(?:còn\s+)?(?:bị\s+)?(?:nghiêm\s+)?cấm|không\s+(?:phải|đúng)\s+(?:là\s+|rằng\s+)?(?:[^\s,.;]+\s+){0,2}không\s+được|(?:\b(?:not|never|no\s+longer)|n['’]t)\s+(?:\w+ly\s+)?(?:be(?:en)?\s+)?(?:forbid\w*|forbade|prohibit\w*|disallow\w*|bann?(?:s|ed)?)\b|\b(?:no|nothing|none|neither)\b(?:\s+(?!but\b)[\w'’]+){0,5}?\s+(?:forbid\w*|forbade|prohibit\w*|disallow\w*|bann?(?:s|ed)?)\b|\bnot\s+(?:true|the\s+case|correct)\s+that\b|(?:(?:không|chưa)\s+(?:hề\s+)?(?:nói|nêu|cho\s+biết|ghi|đề\s+cập)|(?:\bnot|n['’]t)\s+(?:\w+ly\s+)?(?:say|state|tell|mention))(?:(?!nhưng|\bmà\b|\bbut\b|\bonly\b|\bbecause\b|\bvì\b)[^,.;:]){0,60}?(?:\bcấm|không\s+được|must\s*not|may\s+not|cannot|not\s+(?:allowed|permitted)|forbidden|prohibited)/iu;
const NAME = /(?<![\p{L}\p{N}_])\p{Lu}[\p{L}\p{N}_]*(?![\p{L}\p{N}_])/gu;
/** Words that start a sentence, or stand in for a name. */
const COMMON = new Set("a an the it they this that these those how when where what which who if in on at for from to and or but only do not never each every all any no after before because then also theo khi nếu các một mọi không cấm nó họ đây đó và hoặc nhưng chỉ vì sau trước".split(" "));
const PRONOUN = /^(?:it|they|nó|họ)$/iu;
const nfc = (s: string) => s.normalize("NFC");
const names = (s: string) => (s.match(NAME) ?? []).filter(n => !COMMON.has(n.toLowerCase()));
const sentences = (s: string) => nfc(s).split(/(?<=[.!?;]["'”’)]*)\s+|\n+/u).map(x => x.trim()).filter(Boolean);

/** The prohibitions between named things in the lines (or paragraphs) of a document. */
export function rulesIn(lines: readonly string[]): DocumentRule[] {
  const out = new Map<string, DocumentRule>();
  let before: string[] = [];
  for (const text of lines.flatMap(sentences)) {
    const at = NOT_FORBIDDEN.test(text) ? null : FORBIDS.exec(text), own = names(text);
    if (at) {
      const head = text.slice(0, at.index), after = names(text.slice(at.index + at[0].length));
      const pronoun = PRONOUN.test(head.trim().split(/\s+/u).at(-1) ?? "");
      const subject = pronoun ? before[0] : names(head).at(-1) ?? after.shift();
      const objects = [...new Set(after)].filter(n => n !== subject);
      if (subject && objects.length) out.set(text, { text, subject, objects });
      if (pronoun) continue; // the next "it" is still the same one
    }
    if (own.length) before = own;
  }
  return [...out.values()];
}

/** "not allowed" in an answer. "cannot" and "không thể" are how small models say it. */
const SAYS_FORBIDDEN = /không\s+(?:hề\s+)?(?:được|nên|thể|cho\s+phép)|chưa\s+được\s+phép|\bcấm\b|vi\s+phạm|\b(?:must|may|shall|should|can|could)\s*not\b|\bcannot\b|\b(?:must|should|can)n['’]?t\b|\bnot\s+(?:be\s+)?(?:allowed|permitted)\b|\b(?:forbidden|prohibited|disallowed)\b/iu;
const SAYS_ALLOWED = /được\s+phép|được\s+(?:import|nhập|gọi|dùng|đọc)|có\s+thể|\b(?:may|can)\b|\b(?:allowed|permitted)\b/iu;
const SAYS_NOT = /(?<!\p{L})(?:không|chưa|đang)(?!\p{L})|\b(?:does|do|did|is|are|has|have)\s*(?:not|n['’]t)\b|\bis\s+(?:currently\s+)?import/iu;
/** The document not saying something is no claim about the code. */
const NOT_SAID = /(?:không|chưa|\bnot|n['’]t)\s+(?:thể\s+)?(?:nói|nêu|cho\s+biết|ghi|đề\s+cập|xác\s+định|biết|kết\s+luận|say|state|tell|show|mention|describe|determine)|\bcannot\s+(?:say|tell|be\s+(?:determined|told))/iu;
const DEPENDS = /import|nhập|gọi|dùng|sử\s+dụng|đọc|phụ\s+thuộc|truy\s+cập|\b(?:use|call|read|depend|access|reference)/iu;

const has = (text: string, name: string) => names(text).some(n => n.toLowerCase() === name.toLowerCase());
/** The sentence speaks about the subject doing it to one of the objects, in that order. */
function about(text: string, rule: DocumentRule): boolean {
  const found = names(text).map(n => n.toLowerCase()), first = found.indexOf(rule.subject.toLowerCase());
  return first >= 0 && rule.objects.some(o => found.indexOf(o.toLowerCase(), first + 1) > first) && DEPENDS.test(text);
}

export type RuleReading = "kept" | "described" | "permitted" | "missing";
export interface RuleCheck { rule: DocumentRule; reading: RuleReading; sentence?: string }

/**
 * How an answer gives each rule it speaks about, or was asked about:
 *  - kept: it says that this is not allowed;
 *  - described: it says that it does not happen (or does), which the document does not say;
 *  - permitted: it says the opposite;
 *  - missing: the question names both sides, and the answer never says whether it is allowed.
 */
export function readRules(rules: readonly DocumentRule[], question: string, answer: string): RuleCheck[] {
  // A conclusion drawn in the same sentence ("not allowed, so it does not import") is a claim of its own.
  const said = sentences(answer.replace(/[*_`]/g, "")).filter(s => !s.endsWith("?")).flatMap(s => s.split(/[,;]?\s+(?=(?:therefore|hence|thus|so|nên|do đó|vì vậy|vì thế)\s)/iu));
  return rules.flatMap((rule): RuleCheck[] => {
    let kept = false;
    for (const sentence of said) {
      const denied = NOT_FORBIDDEN.test(sentence), forbidden = !denied && SAYS_FORBIDDEN.test(sentence);
      if (denied && (about(sentence, rule) || asks(question, rule))) return [{ rule, reading: "permitted", sentence }];
      if (!about(sentence, rule)) { kept ||= forbidden && asks(question, rule); continue; }
      if (forbidden) { kept = true; continue; }
      if (NOT_SAID.test(sentence)) continue;
      if (SAYS_ALLOWED.test(sentence)) return [{ rule, reading: "permitted", sentence }];
      if (SAYS_NOT.test(sentence)) return [{ rule, reading: "described", sentence }];
    }
    return kept ? [{ rule, reading: "kept" }] : asks(question, rule) ? [{ rule, reading: "missing" }] : [];
  });
}
const asks = (question: string, rule: DocumentRule) => sentences(nfc(question)).some(q => has(q, rule.subject) && about(q, rule));

/**
 * Told to the model only when the question is about what a rule of the document forbids or allows. Told with every question,
 * a small model said "not allowed" to questions that had nothing to do with a rule.
 */
export function ruleGuidance(rules: readonly DocumentRule[], question: string): string {
  const named = (r: DocumentRule) => [r.subject, ...r.objects].some(n => has(nfc(question), n));
  if (!(DEPENDS.test(question) || SAYS_ALLOWED.test(question) || FORBIDS.test(question)) || !rules.some(named)) return "";
  return " A document gives rules, not the state of the source code: when it says something must not be done, answer that it is not allowed (Vietnamese: \"không được phép\"), never that it does not happen; when asked what the code does now, say that the document does not tell.";
}

/** The second answer is short; a small model that starts to repeat itself must not keep the person waiting. */
export const SECOND_TRY_TOKENS = 300;
/** What the model is told when it is asked once more. It gets the words of the document, not an answer. */
export function correction(checks: readonly RuleCheck[]): string {
  const wrong = checks.filter(c => c.reading !== "kept");
  return [
    "Your answer does not keep the meaning of the document. The document states this rule:",
    ...wrong.map(c => `"${c.rule.text}"`),
    "A rule says what is allowed or not allowed. It does not say what the source code does now.",
    "Answer the question again in the same language, in at most three short sentences. Say that it is not allowed (in Vietnamese: \"không được phép\"). If the question asks what the code does now, add that the document does not tell.",
  ].join("\n");
}
