// Where in its document an answer comes from: a short verbatim quote, and the page and area when they are known. Pure.
import type { UploadedMaterialType } from "../../domain/onboarding/materialFile.js";
import type { DocumentRect, DocumentSource } from "../../domain/entities/ChatConversation.js";
import { rank, terms } from "./documentSearch.js";
import { readRules, rulesIn } from "../../domain/mentor/documentRules.js";

export interface Word { text: string; x: number; y: number; width: number; height: number }
export interface Section {
  number: number; text: string; image?: string; origin?: string;
  /** The separate pieces of `text`: the paragraphs of a slide, or the lines OCR read. */
  lines?: string[];
  /** OCR words and where they are, as fractions of the picture or scanned page that was read. */
  words?: Word[];
  /** A picture of an Office file: its size in pixels, and which of the `of` pictures of that size it is. */
  picture?: { w: number; h: number; nth: number; of: number };
  /** A row of the document's own change history: what it says may have been replaced since. */
  history?: boolean;
  /** The words as printed, when `text` adds to them (a table row, which names its columns). Quotes come from here. */
  raw?: string;
  /** A row of a table: the title above the table, its column names, what the row is about, and its values. */
  table?: { caption: string; head: string; label: string; cells: { column: string; text: string }[]; /** The number of each cell's first paragraph. */ places?: number[]; header?: boolean };
  /** The caption or paragraph beside a picture. */
  near?: string;
}
/** Text and pictures of a converted preview, by page. */
export interface PreviewIndex { pages: string[]; images: { page: number; w: number; h: number; rect: DocumentRect }[] }
export interface CitedPart { doc: number; query: string; ref: string; parts: { number: number; text: string; section?: Section }[] }
export interface SourceFile { fileId?: string; title?: string; name: string; type: UploadedMaterialType; preview?: PreviewIndex | null }

/** The paragraph a reader finds the facts at. A row is numbered by its first cell, and what was read stands in a later one. */
export function placeOf(part: { number: number; section?: Section }, count: (text: string) => number): number {
  const table = part.section?.table, places = table?.places;
  if (!table || !places) return part.number;
  const found = table.cells.map((c, i) => ({ at: places[i], n: i || table.cells.length === 1 ? count(c.text) : 0 }));
  const most = Math.max(0, ...found.map(f => f.n));
  return most ? found.find(f => f.n === most)!.at : part.number;
}

const QUOTE = 220, MAX_SOURCES = 6;
export const compact = (s: string) => s.normalize("NFKC").toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "");
const numbers = (s: string) => (s.match(/(?<![\p{L}\p{N}_-])\d+(?:[.,]\d+)*(?![\p{L}\p{N}_-])/gu) ?? []).map(n => n.replace(/,/g, ".").replace(/^(\d+)\.0{1,2}$/, "$1"));
const codes = (s: string) => terms(s.replace(/[\u2010-\u2015\u2212]/gu, "-")).filter(t => t.includes("_") || (/\p{L}/u.test(t) && /\d/.test(t)));
const SPELLED = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** The codes and numbers the answer adds to the question. */
function factsOf(question: string, answer: string) {
  const asked = new Set([...codes(question), ...numbers(question)]);
  return new Set([...codes(answer), ...numbers(answer)].filter(f => !asked.has(f)));
}
function hits(text: string, facts: Set<string>) {
  if (!facts.size) return 0;
  const found = new Set([...codes(text), ...numbers(text), ...terms(text).flatMap(t => SPELLED.includes(t) ? [String(SPELLED.indexOf(t))] : [])]);
  return [...facts].filter(f => found.has(f)).length;
}
/** Words of the answer that are not in the question, for pictures: a label read there is often the whole answer. */
const said = (question: string, answer: string) => { const asked = new Set(terms(question)); return new Set(terms(answer).filter(t => t.length > 2 && !asked.has(t))); };

