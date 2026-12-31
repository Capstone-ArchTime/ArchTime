/** The last piece of work queued under each key. */
const queues = new Map<string, Promise<unknown>>();

/**
 * Runs `work` after everything queued before it under the same key, in this process; the outcome is the caller's own. The
 * server is one process (its job queue is in memory too), so this is enough to keep two runs from reading and writing
 * the same records in between each other.
 */
export function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const before = queues.get(key) ?? Promise.resolve();
  const run = before.then(work, work);
  const settled = run.then(() => {}, () => {});
  queues.set(key, settled);
  void settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
  return run;
}
