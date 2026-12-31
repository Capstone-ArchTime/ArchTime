import { useState } from 'react';
import { Alert, Button, Checkbox, Modal, Tag } from 'antd';
import type { Changes, RefinementDetail } from '@/features/architecture/refine-proposal';
import { auditDiffers, canApply, movesToReview, originOf } from '@/features/architecture/refine-proposal';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  title: 'Review the AI’s proposal', intro: 'The map has not changed. Compare, then decide.',
  checked: 'The checks cover the form of the answer, that every file is placed, the number and size of the components, and the share of files moved. They do not tell whether the grouping or the names are right for your system.',
  before: 'In use now', after: 'Proposed', files: '{count} files', files_one: '1 file', from: 'from {names}', dropped: 'No longer there: {names}',
  moves: 'Files that change component ({n})', noMoves: 'No file changes component: only names and descriptions are new.',
  audit: 'What the AI moved, against the grouping by dependencies ({n})',
  unsupported: '{count} files have no import that joins them to their new component. Check these first.', unsupported_one: '1 file has no import that joins it to its new component. Check it first.',
  weaker: '{count} files have fewer imports with their new component than with the old one.', weaker_one: '1 file has fewer imports with its new component than with the old one.',
  s_unsupported: 'No import', s_weaker: 'Fewer imports', s_supported: 'Imports support it', links: '{from} imports before, {to} after', part: 'Showing {shown} of {total}.', more: 'Show all',
  'r_replaces-manual': 'Replace the names and groups a person set', 'r_replaces-ai': 'Replace the names and groups of the AI result in use',
  'r_replaces-confirmed': 'Replace components a project manager confirmed; the new ones must be confirmed again', 'r_unsupported-moves': 'Move files that no import joins to their new component',
  r_other: 'Agree to: {code}', agree: 'Before applying, confirm each of these:',
  SNAPSHOT_CHANGED: 'The snapshot was analysed again after this proposal was made, so it can no longer be applied. Discard it, then refine again if you still want to.',
  GROUPING_CHANGED: 'The map changed after this proposal was made, so it can no longer be applied. Discard it, then refine again if you still want to.',
  apply: 'Apply', discard: 'Discard', later: 'Decide later',
}, {
  title: 'Xem đề xuất của AI', intro: 'Sơ đồ chưa thay đổi. Hãy so sánh rồi quyết định.',
  checked: 'Bộ kiểm xét dạng câu trả lời, đủ tệp, số và cỡ thành phần, và tỉ lệ tệp bị chuyển. Nó không cho biết cách nhóm hay tên có đúng với hệ thống của bạn hay không.',
  before: 'Đang dùng', after: 'Đề xuất', files: '{count} tệp', from: 'từ {names}', dropped: 'Không còn: {names}',
  moves: 'Các tệp đổi thành phần ({n})', noMoves: 'Không tệp nào đổi thành phần: chỉ có tên và mô tả mới.',
  audit: 'AI đã chuyển gì so với cách nhóm theo phụ thuộc ({n})',
  unsupported: '{count} tệp không có import nào nối với thành phần mới. Hãy xem các tệp này trước.',
  weaker: '{count} tệp có ít import với thành phần mới hơn so với thành phần cũ.',
  s_unsupported: 'Không có import', s_weaker: 'Ít import hơn', s_supported: 'Có import ủng hộ', links: '{from} import ở chỗ cũ, {to} ở chỗ mới', part: 'Đang hiện {shown}/{total}.', more: 'Hiện tất cả',
  'r_replaces-manual': 'Thay tên và cách nhóm do người đặt', 'r_replaces-ai': 'Thay tên và cách nhóm của kết quả AI đang dùng',
  'r_replaces-confirmed': 'Thay các thành phần quản lý dự án đã xác nhận; các thành phần mới phải được xác nhận lại', 'r_unsupported-moves': 'Chuyển các tệp không có import nào nối với thành phần mới',
  r_other: 'Đồng ý: {code}', agree: 'Trước khi áp dụng, hãy xác nhận từng mục:',
  SNAPSHOT_CHANGED: 'Phiên bản này đã được phân tích lại sau khi có đề xuất nên không áp dụng được nữa. Hãy bỏ đề xuất, rồi tinh chỉnh lại nếu bạn vẫn cần.',
  GROUPING_CHANGED: 'Sơ đồ đã đổi sau khi có đề xuất này nên không áp dụng được nữa. Hãy bỏ đề xuất, rồi tinh chỉnh lại nếu bạn vẫn cần.',
  apply: 'Áp dụng', discard: 'Bỏ đề xuất', later: 'Quyết định sau',
});
const FIRST = 20, KNOWN = ['replaces-manual', 'replaces-ai', 'replaces-confirmed', 'unsupported-moves'] as const;