/** The sentence, or line of a slide, that best supports the answer; cut around the fact when it is long. */
export function quoteOf(section: { text: string; lines?: string[]; raw?: string }, question: string, answer: string): string | undefined {
  const lines = section.lines?.filter(line => section.text.includes(line));
  const pieces = (section.raw ? [section.raw] : lines?.length ? lines : [section.text]).flatMap(line => line.length > QUOTE ? line.split(/(?<=[.!?;])\s+(?=\S)/u) : [line]).filter(s => s.trim());
  if (!pieces.length) return undefined;
  const facts = factsOf(question, answer), lexical = rank(pieces, `${question} ${answer}`);
  const own = said(question, answer);
  const best = pieces.map((text, i) => ({ text, score: hits(text, facts) * 1000 + lexical[i] + terms(text).filter(t => own.has(t)).length * 3 })).sort((a, b) => b.score - a.score)[0].text.trim();
  if (best.length <= QUOTE) return best;
  // Verbatim and on word boundaries, with the first supporting word near the middle.
  const words = [...best.matchAll(/\S+/gu)];
  const at = Math.max(0, words.findIndex(w => hits(w[0], facts) > 0));
  let from = at, to = at;
  while (true) {
    const left = from > 0 && words[to].index + words[to][0].length - words[from - 1].index <= QUOTE;
    if (left && (at - from <= to - at || to === words.length - 1)) { from--; continue; }
    if (to < words.length - 1 && words[to + 1].index + words[to + 1][0].length - words[from].index <= QUOTE) { to++; continue; }
    if (left) { from--; continue; }
    break;
  }
  return best.slice(words[from].index, words[to].index + words[to][0].length).slice(0, QUOTE);
}

const around = (list: Word[]): DocumentRect => {
  const x = Math.min(...list.map(w => w.x)), y = Math.min(...list.map(w => w.y));
  return { x, y, width: Math.max(...list.map(w => w.x + w.width)) - x, height: Math.max(...list.map(w => w.y + w.height)) - y };
};

/** The area of the words that make up `quote`, or undefined when they were not read in that order. */
export function areaOf(words: Word[] | undefined, quote: string | undefined): DocumentRect | undefined {
  const wanted = compact(quote ?? "");
  if (!words?.length || !wanted) return undefined;
  const parts = words.map(w => compact(w.text));
  const start = parts.join("").indexOf(wanted);
  if (start < 0) return undefined;
  let position = 0;
  const inside = words.filter((_, i) => { const from = position; position += parts[i].length; return parts[i] && from < start + wanted.length && position > start; });
  return around(inside);
}

/** The only page that holds the quote; a quote on several pages is told apart by the text around it, or not at all. */
export function pageOf(preview: PreviewIndex, quote: string, context: string): number | undefined {
  const pagesWith = (s: string) => s.length < 4 ? [] : preview.pages.flatMap((page, i) => page.includes(s) ? [i + 1] : []);
  let found = pagesWith(compact(quote));
  // A paragraph can run over the end of a page.
  if (!found.length && compact(quote).length > 60) found = pagesWith(compact(quote).slice(0, 50));
  if (found.length > 1) { const whole = pagesWith(compact(context).slice(0, 400)); if (whole.length) found = whole; }
  return found.length === 1 ? found[0] : undefined;
}

const inside = (frame: DocumentRect, r?: DocumentRect): DocumentRect => r ? { x: frame.x + r.x * frame.width, y: frame.y + r.y * frame.height, width: r.width * frame.width, height: r.height * frame.height } : frame;
const rounded = (r: DocumentRect): DocumentRect => {
  const at = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4, x = at(r.x), y = at(r.y);
  return { x, y, width: Math.min(at(r.width), at(1 - x)), height: Math.min(at(r.height), at(1 - y)) };
};

/** What a part of a document forbids. The lines OCR read keep a rule apart from the heading above it. */
export const rulesOf = (parts: readonly { text: string; section?: Section }[]) => rulesIn(parts.flatMap(p => p.section?.lines?.filter(l => p.text.includes(l)) ?? [p.text]));

/** The places of the rules the answer gives: a second claim, with a sentence of its own to show. */
function ruleSources(file: SourceFile, cited: CitedPart, question: string, answer: string): DocumentSource[] {
  return cited.parts.flatMap(part => {
    const { section, text } = part;
    if (section?.picture) return []; // its words are not in the preview: the picture as a whole is the source
    return readRules(rulesOf([part]), question, answer).filter(c => c.reading === "kept").map(({ rule }): DocumentSource => {
      const quote = rule.text.slice(0, QUOTE), rect = areaOf(section?.words, quote);
      const page = file.type !== "docx" ? part.number : file.preview ? pageOf(file.preview, quote, text) : undefined;
      return { fileId: file.fileId!, name: file.title ?? file.name, type: file.type, ref: cited.ref, ...(page ? { page } : {}), quote, ...(rect ? { rect: rounded(rect) } : {}) };
    });
  });
}

