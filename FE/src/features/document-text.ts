// Finding words in the text of a page. A PDF keeps its text in pieces: a line, half a word, "fi" as one sign, an accent
// apart from its letter. So both sides are folded to the same plain letters first, and what is found is given back as
// the pieces it came from. Nothing here guesses: words that are not on the page are not found.

/** A piece of a page's text (pdf.js TextItem), in the order the text layer draws it. */
export interface TextPiece { str: string; hasEOL?: boolean }
/** A part of one piece: characters [start, end) of its string. */
export interface PieceRange { item: number; start: number; end: number }
export interface TextIndex {
  /** Folded letters, no spaces or dashes; `bare` has no accents either. One entry of the arrays per letter. */
  text: string;
  bare: string;
  item: number[];
  start: number[];
  end: number[];
  /** What stood before the letter: 0 nothing, 1 the edge of a piece or a line (perhaps inside a word), 2 a space. */
  gap: number[];
}
export interface QuoteMatch {
  ranges: PieceRange[];
  /** How much of the quote is on this page, 0..1. */
  share: number;
  /** The parts of the folded quote found here, [from, to). */
  parts: [number, number][];
}

const MARKS = /\p{M}/gu;
const SPACE = /\s/u;
/** Dashes (a word cut at the end of a line), invisible signs, and what lists and tables put around their text. */
const SKIP = /[\p{Pd}\u00ad\u200b-\u200f\u2060\ufeff\u2212|•●▪■◦‣·…\uf0b7\uf0a7]/u;
const PLAIN: Record<string, string> = { '“': '"', '”': '"', '„': '"', '«': '"', '»': '"', '‘': "'", '’': "'", '‚': "'", '′': "'", '×': 'x', '⁄': '/' };

const bareOf = (letters: string) => letters.normalize('NFD').replace(MARKS, '').replace(/đ/g, 'd');

/** Letters with their accents, one cluster at a time, so an accent stored apart from its letter joins it. */
function* clusters(text: string): Generator<{ text: string; at: number; end: number }> {
  for (const m of text.matchAll(/\P{M}\p{M}*|\p{M}+/gsu)) yield { text: m[0], at: m.index, end: m.index + m[0].length };
}
const fold = (cluster: string) => (PLAIN[cluster] ?? cluster.normalize('NFKC')).toLowerCase().normalize('NFC');

export function indexText(pieces: readonly TextPiece[]): TextIndex {
  const out: TextIndex = { text: '', bare: '', item: [], start: [], end: [], gap: [] };
  const text: string[] = [], bare: string[] = [];
  let gap = 0;
  pieces.forEach((piece, item) => {
    gap = Math.max(gap, 1);
    for (const c of clusters(piece.str)) {
      const folded = fold(c.text);
      // An accent drawn as a piece of its own belongs to the letter before it.
      if (/^\p{M}+$/u.test(c.text)) {
        const last = text.length - 1;
        if (last >= 0 && gap < 2) text[last] = (text[last] + c.text).normalize('NFC').slice(0, 1);
        continue;
      }
      for (const letter of folded) {
        if (SPACE.test(letter)) { gap = 2; continue; }
        if (SKIP.test(letter)) continue;
        // One entry per UTF-16 unit, so that a place in the string is a place in the arrays.
        const plain = bareOf(letter);
        for (let u = 0; u < letter.length; u++) {
          text.push(letter[u]); bare.push(plain.length === letter.length ? plain[u] : plain[0] ?? letter[u]);
          out.item.push(item); out.start.push(c.at); out.end.push(c.end); out.gap.push(u ? 0 : gap);
        }
        gap = 0;
      }
    }
    if (piece.hasEOL) gap = Math.max(gap, 1);
  });
  out.text = text.join('');
  out.bare = bare.join('');
  return out;
}

/** Folded letters [from, to) as parts of the pieces they came from. */
export function rangesOf(index: TextIndex, from: number, to: number): PieceRange[] {
  const out: PieceRange[] = [];
  for (let i = from; i < to; i++) {
    const last = out[out.length - 1];
    if (last && last.item === index.item[i]) last.end = Math.max(last.end, index.end[i]);
    else out.push({ item: index.item[i], start: index.start[i], end: index.end[i] });
  }
  return out;
}

/** Every place of the words a person typed: accents and case do not matter, spaces between words do. */
export function searchText(index: TextIndex, query: string, limit = 500): PieceRange[][] {
  const wanted = indexText([{ str: query.trim() }]);
  const out: PieceRange[][] = [];
  if (!wanted.bare) return out;
  // Typed with accents, only the same accents count; typed without, any.
  const accented = wanted.text !== wanted.bare;
  const text = accented ? index.text : index.bare, words = accented ? wanted.text : wanted.bare;
  for (let at = text.indexOf(words); at >= 0 && out.length < limit; at = text.indexOf(words, at + 1)) {
    let same = true;
    for (let k = 1; k < words.length && same; k++) same = wanted.gap[k] === 2 ? index.gap[at + k] > 0 : index.gap[at + k] < 2;
    if (!same) continue;
    out.push(rangesOf(index, at, at + words.length));
    at += words.length - 1;
  }
  return out;
}

