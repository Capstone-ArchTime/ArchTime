import { useEffect, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import PilotFallback from '@/components/PilotFallback';
import { fetchScreens, loadScreensPilot, screensHere } from '@/hybrid/load';
import { lookNow } from '@/hybrid/look';
import { defineMessages, useMessages } from '@/i18n/define';
import { Bare } from './JourneyTrial';

const MSG = defineMessages({ list: 'This is the technical list.', back: 'Back to the pictures' }, { list: 'Đây là danh sách kỹ thuật.', back: 'Về bản có hình' });
type Pilot = NonNullable<ReturnType<typeof screensHere>>;
type OnBare = ComponentProps<typeof Bare>['onBare'];

function With({ children }: { children: (pilot: Pilot) => ReactNode }) {
  const [pilot, setPilot] = useState(screensHere), [failed, setFailed] = useState<unknown>();
  useEffect(() => { if (!pilot) fetchScreens().then(p => setPilot(p), setFailed); }, [pilot]);
  // For PilotFallback: the usual page is shown instead.
  if (failed) throw failed;
  return pilot ? children(pilot) : <div role="status" className="h-full bg-[var(--at-page)]" />;
}

/** Whether the screens, and the page that asks what to understand, are drawn in the look on trial. */
export const screensDrawn = () => !!loadScreensPilot && lookNow() === 'new';

/** The screens as pictures, in the look on trial; the list of actions and requests stays one press away. */
export function ScreensView({ usual, onBare, ...props }: Omit<ComponentProps<Pilot['default']>, 'onUsual'> & { usual: ReactNode; onBare?: OnBare }) {
  const m = useMessages(MSG), [listed, setListed] = useState(false);
  if (listed) return <div className="flex h-full flex-col"><div className="flex shrink-0 items-center justify-center gap-x-4 border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-4 py-1.5 text-sm text-[var(--at-muted)]" data-usual-screens>{m('list')}<button type="button" className="inline-flex items-center gap-1 font-medium text-[var(--at-link)] hover:underline" onClick={() => setListed(false)}>{m('back')}<ArrowRight size={14} aria-hidden /></button></div><div className="min-h-0 flex-1">{usual}</div></div>;
  return <PilotFallback page="screens" instead={usual}><Bare onBare={onBare}><With>{pilot => <pilot.default {...props} onUsual={() => setListed(true)} />}</With></Bare></PilotFallback>;
}
export function PickView({ usual, onBare, ...props }: ComponentProps<Pilot['PickPilot']> & { usual: ReactNode; onBare?: OnBare }) {
  return <PilotFallback page="feature picker" instead={usual}><Bare onBare={onBare}><With>{pilot => <pilot.PickPilot {...props} />}</With></Bare></PilotFallback>;
}
