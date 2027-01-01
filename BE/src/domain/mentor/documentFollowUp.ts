// "And the other one?": a question about a document that only makes sense after the one before it. Pure.

/** What the app writes before the source of an answer about a learning document; it also tells such an answer from others. */
export const DOCUMENT_REF = "📄 Tài liệu · ";

const WHOLE_PATH = /(?<!\p{L})(?:cả|toàn\s+bộ|trong|khắp)\s+lộ\s+trình(?!\p{L})|(?<!\p{L})tất\s+cả\s+(?:các\s+|những\s+)?tài\s+liệu(?!\p{L})|(?<!\p{L})(?:tài\s+liệu|tệp|file)\s+(?:khác|còn\s+lại|kia)(?!\p{L})|\b(?:whole|entire)\s+(?:learning\s+)?path\b|\bin\s+(?:the|this|my)\s+learning\s+path\b|\b(?:other|both|all\s+(?:of\s+)?(?:the|my|these))\s+(?:learning\s+)?(?:documents|files)\b|\bother\s+(?:document|file)\b/iu;
/** Whether the person asks for the other documents of the learning path too, in so many words. */
export const asksWholePath = (question: string) => WHOLE_PATH.test(question.normalize("NFC"));

const OPEN_ONE = /(?<!\p{L})(?:tài\s+liệu|tệp|file)\s+(?:này|đang\s+mở)(?!\p{L})|\b(?:this|the\s+open)\s+(?:document|file)\b/iu;
/**
 * Whether the other documents of the path are searched too: chosen on the page, asked for in the question, or asked for in
 * the question this one leans on. Nothing else opens them: what the open document does not say is not taken from another.
 */
export const searchesPath = (question: string, chosen: boolean, past: readonly PastTurn[]) => chosen || asksWholePath(question)
  || (!OPEN_ONE.test(question.normalize("NFC")) && leansOn(question) && asksWholePath(past.filter(t => t.role === "user").at(-1)?.content ?? ""));

const OVERVIEW = /(?<!\p{L})(?:tóm\s+(?:tắt|lược)|tổng\s+quan|ý\s+chính|nội\s+dung\s+chính|điểm\s+chính|nói\s+về\s+(?:cái\s+)?(?:gì|điều\s+gì)|viết\s+về\s+gì|về\s+(?:cái\s+)?gì\s*(?=[?.!;]|$))(?!\p{L})|\b(?:summar(?:y|i[sz]e[sd]?)|sum\s+up|overview|main\s+(?:points?|ideas?)|key\s+points?|gist)\b|\bwhat(?:\s+is|['’]s|\s+are|\s+does)\b.{0,80}\b(?:about|cover)\b/iu;
/**
 * What somebody typed, on one line, its own lines still told apart by ";" (the search asks for each). The chat and the search of
 * the document both judge what is asked from this, so "Summarise this document" with a second line below is one question to both.
 */
export const oneLine = (question: string) => question.normalize("NFC").split(/[\r\n\u2028\u2029]/u).map(l => l.trim()).filter(Boolean).join("; ").replace(/([?.!:;,]); /gu, "$1 ");
/** A question about a document as a whole: no single passage answers it, and no word of it says where to look. */
export const asksOverview = (question: string) => OVERVIEW.test(oneLine(question));

const REFERS = /^(?:còn|thế|vậy|rồi|tiếp|và|and|then|what\s+about|how\s+about|so)(?!\p{L})|thì\s+sao|(?<!\p{L})(?:nó|đó|(?<!(?:tháng|quý|năm|tuần|ngày|kỳ|đợt)\s+)này|kia|ấy|trên|vừa\s+rồi|trước\s+đó)(?!\p{L})|\b(?:it|its|that|those|these|this|them|they|former|latter|same|above|previous)\b/iu;
/** Whether the question leans on the one before: it points back, or is too short to say what it is about. */
export const leansOn = (question: string) => REFERS.test(question.normalize("NFC").trim()) || question.trim().split(/\s+/u).length <= 4;

export interface PastTurn { role: "user" | "assistant"; content: string }
/** What to search for: the question, after the ones it leans on, back to the first that stands on its own. The last line is the question. */
export function searchedWith(past: readonly PastTurn[], question: string): string {
  const lines = [oneLine(question)];
  for (const t of past.filter(t => t.role === "user").reverse()) {
    if (!leansOn(lines[0])) break;
    lines.unshift(t.content.replace(/\s+/gu, " ").trim());
  }
  return lines.join("\n");
}

/** The question itself, out of what searchedWith made. */
export const questionOf = (searched: string) => searched.slice(searched.lastIndexOf("\n") + 1);

const PAIRS = 2, CHARS = 500;
const clip = (s: string) => s.length > CHARS ? `${s.slice(0, CHARS - 1)}…` : s;

/**
 * The last questions about the same document of the same learning path and what was answered to them, without the lines the app adds. Only from
 * the saved conversation: what a browser sends as history does not say which documents it was about.
 */
export function pastTurns(
  messages: readonly { role: "user" | "assistant"; content: string; focus?: { kind: string; id?: string; pathId?: string; fileId?: string } }[],
  on: { pathId: string; fileId?: string; stepId?: string }, reference: string,
): PastTurn[] {
  const pairs: PastTurn[][] = [];
  for (let i = messages.length - 1; i > 0 && pairs.length < PAIRS; i--) {
    const answer = messages[i], asked = messages[i - 1];
    if (answer.role !== "assistant" || asked.role !== "user") continue;
    if (asked.focus?.kind !== "learning" || asked.focus.pathId !== on.pathId || !answer.content.includes(reference)) continue;
    // Questions saved before documents were named say only their step.
    if (on.fileId && (asked.focus.fileId ? asked.focus.fileId !== on.fileId : asked.focus.id !== on.stepId)) continue;
    const said = answer.content.slice(0, answer.content.indexOf(reference)).split(/\n\n(?=(?:Lưu ý|Ghi chú|Note):)/u)[0].trim();
    if (said) pairs.unshift([{ role: "user", content: clip(asked.content) }, { role: "assistant", content: clip(said) }]);
    i--;
  }
  return pairs.flat();
}