const mergeParts = (parts: [number, number][]) => {
  const out: [number, number][] = [];
  for (const [from, to] of [...parts].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
};

/** `word`: whether a word begins at this letter. */
export interface Quote { text: string; bare: string; lines: [number, number][]; word: boolean[] }
/** A quote ready to be looked for; its lines (or table cells) are kept, as a slide may give them in another order. */
export function prepareQuote(quote: string): Quote | null {
  let text = '', bare = '';
  const lines: [number, number][] = [], word: boolean[] = [];
  for (const line of quote.split(/\r?\n|\||…|\.{3,}/)) {
    const folded = indexText([{ str: line }]);
    if (!folded.text) continue;
    lines.push([text.length, text.length + folded.text.length]);
    text += folded.text; bare += folded.bare;
    word.push(...folded.gap.map(gap => gap > 0));
  }
  return text.length >= 2 ? { text, bare, lines, word } : null;
}

/**
 * The quote on one page. Whole when it is there; else the parts of it that are, for a passage that goes on over the page
 * or a slide read in another order: whole lines, and runs of whole words of at least `run` letters. Null when nothing of it is there.
 */
export function findQuote(index: TextIndex, quote: Quote, run = 24): QuoteMatch | null {
  for (const [text, words] of [[index.text, quote.text], [index.bare, quote.bare]]) {
    const at = text.indexOf(words);
    if (at >= 0) return { ranges: rangesOf(index, at, at + words.length), share: 1, parts: [[0, words.length]] };
  }
  const text = index.bare, words = quote.bare;
  const found: { q: number; at: number; length: number }[] = [];
  let from = 0;
  const place = (piece: string) => { const next = text.indexOf(piece, from); return next >= 0 ? next : text.indexOf(piece); };
  for (const [a, b] of quote.lines) {
    if (b - a >= 4 && quote.lines.length > 1) {
      const at = place(words.slice(a, b));
      if (at >= 0) { found.push({ q: a, at, length: b - a }); from = at + b - a; continue; }
    }
    for (let q = a; q + run <= b;) {
      const at = quote.word[q] ? place(words.slice(q, q + run)) : -1;
      if (at < 0) { q++; continue; }
      let length = run;
      while (q + length < b && text[at + length] === words[q + length]) length++;
      // Back to the end of a word.
      while (length > 0 && q + length < b && !quote.word[q + length]) length--;
      if (length < run) { q++; continue; }
      found.push({ q, at, length });
      from = at + length; q += length;
    }
  }
  if (!found.length) return null;
  const parts = mergeParts(found.map(f => [f.q, f.q + f.length]));
  const places = mergeParts(found.map(f => [f.at, f.at + f.length]));
  return { ranges: places.flatMap(([a, b]) => rangesOf(index, a, b)), share: parts.reduce((n, [a, b]) => n + b - a, 0) / words.length, parts };
}

/** How much of a quote must be on a page before that page may be shown as its place. */
export const ENOUGH = 0.7;
/** A short run of letters turns up by chance over a whole document, less so on the page the server named. */
export const RUN = { namedPage: 14, search: 24 } as const;

export interface QuotePlace { page: number; match: QuoteMatch }
export interface QuoteResult { places: QuotePlace[]; whole: boolean }

/**
 * Where the quote is: on the page the server named, or, without one (a Word file), on the first page that has all of it,
 * else the page that has most. The part that runs over to the next page, or began on the one before, comes along.
 */
export async function locateQuote(
  { quote, page, pages, textOf, onProgress, stopped }: {
    quote: string; page?: number; pages: number; textOf: (page: number) => Promise<TextIndex>;
    onProgress?: (page: number) => void; stopped?: () => boolean;
  },
): Promise<QuoteResult | null> {
  const wanted = prepareQuote(quote);
  if (!wanted) return null;
  let best: QuotePlace | null = null;
  if (page) {
    const match = page <= pages ? findQuote(await textOf(page), wanted, RUN.namedPage) : null;
    if (match?.share === 1) return { places: [{ page, match }], whole: true };
    // The page is the server's word. Part of the passage may stand on the next one, so less than half is judged with it.
    if (match) best = { page, match };
  } else {
    for (let p = 1; p <= pages; p++) {
      if (stopped?.()) return null;
      onProgress?.(p);
      const match = findQuote(await textOf(p), wanted, RUN.search);
      if (match?.share === 1) return { places: [{ page: p, match }], whole: true };
      if (match && (!best || match.share > best.match.share)) best = { page: p, match };
    }
  }
  if (!best || stopped?.()) return null;
  const places = [best];
  const length = wanted.text.length, [first] = best.match.parts, last = best.match.parts[best.match.parts.length - 1];
  const covered = [...best.match.parts];
  // Over the page: what is missing at the end of the quote on the next page, at its start on the one before.
  for (const [near, a, b] of [[best.page + 1, last[1], length], [best.page - 1, 0, first[0]]]) {
    if (near < 1 || near > pages || b - a < 4) continue;
    const index = await textOf(near), words = wanted.bare.slice(a, b), at = index.bare.indexOf(words);
    if (at < 0) continue;
    places.push({ page: near, match: { ranges: rangesOf(index, at, at + words.length), share: (b - a) / length, parts: [[a, b]] } });
    covered.push([a, b]);
  }
  const all = mergeParts(covered), share = all.reduce((n, [a, b]) => n + b - a, 0) / length;
  if (share < ENOUGH) return null;
  // "Kept for 7 days" is not "kept for 30 days": a number that is not there makes it another passage.
  let missing = '', at = 0;
  for (const [a, b] of [...all, [length, length]]) { missing += wanted.text.slice(at, a); at = b; }
  if (/\p{N}/u.test(missing)) return null;
  return { places: places.sort((a, b) => a.page - b.page), whole: share === 1 };
}
