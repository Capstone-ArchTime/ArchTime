import { useMemo, useState } from 'react';
import { Input, Spin } from 'antd';
import { AppWindow, ArrowRight, MousePointerClick, Navigation, Search, Server } from 'lucide-react';
import { searchFeatures, suggestFeatures, type Feature } from '@/features/c4/story';
import { defineMessages, useMessages } from '@/i18n/define';
import { featureTitle, QUESTION_MSG, titleSuffixes } from './journey-words';
import type { FeatureCatalog } from './useFeatureCatalog';
import type { JourneyNote } from '@/features/c4/journey-notes';
import { useJourneyNotes } from './journey-scope';

const MSG = defineMessages({
  title: 'What would you like to understand?',
  lead: 'Pick something the application does. ArchTime walks you through the code behind it, one step at a time, with the evidence for each.',
  search: 'Search what it does, a page, a button or an API', suggested: 'Good places to start', results: '{n} matching', shown: 'showing {shown} of {n}', showMore: 'Show {n} more', checked: 'Name checked by the team', none: 'Nothing matches. Try a page name, a button label or a word of the URL.',
  browseScreens: 'Browse all {n} screens', browseEndpoints: 'Browse all {n} endpoints', or: 'or',
  loading: 'Reading the screens and endpoints…', unavailable: 'The features of this workspace cannot be read here yet.', empty: 'No screen or endpoint was found in this workspace’s code.',
  note: 'Each journey is rebuilt from the code at commit {hash} (static analysis), not watched while the system runs.',
  noteNoHash: 'Each journey is rebuilt from the code (static analysis), not watched while the system runs.',
}, {
  title: 'Bạn muốn hiểu điều gì?',
  lead: 'Chọn một việc mà ứng dụng làm. ArchTime dẫn bạn đi qua phần mã đứng sau nó, từng bước một, kèm bằng chứng cho mỗi bước.',
  search: 'Tìm việc nó làm, một trang, một nút hoặc một API', suggested: 'Nên bắt đầu từ đây', results: '{n} kết quả', shown: 'đang hiện {shown}/{n}', showMore: 'Xem thêm {n}', checked: 'Tên do nhóm đối chiếu', none: 'Không có kết quả. Thử tên trang, nhãn nút hoặc một từ trong URL.',
  browseScreens: 'Xem tất cả {n} màn hình', browseEndpoints: 'Xem tất cả {n} endpoint', or: 'hoặc',
  loading: 'Đang đọc các màn hình và endpoint…', unavailable: 'Chưa đọc được các tính năng của không gian làm việc này.', empty: 'Không tìm thấy màn hình hay endpoint nào trong mã.',
  note: 'Mỗi hành trình được dựng lại từ mã nguồn tại commit {hash} (phân tích tĩnh), không phải quan sát khi hệ thống chạy.',
  noteNoHash: 'Mỗi hành trình được dựng lại từ mã nguồn (phân tích tĩnh), không phải quan sát khi hệ thống chạy.',
});

const NONE: Feature[] = [];
const NO_SUFFIX = new Map<string, string>();
/** Results shown at once; more on request. */
export const PAGE = 40;
const ICON = { open: AppWindow, action: MousePointerClick, navigation: Navigation, request: Server } as const;

/** One feature, as a card: what it does and when, its page, the request itself. One click starts it. */
export function FeatureCard({ feature, onPick, compact, suffix, notes }: { feature: Feature; onPick: (f: Feature) => void; compact?: boolean; suffix?: string; notes?: readonly JourneyNote[] }) {
  const w = useMessages(QUESTION_MSG), m = useMessages(MSG);
  const Icon = ICON[feature.trigger];
  const t = featureTitle(w, feature, suffix, notes);
  return <button type="button" onClick={() => onPick(feature)} title={t.checked ? m('checked') : undefined}
    className={`group flex w-full min-w-0 items-start gap-3 rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)] text-left transition hover:-translate-y-0.5 hover:border-[var(--at-accent)] hover:shadow-[var(--at-shadow-card)] focus-visible:outline-2 focus-visible:outline-[var(--at-accent)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${compact ? 'p-3' : 'p-4'}`}>
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--at-panel-2)] text-[var(--at-link)]"><Icon size={17} aria-hidden /></span>
    <span className="min-w-0 flex-1">
      <span className={`block font-semibold leading-snug text-[var(--at-text-strong)] ${compact ? 'text-sm' : 'text-[15px]'} line-clamp-2`}>{t.main}</span>
      {t.page && <span className="mt-1 block truncate text-xs text-[var(--at-muted)]">{t.page}</span>}
      <span className="mt-0.5 block truncate font-mono text-[11px] text-[var(--at-muted)]/80" title={t.request}>{t.request}</span>
    </span>
    <ArrowRight size={16} aria-hidden className="mt-2 shrink-0 text-[var(--at-muted)] transition group-hover:translate-x-0.5 group-hover:text-[var(--at-link)] motion-reduce:transition-none" />
  </button>;
}

