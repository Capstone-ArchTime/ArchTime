import { useEffect, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchJourney, journeyHere } from '@/hybrid/load';

/** The page's own trail is taken away before the first picture of the new look, and given back with the last. */
export function Bare({ onBare, children }: { onBare?: (on: boolean) => void; children: ReactNode }) {
  useLayoutEffect(() => { onBare?.(true); return () => onBare?.(false); }, [onBare]);
  return children;
}
export type Pilot = NonNullable<ReturnType<typeof journeyHere>>;
/** Draws with the new look's own file: at once when it is here already, else as soon as it comes. */
export function WithPilot({ children }: { children: (pilot: Pilot) => ReactNode }) {
  const [pilot, setPilot] = useState(journeyHere), [failed, setFailed] = useState<unknown>();
  useEffect(() => { if (!pilot) fetchJourney().then(p => setPilot(p), setFailed); }, [pilot]);
  // For PilotFallback: the usual look is shown instead.
  if (failed) throw failed;
  return pilot ? children(pilot) : <div role="status" className="h-full bg-[var(--at-page)]" />;
}
