// "And the other one?": a question about a document that only makes sense after the one before it. Pure.

const REFERS = /^(?:còn|thế|vậy|rồi|tiếp|và|and|then|what\s+about|how\s+about|so)(?!\p{L})|thì\s+sao|(?<!\p{L})(?:nó|đó|(?<!(?:tháng|quý|năm|tuần|ngày|kỳ|đợt)\s+)này|kia|ấy|trên|vừa\s+rồi|trước\s+đó)(?!\p{L})|\b(?:it|its|that|those|these|this|them|they|former|latter|same|above|previous)\b/iu;
/** Whether the question leans on the one before: it points back, or is too short to say what it is about. */
export const leansOn = (question: string) => REFERS.test(question.normalize("NFC").trim()) || question.trim().split(/\s+/u).length <= 4;

export interface PastTurn { role: "user" | "assistant"; content: string }
/** What to search for: the question, after the ones it leans on, back to the first that stands on its own. The last line is the question. */
export function searchedWith(past: readonly PastTurn[], question: string): string {
  const lines = [question];
  for (const t of past.filter(t => t.role === "user").reverse()) {
    if (!leansOn(lines[0])) break;
    lines.unshift(t.content.replace(/\s+/gu, " ").trim());
  }
  return lines.join("\n");
}

const PAIRS = 2, CHARS = 500;
const clip = (s: string) => s.length > CHARS ? `${s.slice(0, CHARS - 1)}…` : s;

/**
 * The last questions about the same learning path and what was answered to them, without the lines the app adds. Only from
 * the saved conversation: what a browser sends as history does not say which documents it was about.
 */
export function pastTurns(
  messages: readonly { role: "user" | "assistant"; content: string; focus?: { kind: string; pathId?: string } }[],
  pathId: string, reference: string,
): PastTurn[] {
  const pairs: PastTurn[][] = [];
  for (let i = messages.length - 1; i > 0 && pairs.length < PAIRS; i--) {
    const answer = messages[i], asked = messages[i - 1];
    if (answer.role !== "assistant" || asked.role !== "user") continue;
    if (asked.focus?.kind !== "learning" || asked.focus.pathId !== pathId || !answer.content.includes(reference)) continue;
    const said = answer.content.slice(0, answer.content.indexOf(reference)).split(/\n\n(?=(?:Lưu ý|Ghi chú|Note):)/u)[0].trim();
    if (said) pairs.unshift([{ role: "user", content: clip(asked.content) }, { role: "assistant", content: clip(said) }]);
    i--;
  }
  return pairs.flat();
}