function MoveList({ changes, title }: { changes: Changes; title: string }) {
  const m = useMessages(MSG);
  const [all, setAll] = useState(false);
  const moves = movesToReview(changes.moves), shown = all ? moves : moves.slice(0, FIRST);
  return <section aria-label={title} className="space-y-2">
    <h3 className="text-sm font-semibold">{title}</h3>
    {changes.unsupported > 0 && <Alert type="warning" showIcon title={m('unsupported', { count: changes.unsupported })} />}
    {changes.weaker > 0 && <p className="text-xs text-[var(--at-muted)]">{m('weaker', { count: changes.weaker })}</p>}
    <ul className="max-h-64 divide-y divide-[var(--at-line)] overflow-y-auto text-xs">{shown.map(x => <li key={x.file} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1.5">
      <code className="min-w-0 break-all">{x.file}</code><span className="text-[var(--at-muted)]">{x.from} → {x.to}</span>
      {x.support && <Tag color={x.support === 'unsupported' ? 'orange' : 'default'} className="!m-0">{m(`s_${x.support}`)}</Tag>}
      {x.linksFrom !== null && x.linksTo !== null && <span className="text-[var(--at-muted)]">{m('links', { from: x.linksFrom, to: x.linksTo })}</span>}
    </li>)}</ul>
    {shown.length < moves.length && <p className="text-xs text-[var(--at-muted)]">{m('part', { shown: shown.length, total: moves.length })} <Button type="link" size="small" className="!px-0" onClick={() => setAll(true)}>{m('more')}</Button></p>}
  </section>;
}

/** Before and after of an AI refinement, with the moves the code does not speak for. Nothing changes until "Apply". */
export default function ProposalReview({ detail, current, open, busy, onApply, onDiscard, onClose }: {
  detail: RefinementDetail; /** The components of the map in use. */ current: { name: string; files: number }[];
  open: boolean; busy: boolean; onApply: (agreed: string[]) => void; onDiscard: () => void; onClose: () => void;
}) {
  const m = useMessages(MSG);
  const [agreed, setAgreed] = useState<string[]>([]);
  const { comparison, blocked, requires } = detail;
  const column = 'min-w-0 rounded-lg border border-[var(--at-line)] p-3', heading = 'mb-2 text-sm font-semibold', size = 'shrink-0 text-xs text-[var(--at-muted)]';
  const need = (code: string) => { const known = KNOWN.find(k => k === code); return known ? m(`r_${known}`) : m('r_other', { code }); };
  const names = (rows: { name: string; files: number }[]) => rows.map(r => `${r.name} (${r.files})`).join(', ');
  return <Modal open={open} onCancel={onClose} width={820} title={m('title')} footer={[
    <Button key="later" onClick={onClose} disabled={busy}>{m('later')}</Button>,
    <Button key="discard" danger onClick={onDiscard} disabled={busy}>{m('discard')}</Button>,
    <Button key="apply" type="primary" loading={busy} disabled={!canApply(detail, agreed)} onClick={() => onApply(requires)}>{m('apply')}</Button>,
  ]}>
    <div className="space-y-4 text-sm">
      <p>{m('intro')}</p>
      <p className="text-xs text-[var(--at-muted)]">{m('checked')}</p>
      {blocked && <Alert type="error" showIcon title={blocked.code === 'SNAPSHOT_CHANGED' || blocked.code === 'GROUPING_CHANGED' ? m(blocked.code) : blocked.message} />}
      {comparison && <>
        <div className="grid gap-3 sm:grid-cols-2">
          <section className={column} aria-label={m('before')}>
            <h3 className={heading}>{m('before')} · {current.length}</h3>
            <ul className="max-h-64 space-y-1 overflow-y-auto">{current.map((c, i) => <li key={i} className="flex justify-between gap-2"><span className="min-w-0 break-words">{c.name}</span><span className={size}>{m('files', { count: c.files })}</span></li>)}</ul>
          </section>
          <section className={column} aria-label={m('after')}>
            <h3 className={heading}>{m('after')} · {comparison.components.length}</h3>
            <ul className="max-h-64 space-y-1 overflow-y-auto">{comparison.components.map((c, i) => { const from = originOf(c); return <li key={i} className="flex justify-between gap-2">
              <span className="min-w-0 break-words">{c.name}{from.length > 0 && <span className="block text-xs text-[var(--at-muted)]">{m('from', { names: names(from) })}</span>}</span><span className={size}>{m('files', { count: c.files })}</span></li>; })}</ul>
          </section>
        </div>
        {comparison.dropped.length > 0 && <p className="text-xs">{m('dropped', { names: names(comparison.dropped) })}</p>}
        {comparison.moved === 0 ? <p>{m('noMoves')}</p> : <MoveList changes={comparison} title={m('moves', { n: comparison.moved })} />}
        {detail.audit && detail.audit.moved > 0 && auditDiffers(detail) && <MoveList changes={detail.audit} title={m('audit', { n: detail.audit.moved })} />}
      </>}
      {requires.length > 0 && !blocked && <Alert type="warning" showIcon title={m('agree')}
        description={<div className="flex flex-col gap-1">{requires.map(code => <Checkbox key={code} checked={agreed.includes(code)}
          onChange={e => setAgreed(now => (e.target.checked ? [...now, code] : now.filter(x => x !== code)))}>{need(code)}</Checkbox>)}</div>} />}
    </div>
  </Modal>;
}
