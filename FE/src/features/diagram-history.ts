// Undo and redo for the component diagram: whole states kept in order, since a diagram is small.

export interface History<T> { past: readonly T[]; future: readonly T[] }

/** Steps that can be taken back; the oldest go first. */
export const HISTORY_LIMIT = 50;
export const noHistory: History<never> = { past: [], future: [] };

/** Keeps the state a change is about to leave. What was undone before it can no longer be redone. */
export const record = <T>(history: History<T>, now: T): History<T> => ({ past: [...history.past, now].slice(-HISTORY_LIMIT), future: [] });

/** One step back: the state to show, and the history from there. Null when there is nothing to take back. */
export function undo<T>(history: History<T>, now: T): { history: History<T>; state: T } | null {
  const state = history.past.at(-1);
  return state === undefined ? null : { state, history: { past: history.past.slice(0, -1), future: [now, ...history.future] } };
}
export function redo<T>(history: History<T>, now: T): { history: History<T>; state: T } | null {
  const [state, ...future] = history.future;
  return state === undefined ? null : { state, history: { past: [...history.past, now], future } };
}
