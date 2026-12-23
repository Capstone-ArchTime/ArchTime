import type { ComponentProps, ReactNode } from 'react';
import PilotFallback from '@/components/PilotFallback';
import { loadJourneyPilot } from '@/hybrid/load';
import { lookNow } from '@/hybrid/look';
import { Bare, WithPilot, type Pilot } from './JourneyTrial';

/**
 * While a journey named by the address is being read: the question and its first picture, never the list of endpoints
 * the reader did not ask for. Undefined where the new look is not in use: the page then waits as it always did.
 */
export function journeyWaiting({ onBare, instead, ...props }: ComponentProps<Pilot['JourneyWait']> & { onBare?: (on: boolean) => void; /** What is shown if the new look fails. */ instead: ReactNode }): ReactNode {
  if (!loadJourneyPilot || lookNow() === 'old') return undefined;
  return <PilotFallback page="Feature Journey" instead={instead}><Bare onBare={onBare}><WithPilot>{({ JourneyWait }) => <JourneyWait {...props} />}</WithPilot></Bare></PilotFallback>;
}
