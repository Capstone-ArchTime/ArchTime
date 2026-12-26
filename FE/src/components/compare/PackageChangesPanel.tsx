import { useEffect, useState } from 'react';
import { Alert } from 'antd';
import { FolderTree } from 'lucide-react';
import { getPackageChanges, packageEvidence, packageSentence, PACKAGE_KINDS } from '@/features/package-changes';
import type { PackageChangeKind, PackageChangesResult } from '@/features/package-changes';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  title: 'Package changes',
  intro: 'Packages are the folders of the repository, up to {depth} levels deep. Many real changes are smaller than one component of the map and do not show there; this list has what was moved, added or removed between the two revisions.',
  loading: 'Comparing packages…', none: 'No package was added, removed, moved, split or merged.', showAll: 'Show all {n} changes', showFewer: 'Show fewer',
  byGit: 'Moved files are the ones Git recognises by their content.', byNames: 'Moved files are guessed from their unique names, because the clone of this repository could not be asked.',
  otherFiles: 'Kotlin files may have been read in only one of these two revisions, because they were mined by different versions of ArchTime. Kotlin files shown as new or deleted may be in both. Mine both revisions again with the same version to compare them.',
  added: 'Added', removed: 'Removed', renamed: 'Moved', split: 'Split', merged: 'Merged', restructured: 'Restructured', counts: '{before} packages before, {after} after',
}, {
  title: 'Thay đổi theo package',
  intro: 'Package là các thư mục của repository, sâu tối đa {depth} cấp. Nhiều thay đổi thật nhỏ hơn một thành phần trên bản đồ nên không hiện ở đó; danh sách này cho biết những gì đã được chuyển chỗ, thêm hay bỏ giữa hai phiên bản.',
  loading: 'Đang so sánh các package…', none: 'Không có package nào được thêm, xoá, chuyển chỗ, tách hay gộp.', showAll: 'Hiện cả {n} thay đổi', showFewer: 'Thu gọn',
  byGit: 'Tệp chuyển chỗ là các tệp mà Git nhận ra qua nội dung.', byNames: 'Tệp chuyển chỗ được đoán qua tên tệp duy nhất, vì không hỏi được bản clone của repository này.',
  otherFiles: 'Có thể tệp Kotlin chỉ được đọc ở một trong hai phiên bản này, vì chúng được mine bằng hai phiên bản ArchTime khác nhau. Tệp Kotlin hiện là mới hay bị xoá có thể vốn có ở cả hai. Hãy mine lại cả hai bằng cùng một phiên bản để so sánh.',
  added: 'Thêm', removed: 'Xoá', renamed: 'Chuyển chỗ', split: 'Tách', merged: 'Gộp', restructured: 'Tái cấu trúc', counts: '{before} package trước, {after} package sau',
});

const COLORS: Record<PackageChangeKind, string> = {
  added: 'var(--at-success)', removed: 'var(--at-danger)', renamed: 'var(--at-link)', split: 'var(--at-warn)', merged: 'var(--at-warn)', restructured: 'var(--at-warn)',
};
const SHOWN = 12;
const mono = { fontFamily: 'var(--at-font-mono)' };

function Badge({ kind, count }: { kind: PackageChangeKind; count?: number }) {
  const m = useMessages(MSG), color = COLORS[kind];
  return <span className="shrink-0 border px-2 py-0.5 at-label uppercase" style={{ ...mono, color, borderColor: `color-mix(in srgb, ${color} 20%, transparent)`, background: `color-mix(in srgb, ${color} 10%, transparent)` }}>{m(kind)}{count === undefined ? '' : ` ${count}`}</span>;
}

/** Works on any two mined revisions, also when neither has components. */
export default function PackageChangesPanel({ projectId, baseId, targetId }: { projectId: string; baseId: string; targetId: string }) {
  const m = useMessages(MSG);
  const [all, setAll] = useState(false);
  // Kept with the pair it belongs to, so a new comparison never shows the previous one's.
  const pair = `${projectId}:${baseId}>${targetId}`;
  const [state, setState] = useState<{ pair: string; result?: PackageChangesResult; error?: string }>({ pair: '' });
  useEffect(() => {
    const controller = new AbortController();
    getPackageChanges(projectId, baseId, targetId, controller.signal)
      .then(result => setState({ pair, result }))
      .catch(err => { if (!controller.signal.aborted) setState({ pair, error: err instanceof Error ? err.message : String(err) }); });
    return () => controller.abort();
  }, [pair, projectId, baseId, targetId]);
  const { result, error } = state.pair === pair ? state : { result: undefined, error: undefined };
  const changes = result?.changes ?? [];

  return (
    <section className="shrink-0" aria-label={m('title')}>
      <div className="mb-4">
        <h3 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-[var(--at-text)]"><FolderTree size={16} className="text-[var(--at-link)]" />{m('title')}</h3>
        <p className="mt-1 max-w-3xl text-xs text-[var(--at-muted)]">{m('intro', { depth: result?.depth ?? 3 })}</p>
      </div>
      {!result ? <div className="border border-[var(--at-line)] bg-[var(--at-panel)] p-5 text-xs text-[var(--at-muted)]" role="status">{error ?? m('loading')}</div> : <>
        {!result.sameFiles && <Alert type="warning" showIcon className="mb-3" title={m('otherFiles')} />}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {PACKAGE_KINDS.map(k => ({ k, n: changes.filter(c => c.kind === k).length })).filter(x => x.n).map(({ k, n }) => <Badge key={k} kind={k} count={n} />)}
          <span className="at-caption text-[var(--at-muted)]">{m('counts', result.packages)}</span>
        </div>
        {!changes.length ? <p className="text-xs text-[var(--at-muted)]">{m('none')}</p> : <>
          <ul className="divide-y divide-[var(--at-line)] border border-[var(--at-line)] bg-[var(--at-panel)]">
            {(all ? changes : changes.slice(0, SHOWN)).map(c => <li key={`${c.kind}:${c.before.map(p => p.folder).join('+')}>${c.after.map(p => p.folder).join('+')}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5">
              <Badge kind={c.kind} />
              <span className="min-w-0 flex-1 break-words text-sm text-[var(--at-text)]">{packageSentence(c)}</span>
              <span className="at-caption text-[var(--at-muted)]" style={mono}>{packageEvidence(c)}</span>
            </li>)}
          </ul>
          {changes.length > SHOWN && <button type="button" onClick={() => setAll(v => !v)} className="mt-2 text-xs text-[var(--at-link)] hover:underline">{all ? m('showFewer') : m('showAll', { n: changes.length })}</button>}
        </>}
        {(result.moveSource === 'names' || changes.some(c => c.moved)) && <p className="mt-2 at-caption text-[var(--at-muted)]">{m(result.moveSource === 'git' ? 'byGit' : 'byNames')}</p>}
      </>}
    </section>
  );
}