function sourceOf(file: SourceFile, cited: CitedPart, question: string, answer: string, supported: boolean): DocumentSource {
  // A range is one source: its quote comes from the paragraph that supports the answer best.
  const facts = factsOf(question, answer), scores = rank(cited.parts.map(p => p.text), `${question} ${answer}`);
  const part = cited.parts.map((p, i) => ({ p, score: hits(p.text, facts) * 1000 + scores[i] })).sort((a, b) => b.score - a.score)[0].p;
  const section = part.section, picture = section?.picture, scanned = !!section?.words;
  const source: DocumentSource = { fileId: file.fileId!, name: file.title ?? file.name, type: file.type, ref: cited.ref };
  if (file.type !== "docx") source.page = part.number;
  // What OCR did not read cannot be quoted from it; the picture itself is then the source.
  let quote = scanned && !supported ? undefined : quoteOf({ text: part.text, lines: section?.lines, raw: section?.raw }, question, answer);
  // On a page, the line; in a picture, the labels the answer names, which can be apart (a bar and its value).
  const own = said(question, answer), labels = picture ? section!.words?.filter(w => hits(w.text, facts) || terms(w.text).some(t => own.has(t))) : undefined;
  let rect = labels?.length ? around(labels) : scanned && !picture ? areaOf(section!.words, quote) : undefined;
  if (picture || (section?.image && file.type !== "pdf")) {
    const same = file.preview?.images.filter(i => picture && i.w === picture.w && i.h === picture.h && (file.type === "docx" || i.page === part.number)) ?? [];
    const shown = picture && same.length === picture.of ? same[picture.nth] : undefined;
    if (shown) { source.page = shown.page; rect = inside(shown.rect, rect); }
    // The words in a picture are not in the preview's text: without its place, its caption is what can be found.
    else { rect = undefined; quote = section?.near; }
  }
  if (file.type === "docx" && !source.page && quote && file.preview) source.page = pageOf(file.preview, quote, picture ? quote : section?.raw ?? part.text);
  // To mark a sentence without the number that was asked for would point at the wrong place; its page is enough.
  if (quote && source.page && facts.size && !hits(quote, facts) && !scanned) quote = undefined;
  if (quote) source.quote = quote.slice(0, QUOTE);
  if (rect && rect.width > 0 && rect.height > 0) source.rect = rounded(rect);
  return source;
}

/** The cited places as data, the best supported first. Among places cited for one question, those without the facts of the answer are left out when another has them. */
export function sourcesOf(cited: CitedPart[], files: SourceFile[], question: string, answer: string): DocumentSource[] {
  const facts = factsOf(question, answer), own = said(question, answer);
  const rated = cited.filter(c => c.parts.length && files[c.doc]?.fileId).map(c => {
    const support = Math.max(...c.parts.map(p => hits(p.text, facts) || (p.section?.words && terms(p.text).some(t => own.has(t)) ? 1 : 0)));
    return { c, support };
  });
  const pictured = (c: CitedPart) => c.parts.some(p => p.section?.image);
  const out = new Map<string, DocumentSource>();
  for (const { c, support } of rated.sort((a, b) => b.support - a.support)) {
    const together = rated.filter(r => r.c.query === c.query);
    if (!support && together.some(r => r.support)) continue;
    // Nothing that was read holds the answer, so it was seen in the picture the model was shown.
    if (!support && !pictured(c) && together.some(r => pictured(r.c))) continue;
    const key = `${files[c.doc].fileId}\n${c.ref}`;
    if (!out.has(key) && out.size < MAX_SOURCES) out.set(key, sourceOf(files[c.doc], c, question, answer, support > 0));
  }
  const main = [...out.values()], seen = new Set(main.map(s => `${s.fileId}\n${compact(s.quote ?? "")}`));
  for (const { c } of rated) for (const s of ruleSources(files[c.doc], c, question, answer)) {
    const key = `${s.fileId}\n${compact(s.quote!)}`;
    // A quote that already holds the sentence shows it.
    if (seen.has(key) || main.some(m => m.fileId === s.fileId && compact(m.quote ?? "").includes(compact(s.quote!)))) continue;
    seen.add(key);
    // The rule says more than the bare place it stands in.
    const plain = main.findIndex(m => m.fileId === s.fileId && m.ref === s.ref && !m.quote && !m.rect);
    if (plain >= 0) main[plain] = s; else main.push(s);
  }
  return main.slice(0, MAX_SOURCES);
}
