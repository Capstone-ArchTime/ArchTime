import { useEffect, useState } from 'react';
import { apiRequest } from '@/api/client';
import { buildLine, type Point, type Step } from '@/features/c4/timeline';
import { getArchitectureVersions, type ArchitectureVersion } from '@/features/change-review';

export type LineState = { status: 'loading' } | { status: 'error' } | { status: 'ready'; /** Every mined commit, on the main line or not. */ points: Step[]; line: Step[] };

/** The mined commits of a workspace, with how much each changed. `version` asks again after a mining. `named`: with the names a project manager gave to some of them. */
export function useLine(projectId: string, version: unknown, named = false): LineState & { retry: () => void } {
  const [state, setState] = useState<{ id: string; value: LineState }>(), [turn, setTurn] = useState(0);
  useEffect(() => {
    const c = new AbortController(), put = (value: LineState) => { if (!c.signal.aborted) setState({ id: projectId, value }); };
    // The names are an extra: the line is drawn without them when they cannot be read.
    const names = named ? getArchitectureVersions(projectId).catch(() => [] as ArchitectureVersion[]) : Promise.resolve([] as ArchitectureVersion[]);
    apiRequest<{ data?: { snapshots?: Point[] } }>(`/projects/${encodeURIComponent(projectId)}/snapshots?summary=1`, { signal: c.signal })
      .then(async body => { const points = body.data?.snapshots; if (!Array.isArray(points)) throw new Error('no list'); put({ status: 'ready', points, line: buildLine(points, await names) }); })
      .catch(() => put({ status: 'error' }));
    return () => c.abort();
  }, [projectId, version, turn, named]);
  return { ...(state?.id === projectId ? state.value : { status: 'loading' as const }), retry: () => setTurn(turn + 1) };
}
