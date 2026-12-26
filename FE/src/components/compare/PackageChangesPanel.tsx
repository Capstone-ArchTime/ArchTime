import { useEffect, useState } from 'react';
import { Alert } from 'antd';
import { FolderTree } from 'lucide-react';
import { getPackageChanges, packageEvidence, packageHolds, packageRows, packageRowSentence, packageSentence, PACKAGE_KINDS } from '@/features/package-changes';
import type { PackageChange, PackageChangeKind, PackageChangesResult } from '@/features/package-changes';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  title: 'Package changes',
  intro: 'Each line is a folder that was added, removed, moved, merged or split between the two revisions, with everything below it. Many real changes are smaller than one component of the map and only show here. Several changes inside one package (a folder up to {depth} levels deep) stand together: open the row to see them.',
  loading: 'Comparing packages…', none: 'No folder was added, removed, moved, split or merged.', showAll: 'Show all {n} rows', showSmall: 'Show all {n} rows, {small} of them about one or two files', showFewer: 'Show fewer', onlySmall: 'Only changes of one or two files.',
  byGit: 'Moved files are the ones Git recognises by their content.', byNames: 'Moved files are guessed from their unique names, because the clone of this repository could not be asked.',
  otherFiles: 'Kotlin files shown as new or deleted here may be in both revisions: older versions of ArchTime did not read them. If one of the two was mined by an older version, mine it again.',
  added: 'Added', removed: 'Removed', renamed: 'Moved', split: 'Split', merged: 'Merged', restructured: 'Restructured', counts: '{before} packages before, {after} after',
}, {
  title: 'Thay đổi theo package',
  intro: 'Mỗi dòng là một thư mục được thêm, xoá, chuyển chỗ, gộp hay tách giữa hai phiên bản, tính cả mọi thứ bên trong. Nhiều thay đổi thật nhỏ hơn một thành phần trên bản đồ nên chỉ hiện ở đây. Nhiều thay đổi bên trong cùng một package (thư mục sâu tối đa {depth} cấp) được gom vào một dòng: mở dòng đó để xem.',
  loading: 'Đang so sánh các package…', none: 'Không có thư mục nào được thêm, xoá, chuyển chỗ, tách hay gộp.', showAll: 'Hiện cả {n} dòng', showSmall: 'Hiện cả {n} dòng, trong đó {small} dòng chỉ có một hoặc hai tệp', showFewer: 'Thu gọn', onlySmall: 'Chỉ có thay đổi ở một hoặc hai tệp.',
  byGit: 'Tệp chuyển chỗ là các tệp mà Git nhận ra qua nội dung.', byNames: 'Tệp chuyển chỗ được đoán qua tên tệp duy nhất, vì không hỏi được bản clone của repository này.',
  otherFiles: 'Tệp Kotlin hiện ở đây là mới hay bị xoá có thể vốn có ở cả hai phiên bản: các bản ArchTime cũ không đọc tệp Kotlin. Nếu một trong hai được mine bằng bản cũ, hãy mine lại phiên bản đó.',
  added: 'Thêm', removed: 'Xoá', renamed: 'Chuyển chỗ', split: 'Tách', merged: 'Gộp', restructured: 'Tái cấu trúc', counts: '{before} package trước, {after} package sau',
});

const COLORS: Record<PackageChangeKind, string> = {
  added: 'var(--at-success)', removed: 'var(--at-danger)', renamed: 'var(--at-link)', split: 'var(--at-warn)', merged: 'var(--at-warn)', restructured: 'var(--at-warn)',
};
const SHOWN = 12;
const keyOf = (c: PackageChange) => `${c.kind}:${c.before.map(p => p.folder).join('+')}>${c.after.map(p => p.folder).join('+')}`;
const mono = { fontFamily: 'var(--at-font-mono)' };

function Badge({ kind, count }: { kind: PackageChangeKind; count?: number }) {
  const m = useMessages(MSG), color = COLORS[kind];
  return <span className="shrink-0 border px-2 py-0.5 at-label uppercase" style={{ ...mono, color, borderColor: `color-mix(in srgb, ${color} 20%, transparent)`, background: `color-mix(in srgb, ${color} 10%, transparent)` }}>{m(kind)}{count === undefined ? '' : ` ${count}`}</span>;
}

function Line({ change }: { change: PackageChange }) {
  const holds = packageHolds(change);
  return <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
    <Badge kind={change.kind} />
    <span className="min-w-0 flex-1 break-words text-sm text-[var(--at-text)]">{packageSentence(change)}{holds && <span className="block at-caption text-[var(--at-muted)]">{holds}</span>}</span>
    <span className="at-caption text-[var(--at-muted)]" style={mono}>{packageEvidence(change)}</span>
  </div>;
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
  const changes = result?.changes ?? [], rows = packageRows(changes, result?.inPackages), small = rows.filter(r => r.small).length, first = rows.filter(r => !r.small).slice(0, SHOWN);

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
          {(all || first.length > 0) && <ul className="divide-y divide-[var(--at-line)] border border-[var(--at-line)] bg-[var(--at-panel)]">
            {(all ? rows : first).map(r => <li key={r.within ?? keyOf(r.changes[0])} className="px-4 py-2.5">
              {r.changes.length === 1 ? <Line change={r.changes[0]} /> : <details>
                <summary className="cursor-pointer text-sm text-[var(--at-text)]">
                  <span className="break-words">{packageRowSentence(r)}</span> <span className="ml-2 at-caption text-[var(--at-muted)]" style={mono}>{packageEvidence(r)}</span>
                </summary>
                <ul className="mt-2 space-y-2 border-l border-[var(--at-line)] pl-4">{r.changes.map(c => <li key={keyOf(c)}><Line change={c} /></li>)}</ul>
              </details>}
            </li>)}
          </ul>}
          {!all && !first.length && <p className="text-xs text-[var(--at-muted)]">{m('onlySmall')}</p>}
          {rows.length > first.length && <button type="button" aria-expanded={all} onClick={() => setAll(v => !v)} className="mt-2 text-xs text-[var(--at-link)] hover:underline">{all ? m('showFewer') : m(small ? 'showSmall' : 'showAll', { n: rows.length, small })}</button>}
        </>}
        {(result.moveSource === 'names' || changes.some(c => c.moved)) && <p className="mt-2 at-caption text-[var(--at-muted)]">{m(result.moveSource === 'git' ? 'byGit' : 'byNames')}</p>}
      </>}
    </section>
  );
}
