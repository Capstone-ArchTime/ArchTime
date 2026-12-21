import { useEffect, useState } from 'react';
import { Button, Select, Spin } from 'antd';
import { Footprints, Monitor, Workflow } from 'lucide-react';
import { c4SourceFor } from '@/features/c4/source';
import type { FlowEntryPoint } from '@/features/c4/flow';
import { TO_DATA } from '@/features/c4/journey';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  screen: 'From a screen', screenBody: 'Pick a screen and one of its buttons or effects: the journey follows it to the server, one call at a time.',
  screenGo: 'Choose a screen',
  api: 'From an API', apiBody: 'Pick an endpoint: the journey goes from it to the data it reads or writes, with the code line of every call.',
  apiPick: 'Method, URL or component', apiLoading: 'Reading the endpoints…', apiNone: 'No HTTP endpoint was found in this workspace\'s code.',
  apiUnavailable: 'The endpoints cannot be read here yet. Feature Flow shows why.',
  free: 'Look around freely', freeBody: 'Open Feature Flow without a journey: the list of endpoints and the whole drawing of each.', freeGo: 'Open Feature Flow',
  note: 'Read from the code at the snapshot\'s commit (static analysis): what the code can call, not a request seen in production.',
}, {
  screen: 'Từ một màn hình', screenBody: 'Chọn một màn hình và một nút hay hiệu ứng của nó: hành trình đi theo nó tới server, từng lời gọi một.',
  screenGo: 'Chọn màn hình',
  api: 'Từ một API', apiBody: 'Chọn một endpoint: hành trình đi từ đó tới dữ liệu mà nó đọc hoặc ghi, kèm dòng mã của từng lời gọi.',
  apiPick: 'Method, URL hoặc thành phần', apiLoading: 'Đang đọc các endpoint…', apiNone: 'Không tìm thấy endpoint HTTP nào trong mã của không gian làm việc này.',
  apiUnavailable: 'Chưa đọc được các endpoint ở đây. Mục Luồng chức năng cho biết lý do.',
  free: 'Tự xem quanh', freeBody: 'Mở Luồng chức năng không kèm hành trình: danh sách endpoint và toàn bộ sơ đồ của từng endpoint.', freeGo: 'Mở Luồng chức năng',
  note: 'Đọc từ mã nguồn tại commit của snapshot (phân tích tĩnh): những gì mã có thể gọi, không phải request quan sát được trên production.',
});

export interface FlowLink { mode?: 'screens'; container?: string; entry?: string; journey?: string }
type Entries = { status: 'loading' } | { status: 'ready'; api: { container: string; entries: FlowEntryPoint[] }[]; web: boolean } | { status: 'unavailable' };

const card = 'flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--at-line)] bg-[var(--at-panel-2)] p-4';

/**
 * The ways into Feature Journey on "Start here": from a screen, from an API endpoint (to the data it reaches), or the
 * flows without a journey. The endpoints come from the latest snapshot's analysis; nothing is listed that it did not find.
 */
export default function FeatureEntries({ projectId, onFlow }: { projectId: string; onFlow: (link: FlowLink) => void }) {
  const m = useMessages(MSG);
  const [entries, setEntries] = useState<Entries>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const source = await c4SourceFor({});
      if (source.kind !== 'api' || !source.getEntrypoints) return setEntries({ status: 'unavailable' });
      const view = await source.getContainers(projectId, undefined, signal);
      if (view.status !== 'ready' && view.status !== 'degraded') return setEntries({ status: 'unavailable' });
      const apps = view.data.elements.filter(e => e.kind === 'api' || e.kind === 'worker');
      const api = await Promise.all(apps.map(async c => {
        const r = await source.getEntrypoints!(projectId, c.id, undefined, signal);
        return { container: c.id, entries: r.status === 'ready' || r.status === 'degraded' ? r.data.entries : [] };
      }));
      if (!signal.aborted) setEntries({ status: 'ready', api: api.filter(a => a.entries.length), web: view.data.elements.some(e => e.kind === 'web-app') });
    })().catch(() => { if (!signal.aborted) setEntries({ status: 'unavailable' }); });
    return () => controller.abort();
  }, [projectId]);

  const options = entries.status === 'ready' ? entries.api.flatMap(a => a.entries.map(e => ({
    value: `${a.container}|${e.id}`, label: `${e.method} ${e.path}`,
    search: [e.method, e.path, e.handler, e.componentName].filter(Boolean).join(' ').toLowerCase(),
    component: e.componentName,
  }))) : [];

  return <div className="space-y-3">
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      {(entries.status !== 'ready' || entries.web) && <section className={card} aria-labelledby="entry-screen">
        <h4 id="entry-screen" className="flex items-center gap-2 font-semibold text-[var(--at-text)]"><Monitor size={15} aria-hidden className="text-[var(--at-link)]" />{m('screen')}</h4>
        <p className="flex-1 text-sm text-[var(--at-muted)]">{m('screenBody')}</p>
        <Button className="self-start" onClick={() => onFlow({ mode: 'screens' })}>{m('screenGo')}</Button>
      </section>}
      <section className={card} aria-labelledby="entry-api">
        <h4 id="entry-api" className="flex items-center gap-2 font-semibold text-[var(--at-text)]"><Footprints size={15} aria-hidden className="text-[var(--at-link)]" />{m('api')}</h4>
        <p className="flex-1 text-sm text-[var(--at-muted)]">{m('apiBody')}</p>
        {entries.status === 'loading' ? <div className="flex items-center gap-2 text-sm text-[var(--at-muted)]" role="status"><Spin size="small" />{m('apiLoading')}</div>
          : entries.status === 'unavailable' ? <p className="text-sm text-[var(--at-muted)]">{m('apiUnavailable')}</p>
            : !options.length ? <p className="text-sm text-[var(--at-muted)]">{m('apiNone')}</p>
              : <Select showSearch className="w-full" placeholder={m('apiPick')} aria-label={m('apiPick')} value={null} popupMatchSelectWidth={420}
                filterOption={(q, o) => q.toLowerCase().split(/\s+/).filter(Boolean).every(w => !!(o as { search?: string } | undefined)?.search?.includes(w))}
                options={options}
                optionRender={o => <div className="min-w-0"><p className="truncate font-mono text-xs">{o.data.label}</p>{o.data.component && <p className="truncate text-xs text-[var(--at-muted)]">{o.data.component}</p>}</div>}
                onChange={(v: string) => { const [container, entry] = v.split('|'); onFlow({ container, entry, journey: TO_DATA }); }} />}
      </section>
      <section className={card} aria-labelledby="entry-free">
        <h4 id="entry-free" className="flex items-center gap-2 font-semibold text-[var(--at-text)]"><Workflow size={15} aria-hidden className="text-[var(--at-link)]" />{m('free')}</h4>
        <p className="flex-1 text-sm text-[var(--at-muted)]">{m('freeBody')}</p>
        <Button className="self-start" onClick={() => onFlow({})}>{m('freeGo')}</Button>
      </section>
    </div>
    <p className="text-xs text-[var(--at-muted)]">{m('note')}</p>
  </div>;
}
