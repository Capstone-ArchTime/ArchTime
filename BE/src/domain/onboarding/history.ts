// Which recorded commits `git log --no-merges --since=<since> --until=<until> <rev>` would list, computed from the
// commits' parents and dates instead of the clone: the onboarding hotspots then survive the loss of the clone.

export interface CommitRecord {
  hash: string;
  /** Full hashes of the parents; two or more for a merge. */
  parents: readonly string[];
  /** Committer date. */
  date: Date | string;
}

/** Git compares dates in whole seconds. */
const seconds = (date: Date | string) => Math.floor(new Date(date).getTime() / 1000);

/**
 * The hashes of the commits reachable from `rev` (itself included, through every parent), not merges, with a committer
 * date from `since` to `until` inclusive, newest first. `rev` is a full hash or an unambiguous prefix of one. Null when
 * `rev` is not recorded (history recorded before this existed): the caller then reads the clone instead.
 */
export function commitsInWindow(records: Iterable<CommitRecord>, rev: string, since: Date, until: Date): string[] | null {
  const byHash = new Map<string, CommitRecord>();
  for (const record of records) byHash.set(record.hash, record);
  let start = byHash.has(rev) ? rev : null;
  if (!start) {
    const candidates = [...byHash.keys()].filter(hash => hash.startsWith(rev));
    if (candidates.length !== 1) return null;
    start = candidates[0];
  }
  const from = seconds(since), to = seconds(until);
  const seen = new Set<string>([start]);
  const stack = [start];
  const found: CommitRecord[] = [];
  while (stack.length) {
    const record = byHash.get(stack.pop()!);
    if (!record) continue; // a parent outside the recorded history (shallow or partial): nothing to follow
    const at = seconds(record.date);
    if (record.parents.length <= 1 && at >= from && at <= to) found.push(record);
    for (const parent of record.parents) if (!seen.has(parent)) { seen.add(parent); stack.push(parent); }
  }
  return found
    .sort((a, b) => seconds(b.date) - seconds(a.date) || (a.hash < b.hash ? -1 : 1))
    .map(record => record.hash);
}
