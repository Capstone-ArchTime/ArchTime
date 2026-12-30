import type { DocumentSource } from '@/features/document-sources';
import { readerStore } from '@/features/reader-store';
import { useMessages } from '@/i18n/define';
import DocumentIcon from './DocumentIcon';
import { READER_MSG } from './messages';

/** The documents an answer rests on; each opens at its place, beside the conversation. */
export default function SourceChips({ projectId, sources }: { projectId: string; sources: readonly DocumentSource[] }) {
  const m = useMessages(READER_MSG);
  if (!sources.length) return null;
  return <section aria-label={m('sources')} className="mt-3 border-t border-[var(--at-line)] pt-3">
    <h4 className="mb-2 at-label text-[var(--at-muted)]">{m('sources')}</h4>
    <ul className="space-y-1.5">{sources.map((s, i) => <li key={i}>
      <button type="button" data-source={s.fileId} onClick={() => readerStore.openSource(projectId, s)} title={s.quote}
        aria-label={s.ref ? m('open', { name: s.name, ref: s.ref }) : m('openPlain', { name: s.name })}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] px-2.5 py-1.5 text-left text-xs text-[var(--at-text)] transition-colors hover:border-[var(--at-accent)] hover:bg-[var(--at-hover)] focus-visible:outline-2 focus-visible:outline-[var(--at-link)]">
        <DocumentIcon type={s.type} />
        <span className="min-w-0 flex-1 truncate">{s.name}</span>
        {s.ref && <span className="max-w-[45%] shrink-0 truncate font-semibold text-[var(--at-link)]">{s.ref}</span>}
      </button>
    </li>)}</ul>
  </section>;
}
