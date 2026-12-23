import { lazy, Suspense, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import PilotFallback from '@/components/PilotFallback';
import { loadStartPilot, START_PILOT_DEFAULT } from '@/hybrid/load';
import { readStartLook, resolveStartLook, saveStartLook, type StartLook } from '@/features/start-look';
import { defineMessages, useMessages } from '@/i18n/define';
import WorkspaceStart from './WorkspaceStart';

const MSG = defineMessages({
  offer: 'A new “Start here” is being tried out. You can come back to this one at any time.', open: 'Try the new page', loading: 'Loading…',
  broke: 'The new page could not be shown, so this is the usual one.',
}, {
  offer: 'Trang “Bắt đầu” mới đang được dùng thử. Bạn có thể quay lại trang này bất cứ lúc nào.', open: 'Thử trang mới', loading: 'Đang tải…',
  broke: 'Không hiển thị được trang mới nên đây là trang thường dùng.',
});

const StartPilot = loadStartPilot && lazy(loadStartPilot);

type Props = ComponentProps<typeof WorkspaceStart> & { /** The snapshot on view, once known. */ snapshotId?: string; /** The address part that names the workspace and the snapshot. */ hash: string };

/** "Start here": the page in use, or the pilot where the build has it and the person (or the build) chose it. */
export default function StartTab({ snapshotId, hash, ...props }: Props) {
  const m = useMessages(MSG);
  const [look, setLook] = useState<StartLook>(() => resolveStartLook({ built: !!StartPilot, byDefault: START_PILOT_DEFAULT, saved: readStartLook() }));
  const choose = (next: StartLook) => { saveStartLook(next); setLook(next); };
  const usual = <WorkspaceStart {...props} />;
  if (!StartPilot) return usual;
  const under = (note: ReactNode) => <div className="flex h-full flex-col"><div className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-4 py-2 text-sm text-[var(--at-muted)]" data-start-offer>{note}</div><div className="min-h-0 flex-1">{usual}</div></div>;
  if (look === 'old') return under(<><span>{m('offer')}</span><button type="button" className="inline-flex items-center gap-1 font-medium text-[var(--at-link)] hover:underline" onClick={() => choose('new')}>{m('open')}<ArrowRight size={14} aria-hidden /></button></>);
  return <PilotFallback page="Start here" instead={under(<span role="status">{m('broke')}</span>)}>
    <Suspense fallback={<div role="status" className="flex h-full items-center justify-center text-sm text-[var(--at-muted)]">{m('loading')}</div>}>
      <StartPilot {...props} snapshotId={snapshotId} hash={hash} onOld={() => choose('old')} />
    </Suspense>
  </PilotFallback>;
}
