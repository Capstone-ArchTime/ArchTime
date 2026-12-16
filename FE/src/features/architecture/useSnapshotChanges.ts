import { useCallback, useEffect, useState } from 'react';
import { getSnapshotChanges } from './api';
import type { SnapshotChanges } from './heat';

export type SnapshotChangesState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'done'; changes: SnapshotChanges };

/**
 * The files each commit before one viewed snapshot changed, fetched lazily: nothing is requested until `wanted` is true
 * for that snapshot, the answer is kept per workspace and snapshot (it does not depend on the grouping, which is counted
 * on the page), and a request in flight is aborted when the snapshot changes or the page goes away. A failure is not
 * kept: `retry` asks again. Same pattern as useCommitImpacts.
 */
export function useSnapshotChanges(projectId: string | undefined, snapshotId: string | undefined, wanted: boolean): SnapshotChangesState & { retry: () => void } {
  const key = projectId && snapshotId ? `${projectId}:${snapshotId}` : '';
  const [cache] = useState(() => new Map<string, SnapshotChanges>());
  const [fetched, setFetched] = useState<{ key: string; state: SnapshotChangesState } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const active = !!key && wanted;

  useEffect(() => {
    if (!active || !projectId || cache.has(key)) return;
    const controller = new AbortController();
    const at = `${key}#${attempt}`;
    getSnapshotChanges(projectId, snapshotId, controller.signal)
      .then(changes => { cache.set(key, changes); if (!controller.signal.aborted) setFetched({ key: at, state: { status: 'done', changes } }); })
      .catch(cause => { if (!controller.signal.aborted) setFetched({ key: at, state: { status: 'error', message: cause instanceof Error ? cause.message : 'Could not load the changes.' } }); });
    return () => controller.abort();
  }, [active, cache, key, projectId, snapshotId, attempt]);

  const kept = key ? cache.get(key) : undefined;
  const state: SnapshotChangesState = kept ? { status: 'done', changes: kept } : fetched?.key === `${key}#${attempt}` ? fetched.state : { status: active ? 'loading' : 'idle' };
  return { ...state, retry };
}
