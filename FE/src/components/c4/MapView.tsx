import { useCallback, useEffect, useState } from 'react';
import type { ComponentProps } from 'react';
import { ArrowRight } from 'lucide-react';
import PilotFallback from '@/components/PilotFallback';
import { fetchMap, loadMapPilot, mapHere } from '@/hybrid/load';
import { lookNow } from '@/hybrid/look';
import { defineMessages, useMessages } from '@/i18n/define';
import C4Explorer from './C4Explorer';

const MSG = defineMessages({ tools: 'This is the technical diagram.', back: 'Back to the map' }, { tools: 'Đây là sơ đồ kỹ thuật.', back: 'Về bản đồ' });
type Props = ComponentProps<typeof C4Explorer> & { /** A replay on the map goes through moments the page around it need not read. */ onHold?: (on: boolean) => void };

function Pilot({ source, projectId, projectName, place, onPlace, snapshotId, onUsual, onHold }: Props & { source: NonNullable<Props['source']>; onUsual: (asked: boolean) => void }) {
  const [pilot, setPilot] = useState(mapHere), [failed, setFailed] = useState<unknown>();
  useEffect(() => { if (!pilot) fetchMap().then(p => setPilot(p), setFailed); }, [pilot]);
  // For PilotFallback: the usual diagram is shown instead.
  if (failed) throw failed;
  return pilot ? <pilot.default {...{ source, projectId, projectName, place, onPlace, snapshotId, onUsual, onHold }} /> : <div role="status" className="h-full bg-[var(--at-page)]" />;
}

/**
 * The C4 views of a workspace. The applications and what is inside them are drawn in the look the person has the trial
 * in; paths, files, flows, the challenge and presenting stay with C4Explorer, and so does a view that cannot be drawn.
 */
export default function MapView({ onHold, ...props }: Props) {
  const m = useMessages(MSG), { place, source, presenting, snapshotId, projectId } = props;
  const [usual, setUsual] = useState<{ asked: boolean; for: string }>(), key = `${projectId}|${snapshotId ?? ''}|${place.level}|${place.container ?? ''}`;
  const onUsual = useCallback((asked: boolean) => setUsual({ asked, for: key }), [key]);
  const explorer = <C4Explorer {...props} />;
  const maps = !!loadMapPilot && source?.kind === 'api' && (place.level === 'containers' || place.level === 'components') && !place.path && !place.challenge && !presenting && lookNow() === 'new';
  if (!maps) return explorer;
  // Asked for, it stays until it is left; shown because there was nothing to draw, only for that view.
  if (usual?.asked) return <div className="flex h-full flex-col"><div className="flex shrink-0 items-center justify-center gap-x-4 border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-4 py-1.5 text-sm text-[var(--at-muted)]" data-usual-map>{m('tools')}<button type="button" className="inline-flex items-center gap-1 font-medium text-[var(--at-link)] hover:underline" onClick={() => setUsual(undefined)}>{m('back')}<ArrowRight size={14} aria-hidden /></button></div><div className="min-h-0 flex-1">{explorer}</div></div>;
  if (usual?.for === key) return explorer;
  return <PilotFallback page="architecture map" instead={explorer}><Pilot {...props} source={source} onUsual={onUsual} onHold={onHold} /></PilotFallback>;
}
