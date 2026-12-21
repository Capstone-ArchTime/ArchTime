import { useMemo, useState } from 'react';
import { Input, Spin } from 'antd';
import { AppWindow, ArrowRight, MousePointerClick, Navigation, Search, Server } from 'lucide-react';
import { featureMatches, suggestFeatures, type Feature } from '@/features/c4/story';
import { defineMessages, useMessages } from '@/i18n/define';
import { featureDoes, featureQuestion, QUESTION_MSG } from './journey-words';
import type { FeatureCatalog } from './useFeatureCatalog';

const MSG = defineMessages({
  title: 'What would you like to understand?',
  lead: 'Pick something the application does. ArchTime walks you through the code behind it, one step at a time, with the evidence for each.',
  search: 'Search a page, a button or an API', suggested: 'Good places to start', results: '{n} matching', none: 'Nothing matches. Try a page name, a button label or a word of the URL.',
  browseScreens: 'Browse all {n} screens', browseEndpoints: 'Browse all {n} endpoints', or: 'or',
  loading: 'Reading the screens and endpoints…', unavailable: 'The features of this workspace cannot be read here yet.', empty: 'No screen or endpoint was found in this workspace’s code.',
  note: 'Each journey is rebuilt from the code at commit {hash} (static analysis), not watched while the system runs.',
  noteNoHash: 'Each journey is rebuilt from the code (static analysis), not watched while the system runs.',
}, {
  title: 'Bạn muốn hiểu điều gì?',
  lead: 'Chọn một việc mà ứng dụng làm. ArchTime dẫn bạn đi qua phần mã đứng sau nó, từng bước một, kèm bằng chứng cho mỗi bước.',
  search: 'Tìm một trang, một nút hoặc một API', suggested: 'Nên bắt đầu từ đây', results: '{n} kết quả', none: 'Không có kết quả. Thử tên trang, nhãn nút hoặc một từ trong URL.',
  browseScreens: 'Xem tất cả {n} màn hình', browseEndpoints: 'Xem tất cả {n} endpoint', or: 'hoặc',
  loading: 'Đang đọc các màn hình và endpoint…', unavailable: 'Chưa đọc được các tính năng của không gian làm việc này.', empty: 'Không tìm thấy màn hình hay endpoint nào trong mã.',
  note: 'Mỗi hành trình được dựng lại từ mã nguồn tại commit {hash} (phân tích tĩnh), không phải quan sát khi hệ thống chạy.',
  noteNoHash: 'Mỗi hành trình được dựng lại từ mã nguồn (phân tích tĩnh), không phải quan sát khi hệ thống chạy.',
});

const NONE: Feature[] = [];
const ICON = { open: AppWindow, action: MousePointerClick, navigation: Navigation, request: Server } as const;

/** One feature, as a card: the question it answers, what its request does, the request itself. One click starts it. */
export function FeatureCard({ feature, onPick, compact }: { feature: Feature; onPick: (f: Feature) => void; compact?: boolean }) {
  const w = useMessages(QUESTION_MSG);
  const Icon = ICON[feature.trigger];
  return <button type="button" onClick={() => onPick(feature)}
    className={`group flex w-full min-w-0 items-start gap-3 rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)] text-left transition hover:-translate-y-0.5 hover:border-[var(--at-accent)] hover:shadow-[var(--at-shadow-card)] focus-visible:outline-2 focus-visible:outline-[var(--at-accent)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${compact ? 'p-3' : 'p-4'}`}>
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--at-panel-2)] text-[var(--at-link)]"><Icon size={17} aria-hidden /></span>
    <span className="min-w-0 flex-1">
      <span className={`block font-semibold leading-snug text-[var(--at-text-strong)] ${compact ? 'text-sm' : 'text-[15px]'} line-clamp-2`}>{featureQuestion(w, feature)}?</span>
      <span className="mt-1 block truncate text-xs text-[var(--at-muted)]">{featureDoes(w, feature.verb, feature.resource)}{feature.screen ? ` · ${feature.screen.path}` : ''}</span>
      <span className="mt-0.5 block truncate font-mono text-[11px] text-[var(--at-muted)]/80" title={`${feature.entry.method} ${feature.entry.path}`}>{feature.entry.method} {feature.entry.path}</span>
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
  const [query, setQuery] = useState('');
  const features = catalog.status === 'ready' ? catalog.features : NONE;
  const suggested = useMemo(() => suggestFeatures(features, 6), [features]);
  const found = useMemo(() => query.trim() ? features.filter(f => featureMatches(f, query, featureQuestion(w, f))).slice(0, 40) : [], [features, query, w]);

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
              <h3 id="journey-picks" className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[var(--at-muted)]">{query.trim() ? m('results', { n: found.length }) : m('suggested')}</h3>
              {query.trim() && !found.length ? <p className="text-sm text-[var(--at-muted)]">{m('none')}</p>
                : <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {(query.trim() ? found : suggested).map(f => <FeatureCard key={f.id} feature={f} onPick={onPick} compact={!!query.trim()} />)}
                </div>}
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
