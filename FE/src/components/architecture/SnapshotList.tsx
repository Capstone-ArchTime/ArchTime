import { useState } from 'react';
import { Search } from 'lucide-react';
import type { SnapshotSummary } from '@/features/architecture/api';
import { formatDate } from '@/i18n/format';
import { useMessages } from '@/i18n/define';
import { ARCH } from './messages';

/**
 * The project's snapshots, newest first, shown beside a snapshot that has no drawing yet so another can be opened.
 * (With a drawing on screen the picker in the page header does this.)
 */
export default function SnapshotList({ snapshots, snapshotId, onSnapshot }: {
  snapshots: SnapshotSummary[]; snapshotId?: string; onSnapshot: (id: string) => void;
}) {
  const m = useMessages(ARCH);
  // The list keeps each snapshot's place in the history (index 0 is the latest) while it is filtered.
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = snapshots.map((s, i) => ({ s, i })).filter(({ s }) => !q || s.hash.toLowerCase().includes(q) || s.title.toLowerCase().includes(q));

  return <div className="flex h-full min-h-0 flex-col">
    <p className="border-b border-[var(--at-line)] px-3 py-2 text-xs font-medium text-[var(--at-text-strong)]">{m('snapshots')} <span className="text-[var(--at-muted)]">{snapshots.length}</span></p>
    {snapshots.length > 8 && <label className="mx-2 my-2 flex items-center gap-2 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] px-2 focus-within:border-[var(--at-link)]">
      <Search size={13} className="text-[var(--at-muted)]" />
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder={m('searchSnapshotsPlaceholder')} aria-label={m('searchSnapshots')} className="h-8 w-full bg-transparent text-xs text-[var(--at-text)] outline-none focus-visible:outline-none placeholder:text-[var(--at-muted)]" />
    </label>}
    <ol className="min-h-0 flex-1 overflow-auto pb-2" aria-label={m('snapshots')}>
      {shown.map(({ s, i }) => {
        const current = s.id === snapshotId || (!snapshotId && i === 0);
        return <li key={s.id}>
          <button type="button" aria-current={current} onClick={() => onSnapshot(s.id)} title={s.title}
            className={`relative flex w-full flex-col gap-0.5 px-4 py-2 text-left transition-colors ${current ? 'bg-[var(--at-hover)]' : 'hover:bg-[var(--at-hover)]'}`}>
            {current && <span aria-hidden="true" className="absolute inset-y-1.5 left-1 w-0.5 rounded-full bg-[var(--at-link)]" />}
            <span className={`truncate text-[13px] ${current ? 'font-medium text-[var(--at-text-strong)]' : 'text-[var(--at-text)]'}`}>{s.title.split('\n')[0]}</span>
            <span className="flex items-center gap-1.5 text-[11px] text-[var(--at-muted)]">
              <code className="text-[var(--at-link)]">{s.hash}</code>
              {s.date && <span>· {formatDate(s.date)}</span>}
              {i === 0 && <span className="ml-auto rounded-full border border-[var(--at-line)] px-1.5 text-[11px]">{m('latest')}</span>}
            </span>
          </button>
        </li>;
      })}
      {!snapshots.length && <li className="px-4 py-4 text-xs text-[var(--at-muted)]">{m('noSnapshots')}</li>}
      {snapshots.length > 0 && !shown.length && <li className="px-4 py-4 text-xs text-[var(--at-muted)]">{m('noSnapshotMatch', { query })}</li>}
    </ol>
  </div>;
}
