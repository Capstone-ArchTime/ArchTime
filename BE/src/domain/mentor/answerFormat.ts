// "Only write the two percentages": the shape of an answer, not a part of the question. A small model that may write
// nothing but numbers picks them before it has said what they are. It answers in sentences first; the numbers are then
// taken from the checked sentence as they stand. Pure.

/** Not with the `i` flag: it would let the range take the plain letter "s" (through U+017F), and every English text pass for Vietnamese. */
export const inVietnamese = (text: string) => /[à-ỹđ]/u.test(text.normalize("NFC").toLowerCase());

/** An answer that says the document does not have it, and gives nothing. */
export const refuses = (text: string) => !/(?<![\p{L}\p{N}_-])\d/u.test(text) && /(?<!\p{L})(?:không|chưa)\s+(?:\p{L}+\s+){0,2}(?:có|nêu|cung\s+cấp|đề\s+cập|tìm\s+thấy|được|trong|ghi|nói)(?!\p{L})|\b(?:not|n['’]t|no)\b/iu.test(text.normalize("NFC"));
const ABSENT = /(?<!\p{L})(?:không|chưa)\s+(?:có|thấy|tìm\s+thấy|nêu)\s+(?:\p{L}+\s+)?thông\s+tin(?!\p{L})|(?:tài\s+liệu|trích\s+đoạn|đoạn\s+trích|văn\s+bản)[^.]{0,40}(?<!\p{L})(?:không|chưa)\s+(?:\p{L}+\s+){0,2}(?:có|nêu|nói|đề\s+cập|cung\s+cấp|ghi|chứa)(?!\p{L})|(?<!\p{L})(?:không|chưa)\s+(?:\p{L}+\s+){0,4}trong\s+(?:\p{L}+\s+){0,2}(?:tài\s+liệu|đoạn\s+trích|trích\s+đoạn)|\b(?:extracts?|documents?|text)\b[^.]{0,30}\b(?:does|do|did|is|are)(?:\s+not|n['’]t)\b|\bnot\s+(?:\w+\s+){0,4}in\s+the\s+(?:\w+\s+)?(?:extracts?|documents?)\b/iu;
/** Whether an answer says somewhere that the document does not give what was asked. */
export const saysAbsent = (text: string) => ABSENT.test(text.normalize("NFC"));
/** A small model copies "not in the extract" from its instructions, whatever the language of the question. */
export const plainRefusal = (text: string, vietnamese: boolean) =>
  vietnamese && /^\W*(?:(?:the\s+answer|it|this)\s+is\s+)?(?:not|không(?:\s+có)?)\s+(?:in|trong)\s+(?:the\s+)?extracts?\W*$/iu.test(text) ? "Tài liệu không nêu thông tin này." : text;

/** Whether a question is about something drawn. "Mô hình" (model), "tình hình" (situation) and "ảnh hưởng" (influence) are not. */
export const asksForPicture = (text: string) => /(?<!\p{L})(?:(?<!(?:mô|tình|điển|cấu|màn|loại|địa|truyền|vô|hữu)\s+)hình(?!\s+(?:thức|thành|dung|như))|ảnh(?!\s+hưởng)|biểu\s+đồ|sơ\s+đồ|mũi\s+tên)(?!\p{L})|\b(?:diagram|graph|figure|chart|picture|image|arrow)s?\b/iu.test(text.normalize("NFC"));

export interface NumberFormat { /** The question without the instruction. */ question: string; count?: number; percent: boolean }

const COUNTS: Record<string, number> = { một: 1, hai: 2, ba: 3, bốn: 4, năm: 5, one: 1, two: 2, three: 3, four: 4, five: 5 };
const KIND = "(?:(?:các|những|the)\\s+)?(?:(?<n>\\d|một|hai|ba|bốn|năm|one|two|three|four|five)\\s+)?(?:(?:các|những)\\s+)?(?<kind>(?:giá\\s+trị\\s+|con\\s+|số\\s+)?(?:tỷ|tỉ)\\s+lệ(?:\\s+(?:phần\\s+trăm|%))?|(?:con\\s+)?số(?:\\s+(?:phần\\s+trăm|liệu|%))?|phần\\s+trăm|giá\\s+trị|percentages?|numbers?|figures?|values?)";
const ONLY = new RegExp(`^(?:và\\s+|and\\s+|hãy\\s+|vui\\s+lòng\\s+|please\\s+)*(?:chỉ\\s+(?:cần\\s+)?(?:ghi|nêu|viết|trả\\s+lời|đưa\\s+ra|đưa|cho|điền)(?:\\s+(?:ra|bằng|đúng|lại))*|(?:only|just)\\s+(?:write|give|state|return|answer(?:\\s+with)?)|(?:write|give|state|return|answer|reply|respond)(?:\\s+with|\\s+in)?\\s+(?:only|just))\\s+${KIND}(?:\\s+(?:theo\\s+(?:đúng\\s+)?thứ\\s+tự|tương\\s+ứng|in\\s+(?:that\\s+)?order))?\\s*[.!]?$`, "iu");

/** The instruction to answer with nothing but numbers, and the question without it; null when there is none. */
export function numberFormat(question: string): NumberFormat | null {
  const text = question.normalize("NFC");
  let found: Pick<NumberFormat, "count" | "percent"> | null = null;
  const kept = text.split(/(?<=[.!?;:])\s+|\n+/u).map(sentence => {
    const clauses = sentence.split(/,\s+/u), rest = clauses.filter(c => {
      const m = ONLY.exec(c.trim());
      if (!m) return true;
      const n = m.groups?.n?.toLowerCase();
      found = { ...(n ? { count: COUNTS[n] ?? Number(n) } : {}), percent: /phần\s+trăm|%|percent/iu.test(m.groups!.kind) };
      return false;
    });
    return rest.length === clauses.length ? sentence : rest.length ? `${rest.join(", ").replace(/[,.;]\s*$/u, "")}.` : "";
  }).filter(Boolean).join(" ").trim();
  return found && kept.length > 8 ? { question: kept, ...(found as Pick<NumberFormat, "count" | "percent">) } : null;
}

const UNIT = /^\s?(?:%|phần\s+trăm|percent)/iu;
/** The numbers of a checked answer in the shape that was asked for, as they stand there; null when they are not exactly those. */
export function onlyNumbers(answer: string, numbers: readonly { raw: string; start: number; end: number }[], format: NumberFormat): string | null {
  const text = answer.normalize("NFC");
  const taken = numbers.map(n => ({ ...n, unit: UNIT.exec(text.slice(n.end))?.[0] ?? "" })).filter(n => !format.percent || n.unit);
  const kept = taken.filter((n, i) => taken.findIndex(o => o.raw === n.raw) === i);
  if (!kept.length || (format.count !== undefined && kept.length !== format.count)) return null;
  const change = kept.length === 2 && /(?:từ|from)\s*$/iu.test(text.slice(0, kept[0].start)) && /xuống|đến|tới|lên|còn|\bto\b/iu.test(text.slice(kept[0].end, kept[1].start));
  return kept.map(n => n.raw + n.unit).join(change ? " → " : ", ");
}