/**
 * Where a Feature Journey starts: one question, a few suggestions from the evidence, a search over every feature, and
 * the lists of screens and endpoints for whoever prefers to look around. One click starts a journey; nothing else to set.
 */
export default function JourneyPicker({ catalog, onPick, onBrowseScreens, onBrowseEndpoints }: {
  catalog: FeatureCatalog; onPick: (f: Feature) => void; onBrowseScreens?: () => void; onBrowseEndpoints?: () => void;
}) {
  const m = useMessages(MSG), w = useMessages(QUESTION_MSG);
  const [query, setQuery_] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const setQuery = (q: string) => { setQuery_(q); setLimit(PAGE); };
  const features = catalog.status === 'ready' ? catalog.features : NONE;
  const notes = useJourneyNotes(catalog.status === 'ready' ? catalog.hash : undefined);
  const suffixes = useMemo(() => features.length ? titleSuffixes(features, notes) : NO_SUFFIX, [features, notes]);
  const suggested = useMemo(() => suggestFeatures(features, 6), [features]);
  // Searched in what the cards say (their three lines) and in the names behind them; counted before the cut.
  const { total, found } = useMemo(() => searchFeatures(features, query, f => { const t = featureTitle(w, f, suffixes.get(f.id), notes); return `${t.main} ${t.page ?? ''}`; }), [features, query, w, suffixes, notes]);
  const shown = found.slice(0, limit);

  return <div className="h-full overflow-y-auto bg-[var(--at-page)]">
    <div className="mx-auto flex max-w-5xl flex-col gap-5 px-6 py-8 xl:py-10">
      <header className="space-y-2">
        <h2 className="text-[26px] font-bold tracking-tight text-[var(--at-text-strong)]">{m('title')}</h2>
        <p className="max-w-2xl text-sm text-[var(--at-muted)]">{m('lead')}</p>
      </header>
      {catalog.status === 'loading' ? <div role="status" className="flex items-center gap-3 py-10 text-sm text-[var(--at-muted)]"><Spin />{m('loading')}</div>
        : catalog.status === 'unavailable' ? <p className="py-6 text-sm text-[var(--at-muted)]">{m('unavailable')}</p>
          : !features.length ? <p className="py-6 text-sm text-[var(--at-muted)]">{m('empty')}</p> : <>
            <Input size="large" allowClear autoFocus prefix={<Search size={16} aria-hidden className="text-[var(--at-muted)]" />} placeholder={m('search')} aria-label={m('search')}
              value={query} onChange={e => setQuery(e.target.value)} className="max-w-2xl" />
            <section aria-labelledby="journey-picks">
              <h3 id="journey-picks" className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[var(--at-muted)]">{query.trim() ? <>{m('results', { n: total })}{total > shown.length && <span className="ml-2 font-normal normal-case tracking-normal">{m('shown', { shown: shown.length, n: total })}</span>}</> : m('suggested')}</h3>
              {query.trim() && !total ? <p className="text-sm text-[var(--at-muted)]">{m('none')}</p>
                : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {(query.trim() ? shown : suggested).map(f => <FeatureCard key={f.id} feature={f} onPick={onPick} compact={!!query.trim()} suffix={suffixes.get(f.id)} notes={notes} />)}
                </div>}
              {query.trim() && total > shown.length && <button type="button" className="mt-3 text-sm font-medium text-[var(--at-link)] hover:underline" onClick={() => setLimit(l => l + PAGE)}>
                {m('showMore', { n: Math.min(PAGE, total - shown.length) })}</button>}
            </section>
            <footer className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--at-muted)]">
              {onBrowseScreens && catalog.screens > 0 && <button type="button" className="text-[var(--at-link)] hover:underline" onClick={onBrowseScreens}>{m('browseScreens', { n: catalog.screens })}</button>}
              {onBrowseScreens && onBrowseEndpoints && catalog.screens > 0 && catalog.endpoints > 0 && <span>{m('or')}</span>}
              {onBrowseEndpoints && catalog.endpoints > 0 && <button type="button" className="text-[var(--at-link)] hover:underline" onClick={onBrowseEndpoints}>{m('browseEndpoints', { n: catalog.endpoints })}</button>}
              <span className="basis-full pt-1">{catalog.hash ? m('note', { hash: catalog.hash.slice(0, 7) }) : m('noteNoHash')}</span>
            </footer>
          </>}
    </div>
  </div>;
}
