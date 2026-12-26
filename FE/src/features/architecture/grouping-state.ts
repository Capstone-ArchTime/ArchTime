// What the server says about the stored grouping of a snapshot (BE infrastructure/services/groupingState.ts), read the same
// way by the Architecture Map, the evidence page and Compare. Pure, so it is tested under Node.

/** Why a stored grouping is old: its snapshot was read again and differs, or ArchTime groups files with another version of its algorithm now. */
export type StaleReason = 'graph-changed' | 'algorithm-changed';
export interface Staleness { stale: boolean; /** Absent when not stale, and from older servers. */ staleReasons?: StaleReason[] }

/** The files are still the ones that were grouped: only the algorithm is another. Without reasons the files may have changed. */
export const onlyAlgorithmChanged = (g: Staleness): boolean => g.stale && !!g.staleReasons?.length && !g.staleReasons.includes('graph-changed');

/** What regenerating takes away: a manager's confirmation, and the names and groups that the plain clustering did not make. */
export const lostByRegenerating = (mapping: { generator: string; confirmed?: boolean } | null | undefined): { confirmed: boolean; refined: boolean } =>
  ({ confirmed: mapping?.confirmed === true, refined: !!mapping && mapping.generator !== 'cluster-only' });

/** The reasons as they arrive, keeping only the known ones. */
export const parseStaleReasons = (raw: unknown): StaleReason[] => (Array.isArray(raw) ? raw : []).filter((r): r is StaleReason => r === 'graph-changed' || r === 'algorithm-changed');
