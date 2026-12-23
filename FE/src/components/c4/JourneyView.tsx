import { useCallback, useMemo, useRef, useState } from 'react';
import type { ComponentProps } from 'react';
import PilotFallback from '@/components/PilotFallback';
import { saveStartLook, type StartLook } from '@/features/start-look';
import { loadJourneyPilot } from '@/hybrid/load';
import { lookNow } from '@/hybrid/look';
import { Bare, WithPilot, type Pilot } from './JourneyTrial';
import JourneyStage, { type EvidenceAt, type StageLook } from './JourneyStage';

type OnBare = ComponentProps<typeof Bare>['onBare'];
type Props = Omit<ComponentProps<typeof JourneyStage>, 'look'> & { /** The new look names the journey itself: the page's trail of links steps aside while it is shown. */ onBare?: OnBare };

function Stage({ pilot: { default: JourneyPilot }, onOld, ...props }: Omit<Props, 'onBare'> & { pilot: Pilot; onOld: () => void }) {
  // The part a piece of evidence names opens on the map, with the journey to come back to.
  const asks = useRef<(container: string, component: string, from: EvidenceAt) => void>(undefined);
  const Look = useMemo(() => (view: StageLook) => <JourneyPilot {...view} onOld={onOld} asks={asks} />, [JourneyPilot, onOld]);
  return <JourneyStage {...props} onComponent={(container, component, from) => (asks.current ?? props.onComponent)?.(container, component, from)} look={Look} />;
}

/** A Feature Journey, in the look the person has "Start here" in: the two are one trial, chosen and left together. */
export default function JourneyView({ onBare, ...props }: Props) {
  const [look, setLook] = useState<StartLook>(lookNow);
  const onOld = useCallback(() => { saveStartLook('old'); setLook('old'); }, []);
  const usual = <JourneyStage {...props} />;
  if (!loadJourneyPilot || look === 'old') return usual;
  return <PilotFallback page="Feature Journey" instead={usual}><Bare onBare={onBare}><WithPilot>{pilot => <Stage {...props} pilot={pilot} onOld={onOld} />}</WithPilot></Bare></PilotFallback>;
}
