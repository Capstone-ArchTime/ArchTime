import { Alert, Skeleton, Tag } from 'antd';
import { ArrowRight } from 'lucide-react';
import { ARCH_MSG } from '@/components/architecture/architecture-messages';
import type { ArchitectureOverview, Layer, Level, ScopeChange } from '@/features/architecture/overview';
import { compareOverviews, partsChanged } from '@/features/architecture/overview';
import { defineMessages, useMessages } from '@/i18n/define';

// The first answer on Compare (council feedback CF-07): how the ARCHITECTURE changed between the two versions (its style
// and its layers), before which components changed and long before which files did.

const MSG = defineMessages({
  title: 'Architecture', intro: 'The architecture style and the size of each layer, in each version. Worked out from folder names and the dependencies found.',
  none: 'No known style', unchanged: 'Same architecture', changed: 'Architecture changed', files: '{before} → {after} files', layers: 'Layers that grew or shrank:',
  noLayerChange: 'No layer changed size.', failed: 'Could not read the architecture of one of the versions.',
  partsChanged: 'The two versions are split into different parts',
  partsChangedHint: 'A folder grew past, or fell below, the size that makes it a part of its own. This alone does not mean the architecture changed; compare the styles and layers rather than the parts.',
  onlyBefore: 'Only in the earlier version', onlyAfter: 'Only in the later version',
}, {
  title: 'Kiến trúc', intro: 'Kiểu kiến trúc và kích thước từng lớp ở mỗi phiên bản, suy ra từ tên thư mục và các phụ thuộc tìm thấy.',
  none: 'Không rõ kiểu', unchanged: 'Kiến trúc giữ nguyên', changed: 'Kiến trúc đã thay đổi', files: '{before} → {after} tệp', layers: 'Các lớp tăng hoặc giảm:',
  noLayerChange: 'Không lớp nào thay đổi kích thước.', failed: 'Không đọc được kiến trúc của một trong hai phiên bản.',
  partsChanged: 'Hai phiên bản được chia thành các phần khác nhau',
  partsChangedHint: 'Một thư mục đã lớn lên hoặc nhỏ đi qua ngưỡng để thành một phần riêng. Chỉ điều này chưa có nghĩa là kiến trúc đã đổi; hãy so kiểu kiến trúc và các lớp thay vì so từng phần.',
  onlyBefore: 'Chỉ có ở phiên bản trước', onlyAfter: 'Chỉ có ở phiên bản sau',
});

const LEVEL_COLOR: Record<Level, string | undefined> = { strong: 'green', moderate: 'blue', weak: 'gold', none: undefined };

function Side({ side }: { side: ScopeChange['before'] }) {
  const a = useMessages(ARCH_MSG);
  const m = useMessages(MSG);
  if (!side) return <span className="text-sm text-[var(--at-muted)]">{m('none')}</span>;
  return <span className="inline-flex items-center gap-1.5 text-sm font-medium">
    {a(`s_${side.style}` as Parameters<typeof a>[0])}
    <Tag color={LEVEL_COLOR[side.level]} className="!m-0">{a(`level_${side.level}` as Parameters<typeof a>[0])}</Tag>
  </span>;
}

export default function ArchitectureChangeSummary({ before, after, loading, error }: {
  before: ArchitectureOverview | null;
  after: ArchitectureOverview | null;
  loading: boolean;
  error: string | null;
}) {
  const a = useMessages(ARCH_MSG);
  const m = useMessages(MSG);
  const layer = (l: Layer) => a(`l_${l}` as Parameters<typeof a>[0]);
  const changes = before && after ? compareOverviews(before, after) : [];
  const split = before && after ? partsChanged(before, after) : false;
  return <section aria-labelledby="arch-change-title" className="space-y-3 border border-[var(--at-line)] bg-[var(--at-panel)] p-5">
    <div>
      <h3 id="arch-change-title" className="text-sm font-bold uppercase tracking-wide text-[var(--at-text)]">{m('title')}</h3>
      <p className="text-xs text-[var(--at-muted)]">{m('intro')}</p>
    </div>
    {loading && <Skeleton active paragraph={{ rows: 2 }} />}
    {!loading && error && <Alert type="warning" showIcon title={m('failed')} description={error} />}
    {!loading && !error && split && <Alert type="info" showIcon title={m('partsChanged')} description={m('partsChangedHint')} />}
    {!loading && !error && changes.map(c => <div key={c.scope || 'root'} className="space-y-1.5 border-t border-[var(--at-line)] pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center gap-2">
        {changes.length > 1 && <span className="rounded bg-[var(--at-panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--at-muted)]">{c.name}</span>}
        <Side side={c.before} /> <ArrowRight size={14} className="text-[var(--at-muted)]" aria-hidden="true" /> <Side side={c.after} />
        {c.presence === 'both'
          ? <Tag color={c.styleChanged ? 'orange' : undefined}>{c.styleChanged ? m('changed') : m('unchanged')}</Tag>
          : <Tag>{c.presence === 'before' ? m('onlyBefore') : m('onlyAfter')}</Tag>}
        <span className="text-xs text-[var(--at-muted)]">{m('files', { before: c.files[0], after: c.files[1] })}</span>
      </div>
      {c.layers.length
        ? <p className="text-xs text-[var(--at-muted)]">{m('layers')} {c.layers.map((l, i) => <span key={l.layer}>{i ? ' · ' : ''}{layer(l.layer)} <span className={l.after > l.before ? 'text-[var(--at-success)]' : 'text-[var(--at-danger)]'}>{l.before} → {l.after}</span></span>)}</p>
        : <p className="text-xs text-[var(--at-muted)]">{m('noLayerChange')}</p>}
    </div>)}
  </section>;
}
