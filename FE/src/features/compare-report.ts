// The comparison report of the Compare page (BIZ-03B): built in the browser from the same answer the page shows, so the
// report and the page agree. File dependencies (resolved) and raw import edges are kept apart, a cut list says so, and two
// revisions read by different extractor versions get their file changes only, with the reason.
import { defineMessages, message } from '../i18n/define.ts';
import type { Params } from '../i18n/index.ts';
import { readResolvedCompare, type FilePair, type ResolvedCompare } from './dependency-counts.ts';

const TEXT = defineMessages({
  kicker: 'ARCHTIME / REVISION COMPARISON', from: 'From', to: 'To', generated: 'Generated',
  intro: 'Generated in the browser from the comparison shown on the Compare page. File dependencies are imports between files of the repository, as the Architecture page reads them; raw imports count every import edge, packages, unresolved imports and tests included.',
  incompatible: 'Dependencies are not compared: the two revisions were read by different versions of the dependency extractor ({base} and {target}). Only the file changes are reported. Mine both revisions again with the same version to compare their dependencies.',
  modulesAdded: 'Modules added', modulesRemoved: 'Modules removed', fileDepsAdded: 'File dependencies added', fileDepsRemoved: 'File dependencies removed',
  rawTitle: 'Raw import edges', rawLine: '+{added} added / −{removed} removed (packages, unresolved imports and tests included).',
  rawOnly: 'This server does not send file dependencies: the dependencies below are raw import edges.', rawAdded: 'Raw import edges added', rawRemoved: 'Raw import edges removed',
  cut: 'Showing the first {shown} of {total}.', none: 'No changes.', notCompared: 'Not compared.',
}, {
  kicker: 'ARCHTIME / SO SÁNH PHIÊN BẢN', from: 'Từ', to: 'Đến', generated: 'Tạo lúc',
  intro: 'Tạo trong trình duyệt từ kết quả so sánh đang hiện ở trang So sánh. Phụ thuộc giữa các tệp là các import giữa tệp trong repository, như trang Kiến trúc đọc; import thô đếm mọi cạnh import, gồm cả package, import không giải được và tệp test.',
  incompatible: 'Không so sánh phụ thuộc: hai phiên bản được đọc bởi hai phiên bản khác nhau của bộ trích xuất phụ thuộc ({base} và {target}). Báo cáo chỉ nêu thay đổi tệp. Hãy mine lại cả hai phiên bản bằng cùng một phiên bản để so sánh phụ thuộc.',
  modulesAdded: 'Module được thêm', modulesRemoved: 'Module bị xoá', fileDepsAdded: 'Phụ thuộc giữa các tệp được thêm', fileDepsRemoved: 'Phụ thuộc giữa các tệp bị xoá',
  rawTitle: 'Cạnh import thô', rawLine: '+{added} được thêm / −{removed} bị xoá (gồm cả package, import không giải được và tệp test).',
  rawOnly: 'Máy chủ này không gửi phụ thuộc giữa các tệp: các phụ thuộc dưới đây là cạnh import thô.', rawAdded: 'Cạnh import thô được thêm', rawRemoved: 'Cạnh import thô bị xoá',
  cut: 'Hiện {shown} mục đầu trong {total}.', none: 'Không có thay đổi.', notCompared: 'Không so sánh.',
});
const tx = (key: Parameters<typeof message<typeof TEXT.en>>[1], params?: Params) => message(TEXT, key, params);

/** One list of the report: what is listed, and how many there are in all (more than listed when the list was cut). */
export interface ReportList { items: string[]; total: number | null }
export interface CompareReport {
  project: string;
  from: string;
  to: string;
  createdAt: string;
  /** False when the extractor versions differ: dependency lists are then absent, never shown as results. */
  comparable: boolean;
  extractors: { base: string; target: string };
  modulesAdded: ReportList;
  modulesRemoved: ReportList;
  /** Null from a server that predates file dependencies (raw only, said so). */
  fileDeps: { added: ReportList; removed: ReportList } | null;
  raw: { added: ReportList; removed: ReportList } | null;
}

const MAX_RAW = 500;
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const pairText = (p: FilePair) => `${p.source} → ${p.target}`;
const end = (s: any) => [text(s?.version) || text(s?.hash).slice(0, 7), text(s?.title).split('\n')[0]].filter(Boolean).join(' · ');

