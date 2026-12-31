// Tables of an Office file: every value keeps the column and the row it belongs to. Read as loose paragraphs, "90.9 %"
// says nothing about what it measures, and a model takes the number next to it. Pure: it gets what the XML reader found.

export interface TableCell {
  /** Indices of the cell's paragraphs, among all paragraphs of the file. */
  lines: number[];
  /** Columns it covers. */
  span: number;
  /** Goes on with the cell above it. */
  merged?: boolean;
}
export interface TableRow { header?: boolean; skip?: number; cells: TableCell[] }
/** `from` and `to` (exclusive) are the paragraphs of the table. */
export interface OfficeTable { from: number; to: number; rows: TableRow[]; firstRow?: boolean }

/** One row, or one long cell, of a table. */
export interface TablePart {
  /** Paragraph the part starts at. */
  at: number;
  /** For the model: `Column = value | Column = value`. */
  text: string;
  /** The words as printed, cell after cell. */
  raw: string;
  cells: { column: string; text: string }[];
  /** Paragraph each of `cells` starts at. */
  places: number[];
  /** The first cell of the row: what the row is about. */
  label: string;
  header?: boolean;
}

const LONG = 1000, HEADER_CELL = 90;
const flat = (s: string) => s.replace(/\s+/gu, " ").trim();
const isValue = (s: string) => /^[^\p{L}]*\d[^\p{L}]*$/u.test(s);

/** Text of each column of each row, a merged cell repeated wherever it reaches. */
function grid(table: OfficeTable, lines: readonly string[]) {
  let above: { text: string; at: number }[] = [];
  return table.rows.map(row => {
    const columns: { text: string; at: number; own: boolean }[] = [];
    for (let i = 0; i < (row.skip ?? 0); i++) columns.push({ text: "", at: -1, own: false });
    for (const cell of row.cells) {
      const start = columns.length, text = flat(cell.lines.map(i => lines[i]).join(" "));
      for (let i = 0; i < cell.span; i++) {
        const up = cell.merged && !text ? above[start + i] : undefined;
        columns.push(up ? { ...up, own: false } : { text, at: cell.lines[0] ?? -1, own: i === 0 });
      }
    }
    above = columns;
    return { header: !!row.header, columns };
  });
}

/** The rows of a table that has columns to name; null for a table that only lays out a page, whose paragraphs stay as they are. */
export function tableParts(table: OfficeTable, lines: readonly string[]): TablePart[] | null {
  const rows = grid(table, lines);
  if (rows.length < 2 || Math.max(...rows.map(r => r.columns.length)) < 2) return null;
  let heads = 0;
  while (heads < rows.length - 1 && rows[heads].header) heads++;
  if (!heads) {
    // Not marked as such in most files: a first row of short words above values, or above more than two columns.
    const first = rows[0].columns, words = first.every(c => c.text && c.text.length <= HEADER_CELL && !isValue(c.text));
    if (words && (table.firstRow || first.length > 2 || rows.slice(1).some(r => r.columns.slice(1).some(c => isValue(c.text))))) heads = 1;
  }
  const names = (i: number) => [...new Set(rows.slice(0, heads).map(r => r.columns[i]?.text).filter(Boolean))].join(" / ");
  const named = ({ column, text }: { column: string; text: string }) => column && column !== text ? `${column} = ${text}` : text;
  return rows.flatMap(({ columns }, r): TablePart[] => {
    const at = Math.min(...columns.filter(c => c.own && c.at >= 0).map(c => c.at));
    if (!Number.isFinite(at)) return [];
    const raw = columns.filter(c => c.own && c.text).map(c => c.text).join(" ");
    // One cell over the whole width is a title inside the table, not a value.
    const values = columns.filter(c => c.text), whole = new Set(values.map(c => c.at)).size === 1 && values.length > 1;
    const header = r < heads;
    if (header || whole) {
      const text = [...new Set(values.map(c => c.text))].join(" | ");
      return [{ at, text, raw, label: "", cells: [], places: [], ...(header ? { header } : {}) }];
    }
    const cells = columns.flatMap((c, i) => c.text ? [{ column: names(i), text: c.text, at: c.at, own: c.own }] : [])
      .filter((c, i, all) => !(i && c.at === all[i - 1].at && c.text === all[i - 1].text));
    const label = columns[0]?.text ?? "", keep = cells.map(({ column, text }) => ({ column, text }));
    const text = keep.map(named).join(" | ");
    if (text.length <= LONG) return [{ at, text, raw, cells: keep, places: cells.map(c => c.at), label }];
    // A row of long texts: each cell stands alone, and still says which row it is of.
    return cells.filter(c => c.own).map(c => {
      const own = { column: c.column, text: c.text }, about = c.text === label || !label ? "" : `${label.slice(0, HEADER_CELL)} | `;
      return { at: c.at, text: about + named(own), raw: c.text, cells: [own], places: [c.at], label };
    });
  });
}

/** The tables to read by rows: the outermost that has columns; those inside one that only lays out the page are looked at next. */
export function readTables(tables: readonly OfficeTable[], lines: readonly string[]): Map<number, { to: number; parts: TablePart[] }> {
  const found = new Map<number, { to: number; parts: TablePart[] }>();
  let end = 0;
  for (const table of [...tables].sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (table.from < end || table.to <= table.from) continue;
    const parts = tableParts(table, lines);
    if (!parts?.length) continue;
    found.set(table.from, { to: table.to, parts });
    end = table.to;
  }
  return found;
}
