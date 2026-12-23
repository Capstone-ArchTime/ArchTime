import { useEffect, useState } from 'react';
import type { C4Result, ComponentView, ContainerView } from '@/features/c4/types';
import type { ResponsibilityView } from '@/features/c4/responsibility';
import type { ArchitectureC4DataSource } from '@/features/c4/source';
import { clashOf, readingOf, sameCommit, type Clash } from '../lib/match';

export type Answer<T> = { status: 'loading' } | { status: 'ready'; data: T; partial: boolean } | { status: 'none' } | { /** An answer came, about something else than what was asked. */ status: 'clash'; clash: Clash };
/** What is asked, by a name that says all of it, and what its answer must not contradict. An empty `key` asks nothing. */
export interface Ask<T> { key: string; run: () => Promise<C4Result<T>>; check?: (data: T) => Clash | undefined }

/** Enough for a replay of forty moments, each an application drawing and what is inside it, read before it starts. */
const KEEP = 100;
const kept = new Map<string, Answer<unknown>>(), asked = new Map<string, Promise<Answer<unknown>>>();
/** Nothing kept from an earlier visit: the parts may have been grouped again, or a newer snapshot read, in between. */
export const forget = () => { kept.clear(); asked.clear(); };

/** One answer: asked once at a time, looked at, and kept when it fits. */
export function read<T>({ key, run, check }: Ask<T>): Promise<Answer<T>> {
  const had = asked.get(key) ?? (kept.has(key) ? Promise.resolve(kept.get(key)!) : undefined);
  if (had) return had as Promise<Answer<T>>;
  const p: Promise<Answer<T>> = run().then((r): Answer<T> => {
    if (!('data' in r) || (r.status !== 'ready' && r.status !== 'degraded')) return { status: 'none' };
    // Looked at before it is kept: the page and the panel read the same store.
    const clash = check?.(r.data);
    return clash ? { status: 'clash', clash } : { status: 'ready', data: r.data, partial: r.status === 'degraded' };
  }).catch((): Answer<T> => ({ status: 'none' }));
  asked.set(key, p);
  // Only an answer is kept; one that failed is asked for again the next time. One asked for before `forget` is not.
  void p.then(a => { if (asked.get(key) !== p) return; asked.delete(key); if (a.status === 'ready') { kept.set(key, a); while (kept.size > KEEP) kept.delete(kept.keys().next().value!); } });
  return p;
}

/** One C4 answer, kept while the map is open: going inside a part and back draws both at once. */
export function useAnswer<T>(ask: Ask<T>): Answer<T> {
  const { key } = ask;
  const [state, setState] = useState<{ key: string; value: Answer<T> }>();
  useEffect(() => {
    if (!key || kept.has(key)) return;
    let live = true;
    void read(ask).then(value => { if (live) setState({ key, value }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names what is asked
  }, [key]);
  return (kept.get(key) as Answer<T> | undefined) ?? (state?.key === key ? state.value : { status: 'loading' });
}

const NOTHING = { key: '', run: () => Promise.reject(new Error('nothing asked')) };
/** The questions of the map. `round` goes up when they are asked again. */
export function asksOf(source: ArchitectureC4DataSource, projectId: string, snapshotId: string | undefined, round: number) {
  const top = `${round}|${projectId}|${snapshotId ?? 'latest'}`;
  const inside = (root: ContainerView) => { const at = readingOf(root); return { snap: at.snapshotId ?? snapshotId, commit: at.commit, key: `${top}|${at.snapshotId ?? ''}|${at.commit ?? ''}` }; };
  const system: Ask<ContainerView> = { key: top, run: () => source.getContainers(projectId, snapshotId), check: v => clashOf(v, { snapshotId }) };
  return {
    system,
    /** Inside an application of the system read: of the same commit, and of that application. */
    parts: (root: ContainerView | undefined, id: string | undefined): Ask<ComponentView> => {
      if (!root || !id) return NOTHING;
      const { snap, commit, key } = inside(root);
      return { key: `${key}|${id}`, run: () => source.getComponents(projectId, id, snap), check: v => clashOf(v, { commit, container: id }) };
    },
    /** What its parts do, by the names in their files. */
    work: (root: ContainerView | undefined, id: string | undefined): Ask<ResponsibilityView> => {
      if (!root || !id || !source.getResponsibilities) return NOTHING;
      const { snap, commit, key } = inside(root);
      return { key: `${key}|${id}|does`, run: () => source.getResponsibilities!(projectId, id, snap), check: v => (v.containerId !== id ? 'container' : snap && v.snapshotId && v.snapshotId !== snap ? 'snapshot' : sameCommit(v.fullHash, commit) === false ? 'commit' : undefined) };
    },
  };
}