/** The report of a Compare answer (as the page received it), or null when there is nothing to report. */
export function compareReport(project: string, data: unknown, createdAt = new Date().toISOString()): CompareReport | null {
  const d = data as Record<string, any> | null;
  if (!d || typeof d !== 'object' || !d.diff || !d.baseSnapshot || !d.targetSnapshot) return null;
  const resolved: ResolvedCompare | null = readResolvedCompare(d);
  const comparable = resolved ? resolved.comparable : d.extraction?.comparable !== false;
  const label = (snapshot: any, id: string) => text(arr(snapshot?.nodes).find((n: any) => n?.id === id)?.name) || id;
  const rawList = (edges: unknown[], snapshot: any): ReportList => {
    const all = arr(edges).filter(e => e && typeof e.source === 'string' && typeof e.target === 'string');
    return { items: all.slice(0, MAX_RAW).map(e => `${label(snapshot, e.source)} → ${label(snapshot, e.target)}`), total: all.length };
  };
  const nodes = (list: unknown[]): ReportList => {
    const all = arr(list).filter(n => n && typeof n.id === 'string');
    return { items: all.map(n => text(n.name) || n.id), total: all.length };
  };
  return {
    project, from: end(d.baseSnapshot), to: end(d.targetSnapshot), createdAt, comparable,
    extractors: { base: text(d.extraction?.base) || 'v1', target: text(d.extraction?.target) || 'v1' },
    modulesAdded: nodes(d.diff.nodesAdded), modulesRemoved: nodes(d.diff.nodesRemoved),
    fileDeps: resolved && comparable
      ? { added: { items: resolved.pairsAdded.map(pairText), total: resolved.totals.pairsAdded }, removed: { items: resolved.pairsRemoved.map(pairText), total: resolved.totals.pairsRemoved } }
      : null,
    raw: comparable ? { added: rawList(d.diff.edgesAdded, d.targetSnapshot), removed: rawList(d.diff.edgesRemoved, d.baseSnapshot) } : null,
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function section(title: string, list: ReportList | null): string {
  if (!list) return `<section><h2>${esc(title)}</h2><p>${esc(tx('notCompared'))}</p></section>`;
  const total = list.total ?? list.items.length;
  const cut = total > list.items.length ? `<p class="cut">${esc(tx('cut', { shown: list.items.length, total }))}</p>` : '';
  const body = list.items.length ? `<ul>${list.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : `<p>${esc(tx('none'))}</p>`;
  return `<section><h2>${esc(title)} (${total})</h2>${cut}${body}</section>`;
}

/** The report as a standalone HTML page (printable). */
export function compareReportHtml(r: CompareReport): string {
  const parts = [section(tx('modulesAdded'), r.modulesAdded), section(tx('modulesRemoved'), r.modulesRemoved)];
  if (!r.comparable) {
    parts.unshift(`<p class="warn">${esc(tx('incompatible', r.extractors))}</p>`);
  } else if (r.fileDeps) {
    parts.push(section(tx('fileDepsAdded'), r.fileDeps.added), section(tx('fileDepsRemoved'), r.fileDeps.removed));
    if (r.raw) parts.push(`<section><h2>${esc(tx('rawTitle'))}</h2><p>${esc(tx('rawLine', { added: r.raw.added.total ?? 0, removed: r.raw.removed.total ?? 0 }))}</p></section>`);
  } else if (r.raw) {
    parts.push(`<p>${esc(tx('rawOnly'))}</p>`, section(tx('rawAdded'), r.raw.added), section(tx('rawRemoved'), r.raw.removed));
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(r.project)}: ${esc(r.from)} → ${esc(r.to)}</title>`
    + '<style>body{font:15px/1.6 system-ui,sans-serif;color:#18202a;max-width:900px;margin:40px auto;padding:0 24px}h1{font-size:28px;line-height:1.2}h2{margin-top:28px;border-bottom:1px solid #ccd3da;padding-bottom:6px;font-size:18px}li,p{overflow-wrap:anywhere}small{color:#475569}.warn{border-left:4px solid #b45309;background:#fffbeb;padding:8px 12px}.cut{color:#475569;font-style:italic}@media print{body{margin:0;max-width:none}@page{margin:18mm}}</style></head><body>'
    + `<small>${esc(tx('kicker'))}</small><h1>${esc(r.project)}</h1><p><b>${esc(tx('from'))}:</b> ${esc(r.from)}<br><b>${esc(tx('to'))}:</b> ${esc(r.to)}<br><b>${esc(tx('generated'))}:</b> ${esc(r.createdAt)}</p><p>${esc(tx('intro'))}</p>`
    + `${parts.join('')}</body></html>`;
}
