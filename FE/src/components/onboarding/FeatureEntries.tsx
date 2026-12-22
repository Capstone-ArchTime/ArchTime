import { useMemo } from 'react';
import { Spin } from 'antd';
import { ArrowRight } from 'lucide-react';
import { suggestFeatures } from '@/features/c4/story';
import { FeatureCard } from '@/components/c4/JourneyPicker';
import { useJourneyNotes } from '@/components/c4/journey-scope';
import type { FeatureCatalog } from '@/components/c4/useFeatureCatalog';
import { featureLink, titleSuffixes, type FlowLink } from '@/components/c4/journey-words';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  question: 'What would you like to understand?',
  more: 'Another question, or search every page and API', free: 'Explore the flows freely',
  loading: 'Reading the screens and endpoints…', unavailable: 'The features cannot be read here yet. Feature Flow shows why.',
  none: 'No screen or endpoint was found in this workspace’s code.',
  note: 'Rebuilt from the code at the snapshot’s commit (static analysis): what the code can call, not a request seen in production.',
}, {
  question: 'Bạn muốn hiểu điều gì?',
  more: 'Câu hỏi khác, hoặc tìm trong mọi trang và API', free: 'Tự xem các luồng',
  loading: 'Đang đọc các màn hình và endpoint…', unavailable: 'Chưa đọc được các tính năng ở đây. Mục Luồng chức năng cho biết lý do.',
  none: 'Không tìm thấy màn hình hay endpoint nào trong mã của không gian làm việc này.',
  note: 'Dựng lại từ mã nguồn tại commit của snapshot (phân tích tĩnh): những gì mã có thể gọi, không phải request quan sát được trên production.',
});

export type { FlowLink };

/**
 * Feature Journey on "Start here": the question, three features to start from (as the feature picker suggests them),
 * and the way to every other one. One click starts a journey.
 */
export default function FeatureEntries({ catalog, onFlow }: { catalog: FeatureCatalog; onFlow: (link: FlowLink) => void }) {
  const m = useMessages(MSG);
  const picks = useMemo(() => catalog.status === 'ready' ? suggestFeatures(catalog.features, 3) : [], [catalog]);
  // Said as the picker says them: the same suffixes, from every feature, not only the three shown.
  const notes = useJourneyNotes(catalog.status === 'ready' ? catalog.hash : undefined);
  const suffixes = useMemo(() => catalog.status === 'ready' ? titleSuffixes(catalog.features, notes) : undefined, [catalog, notes]);

  return <div className="space-y-3">
    <p className="text-base font-semibold text-[var(--at-text-strong)]">{m('question')}</p>
    {catalog.status === 'loading' ? <div className="flex items-center gap-2 text-sm text-[var(--at-muted)]" role="status"><Spin size="small" />{m('loading')}</div>
      : catalog.status === 'unavailable' ? <p className="text-sm text-[var(--at-muted)]">{m('unavailable')}</p>
        : !picks.length ? <p className="text-sm text-[var(--at-muted)]">{m('none')}</p>
          : <div className="grid grid-cols-1 gap-3 md:grid-cols-3">{picks.map(f => <FeatureCard key={f.id} feature={f} compact suffix={suffixes?.get(f.id)} notes={notes} onPick={x => onFlow(featureLink(x))} />)}</div>}
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <button type="button" className="inline-flex items-center gap-1 font-medium text-[var(--at-link)] hover:underline" onClick={() => onFlow({ mode: undefined })}>{m('more')}<ArrowRight size={14} aria-hidden /></button>
      <button type="button" className="text-[var(--at-muted)] hover:text-[var(--at-link)] hover:underline" onClick={() => onFlow({ mode: 'screens' })}>{m('free')}</button>
    </p>
    <p className="text-xs text-[var(--at-muted)]">{m('note')}</p>
  </div>;
}
